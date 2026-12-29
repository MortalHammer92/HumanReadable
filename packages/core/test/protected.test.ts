import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  addFolderTo,
  AnalysisCache,
  analyzeProject,
  applySafeFixesInCommit,
  buildDiagnosis,
  checkEdit,
  configToAnalyzeOptions,
  findConfig,
  fixSource,
  languageFromFileName,
  planCleanup,
  runAgentCommand,
  type SourceFile,
} from "../src";

const language = languageFromFileName("cart.py")!;
const SOURCE = "def total(cart):\n    # return cart\n    return cart\n";

function project(): { root: string; files: SourceFile[] } {
  const root = mkdtempSync(path.join(tmpdir(), "humanreadable-"));
  const git = (...args: string[]): Buffer => execFileSync("git", ["-C", root, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args]);
  git("init", "-q");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  const files = ["open.py", "locked.py"].map((name) => ({ fileName: path.join(root, name), source: SOURCE, language }));
  files.forEach((file) => writeFileSync(file.fileName, file.source));
  writeFileSync(path.join(root, ".humanreadable.json"), JSON.stringify({ protected: ["locked.py"] }));
  git("add", "-A");
  git("commit", "-q", "-m", "First");
  return { root, files };
}

describe("protected files", () => {
  it("are checked, but no fix changes them", async () => {
    const { root, files } = project();
    const options = configToAnalyzeOptions((await findConfig(root))!);
    const report = await analyzeProject(files, options, new AnalysisCache(), root);
    expect(report.files.map((file) => file.issues.length)).toEqual([1, 1]);
    expect(report.files.map((file) => file.issues[0]!.fix !== undefined)).toEqual([true, false]);
    expect((await fixSource(SOURCE, language, { ...options, fileName: files[1]!.fileName })).applied).toEqual([]);
    const applied = await applySafeFixesInCommit(root, files, options);
    expect(applied.fixedFiles.map((file) => path.basename(file.fileName))).toEqual(["open.py"]);
    expect(readFileSync(files[1]!.fileName, "utf8")).toBe(SOURCE);
  });

  it("are not mixed up in the cache when the settings change", async () => {
    const { root, files } = project();
    const cache = new AnalysisCache();
    const hasFix = async (options: object): Promise<boolean> => (await analyzeProject(files, options, cache, root)).files[1]!.issues[0]!.fix !== undefined;
    expect(await hasFix({})).toBe(true);
    expect(await hasFix(configToAnalyzeOptions((await findConfig(root))!))).toBe(false);
  });

  it("are announced to the agents, which hear about it when they change one", async () => {
    const { root, files } = project();
    const report = await analyzeProject(files, configToAnalyzeOptions((await findConfig(root))!), undefined, root);
    const { summary, brief } = buildDiagnosis(root, report, new Date(0));
    expect(brief).toContain("Protected files, never to be changed");
    expect(summary).toContain("### open.py");
    expect(summary).not.toContain("### locked.py");
    expect(await runAgentCommand(root, ["fix", "locked.py"])).toContain("do not change it");
    expect(readFileSync(files[1]!.fileName, "utf8")).toBe(SOURCE);
    expect(await checkEdit({ tool_name: "Edit", tool_input: { file_path: files[1]!.fileName } }, root)).toContain("locked.py is protected");
  });

  it("are never removed by the cleanup", async () => {
    const { root, files } = project();
    const plan = await planCleanup({ root, sourceFiles: files, otherFiles: [], isProtected: (fileName) => fileName.endsWith("locked.py") });
    expect(plan.filter((item) => item.fileName.endsWith("locked.py")).every((item) => item.confidence === "check")).toBe(true);
    expect(plan.some((item) => item.fileName.endsWith("open.py") && item.confidence !== "check")).toBe(true);
  });

  it("can be a whole folder", async () => {
    const { root } = project();
    await addFolderTo("protected", root, "vendor/old");
    expect((await findConfig(root))!.config.protected).toEqual(["locked.py", "vendor/old/"]);
  });
});
