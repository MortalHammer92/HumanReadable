import { describe, expect, it } from "vitest";
import { analyzeSource, isTestFile, languageFromFileName, type AnalyzeOptions, type LanguageSpec } from "../src";

function language(fileName: string): LanguageSpec {
  const spec = languageFromFileName(fileName);
  if (!spec) {
    throw new Error(`No language for ${fileName}`);
  }
  return spec;
}

/** Returns the text of every number flagged by HR004, in reading order. */
async function magicNumbers(lines: string[], fileName: string, options: AnalyzeOptions = {}): Promise<string[]> {
  const source = [...lines, ""].join("\n");
  const issues = await analyzeSource(source, language(fileName), options);
  return issues
    .filter((issue) => issue.ruleId === "HR004")
    .map((issue) => (source.split("\n")[issue.start.row] ?? "").slice(issue.start.column, issue.end.column));
}

describe("HR004 magic-number in Python", () => {
  it("flags numbers in calculations and comparisons", async () => {
    const numbers = await magicNumbers(
      ["def price_with_vat(price):", "    if price > 5000:", "        raise ValueError()", "    return price * 1.2"],
      "vat.py",
    );
    expect(numbers).toEqual(["5000", "1.2"]);
  });

  it("accepts numbers that get a name where they appear", async () => {
    const numbers = await magicNumbers(
      ["VAT_RATE = 0.2", "timeout = 30", "settings = {'retries': 5}", "def wait(seconds=15):", "    return round(seconds, ndigits=3)"],
      "config.py",
    );
    expect(numbers).toEqual([]);
  });

  it("accepts everyday numbers and keeps the minus sign", async () => {
    const numbers = await magicNumbers(["last = rows[-1]", "half = total / 2", "drop = rows[-3]"], "rows.py");
    expect(numbers).toEqual(["-3"]);
  });

  it("uses the numbers given in the options", async () => {
    const numbers = await magicNumbers(["minutes = seconds / 60"], "time.py", { allowedNumbers: [60] });
    expect(numbers).toEqual([]);
  });

  it("explains how to fix it", async () => {
    const issues = await analyzeSource("total = price * 1.2\n", language("vat.py"));
    const issue = issues.find((found) => found.ruleId === "HR004");
    expect(issue?.message).toContain("The number 1.2 has no name");
    expect(issue?.severity).toBe("info");
  });
});

describe("HR004 magic-number in JavaScript and TypeScript", () => {
  it("flags numbers in the logic and accepts named ones", async () => {
    const numbers = await magicNumbers(
      [
        "const RETRY_LIMIT = 3;",
        "const options = { timeout: 5000 };",
        "function retry(attempts = 4) {",
        "  if (attempts > 7) {",
        "    return setTimeout(run, 250);",
        "  }",
        "}",
      ],
      "retry.js",
    );
    expect(numbers).toEqual(["7", "250"]);
  });

  it("ignores numbers used as TypeScript types and enum values", async () => {
    const numbers = await magicNumbers(
      ["type Level = 3 | 4;", "enum Priority { Low = 5, High = 9 }", "let level: 3 = 3;"],
      "levels.ts",
    );
    expect(numbers).toEqual([]);
  });
});

describe("HR004 and test files", () => {
  it("ignores numbers in test files, which are sample data", async () => {
    const source = "expect(total([19.9, 5])).toBe(24.9);\n";
    const issues = await analyzeSource(source, language("cart.test.js"), { fileName: "src/cart.test.js" });
    expect(issues.filter((issue) => issue.ruleId === "HR004")).toEqual([]);
  });

  it("recognizes the usual test file names", () => {
    expect(["tests/test_cart.py", "src/cart.spec.ts", "app/__tests__/cart.js", "cart_test.py"].every(isTestFile)).toBe(true);
    expect(["src/cart.ts", "src/testing_tools.py", "contest.py"].some(isTestFile)).toBe(false);
  });
});
