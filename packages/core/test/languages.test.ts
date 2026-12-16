import { describe, expect, it } from "vitest";
import { analyzeSource, languageFromFileName } from "../src";

/** "HR003 data" for each issue: the rule and the text it points at. */
async function summarize(fileName: string, lines: string[]): Promise<string[]> {
  const source = [...lines, ""].join("\n");
  const issues = await analyzeSource(source, languageFromFileName(fileName)!);
  return issues.map((issue) => `${issue.ruleId} ${(source.split("\n")[issue.start.row] ?? "").slice(issue.start.column, issue.end.column)}`);
}

describe("Java, C#, PHP and Go", () => {
  it("recognizes their files", () => {
    expect(["Cart.java", "Cart.cs", "cart.php", "cart.go"].map((name) => languageFromFileName(name)?.id)).toEqual(["java", "csharp", "php", "go"]);
  });

  it("checks Java", async () => {
    const issues = await summarize("Cart.java", [
      "class Cart {",
      "  static final double TAX_RATE = 0.2;",
      "  int processData(int[] data) {",
      "    int total2 = 0;",
      "    for (int price : data) {",
      "      if (price > 0) {",
      "        if (price < 500) {",
      "          if (price != 7) { total2 += price; } else if (price == 8) { total2--; }",
      "        }",
      "      }",
      "    }",
      "    return total2;",
      "  }",
      "}",
    ]);
    expect(issues).toEqual(["HR003 processData", "HR003 data", "HR003 total2", "HR004 500", "HR002 if", "HR004 7", "HR004 8"]);
  });

  it("checks C# and accepts its PascalCase methods", async () => {
    const issues = await summarize("Cart.cs", [
      "class Cart {",
      "  const double Tax = 0.2;",
      "  public int Total(int[] prices) {",
      "    var user_name = \"x\";",
      "    return prices.Length * 3;",
      "  }",
      "}",
    ]);
    expect(issues).toEqual(["HR101 user_name", "HR004 3"]);
  });

  it("checks PHP and reads names inside $variables", async () => {
    const issues = await summarize("cart.php", ["<?php", "const TAX = 0.2;", "function total($data) {", "    $tmp = $data * 3;", "    return $tmp;", "}"]);
    expect(issues).toEqual(["HR003 data", "HR003 tmp", "HR004 3"]);
  });

  it("checks Go and accepts exported PascalCase names", async () => {
    const issues = await summarize("cart.go", ["package cart", "", "const Tax = 0.2", "", "func Total(prices []int) int {", "\tuser_name := 0", "\treturn len(prices) * 3", "}"]);
    expect(issues).toEqual(["HR101 user_name", "HR004 3"]);
  });
});
