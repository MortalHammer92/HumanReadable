import * as path from "node:path";
import { findDuplicateFunctions, type SourceFile } from "./duplicates";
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
}

export interface CleanupInput {
  root: string;
  sourceFiles: readonly SourceFile[];
  otherFiles: readonly OtherFile[];
}

// Files a program, a tool or a framework starts from: nothing imports them, yet they are used.
const ENTRY_POINT_NAMES = /^(main|index|app|server|cli|manage|setup|wsgi|asgi|conftest|__init__|__main__|gunicorn\.conf|webpack\.config|vite\.config|jest\.config|vitest\.config|babel\.config|eslint\.config|next\.config|tailwind\.config|postcss\.config)\.[a-z]+$/i;
// Folders whose files are run directly or loaded by a framework by convention (Rails, scripts…).
const CONVENTION_FOLDERS = /(^|\/)(bin|scripts?|tools|app|config|db|lib\/tasks|migrations|alembic|pages|routes|api|public|static|templates|views)\//;
const DATA_EXTENSIONS = new Set([".csv", ".tsv", ".json", ".xlsx", ".xls", ".parquet", ".feather", ".db", ".sqlite", ".sqlite3", ".pkl", ".pickle", ".h5", ".hdf5", ".npy", ".npz", ".joblib"]);
const NOT_DATA_FILES = /^(package(-lock)?|tsconfig.*|jsconfig|composer|\.humanreadable|\.eslintrc|\.prettierrc|manifest|vercel|netlify|renovate|turbo|nx|lerna|angular|app)\.json$/i;
// Function names called by a framework or a test runner, never by the project's own code.
const FRAMEWORK_NAMES = /^(main|test_\w*|setup|setUp\w*|tearDown\w*|handler|on[A-Z_]\w*|default)$/;

function relative(root: string, fileName: string): string {
  return path.relative(root, fileName).split(path.sep).join("/");
}

/** How many times each name appears as a word in all the given texts. */
function countWords(texts: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const text of texts) {
    for (const word of text.match(/[A-Za-z_$][\w$]*/g) ?? []) {
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  return counts;
}

function isEntryPoint(root: string, file: SourceFile): boolean {
  const relativePath = relative(root, file.fileName);
  const runsAsScript = /^#!/.test(file.source) || /if\s+__name__\s*==\s*["']__main__["']/.test(file.source);
  return ENTRY_POINT_NAMES.test(path.basename(file.fileName)) || isTestFile(relativePath) || runsAsScript;
}

/** The project files that at least one other file imports. */
function importedFiles(project: CleanupInput): { used: Set<string>; anyDynamic: boolean } {
  const projectFiles = new Set(project.sourceFiles.map((file) => file.fileName));
  const used = new Set<string>();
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

/** Code files nothing imports. Ruby and templates are only flagged for checking: Rails loads them by name. */
function unusedFiles(project: CleanupInput, words: Map<string, number>): CleanupItem[] {
  const { used, anyDynamic } = importedFiles(project);
  const unused: CleanupItem[] = [];
  for (const file of project.sourceFiles) {
    if (used.has(file.fileName) || isEntryPoint(project.root, file)) {
      continue;
    }
    const relativePath = relative(project.root, file.fileName);
    const stem = path.basename(file.fileName).replace(/\..*$/, "");
    const named = (words.get(stem) ?? 0) > 0;
    const loadedByConvention = CONVENTION_FOLDERS.test(relativePath) || file.language.id === "ruby" || file.language.id === "erb";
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

/** Functions and classes whose name appears nowhere else in the project. */
async function unusedFunctions(project: CleanupInput, words: Map<string, number>): Promise<CleanupItem[]> {
  const unused: CleanupItem[] = [];
  for (const file of project.sourceFiles) {
    const supported = (file.language.id === "python" || file.language.namingStyle === "camelCase") && !isTestFile(file.fileName);
    if (!supported) {
      continue;
    }
    const lines = file.source.split("\n");
    await withSyntaxTree(analyzableSource(file.source, file.language), file.language, (root) => {
      for (const found of topLevelFunctions(root, file.language)) {
        if ((words.get(found.name) ?? 0) > 1 || FRAMEWORK_NAMES.test(found.name)) {
          continue;
        }
        const isPrivate = found.name.startsWith("_");
        const confidence: Confidence = found.decorated ? "check" : found.exported || (file.language.id === "python" && !isPrivate) ? "probable" : "safe";
        const why = found.decorated
          ? "its name is used nowhere else, but a decorator may register it with a framework"
          : confidence === "probable"
            ? "its name is used nowhere else in the project, but it is public: code outside the project may call it"
            : "its name is used nowhere else in the project";
        unused.push({
          confidence,
          kind: "function",
          fileName: file.fileName,
          name: found.name,
          line: found.statement.startPosition.row + 1,
          reason: `${lineCount(found.statement)}-line definition: ${why}`,
          removal: deletion(found.statement, lines, file.language),
        });
      }
    });
  }
  return unused;
}

/** True when `name` appears in the text as a whole word (`old` in "old.csv", not in "_old_total"). */
function mentions(text: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\w])${escaped}([^\\w]|$)`).test(text);
}

function wordsIn(name: string): string[] {
  return name.match(/\w+/g) ?? [];
}

/**
 * The names that at least one text mentions. An index of the words of each text avoids searching
 * every text for every name, which would take hours with thousands of data files.
 */
function mentionedNames(names: readonly string[], texts: readonly string[]): Set<string> {
  const textsByWord = new Map<string, Set<number>>(names.flatMap(wordsIn).map((word) => [word, new Set<number>()]));
  texts.forEach((text, position) => {
    for (const word of wordsIn(text)) {
      textsByWord.get(word)?.add(position);
    }
  });
  const isMentioned = (name: string): boolean => {
    const places = wordsIn(name).map((word) => textsByWord.get(word) ?? new Set<number>());
    const [rarest, ...others] = places.sort((first, second) => first.size - second.size);
    return [...(rarest ?? [])].some((position) => others.every((other) => other.has(position)) && mentions(texts[position] ?? "", name));
  };
  return new Set(names.filter(isMentioned));
}

/** Data files whose name appears in no code or settings file. They are never deleted, only shown. */
function unreferencedData(project: CleanupInput, texts: readonly string[]): CleanupItem[] {
  const stemOf = (fileName: string): string => path.basename(fileName, path.extname(fileName));
  const dataFiles = project.otherFiles
    .filter((file) => DATA_EXTENSIONS.has(path.extname(file.fileName).toLowerCase()) && !NOT_DATA_FILES.test(path.basename(file.fileName)));
  const mentioned = mentionedNames([...new Set(dataFiles.map((file) => stemOf(file.fileName)))], texts);
  return dataFiles
    .filter((file) => !mentioned.has(stemOf(file.fileName)))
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
  const texts = [...project.sourceFiles.map((file) => file.source), ...project.otherFiles.flatMap((file) => (file.text ? [file.text] : []))];
  const words = countWords(texts);
  const copies = await findDuplicateFunctions(project.sourceFiles.filter((file) => !isTestFile(file.fileName)));
  const duplicateItems: CleanupItem[] = [...copies].flatMap(([fileName, issues]) =>
    issues.map((issue) => ({ confidence: "check" as const, kind: "duplicate" as const, fileName, line: issue.start.row + 1, reason: issue.message })),
  );
  const fileItems = unusedFiles(project, words);
  // A file listed as a whole already covers its functions: listing them too would only add noise.
  const listedFiles = new Set(fileItems.map((item) => item.fileName));
  const functionItems = (await unusedFunctions(project, words)).filter((item) => !listedFiles.has(item.fileName));
  return [...fileItems, ...functionItems, ...duplicateItems, ...unreferencedData(project, texts)];
}

export interface CleanupResult {
  deletedFiles: string[];
  /** New content of the files from which functions were removed. */
  updatedFiles: Map<string, string>;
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
