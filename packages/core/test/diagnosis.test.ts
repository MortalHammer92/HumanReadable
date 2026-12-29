import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AnalysisCache,
  analyzeProject,
  areAgentsConnected,
  buildDiagnosis,
  connectAgents,
  disconnectAgents,
  ignoreFolder,
  isProvenFix,
  languageFromFileName,
  saveDiagnosis,
  type SourceFile,
} from "../src";

function newFolder(): string {
  return mkdtempSync(path.join(tmpdir(), "humanreadable-"));
}

describe("diagnosis", () => {
  it("says which file, which line, why, and what to do", async () => {
    const root = path.join("work", "shop");
    const language = languageFromFileName("cart.py")!;
    const files: SourceFile[] = [
      { fileName: path.join(root, "orders", "cart.py"), language, source: "def total(price):\n    return price * 86400\n" },
      { fileName: path.join(root, "clean.py"), language, source: "def double(price):\n    return price + price\n" },
    ];
    const report = await analyzeProject(files, {}, new AnalysisCache());
    const { summary, issueList } = buildDiagnosis(root, report, new Date(0));
    expect(summary).toContain("# Readability of shop:");
    expect(summary).toContain("### orders/cart.py");
    expect(summary).toContain("- Line 2, HR004:");
    expect(summary).toContain("Move this number into a constant");
    expect(summary).toContain("## When the person decides to make the corrections");
    expect(summary).toContain("Change no file yet");
    expect(summary).toContain("node .humanreadable/run.cjs fix <files>");
    expect(issueList).toContain("orders/cart.py\t2\tHR004 magic-number\t");
    expect(issueList).not.toContain("clean.py");
  });

  it("is saved in a folder that git ignores", async () => {
    const root = newFolder();
    await saveDiagnosis(root, { summary: "summary\n", issueList: "list\n", brief: "brief" });
    expect(readFileSync(path.join(root, ".humanreadable", "diagnosis.md"), "utf8")).toBe("summary\n");
    expect(readFileSync(path.join(root, ".humanreadable", ".gitignore"), "utf8")).toBe("*\n");
  });
});

describe("agent files", () => {
  it("adds the note once and gives the files back as they were", async () => {
    const root = newFolder();
    const claudeFile = path.join(root, "CLAUDE.md");
    writeFileSync(claudeFile, "# My rules\n\nWrite tests.\n");
    expect(await areAgentsConnected(root)).toBe(false);
    await connectAgents(root);
    await connectAgents(root);
    const text = readFileSync(claudeFile, "utf8");
    expect(text.startsWith("# My rules\n\nWrite tests.\n\n")).toBe(true);
    expect(text.split("humanreadable:start").length).toBe(2);
    expect(existsSync(path.join(root, "AGENTS.md"))).toBe(true);
    expect(await areAgentsConnected(root)).toBe(true);
    await disconnectAgents(root);
    expect(readFileSync(claudeFile, "utf8")).toBe("# My rules\n\nWrite tests.\n");
    expect(existsSync(path.join(root, "AGENTS.md"))).toBe(false);
  });
});

describe("ignoreFolder", () => {
  it("adds the folder to the settings of the project, once, and keeps the rest", async () => {
    const root = newFolder();
    const settings = path.join(root, ".humanreadable.json");
    await ignoreFolder(root, "archive");
    writeFileSync(settings, JSON.stringify({ maxFunctionLines: 50, ignore: ["archive/"] }));
    await ignoreFolder(root, "archive");
    await ignoreFolder(root, "data/old");
    expect(JSON.parse(readFileSync(settings, "utf8"))).toEqual({ maxFunctionLines: 50, ignore: ["archive/", "data/old/"] });
  });
});

describe("isProvenFix", () => {
  it("refuses a rename that would change what the program says", async () => {
    const language = languageFromFileName("cart.py")!;
    const start = { row: 0, column: 0 };
    const issue = { ruleId: "HR101", ruleName: "naming-style", severity: "info" as const, message: "", start, end: start };
    const rename = (newText: string, column: number): object => ({ title: "", safety: "safe", edits: [{ start: { row: 0, column }, end: { row: 0, column: column + 1 }, newText }] });
    expect(await isProvenFix("a = 1\n", { ...issue, fix: rename("2", 4) } as never, language)).toBe(false);
  });
});
