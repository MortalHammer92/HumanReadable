import { execFile, execFileSync } from "node:child_process";
import * as path from "node:path";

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

/** Records every change of the folder in one commit and returns its short id. */
export function commitAll(root: string, message: string): string {
  git(root, ["add", "-A"]);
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
