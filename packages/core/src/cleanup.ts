import * as path from "node:path";
import { addToList, findDuplicateFunctions, type SourceFile } from "./duplicates";
import { applyEdits } from "./fixes/edits";
import { readImports, resolveImports } from "./imports";
import { isTestFile } from "./languages";
import { withSyntaxTree } from "./parser";
import { lineCount } from "./syntax";
import { analyzableSource } from "./template";
import type { CodeNode, LanguageSpec, TextEdit } from "./types";

/**
 * How sure HumanReadable is that something is unused. Only "safe" unused are removed by
 * `clean --apply`; the others are shown for a person to decide.
 */
export type Confidence = "safe" | "probable" | "check";

export interface CleanupItem {
  confidence: Confidence;
  kind: "file" | "function" | "data" | "duplicate";
  fileName: string;
  /** Function name, for function and duplicate unused. */
  name?: string;
  line?: number;
  reason: string;
  /** For functions: the edit that deletes it. */
  removal?: TextEdit;
}

/** A file that is not code but may be read by the code (data, settings) or may name code files. */
export interface OtherFile {
  fileName: string;
  /** Text content for text files (settings, package.json, docs); undefined for binary data. */
  text?: string;
  /** Reads the text when it is needed, one file at a time: a project can have thousands of settings files. */
  readText?: () => Promise<string>;
}

export interface CleanupInput {
  root: string;
  sourceFiles: readonly SourceFile[];
  otherFiles: readonly OtherFile[];
  /** Says which files the project protects: they are shown, never removed or changed. */
  isProtected?(fileName: string): boolean;
}

// Files a program, a tool or a framework starts from: nothing imports them, yet they are used.
const ENTRY_POINT_NAMES = /^(main|index|app|server|cli|manage|setup|wsgi|asgi|conftest|__init__|__main__|gunicorn\.conf|webpack\.config|vite\.config|jest\.config|vitest\.config|babel\.config|eslint\.config|next\.config|tailwind\.config|postcss\.config)\.[a-z]+$/i;
// Folders whose files are run directly or loaded by a framework by convention (Rails, scripts…).
const CONVENTION_FOLDERS = /(^|\/)(bin|scripts?|tools|app|config|db|lib\/tasks|migrations|alembic|pages|routes|api|public|static|templates|views)\//;
const DATA_EXTENSIONS = new Set([".csv", ".tsv", ".json", ".xlsx", ".xls", ".parquet", ".feather", ".db", ".sqlite", ".sqlite3", ".pkl", ".pickle", ".h5", ".hdf5", ".npy", ".npz", ".joblib"]);
const NOT_DATA_FILES = /^(package(-lock)?|tsconfig.*|jsconfig|composer|\.humanreadable|\.eslintrc|\.prettierrc|manifest|vercel|netlify|renovate|turbo|nx|lerna|angular|app)\.json$/i;
// Function names called by a framework or a test runner, never by the project's own code.
const FRAMEWORK_NAMES = /^(main|test_\w*|setup|setUp\w*|tearDown\w*|handler|activate|deactivate|on[A-Z_]\w*|default)$/;

function relative(root: string, fileName: string): string {
  return path.relative(root, fileName).split(path.sep).join("/");
}

/** What reading every text of the project once teaches: how often some names appear, and which data files are named. */
interface Mentions {
  nameCounts: Map<string, number>;
  dataNames: Set<string>;
}

async function* allTexts(project: CleanupInput): AsyncGenerator<string> {
  for (const file of project.sourceFiles) {
    yield file.source;
  }
  for (const file of project.otherFiles) {
    yield file.text ?? (await file.readText?.()) ?? "";
  }
}

/** Reads the texts one after the other and keeps only what concerns the given names. */
async function findMentions(project: CleanupInput, names: Iterable<string>, dataNames: readonly string[]): Promise<Mentions> {
  const nameCounts = new Map([...names].map((name) => [name, 0]));
  // Each data name waits under its longest word: a text without this word cannot name it.
  const waiting = new Map<string, string[]>();
  for (const name of new Set(dataNames)) {
    const [longest = name] = wordsIn(name).sort((first, second) => second.length - first.length);
    addToList(waiting, longest, name);
  }
  const mentioned = new Set<string>();
  for await (const text of allTexts(project)) {
    for (const [word] of text.matchAll(/[A-Za-z_$][\w$]*/g)) {
      const count = nameCounts.get(word);
      if (count !== undefined) {
        nameCounts.set(word, count + 1);
      }
    }
    const words = new Set(wordsIn(text));
    for (const [longest, candidates] of waiting) {
      if (words.has(longest)) {
        const isNamed = (name: string): boolean => wordsIn(name).every((word) => words.has(word)) && mentions(text, name);
        candidates.filter(isNamed).forEach((name) => mentioned.add(name));
        waiting.set(longest, candidates.filter((name) => !mentioned.has(name)));
      }
    }
  }
  return { nameCounts, dataNames: mentioned };
}

function isEntryPoint(root: string, file: SourceFile): boolean {
  const relativePath = relative(root, file.fileName);
  const runsAsScript = /^#!/.test(file.source) || /if\s+__name__\s*==\s*["']__main__["']/.test(file.source);
  return ENTRY_POINT_NAMES.test(path.basename(file.fileName)) || isTestFile(relativePath) || runsAsScript;
}

// A file name at the end of a text: `"panel.js"`, `path.join(folder, "jobs/send.py")`.
const NAMED_FILE = /([\w$-]+(?:\.[\w$-]+)+)(?=["'`])/g;

/** Files loaded by their name, like a script that runs another one. What tests mention are often made-up names. */
function filesNamedInCode(project: CleanupInput): string[] {
  const filesByName = new Map<string, string[]>();
  project.sourceFiles.forEach((file) => addToList(filesByName, path.basename(file.fileName), file.fileName));
  return project.sourceFiles
    .filter((file) => !isTestFile(relative(project.root, file.fileName)))
    .flatMap((file) => [...file.source.matchAll(NAMED_FILE)].flatMap(([name]) => filesByName.get(name) ?? []).filter((named) => named !== file.fileName));
}

/** The project files that at least one other file imports, or loads by its name. */
function importedFiles(project: CleanupInput): { used: Set<string>; anyDynamic: boolean } {
  const projectFiles = new Set(project.sourceFiles.map((file) => file.fileName));
  const used = new Set<string>(filesNamedInCode(project));
  let anyDynamic = false;
  for (const file of project.sourceFiles) {
    const imports = readImports(file.source, file.language);
    anyDynamic ||= imports.dynamic;
    resolveImports(project.root, file.fileName, imports, file.language, projectFiles)
      .filter((target) => target !== file.fileName)
      .forEach((target) => used.add(target));
  }
  return { used, anyDynamic };
}

/** Only Python and JavaScript name the files they use: elsewhere, a file nobody imports is often used all the same. */
function namesItsFiles(language: LanguageSpec): boolean {
  return ["python", "javascript", "typescript", "tsx"].includes(language.id);
}

/** `cart` for shop/cart.test.ts: the name other files would use for it. */
function stemOf(fileName: string): string {
  return path.basename(fileName).replace(/\..*$/, "");
}

/** Code files nothing imports. Ruby and templates are only flagged for checking: Rails loads them by name. */
function unusedFiles(project: CleanupInput, words: Map<string, number>): CleanupItem[] {
  const { used, anyDynamic } = importedFiles(project);
  const unused: CleanupItem[] = [];
  for (const file of project.sourceFiles) {
    if (used.has(file.fileName) || isEntryPoint(project.root, file)) {
      continue;
    }
    const relativePath = relative(project.root, file.fileName);
    const stem = stemOf(file.fileName);
    const named = (words.get(stem) ?? 0) > 0;
    const loadedByConvention = CONVENTION_FOLDERS.test(relativePath) || !namesItsFiles(file.language);
    const confidence: Confidence = loadedByConvention ? "check" : anyDynamic || named ? "probable" : "safe";
    const why = loadedByConvention
      ? "no file imports it, but files in this folder or language are often loaded by a framework or run directly"
      : named
        ? `no file imports it, but the name "${stem}" appears elsewhere (a setting, a script or a string)`
        : anyDynamic
          ? "no file imports it, but the project also loads code from names computed at run time"
          : "no file of the project imports it";
    unused.push({ confidence, kind: "file", fileName: file.fileName, reason: why });
  }
  return unused;
}

/** The statement to delete for a top-level function: the whole `export function…` or `const f = () => …`. */
function removableStatement(node: CodeNode): CodeNode {
  let statement = node;
  while (statement.parent && statement.parent.parent && statement.parent.type !== "program" && statement.parent.type !== "module") {
    statement = statement.parent;
  }
  return statement;
}

interface TopLevelFunction {
  name: string;
  statement: CodeNode;
  exported: boolean;
  decorated: boolean;
}

/** Top-level functions and classes of a Python or JavaScript file. Ruby methods are left out: Ruby calls them by name in many hidden ways. */
function topLevelFunctions(root: CodeNode, language: LanguageSpec): TopLevelFunction[] {
  const found: TopLevelFunction[] = [];
  for (const statement of root.namedChildren) {
    const exported = statement.type === "export_statement";
    const decorated = statement.type === "decorated_definition";
    const declaration = exported || decorated ? statement.childForFieldName("declaration") ?? statement.childForFieldName("definition") : statement;
    if (!declaration) {
      continue;
    }
    const declarators = declaration.type === "lexical_declaration" ? declaration.namedChildren : [declaration];
    for (const declarator of declarators) {
      const assignedValue = declarator.childForFieldName("value");
      const isFunction =
        ["function_definition", "class_definition", "function_declaration", "class_declaration", "generator_function_declaration"].includes(declarator.type) ||
        (declarator.type === "variable_declarator" && assignedValue !== null && language.functionTypes.includes(assignedValue.type));
      const name = declarator.childForFieldName("name");
      if (isFunction && name && (declarators.length === 1 || declarator.type !== "variable_declarator")) {
        found.push({ name: name.text, statement: removableStatement(declarator), exported, decorated });
      }
    }
  }
  return found;
}

/** Deletes the statement, the comment lines right above it and one blank line after it. */
function deletion(statement: CodeNode, lines: string[], language: LanguageSpec): TextEdit {
  let firstRow = statement.startPosition.row;
  while (firstRow > 0 && (lines[firstRow - 1] ?? "").trim().startsWith(language.lineCommentPrefix)) {
    firstRow -= 1;
  }
  let lastRow = statement.endPosition.row;
  if ((lines[lastRow + 1] ?? "").trim() === "") {
    lastRow += 1;
  }
  return { start: { row: firstRow, column: 0 }, end: { row: lastRow + 1, column: 0 }, newText: "" };
}

interface FunctionToCheck {
  name: string;
  item: CleanupItem;
}

function functionItem(found: TopLevelFunction, file: SourceFile, lines: string[]): CleanupItem {
  const isPrivate = found.name.startsWith("_");
  const confidence: Confidence = found.decorated ? "check" : found.exported || (file.language.id === "python" && !isPrivate) ? "probable" : "safe";
  const why = found.decorated
    ? "its name is used nowhere else, but a decorator may register it with a framework"
    : confidence === "probable"
      ? "its name is used nowhere else in the project, but it is public: code outside the project may call it"
      : "its name is used nowhere else in the project";
  return {
    confidence,
    kind: "function",
    fileName: file.fileName,
    name: found.name,
    line: found.statement.startPosition.row + 1,
    reason: `${lineCount(found.statement)}-line definition: ${why}`,
    removal: deletion(found.statement, lines, file.language),
  };
}

/** The functions and classes that are unused if their name appears nowhere else. */
async function functionsToCheck(project: CleanupInput): Promise<FunctionToCheck[]> {
  const toCheck: FunctionToCheck[] = [];
  for (const file of project.sourceFiles) {
    const supported = namesItsFiles(file.language) && !isTestFile(file.fileName);
    if (!supported) {
      continue;
    }
    const lines = file.source.split("\n");
    await withSyntaxTree(analyzableSource(file.source, file.language), file.language, (root) => {
      for (const found of topLevelFunctions(root, file.language).filter(({ name }) => !FRAMEWORK_NAMES.test(name))) {
        toCheck.push({ name: found.name, item: functionItem(found, file, lines) });
      }
    });
  }
  return toCheck;
}

/** True when `name` appears in the text as a whole word (`old` in "old.csv", not in "_old_total"). */
function mentions(text: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\w])${escaped}([^\\w]|$)`).test(text);
}

function wordsIn(name: string): string[] {
  return name.match(/\w+/g) ?? [];
}

function dataNameOf(fileName: string): string {
  return path.basename(fileName, path.extname(fileName));
}

function isDataFile(file: OtherFile): boolean {
  return DATA_EXTENSIONS.has(path.extname(file.fileName).toLowerCase()) && !NOT_DATA_FILES.test(path.basename(file.fileName));
}

/** Data files whose name appears in no code or settings file. They are never deleted, only shown. */
function unreferencedData(dataFiles: readonly OtherFile[], mentioned: ReadonlySet<string>): CleanupItem[] {
  return dataFiles
    .filter((file) => !mentioned.has(dataNameOf(file.fileName)))
    .map((file) => ({
      confidence: "check" as const,
      kind: "data" as const,
      fileName: file.fileName,
      reason: "no code or settings file mentions this data file: check whether it is still needed (it is never deleted automatically)",
    }));
}

/**
 * Builds the cleanup plan of a project: unused files, unused functions, copies and data files
 * nothing mentions, each with how sure HumanReadable is.
 */
export async function planCleanup(project: CleanupInput): Promise<CleanupItem[]> {
  const functions = await functionsToCheck(project);
  const dataFiles = project.otherFiles.filter(isDataFile);
  const names = [...project.sourceFiles.map((file) => stemOf(file.fileName)), ...functions.map(({ name }) => name)];
  const mentioned = await findMentions(project, names, dataFiles.map((file) => dataNameOf(file.fileName)));
  const copies = await findDuplicateFunctions(project.sourceFiles.filter((file) => !isTestFile(file.fileName)));
  const duplicateItems: CleanupItem[] = [...copies].flatMap(([fileName, issues]) =>
    issues.map((issue) => ({ confidence: "check" as const, kind: "duplicate" as const, fileName, line: issue.start.row + 1, reason: issue.message })),
  );
  const fileItems = unusedFiles(project, mentioned.nameCounts);
  // A file listed as a whole already covers its functions: listing them too would only add noise.
  const listedFiles = new Set(fileItems.map((item) => item.fileName));
  const functionItems = functions
    .filter(({ name, item }) => (mentioned.nameCounts.get(name) ?? 0) <= 1 && !listedFiles.has(item.fileName))
    .map(({ item }) => item);
  const plan = [...fileItems, ...functionItems, ...duplicateItems, ...unreferencedData(dataFiles, mentioned.dataNames)];
  return plan.map((item) => (project.isProtected?.(item.fileName) ? { ...item, confidence: "check", reason: `protected by the settings of the project; ${item.reason}` } : item));
}

export interface CleanupResult {
  deletedFiles: string[];
  /** New content of the files from which functions were removed. */
  updatedFiles: Map<string, string>;
}

/** What tells an item of a plan from the others, even after the plan was computed again. */
export function cleanupKey(root: string, { kind, fileName, name = "" }: CleanupItem): string {
  return [kind, path.relative(root, fileName).split(path.sep).join("/"), name].join(" ");
}

/** True for what can be removed once a person has looked at it. Copies, data and doubtful items never are. */
export function canBeRemoved(item: CleanupItem): boolean {
  return item.confidence !== "check" && (item.kind === "file" || (item.kind === "function" && item.removal !== undefined));
}

/** The items that a person checked one by one, now safe to remove. */
export function chosenItems(root: string, plan: readonly CleanupItem[], keys: readonly string[]): CleanupItem[] {
  const chosen = new Set(keys);
  return plan.filter((item) => canBeRemoved(item) && chosen.has(cleanupKey(root, item))).map((item) => ({ ...item, confidence: "safe" }));
}

/** Computes the changes for the "safe" unused of a plan. Nothing is written: the caller decides. */
export function cleanupChanges(plan: readonly CleanupItem[], sourceFiles: readonly SourceFile[]): CleanupResult {
  const safe = plan.filter((item) => item.confidence === "safe");
  const deletedFiles = safe.filter((item) => item.kind === "file").map((item) => item.fileName);
  const updatedFiles = new Map<string, string>();
  for (const file of sourceFiles) {
    const removals = safe.filter((item) => item.kind === "function" && item.fileName === file.fileName && item.removal).map((item) => item.removal as TextEdit);
    if (removals.length > 0 && !deletedFiles.includes(file.fileName)) {
      // Removing the last functions of a file can leave blank lines at its end: keep a single line break.
      updatedFiles.set(file.fileName, applyEdits(file.source, removals).replace(/\n{2,}$/, "\n"));
    }
  }
  return { deletedFiles, updatedFiles };
}
