import { execFile, execFileSync } from "node:child_process";
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { pathKey } from "./files";

// Length of the status letters at the start of each `git status --porcelain` line ("XY ").
const STATUS_PREFIX_LENGTH = 3;
// Node's default (1 MB) is too small for the file list of a large project.
const MAX_GIT_OUTPUT_BYTES = 256_000_000;

export function git(root: string, args: string[]): string {
  // Git's own error messages are not shown: callers turn failures into plain explanations.
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: MAX_GIT_OUTPUT_BYTES, stdio: ["ignore", "pipe", "pipe"] }).trim();
}

/**
 * Why HumanReadable cannot change files safely right now, or undefined when its changes can be
 * undone with git: the folder must be a repository with nothing left uncommitted.
 */
export function gitNotReady(root: string): string | undefined {
  try {
    if (git(root, ["rev-parse", "--is-inside-work-tree"]) !== "true") {
      return "this folder is not a git repository, so the changes could not be undone";
    }
    if (git(root, ["status", "--porcelain"]) !== "") {
      return "there are uncommitted changes: commit or stash them first, so HumanReadable's changes can be undone on their own";
    }
    return undefined;
  } catch {
    return "git is not available or this folder is not a git repository";
  }
}

// Longer command lines are refused by Windows.
const MAX_FILES_PER_ADD = 100;

/** Records the changes of these files in one commit, and nothing else: running the tests can create files too. */
export function commitFiles(root: string, fileNames: readonly string[], message: string): string {
  for (let start = 0; start < fileNames.length; start += MAX_FILES_PER_ADD) {
    git(root, ["add", "-A", "--", ...fileNames.slice(start, start + MAX_FILES_PER_ADD)]);
  }
  git(root, ["commit", "-q", "-m", message]);
  return git(root, ["log", "-1", "--format=%h"]);
}

/** Runs git without blocking, with NUL-separated names so that spaces and accents stay as they are. */
function gitFields(root: string, args: string[], standardInput = ""): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const child = execFile("git", ["-C", root, ...args], { encoding: "utf8", maxBuffer: MAX_GIT_OUTPUT_BYTES }, (error, printed) => {
      // `git check-ignore` ends with 1 when no file is ignored: that is an answer, not a failure.
      if (error && error.code !== 1) {
        reject(error);
      } else {
        resolve(printed.split("\0").filter((field) => field !== ""));
      }
    });
    // Git may stop before reading everything (no repository): the callback above reports it.
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(standardInput);
  });
}

/**
 * The files changed since the last commit (modified, added or new), as absolute paths. These are
 * usually the files an AI agent just wrote. Outside a git repository, the list is empty.
 */
export async function changedFiles(root: string): Promise<string[]> {
  try {
    const [top = root] = (await gitFields(root, ["rev-parse", "--show-toplevel"])).map((field) => field.trim());
    const fields = await gitFields(root, ["status", "--porcelain", "--untracked-files=all", "-z"]);
    const changed: string[] = [];
    for (let position = 0; position < fields.length; position += 1) {
      const field = fields[position] ?? "";
      const status = field.slice(0, STATUS_PREFIX_LENGTH);
      if (/[RC]/.test(status)) {
        // A renamed or copied file is followed by its old name.
        position += 1;
      }
      if (!status.includes("D")) {
        changed.push(path.resolve(top, field.slice(STATUS_PREFIX_LENGTH)));
      }
    }
    return changed;
  } catch {
    return [];
  }
}

/** The files among `fileNames` that .gitignore leaves out (installed packages, generated output…). */
export async function gitIgnoredFiles(root: string, fileNames: readonly string[]): Promise<Set<string>> {
  try {
    return new Set(await gitFields(root, ["check-ignore", "--stdin", "-z"], fileNames.join("\0")));
  } catch {
    return new Set();
  }
}

/** The text of a file in the last commit, or undefined when it is new or outside a repository. */
export function committedText(fileName: string): string | undefined {
  try {
    return execFileSync("git", ["-C", path.dirname(fileName), "show", `HEAD:./${path.basename(fileName)}`], {
      encoding: "utf8",
      maxBuffer: MAX_GIT_OUTPUT_BYTES,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return undefined;
  }
}

// Old habits say little about today's work, and a very long history would take too long to read.
const RECENT_HISTORY = ["--since=6.months", "--max-count=2000", "--no-merges"];
// A commit that touches everything (moved folder, new format) does not show what people work on.
const MAX_FILES_PER_COMMIT = 100;
// What git writes for `%x01` before the files of each commit.
const COMMIT_MARK = "\u0001";

/** How many recent commits changed each file, by path key (see pathKey). Empty outside a repository. */
export async function recentChanges(root: string): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  try {
    const [top = root] = (await gitFields(root, ["rev-parse", "--show-toplevel"])).map((field) => field.trim());
    const fields = await gitFields(root, ["log", ...RECENT_HISTORY, "--name-only", "-z", "--format=%x01"]);
    for (const commit of fields.join("\0").split(COMMIT_MARK)) {
      const names = commit.split(/[\0\n]/).filter((name) => name !== "");
      for (const name of names.length > MAX_FILES_PER_COMMIT ? [] : names) {
        const key = pathKey(path.resolve(top, name));
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  } catch {
    // No git or no commit yet: every file counts the same.
  }
  return counts;
}

/** Hides a file from git on this computer only (.git/info/exclude), or shows it again. */
export async function setLocallyIgnored(root: string, name: string, isIgnored: boolean): Promise<void> {
  try {
    const excludeFile = path.resolve(root, git(root, ["rev-parse", "--git-path", "info/exclude"]));
    const line = `/${git(root, ["rev-parse", "--show-prefix"])}${name}`;
    const text = await fs.readFile(excludeFile, "utf8").catch(() => "");
    const others = text.split(/\r?\n/).filter((written) => written !== line && written !== "");
    await fs.mkdir(path.dirname(excludeFile), { recursive: true });
    await fs.writeFile(excludeFile, `${[...others, ...(isIgnored ? [line] : [])].join("\n")}\n`);
  } catch {
    // Not a git repository: there is nothing to hide the file from.
  }
}

/** The text of a file, given by its path in the repository, at a revision. Undefined when it was not there. */
export function textAtRevision(root: string, revision: string, name: string): string | undefined {
  try {
    return execFileSync("git", ["-C", root, "show", `${revision}:${name}`], {
      encoding: "utf8",
      maxBuffer: MAX_GIT_OUTPUT_BYTES,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return undefined;
  }
}

export interface ChangesSince {
  /** The commit to compare with: where the two histories separated. */
  base: string;
  /** For each changed or new file (see pathKey), its name in the repository then, or undefined when it is new. */
  oldNames: Map<string, string | undefined>;
  /** The files that are gone, by their name in the repository then. */
  deletedNames: string[];
}

/** The files that differ from a revision, uncommitted changes and new files included. Fails when the revision is unknown. */
export async function changedSince(root: string, revision: string): Promise<ChangesSince> {
  if (revision.startsWith("-")) {
    throw new Error(`"${revision}" is not a branch, a tag or a commit`);
  }
  const [top = root] = (await gitFields(root, ["rev-parse", "--show-toplevel"])).map((field) => field.trim());
  let base: string;
  try {
    base = git(top, ["merge-base", revision, "HEAD"]);
  } catch {
    throw new Error(`git does not know "${revision}" here, or its history was not downloaded (in GitHub Actions, use fetch-depth: 0)`);
  }
  const oldNames = new Map<string, string | undefined>();
  const deletedNames: string[] = [];
  const fields = await gitFields(top, ["diff", "--name-status", "-M", "-z", base]);
  for (let position = 0; position < fields.length; position += 2) {
    const status = fields[position] ?? "";
    const oldName = fields[position + 1] ?? "";
    // A renamed or copied file comes with its old name, then its new one.
    const hasTwoNames = /^[RC]/.test(status);
    const name = hasTwoNames ? fields[position + 2] ?? "" : oldName;
    position += hasTwoNames ? 1 : 0;
    if (status === "D") {
      deletedNames.push(oldName);
    } else {
      oldNames.set(pathKey(path.resolve(top, name)), status === "A" ? undefined : oldName);
    }
  }
  for (const name of await gitFields(top, ["ls-files", "--others", "--exclude-standard", "-z"])) {
    oldNames.set(pathKey(path.resolve(top, name)), undefined);
  }
  return { base, oldNames, deletedNames };
}

/** How many lines each file won and lost since a commit, by path key (see pathKey). New files that git does not follow are not counted. */
export async function lineChanges(root: string, base: string): Promise<Map<string, { addedLines: number; removedLines: number }>> {
  const [top = root] = (await gitFields(root, ["rev-parse", "--show-toplevel"])).map((field) => field.trim());
  const changes = new Map<string, { addedLines: number; removedLines: number }>();
  for (const line of await gitFields(top, ["diff", "--numstat", "--no-renames", "-z", base])) {
    const [added = "", removed = "", name = ""] = line.split("\t");
    changes.set(pathKey(path.resolve(top, name)), { addedLines: Number(added) || 0, removedLines: Number(removed) || 0 });
  }
  return changes;
}
