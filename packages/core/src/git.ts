import { execFileSync } from "node:child_process";
import * as path from "node:path";

// Length of the status letters at the start of each `git status --porcelain` line ("XY ").
const STATUS_PREFIX_LENGTH = 3;

export function git(root: string, args: string[]): string {
  // Git's own error messages are not shown: callers turn failures into plain explanations.
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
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

/**
 * The files changed since the last commit (modified, added or new), as absolute paths. These are
 * usually the files an AI agent just wrote. Outside a git repository, the list is empty.
 */
export function changedFiles(root: string): string[] {
  try {
    const top = git(root, ["rev-parse", "--show-toplevel"]);
    return git(root, ["status", "--porcelain", "--untracked-files=all"])
      .split("\n")
      .filter((line) => line.length > STATUS_PREFIX_LENGTH && !line.startsWith(" D") && !line.startsWith("D "))
      .map((line) => line.slice(STATUS_PREFIX_LENGTH).split(" -> ").pop() ?? "")
      .map((relativePath) => path.resolve(top, relativePath.replace(/^"|"$/g, "")));
  } catch {
    return [];
  }
}
