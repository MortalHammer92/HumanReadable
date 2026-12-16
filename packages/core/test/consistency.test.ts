import { describe, expect, it } from "vitest";
import { analyzeSource, convertName, languageFromFileName, nameLanguage, nameStyle, type AnalyzeOptions } from "../src";

/** "HR101 userName" for each issue of the given rule. */
async function flagged(ruleId: string, lines: string[], fileName: string, options: AnalyzeOptions = {}): Promise<string[]> {
  const source = [...lines, ""].join("\n");
  const issues = await analyzeSource(source, languageFromFileName(fileName)!, options);
  return issues
    .filter((issue) => issue.ruleId === ruleId)
    .map((issue) => (source.split("\n")[issue.start.row] ?? "").slice(issue.start.column, issue.end.column));
}

describe("naming styles", () => {
  it("recognizes how a name is written", () => {
    expect(nameStyle("user_name")).toBe("snake_case");
    expect(nameStyle("userName")).toBe("camelCase");
    expect(nameStyle("UserName")).toBe("PascalCase");
    expect(nameStyle("MAX_RETRIES")).toBe("UPPER_CASE");
    expect(nameStyle("get_userName")).toBe("mixed");
    expect(nameStyle("total")).toBeUndefined();
    expect(nameStyle("valid?")).toBeUndefined();
  });

  it("converts names between styles", () => {
    expect(convertName("userName", "snake_case")).toBe("user_name");
    expect(convertName("user_name", "camelCase")).toBe("userName");
    expect(convertName("user_name", "PascalCase")).toBe("UserName");
  });
});

describe("HR101 naming-style", () => {
  it("flags camelCase names in Python but accepts constants, classes and unittest names", async () => {
    const names = await flagged(
      "HR101",
      ["MAX_RETRIES = 3", "class OrderTest(TestCase):", "    def setUp(self):", "        userName = 'x'", "    def get_userName(self):", "        pass"],
      "order.py",
    );
    expect(names).toEqual(["userName", "get_userName"]);
  });

  it("accepts PascalCase components in JavaScript but flags snake_case variables", async () => {
    const names = await flagged("HR101", ["function CartList() {", "  const item_count = 0;", "  return itemCount;", "}"], "cart.jsx");
    expect(names).toEqual(["item_count"]);
  });

  it("follows the project's style when it differs from the language's", async () => {
    const options: AnalyzeOptions = { style: { naming: { javascript: "snake_case" } } };
    const names = await flagged("HR101", ["const item_count = 0;", "const itemTotal = 0;"], "cart.js", options);
    expect(names).toEqual(["itemTotal"]);
  });

  it("explains the fix", async () => {
    const issues = await analyzeSource("userName = 'x'\n", languageFromFileName("a.py")!);
    expect(issues.find((issue) => issue.ruleId === "HR101")?.message).toContain('write it "user_name"');
  });
});

describe("HR102 mixed-language", () => {
  it("knows which language a name is written in", () => {
    expect(nameLanguage("calculer_total")).toBe("french");
    expect(nameLanguage("prénom")).toBe("french");
    expect(nameLanguage("get_user")).toBe("english");
    expect(nameLanguage("get_prix")).toBe("both");
    expect(nameLanguage("total")).toBeUndefined();
  });

  it("flags the names written in the minority language of the file", async () => {
    const names = await flagged(
      "HR102",
      ["def get_user(user_id):", "    prix_total = load_price(user_id)", "    return prix_total", "def save_order(order):", "    pass"],
      "orders.py",
    );
    expect(names).toEqual(["prix_total"]);
  });

  it("follows the project's language and flags names mixing both", async () => {
    const options: AnalyzeOptions = { style: { naturalLanguage: "french" } };
    const names = await flagged("HR102", ["def calculer_prix(panier):", "    get_prix = 0", "    return get_prix"], "panier.py", options);
    expect(names).toEqual(["get_prix"]);
  });
});
