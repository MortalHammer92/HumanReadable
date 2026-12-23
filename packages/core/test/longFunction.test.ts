import { describe, expect, it } from "vitest";
import { analyzeSource, languageFromFileName, type AnalyzeOptions, type Issue, type LanguageSpec } from "../src";

/** Keeps only the HR001 issues, so other rules cannot interfere with these tests. */
async function longFunctionIssues(source: string, spec: LanguageSpec, options?: AnalyzeOptions): Promise<Issue[]> {
  const issues = await analyzeSource(source, spec, options);
  return issues.filter((issue) => issue.ruleId === "HR001");
}

/** Builds `count` simple body lines, indented with `indent`. */
function bodyLines(count: number, indent: string): string[] {
  return Array.from({ length: count }, (_, index) => `${indent}step_${index} = ${index}`);
}

function language(fileName: string): LanguageSpec {
  const spec = languageFromFileName(fileName);
  if (!spec) {
    throw new Error(`No language for ${fileName}`);
  }
  return spec;
}

describe("languageFromFileName", () => {
  it("finds supported languages from the file extension", () => {
    expect(languageFromFileName("app/report.py")?.id).toBe("python");
    expect(languageFromFileName("src/App.JSX")?.id).toBe("javascript");
    expect(languageFromFileName("src/index.ts")?.id).toBe("typescript");
    expect(languageFromFileName("src/App.tsx")?.id).toBe("tsx");
  });

  it("ignores unsupported files and type declaration files", () => {
    expect(languageFromFileName("README.md")).toBeUndefined();
    expect(languageFromFileName("types/vscode.d.ts")).toBeUndefined();
  });
});

describe("HR001 long-function", () => {
  it("flags a long Python function and underlines its name", async () => {
    const source = ["def build_report(rows):", ...bodyLines(45, "    "), "    return rows", ""].join("\n");
    const issues = await longFunctionIssues(source, language("report.py"));

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      ruleId: "HR001",
      ruleName: "long-function",
      start: { row: 0, column: 4 },
      end: { row: 0, column: 16 },
    });
    expect(issues[0]?.message).toContain('"build_report" has 47 lines of code');
  });

  it("accepts a short Python function", async () => {
    const source = ["def add(a, b):", "    return a + b", ""].join("\n");
    expect(await longFunctionIssues(source, language("math.py"))).toEqual([]);
  });

  it("names an arrow function after the variable that holds it", async () => {
    const source = ["const buildReport = (rows) => {", ...bodyLines(45, "  "), "  return rows;", "};", ""].join(
      "\n",
    );
    const issues = await longFunctionIssues(source, language("report.js"));

    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain('"buildReport"');
    // The variable name is underlined, not the whole parameter list.
    expect(issues[0]?.start).toEqual({ row: 0, column: 6 });
    expect(issues[0]?.end).toEqual({ row: 0, column: 17 });
  });

  it("flags a long TypeScript method", async () => {
    const source = [
      "class ReportBuilder {",
      "  build(rows: number[]): number[] {",
      ...bodyLines(45, "    "),
      "    return rows;",
      "  }",
      "}",
      "",
    ].join("\n");
    const issues = await longFunctionIssues(source, language("report.ts"));

    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain('"build"');
  });

  it("uses the limit given in the options", async () => {
    const source = ["def add(a, b):", "    total = a + b", "    return total", ""].join("\n");
    const issues = await longFunctionIssues(source, language("math.py"), { maxFunctionLines: 2 });

    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain("(limit: 2)");
  });
});

describe("HR001 and test files", () => {
  it("does not flag the callbacks of describe and it blocks", async () => {
    const source = ['describe("cart", () => {', ...bodyLines(45, "  "), "});", ""].join("\n");
    expect(await longFunctionIssues(source, language("cart.test.js"))).toEqual([]);
  });
});
