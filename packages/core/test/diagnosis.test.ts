import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  addFolderTo,
  AnalysisCache,
  analyzeProject,
  areAgentsConnected,
  buildDiagnosis,
  connectAgents,
  disconnectAgents,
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
  it("never change the instructions of the person, and leave nothing behind", async () => {
    const root = newFolder();
    writeFileSync(path.join(root, "CLAUDE.md"), "# My rules\r\n");
    mkdirSync(path.join(root, ".claude"));
    writeFileSync(path.join(root, ".claude", "settings.json"), "{}");
    expect(await areAgentsConnected(root)).toBe(false);
    await connectAgents(root, ["claude", "codex", "copilot", "gemini"]);
    await connectAgents(root, ["claude", "codex", "copilot", "gemini"]);
    await saveDiagnosis(root, { summary: "summary\n", issueList: "list\n", brief: "brief" });
    expect(await areAgentsConnected(root)).toBe(true);
    expect(readdirSync(root).sort()).toEqual([".claude", ".github", ".humanreadable", "CLAUDE.md"]);
    expect(readFileSync(path.join(root, ".claude", "rules", "humanreadable.md"), "utf8")).toContain(".humanreadable/diagnosis.md");
    await disconnectAgents(root);
    expect(await areAgentsConnected(root)).toBe(false);
    expect(readdirSync(root).sort()).toEqual([".claude", "CLAUDE.md"]);
    expect(readdirSync(path.join(root, ".claude"))).toEqual(["settings.json"]);
    expect(readFileSync(path.join(root, "CLAUDE.md"), "utf8")).toBe("# My rules\r\n");
  });

  it("keep a note that the person rewrote", async () => {
    const root = newFolder();
    await connectAgents(root, ["claude"]);
    const note = path.join(root, ".claude", "rules", "humanreadable.md");
    writeFileSync(note, "My own words.\n");
    await disconnectAgents(root);
    expect(readFileSync(note, "utf8")).toBe("My own words.\n");
  });

  it("take out the notes of version 1.0, with the line endings of each file", async () => {
    const root = newFolder();
    const note = "<!-- humanreadable:start -->\n## Readability\n<!-- humanreadable:end -->\n";
    writeFileSync(path.join(root, "AGENTS.md"), `# Rules\r\n\r\nWrite tests.\n\n${note}`);
    writeFileSync(path.join(root, "CLAUDE.md"), `# Rules\n\n${note}\nAdded later.\n`);
    writeFileSync(path.join(root, "GEMINI.md"), note);
    expect(await areAgentsConnected(root)).toBe(true);
    await disconnectAgents(root);
    expect(readFileSync(path.join(root, "AGENTS.md"), "utf8")).toBe("# Rules\r\n\r\nWrite tests.\r\n");
    expect(readFileSync(path.join(root, "CLAUDE.md"), "utf8")).toBe("# Rules\n\nAdded later.\n");
    expect(existsSync(path.join(root, "GEMINI.md"))).toBe(false);
  });
});

describe("addFolderTo", () => {
  it("adds the folder to the settings of the project, once, and keeps the rest", async () => {
    const root = newFolder();
    const settings = path.join(root, ".humanreadable.json");
    await addFolderTo("ignore", root, "archive");
    writeFileSync(settings, JSON.stringify({ maxFunctionLines: 50, ignore: ["archive/"] }));
    await addFolderTo("ignore", root, "archive");
    await addFolderTo("ignore", root, "data/old");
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
