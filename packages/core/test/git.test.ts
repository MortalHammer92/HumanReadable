import { execFileSync } from "node:child_process";
import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { applySafeFixesInCommit, changedFiles, gitIgnoredFiles, languageFromFileName, type SourceFile } from "../src";

const NESTED = [
  "def editors(users):",
  "    found = []",
  "    for user in users:",
  "        if user.active:",
  "            if user.admin:",
  "                if user.verified:",
  "                    found.append(user)",
  "    return found",
  "",
].join("\n");

function run(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

async function repository(files: Record<string, string>): Promise<string> {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "hr-git-")));
  run(root, "init", "-q");
  run(root, "config", "user.email", "test@example.com");
  run(root, "config", "user.name", "Test");
  for (const [relativePath, source] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, relativePath)), { recursive: true });
    await fs.writeFile(path.join(root, relativePath), source);
  }
  run(root, "add", "-A");
  run(root, "commit", "-qm", "start");
  return root;
}

async function readSource(root: string, relativePath: string): Promise<SourceFile> {
  const fileName = path.join(root, relativePath);
  return { fileName, source: await fs.readFile(fileName, "utf8"), language: languageFromFileName(fileName)! };
}

describe("changedFiles", () => {
  it("lists the files modified or added since the last commit", async () => {
    const root = await repository({ "shop/cart.py": "x = 1\n", "shop/stock.py": "y = 1\n", "old.py": "z = 1\n" });
    await fs.writeFile(path.join(root, "shop/cart.py"), "x = 2\n");
    await fs.writeFile(path.join(root, "shop/new file.py"), "w = 1\n");
    await fs.unlink(path.join(root, "old.py"));
    expect((await changedFiles(root)).sort()).toEqual([path.join(root, "shop/cart.py"), path.join(root, "shop/new file.py")]);
  });

  it("gives an empty list outside a git repository", async () => {
    expect(await changedFiles(await fs.mkdtemp(path.join(os.tmpdir(), "hr-nogit-")))).toEqual([]);
  });
});

describe("changedFiles, first line", () => {
  it("keeps the full name of the first file, accents and renames included", async () => {
    const root = await repository({ "a.py": "x = 1\n", "été.py": "y = 1\n", "old.py": "z = 1\nzz = 2\n" });
    await fs.writeFile(path.join(root, "a.py"), "x = 2\n");
    await fs.writeFile(path.join(root, "été.py"), "y = 2\n");
    run(root, "mv", "old.py", "renamed.py");
    expect((await changedFiles(root)).map((fileName) => path.basename(fileName)).sort()).toEqual(["a.py", "renamed.py", "été.py"]);
  });
});

describe("gitIgnoredFiles", () => {
  it("finds the files .gitignore leaves out", async () => {
    const root = await repository({ ".gitignore": "env312/\n", "a.py": "x = 1\n", });
    const [own, installed] = [path.join(root, "a.py"), path.join(root, "env312", "lib.py")];
    expect([...(await gitIgnoredFiles(root, [own, installed]))]).toEqual([installed]);
    expect((await gitIgnoredFiles(root, [own])).size).toBe(0);
  });
});

describe("applySafeFixesInCommit", () => {
  it("fixes every file in one commit, and refuses when there are uncommitted changes", async () => {
    const root = await repository({ "access.py": NESTED, "clean.py": "def total(prices):\n    return sum(prices)\n" });
    await fs.writeFile(path.join(root, "notes.txt"), "work in progress");
    const files = [await readSource(root, "access.py"), await readSource(root, "clean.py")];
    expect((await applySafeFixesInCommit(root, files)).refused).toContain("uncommitted changes");

    await fs.unlink(path.join(root, "notes.txt"));
    const applied = await applySafeFixesInCommit(root, files);
    expect(applied.refused).toBeUndefined();
    expect(applied.fixedFiles.map((fixed) => path.basename(fixed.fileName))).toEqual(["access.py"]);
    expect(run(root, "log", "-1", "--format=%s")).toBe("Apply HumanReadable's safe fixes");
    expect(await fs.readFile(path.join(root, "access.py"), "utf8")).toContain("if user.active and user.admin");
  });
});
