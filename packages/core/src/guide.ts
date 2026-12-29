// The guide of a project: where to start reading, what each folder is for, and which files hold it together.
import { promises as fs } from "node:fs";
import * as path from "node:path";
import type { SourceFile } from "./duplicates";
import { hasReadableLinks, linkFiles, readReferences, type FileLinks, type FileReferences } from "./fileLinks";
import { summarizeFile, type FileSummary } from "./fileSummary";
import { skipReason } from "./handwritten";
import { isTestFile } from "./languages";

const MAX_ENTRY_POINTS = 8;
const MAX_CENTRAL_FILES = 10;
const MAX_FOLDERS = 24;
// A file used once is a part of the file that uses it.
const MIN_USERS_OF_CENTRAL_FILE = 2;
// When one folder holds most of the project, its subfolders say more than the folder itself.
const DOMINANT_SHARE = 0.7;
const READING_ENTRY_POINTS = 2;
const READING_CENTRAL_FILES = 5;

const STARTING_NAME = /^(main|index|app|application|server|cli|manage|run|start|__main__|wsgi|asgi|extension|program)\.[a-z]+$/i;
const STARTING_CODE = /^if __name__ == ["']__main__["']|^#!|^\s*(public\s+)?static\s+(async\s+)?(void|int|Task)\s+[Mm]ain\s*\(|^func main\(\)|^fn main\(\)|^(int|void)\s+(main|OnStart|OnTick)\s*\(|^if __FILE__ == \$0|^fun main\(/m;
const LISTED_LANGUAGES = 3;
const LISTED_USES = 5;
const ASIDE = /(^|\/)(benchmarks?|examples?|samples?|demos?|docs?|scripts?|tools?|experiments?|archives?)\//i;
const MIN_PROSE_WORDS = 4;
const README = /^readme(\.(md|rst|txt|adoc))?$/i;

export interface GuideFile {
  /** Path from the root of the project. */
  path: string;
  lineTotal: number;
  summary?: string;
  names: string[];
  /** How many files of the project use it, tests left out. */
  userCount: number;
  /** How many files of the project it needs, directly or through others. */
  reachCount: number;
}

export interface GuideFolder {
  path: string;
  fileCount: number;
  lineTotal: number;
  languages: string[];
  summary?: string;
  /** Other folders of this list whose files it uses, the most used first. */
  uses: string[];
  /** True when it only holds tests. */
  isTests: boolean;
}

export interface ReadingStep {
  path: string;
  why: string;
}

export interface ProjectGuide {
  name: string;
  fileCount: number;
  lineTotal: number;
  readingOrder: ReadingStep[];
  entryPoints: GuideFile[];
  centralFiles: GuideFile[];
  folders: GuideFolder[];
  /** Languages of the project whose links between files cannot be read: the guide knows less about them. */
  unlinkedLanguages: string[];
}

interface KnownFile {
  fileName: string;
  path: string;
  lineTotal: number;
  language: string;
  isTest: boolean;
  startsHere: boolean;
  summary: FileSummary;
}

interface KnownProject {
  files: KnownFile[];
  links: Map<string, FileLinks>;
  unlinkedLanguages: string[];
}

function relativePath(root: string, fileName: string): string {
  return path.relative(root, fileName).split(path.sep).join("/");
}

/** Reads the files one after the other, and keeps only what the guide needs from each. */
async function readProject(root: string, files: Iterable<SourceFile> | AsyncIterable<SourceFile>): Promise<KnownProject> {
  const known: KnownFile[] = [];
  const references: FileReferences[] = [];
  const unlinked = new Set<string>();
  for await (const file of files) {
    if (skipReason(file.fileName, file.source)) {
      continue;
    }
    if (!hasReadableLinks(file.language.id)) {
      unlinked.add(file.language.displayName);
    }
    references.push(readReferences(file));
    known.push({
      fileName: file.fileName,
      path: relativePath(root, file.fileName),
      lineTotal: file.source.split("\n").length,
      language: file.language.displayName,
      isTest: isTestFile(relativePath(root, file.fileName)),
      startsHere: STARTING_NAME.test(path.basename(file.fileName)) || STARTING_CODE.test(file.source),
      summary: await summarizeFile(file),
    });
  }
  return { files: known, links: linkFiles(root, references), unlinkedLanguages: [...unlinked].sort() };
}

/** Every file needed by this one, directly or through others. */
function reachOf(fileName: string, links: ReadonlyMap<string, FileLinks>): number {
  const reached = new Set([fileName]);
  // A Set visits what is added to it during the loop.
  for (const current of reached) {
    links.get(current)?.uses.forEach((used) => reached.add(used));
  }
  return reached.size - 1;
}

function guideFile(file: KnownFile, { links }: KnownProject, tests: ReadonlySet<string>): GuideFile {
  return {
    path: file.path,
    lineTotal: file.lineTotal,
    names: file.summary.names,
    userCount: links.get(file.fileName)?.usedBy.filter((user) => !tests.has(user)).length ?? 0,
    reachCount: reachOf(file.fileName, links),
    ...(file.summary.text === undefined ? {} : { summary: file.summary.text }),
  };
}

/** The first folder of each file, or its subfolder when one folder holds almost everything. */
function folderOf(files: readonly KnownFile[]): (file: KnownFile) => string {
  let depth = 1;
  const nameAt = (file: KnownFile): string => file.path.split("/").slice(0, -1).slice(0, depth).join("/") || ".";
  for (;;) {
    const counts = new Map<string, number>();
    files.forEach((file) => counts.set(nameAt(file), (counts.get(nameAt(file)) ?? 0) + 1));
    const [largest = 0] = [...counts.values()].sort((first, second) => second - first);
    const deeper = files.some((file) => file.path.split("/").length - 1 > depth);
    if (largest < files.length * DOMINANT_SHARE || !deeper) {
      return nameAt;
    }
    depth += 1;
  }
}

function sum(numbers: readonly number[]): number {
  return numbers.reduce((total, added) => total + added, 0);
}

/** Counts and sorts: the most frequent first. */
function mostFrequent(names: readonly string[]): string[] {
  const counts = new Map<string, number>();
  names.forEach((name) => counts.set(name, (counts.get(name) ?? 0) + 1));
  return [...counts].sort((first, second) => second[1] - first[1]).map(([name]) => name);
}

/** What a folder is for: the first statement of its README, or what its own front file says. */
async function folderSummary(root: string, folder: string, inside: readonly KnownFile[]): Promise<string | undefined> {
  const front = inside.find((file) => path.dirname(file.path) === folder && /^(__init__|index|mod|main)\.[a-z]+$/.test(path.basename(file.path)));
  const names = await fs.readdir(path.join(root, folder)).catch(() => [] as string[]);
  const readme = names.find((name) => README.test(name));
  const text = readme ? await fs.readFile(path.join(root, folder, readme), "utf8").catch(() => "") : "";
  // The first line of prose: not a title, a list, an image or a badge.
  const prose = text.split("\n").map((line) => line.trim()).find((line) => /^[\p{L}*_`]/u.test(line) && line.split(" ").length >= MIN_PROSE_WORDS);
  return prose?.replace(/[*_`]/g, "").split(/(?<=[.!?])\s/)[0] ?? front?.summary.text;
}

async function guideFolders(root: string, project: KnownProject): Promise<GuideFolder[]> {
  const nameOf = folderOf(project.files);
  const folders = new Map<string, KnownFile[]>();
  project.files.forEach((file) => folders.set(nameOf(file), [...(folders.get(nameOf(file)) ?? []), file]));
  const folderByFile = new Map(project.files.map((file) => [file.fileName, nameOf(file)]));
  const largest = [...folders].sort((first, second) => sum(second[1].map((file) => file.lineTotal)) - sum(first[1].map((file) => file.lineTotal))).slice(0, MAX_FOLDERS);
  const described = await Promise.all(largest.map(async ([folder, inside]) => {
    const isTests = inside.every((file) => file.isTest);
    // What the tests of a folder need says little about the folder.
    const used = inside.filter((file) => isTests || !file.isTest).flatMap((file) => project.links.get(file.fileName)?.uses ?? []).map((fileName) => folderByFile.get(fileName) ?? "");
    const summary = folder === "." ? undefined : await folderSummary(root, folder, inside);
    return {
      path: folder,
      fileCount: inside.length,
      lineTotal: sum(inside.map((file) => file.lineTotal)),
      languages: mostFrequent(inside.map((file) => file.language)),
      uses: mostFrequent(used.filter((name) => name !== folder && name !== "" && name !== ".")).slice(0, LISTED_USES),
      isTests,
      ...(summary === undefined ? {} : { summary }),
    };
  }));
  return [...described.filter((folder) => !folder.isTests), ...described.filter((folder) => folder.isTests)];
}

/** A short path through the project: what it is, where it starts, then what everything else relies on. */
function readingOrder(readme: string | undefined, entryPoints: readonly GuideFile[], centralFiles: readonly GuideFile[]): ReadingStep[] {
  const starts = entryPoints.slice(0, READING_ENTRY_POINTS).map((file) => ({
    path: file.path,
    why: ["a starting point", "a starting point, which uses one other file"][file.reachCount] ?? `a starting point, which uses ${file.reachCount} other files`,
  }));
  const shared = centralFiles
    .filter((file) => !starts.some((start) => start.path === file.path))
    .slice(0, READING_CENTRAL_FILES)
    // The ones that need little come first: they can be understood alone.
    .sort((first, second) => first.reachCount - second.reachCount)
    .map((file) => ({ path: file.path, why: `${file.userCount} files rely on it` }));
  return [...(readme ? [{ path: readme, why: "what the project is for" }] : []), ...starts, ...shared];
}

/** Builds the guide of a project from its source files. Rules only: it repeats what the files say, and counts. */
export async function buildGuide(root: string, files: Iterable<SourceFile> | AsyncIterable<SourceFile>): Promise<ProjectGuide> {
  const project = await readProject(root, files);
  const tests = new Set(project.files.filter((file) => file.isTest).map((file) => file.fileName));
  const described = project.files.filter((file) => !file.isTest).map((file) => ({ known: file, described: guideFile(file, project, tests) }));
  const entryPoints = described
    .filter(({ known, described: file }) => known.startsHere && file.userCount === 0)
    .map(({ described: file }) => file)
    // Examples and tools show how the project is used: the project itself comes first.
    .sort((first, second) => Number(ASIDE.test(first.path)) - Number(ASIDE.test(second.path)) || second.reachCount - first.reachCount || second.lineTotal - first.lineTotal)
    .slice(0, MAX_ENTRY_POINTS);
  const centralFiles = described
    .map(({ described: file }) => file)
    .filter((file) => file.userCount >= MIN_USERS_OF_CENTRAL_FILE)
    .sort((first, second) => second.userCount - first.userCount || first.path.localeCompare(second.path))
    .slice(0, MAX_CENTRAL_FILES);
  const readme = (await fs.readdir(root).catch(() => [] as string[])).find((name) => README.test(name));
  return {
    name: path.basename(root),
    fileCount: project.files.length,
    lineTotal: sum(project.files.map((file) => file.lineTotal)),
    readingOrder: readingOrder(readme, entryPoints, centralFiles),
    entryPoints,
    centralFiles,
    folders: await guideFolders(root, project),
    unlinkedLanguages: project.unlinkedLanguages,
  };
}

function counted(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** What to say about a file: its own words, or else the names it defines. */
function about(file: GuideFile): string {
  return file.summary ?? (file.names.length > 0 ? `Defines ${file.names.join(", ")}.` : "");
}

/** The guide as a Markdown page, for people and for AI agents. */
export function guideMarkdown(guide: ProjectGuide): string {
  const fileLine = (file: GuideFile, detail: string): string => `- \`${file.path}\` (${detail}). ${about(file)}`.trimEnd();
  const folderLine = (folder: GuideFolder): string => {
    const uses = folder.uses.length > 0 ? ` Uses: ${folder.uses.join(", ")}.` : "";
    return `- \`${folder.path === "." ? "(root)" : `${folder.path}/`}\` (${folder.isTests ? "tests, " : ""}${counted(folder.fileCount, "file")}, ${folder.languages.slice(0, LISTED_LANGUAGES).join(", ")}). ${folder.summary ?? ""}${uses}`.trimEnd();
  };
  const section = (title: string, lines: readonly string[]): string[] => (lines.length > 0 ? [`## ${title}`, lines.join("\n")] : []);
  return `${[
    `# How to read ${guide.name}`,
    `${guide.fileCount} files, ${guide.lineTotal} lines. Written by HumanReadable from what the files say and use: nothing here is guessed.`,
    ...section("Read in this order", guide.readingOrder.map((step, position) => `${position + 1}. \`${step.path}\`: ${step.why}`)),
    ...section("Where programs start", guide.entryPoints.map((file) => fileLine(file, `uses ${counted(file.reachCount, "file")}`))),
    ...section("What the rest relies on", guide.centralFiles.map((file) => fileLine(file, `used by ${file.userCount} files`))),
    ...section("Folders", guide.folders.map(folderLine)),
    ...(guide.unlinkedLanguages.length > 0 ? [`Links between files are not read yet in ${guide.unlinkedLanguages.join(", ")}.`] : []),
  ].join("\n\n")}\n`;
}
