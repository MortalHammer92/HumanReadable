import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
  analyzeSource,
  ConfigError,
  configToAnalyzeOptions,
  findConfig,
  isIgnored,
  languageFromFileName,
  mergeAnalyzeOptions,
  validateConfig,
} from "../src";

describe("project configuration", () => {
  it("finds .humanreadable.json in a parent folder", async () => {
    const project = await fs.mkdtemp(path.join(os.tmpdir(), "hr-config-"));
    await fs.mkdir(path.join(project, "src", "models"), { recursive: true });
    await fs.writeFile(path.join(project, ".humanreadable.json"), JSON.stringify({ maxFunctionLines: 60 }));
    const loaded = await findConfig(path.join(project, "src", "models", "cart.py"));
    expect(loaded?.config.maxFunctionLines).toBe(60);
    expect(loaded?.directory).toBe(project);
  });

  it("explains mistakes in the file", () => {
    expect(() => validateConfig({ maxFunctionLine: 60 }, "x.json")).toThrow('unknown setting "maxFunctionLine"');
    expect(() => validateConfig({ maxNestingDepth: 0 }, "x.json")).toThrow("whole number");
    expect(() => validateConfig([], "x.json")).toThrow("JSON object");
    expect(new ConfigError("x")).toBeTruthy();
  });

  it("turns rules off by id or by name", async () => {
    const options = configToAnalyzeOptions({ directory: "/shop", config: { rules: { HR004: "off", "vague-name": "off" } } });
    const issues = await analyzeSource("data = price * 1.2\n", languageFromFileName("a.py")!, options);
    expect(issues).toEqual([]);
  });

  it("lets later option sets win only for the fields they set", () => {
    const merged = mergeAnalyzeOptions({ maxFunctionLines: 60, maxNestingDepth: 4 }, { maxFunctionLines: 30 });
    expect(merged).toEqual({ maxFunctionLines: 30, maxNestingDepth: 4 });
  });

  it("ignores files the way .gitignore does", () => {
    const root = path.resolve("/project");
    const inProject = (relative: string) => path.join(root, relative);
    expect(isIgnored(inProject("legacy/old/cart.py"), root, ["legacy/"])).toBe(true);
    expect(isIgnored(inProject("src/legacy/cart.py"), root, ["legacy"])).toBe(true);
    expect(isIgnored(inProject("public/app.min.js"), root, ["*.min.js"])).toBe(true);
    expect(isIgnored(inProject("scripts/a/b/run.py"), root, ["scripts/**"])).toBe(true);
    expect(isIgnored(inProject("src/cart.py"), root, ["legacy/", "*.min.js"])).toBe(false);
    expect(isIgnored(inProject("src/cart.py"), root, [])).toBe(false);
  });
});
