import { execFileSync } from "node:child_process";
import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  applySafeCleanup,
  chosenItems,
  cleanupChanges,
  cleanupKey,
  languageFromFileName,
  planCleanup,
  readImports,
  type CleanupInput,
  type CleanupItem,
  type Confidence,
  type SourceFile,
} from "../src";

const ROOT = path.resolve("/project");

function file(relativePath: string, lines: string[]): SourceFile {
  const fileName = path.join(ROOT, relativePath);
  return { fileName, source: [...lines, ""].join("\n"), language: languageFromFileName(fileName)! };
}

/** "safe file shipping/old.py" lines, easy to compare. */
function summary(plan: Awaited<ReturnType<typeof planCleanup>>): string[] {
  return plan.map((item) => `${item.confidence} ${item.kind} ${path.relative(ROOT, item.fileName).split(path.sep).join("/")}${item.name ? ` ${item.name}` : ""}`);
}

describe("readImports", () => {
  it("reads Python, JavaScript and Ruby imports", () => {
    const python = readImports("from .orders import cart, invoice\nimport tax.rates as rates\n", languageFromFileName("a.py")!);
    expect(python.specifiers).toEqual([".orders", "tax.rates"]);
    expect(python.submodules).toEqual([".orders.cart", ".orders.invoice"]);
    const javascript = readImports("import { a } from './cart';\nconst b = require('../tax');\nconst c = await import(name);\n", languageFromFileName("a.js")!);
    expect(javascript).toEqual({ specifiers: ["./cart", "../tax"], submodules: [], dynamic: true });
    expect(readImports("require_relative 'cart'\nrequire 'json'\n", languageFromFileName("a.rb")!).specifiers).toEqual(["./cart", "json"]);
  });
});

describe("planCleanup", () => {
  const project: CleanupInput = {
    root: ROOT,
    sourceFiles: [
      file("main.py", ["from shop.cart import total", "print(total([]))"]),
      file("shop/cart.py", ["def total(items):", "    return sum(items)", "", "def _old_total(items):", "    return 0", "", "def legacy_export(items):", "    return items"]),
      file("shop/unused_helper.py", ["def helper():", "    return 1"]),
      file("shop/mentioned.py", ["def mentioned_thing():", "    return 2"]),
      file("web/app.js", ["import { format } from './format';", "console.log(format(1));"]),
      file("web/format.js", ["export function format(n) { return `${n}`; }", "function unusedLocal() { return 1; }", "export function unusedExport() { return 2; }"]),
      file("tests/test_cart.py", ["from shop.cart import total", "def test_total():", "    assert total([]) == 0"]),
    ],
    otherFiles: [
      { fileName: path.join(ROOT, "setup.cfg"), text: "[tool]\nentry = shop.mentioned" },
      { fileName: path.join(ROOT, "data/prices.csv") },
      { fileName: path.join(ROOT, "data/old_prices.csv") },
      { fileName: path.join(ROOT, "loader.json"), text: '{ "source": "data/prices.csv" }' },
    ],
  };

  it("sorts what is unused by how sure it is", async () => {
    expect(summary(await planCleanup(project))).toEqual([
      "safe file shop/unused_helper.py",
      "probable file shop/mentioned.py",
      "safe function shop/cart.py _old_total",
      "probable function shop/cart.py legacy_export",
      "safe function web/format.js unusedLocal",
      "probable function web/format.js unusedExport",
      "check data data/old_prices.csv",
      "check data loader.json",
    ]);
  });

  it("leaves files that other code loads by their name", async () => {
    const sourceFiles = [
      file("main.py", ["run(['python', 'jobs/send.py'])"]),
      file("jobs/send.py", ["print(1)"]),
      file("jobs/lost.py", ["print(2)"]),
      file("tests/test_jobs.py", ["check('lost.py')"]),
    ];
    const plan = await planCleanup({ root: ROOT, sourceFiles, otherFiles: [] });
    expect(plan.map((item) => path.basename(item.fileName))).toEqual(["lost.py"]);
  });

  it("removes only the safe items: whole files and unused private functions", async () => {
    const plan = await planCleanup(project);
    const changes = cleanupChanges(plan, project.sourceFiles);
    expect(changes.deletedFiles.map((fileName) => path.relative(ROOT, fileName).split(path.sep).join("/"))).toEqual(["shop/unused_helper.py"]);
    expect(changes.updatedFiles.get(path.join(ROOT, "shop/cart.py"))).toBe("def total(items):\n    return sum(items)\n\ndef legacy_export(items):\n    return items\n");
    expect(changes.updatedFiles.get(path.join(ROOT, "web/format.js"))).toBe(
      "export function format(n) { return `${n}`; }\nexport function unusedExport() { return 2; }\n",
    );
  });
});

describe("applySafeCleanup", () => {
  it("removes the safe items in one git commit, and refuses when there are uncommitted changes", async () => {
    const run = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "hr-clean-"));
    run(root, "init", "-q");
    run(root, "config", "user.email", "test@example.com");
    run(root, "config", "user.name", "Test");
    const sources = [
      file("main.py", ["from shop.cart import total", "print(total([]))"]),
      file("shop/cart.py", ["def total(items):", "    return sum(items)", "", "def _old_total(items):", "    return 0"]),
      file("shop/unused_helper.py", ["def helper():", "    return 1"]),
    ].map((source) => ({ ...source, fileName: path.join(root, path.relative(ROOT, source.fileName)) }));
    for (const source of sources) {
      await fs.mkdir(path.dirname(source.fileName), { recursive: true });
      await fs.writeFile(source.fileName, source.source);
    }
    run(root, "add", "-A");
    run(root, "commit", "-qm", "start");

    const plan = await planCleanup({ root, sourceFiles: sources, otherFiles: [] });
    await fs.writeFile(path.join(root, "notes.txt"), "work in progress");
    expect((await applySafeCleanup(root, plan, sources)).refused).toContain("uncommitted changes");

    await fs.unlink(path.join(root, "notes.txt"));
    const applied = await applySafeCleanup(root, plan, sources);
    expect(applied.refused).toBeUndefined();
    expect(run(root, "log", "-1", "--format=%s")).toBe("Remove unused code found by HumanReadable");
    expect(await fs.readFile(path.join(root, "shop/cart.py"), "utf8")).toBe("def total(items):\n    return sum(items)\n");
    await expect(fs.stat(path.join(root, "shop/unused_helper.py"))).rejects.toThrow();
  });
});

describe("the items a person checked", () => {
  const planned = (confidence: Confidence, kind: CleanupItem["kind"], file: string): CleanupItem => ({ confidence, kind, fileName: path.join("/shop", file), reason: "" });

  it("removes the checked ones only, and never the doubtful ones, the copies or the data", () => {
    const plan = [planned("safe", "file", "a.py"), planned("probable", "file", "b.py"), planned("check", "file", "c.py"), planned("check", "data", "d.csv"), planned("safe", "file", "e.py")];
    const keys = plan.slice(0, 4).map((found) => cleanupKey("/shop", found));
    expect(chosenItems("/shop", plan, keys).map((found) => [path.basename(found.fileName), found.confidence])).toEqual([["a.py", "safe"], ["b.py", "safe"]]);
  });
});
