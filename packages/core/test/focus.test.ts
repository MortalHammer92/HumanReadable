import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  acceptedFrom,
  acceptInProject,
  addFolderTo,
  analyzeProject,
  commonCauses,
  compareWithRevision,
  findConfig,
  languageFromFileName,
  nextSteps,
  onlyNewIssues,
  readBaseline,
  saveBaseline,
  type SourceFile,
} from "../src";

function newFolder(): string {
  // Git gives the real path of a folder, which Windows can shorten in its temporary folder.
  return realpathSync.native(mkdtempSync(path.join(tmpdir(), "humanreadable-")));
}

function sourceFile(fileName: string, source: string): SourceFile {
  return { fileName, source, language: languageFromFileName(fileName)! };
}

const longFunction = (name: string, lineTotal: number): string => [`def ${name}(cart):`, ...Array.from({ length: lineTotal }, (_, position) => `    cart.step_${position}()`), ""].join("\n");
const vague = (name: string): string => `def ${name}(cart):\n    qz = cart.total()\n    return qz * 45\n`;

describe("common causes", () => {
  it("counts the names and numbers that come back, and how to accept them", async () => {
    const files = [1, 2, 3].map((position) => sourceFile(`/shop/file_${position}.py`, `${vague("first")}${vague("second")}`));
    const report = await analyzeProject(files, { allowedNames: [] }, undefined, "/shop");
    const causes = commonCauses(report.files.map((file) => ({ ...file, isCopy: false })), 5);
    expect(causes.map(({ ruleId, subject, count, fileCount }) => [ruleId, subject, count, fileCount])).toEqual([["HR004", "45", 6, 3]]);
    expect(acceptedFrom({ ruleId: "HR004", subject: "1_000" })).toBe(1000);
    expect(acceptedFrom({ ruleId: "HR003", subject: "df" })).toBe("df");
    expect(acceptedFrom({ ruleId: "HR101", subject: "userName" })).toBeUndefined();
  });

  it("accepts a name or a number in the settings, next to the usual ones", async () => {
    const root = newFolder();
    await acceptInProject(root, "df");
    await acceptInProject(root, 45);
    const { config } = (await findConfig(root))!;
    expect(config.allowedNames).toEqual(["df"]);
    expect(config.allowedNumbers).toContain(45);
    expect(config.allowedNumbers).toContain(100);
  });
});

describe("a setting changed by mistake", () => {
  it("is taken back, unless the file changed since", async () => {
    const root = newFolder();
    const settings = path.join(root, ".humanreadable.json");
    const undoFirst = await addFolderTo("ignore", root, "old");
    expect(await undoFirst()).toBe(true);
    expect(existsSync(settings)).toBe(false);
    writeFileSync(settings, '{"maxFileLines": 300}');
    const undo = await acceptInProject(root, "df");
    expect(readFileSync(settings, "utf8")).toContain("df");
    expect(await undo()).toBe(true);
    expect(readFileSync(settings, "utf8")).toBe('{"maxFileLines": 300}');
    const undoLate = await acceptInProject(root, "df");
    writeFileSync(settings, "{}");
    expect(await undoLate()).toBe(false);
    expect(readFileSync(settings, "utf8")).toBe("{}");
  });
});

describe("next steps", () => {
  it("proposes the structure first, a few per file, and never a copy or a protected file", async () => {
    const files = [
      sourceFile("/shop/cart.py", [longFunction("first", 90), longFunction("second", 70), longFunction("third", 60)].join("\n")),
      sourceFile("/shop/price.py", `${longFunction("fourth", 50)}\n${vague("fifth")}`),
      sourceFile("/shop/locked.py", longFunction("sixth", 200)),
    ];
    const report = await analyzeProject(files, { protectedFiles: { directory: "/shop", patterns: ["locked.py"] } });
    const steps = nextSteps(report.files, 3).map(({ issue }) => /"(\w+)"/.exec(issue.message)?.[1]);
    expect(steps).toEqual(["first", "second", "fourth"]);
  });

  it("counts a block of HTML and its copy as one step", async () => {
    const block = ["<div>", "  <h2>Offer</h2>", "  <p>Today</p>", "  <p>Tomorrow</p>", "  <a>Buy</a>", "</div>", ""].join("\n");
    const report = await analyzeProject([sourceFile("/shop/a.html.erb", block), sourceFile("/shop/b.html.erb", `<h1>Shop</h1>\n${block}`)]);
    expect(report.issueTotal).toBe(2);
    expect(nextSteps(report.files, 10)).toHaveLength(1);
  });

  it("counts two copies of a function as one step", async () => {
    const body = (name: string): string => `def ${name}(cart):\n${["load", "check", "count", "save", "close", "send"].map((step) => `    cart.${step}()`).join("\n")}\n`;
    const report = await analyzeProject([sourceFile("/shop/a.py", body("total")), sourceFile("/shop/b.py", body("amount"))]);
    expect(report.issueTotal).toBe(2);
    expect(nextSteps(report.files, 10)).toHaveLength(1);
  });
});

describe("the picture of the project", () => {
  it("hides what was already there, even when it moved, and shows the rest", async () => {
    const root = newFolder();
    const cart = path.join(root, "cart.py");
    await saveBaseline(root, await analyzeProject([sourceFile(cart, vague("total"))]), new Date(0));
    const baseline = (await readBaseline(root))!;
    expect(baseline.takenAt).toBe("1970-01-01T00:00:00.000Z");
    const later = await analyzeProject([
      sourceFile(cart, `# A comment.\n\n${vague("total")}\n\ndef more(cart):\n    return cart.total() * 77\n`),
      sourceFile(path.join(root, "constructor.py"), "def tax(cart):\n    return cart.total() * 88\n"),
    ]);
    const added = onlyNewIssues(root, later, baseline);
    expect(added.files.map((file) => file.issues.map((issue) => /number (\S+)/.exec(issue.message)?.[1]))).toEqual([["77"], ["88"]]);
    expect(added.score > later.score).toBe(true);
    expect(await readBaseline(newFolder())).toBeUndefined();
  });

  it("is written with one line per file, for git", async () => {
    const root = newFolder();
    const files = ["b.py", "a.py"].map((name) => sourceFile(path.join(root, name), vague("total")));
    await saveBaseline(root, await analyzeProject(files), new Date(0));
    const lines = readFileSync(path.join(root, ".humanreadable-baseline.json"), "utf8").split("\n").filter((line) => line.includes(".py"));
    expect(lines.map((line) => line.trim().slice(0, 6))).toEqual(['"a.py"', '"b.py"']);
  });
});

describe("the comparison with a git revision", () => {
  function repository(): { root: string; git: (...args: string[]) => void; write: (name: string, source: string) => void } {
    const root = newFolder();
    const git = (...args: string[]): void => void execFileSync("git", ["-C", root, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args]);
    git("init", "-q", "-b", "main");
    mkdirSync(path.join(root, "shop"));
    const write = (name: string, source: string): void => writeFileSync(path.join(root, name), source);
    return { root, git, write };
  }

  async function compare(root: string, names: string[], revision = "main") {
    const files = names.map((name) => sourceFile(path.join(root, name), readFileSync(path.join(root, name), "utf8")));
    const report = await analyzeProject(files, {}, undefined, root);
    return compareWithRevision(root, report, {}, revision);
  }

  it("shows only what a branch added, through renames and uncommitted work", async () => {
    const { root, git, write } = repository();
    write("shop/cart.py", vague("total"));
    write("shop/same.py", vague("other"));
    git("add", "-A");
    git("commit", "-q", "-m", "First");
    git("checkout", "-q", "-b", "work");
    renameSync(path.join(root, "shop/cart.py"), path.join(root, "shop/basket.py"));
    git("add", "-A");
    git("commit", "-q", "-m", "Rename");
    write("shop/basket.py", `${vague("total")}\n\ndef more(cart):\n    return cart.total() * 77\n`);
    write("shop/new.py", "def tax(cart):\n    return cart.total() * 88\n");
    const comparison = await compare(root, ["shop/basket.py", "shop/new.py", "shop/same.py"]);
    const added = comparison.files.map((file) => [path.basename(file.fileName), file.issues.map((issue) => /number (\S+)/.exec(issue.message)?.[1])]);
    expect(added).toEqual([["basket.py", ["77"]], ["new.py", ["88"]]]);
    expect(comparison.addedTotal).toBe(2);
    expect(comparison.removedTotal).toBe(0);
    expect(typeof comparison.scoreBefore).toBe("number");
  });

  it("counts what was corrected, and refuses a revision that git does not know", async () => {
    const { root, git, write } = repository();
    write("shop/cart.py", vague("total"));
    git("add", "-A");
    git("commit", "-q", "-m", "First");
    write("shop/cart.py", "def total(cart):\n    return cart.total()\n");
    expect((await compare(root, ["shop/cart.py"])).removedTotal).toBeGreaterThan(0);
    await expect(compare(root, ["shop/cart.py"], "nowhere")).rejects.toThrow("does not know");
    await expect(compare(root, ["shop/cart.py"], "--output=x")).rejects.toThrow("not a branch");
  });
});
