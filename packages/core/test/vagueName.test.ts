import { describe, expect, it } from "vitest";
import { analyzeSource, languageFromFileName, splitWords, type AnalyzeOptions, type LanguageSpec } from "../src";

function language(fileName: string): LanguageSpec {
  const spec = languageFromFileName(fileName);
  if (!spec) {
    throw new Error(`No language for ${fileName}`);
  }
  return spec;
}

/** Returns the names flagged by HR003, in reading order. */
async function vagueNames(lines: string[], fileName: string, options: AnalyzeOptions = {}): Promise<string[]> {
  const source = [...lines, ""].join("\n");
  const issues = await analyzeSource(source, language(fileName), options);
  return issues
    .filter((issue) => issue.ruleId === "HR003")
    .map((issue) => {
      const line = source.split("\n")[issue.start.row] ?? "";
      return line.slice(issue.start.column, issue.end.column);
    });
}

describe("splitWords", () => {
  it("splits every common naming style into lowercase words", () => {
    expect(splitWords("unpaidInvoices")).toEqual(["unpaid", "invoices"]);
    expect(splitWords("unpaid_invoices")).toEqual(["unpaid", "invoices"]);
    expect(splitWords("UNPAID_INVOICES")).toEqual(["unpaid", "invoices"]);
    expect(splitWords("parseHTTPResponse")).toEqual(["parse", "http", "response"]);
  });
});

describe("HR003 vague-name in Python", () => {
  it("flags catch-all names, numbered names and generic function names", async () => {
    const names = await vagueNames(
      [
        "def process_data(data):",
        "    result = []",
        "    tmp2 = 0",
        "    total2 = 0",
        "    result = data",
        "    return result",
      ],
      "report.py",
    );
    // `result` is assigned twice but reported once.
    expect(names).toEqual(["process_data", "data", "result", "tmp2", "total2"]);
  });

  it("explains the problem with an example in the language's own style", async () => {
    const issues = await analyzeSource("data = load()\n", language("load.py"));
    expect(issues[0]?.message).toContain('"unpaid_invoices" rather than "data"');
    expect(issues[0]?.severity).toBe("info");
  });

  it("flags names that are too short, but accepts well-known short names", async () => {
    const names = await vagueNames(
      [
        "df = load()",
        "for i in range(3):",
        "    x1, y1 = 0, 0",
        "try:",
        "    pass",
        "except ValueError as e:",
        "    pass",
      ],
      "load.py",
    );
    expect(names).toEqual(["df"]);
  });

  it("accepts short names inside one-liners", async () => {
    const names = await vagueNames(
      ["prices = [p.price for p in products]", "ordered = sorted(products, key=lambda a: a.price)"],
      "shop.py",
    );
    expect(names).toEqual([]);
  });

  it("accepts the usual names of loop variables and parameters", async () => {
    const names = await vagueNames(
      [
        "for key, value in prices.items():",
        "    pass",
        "for item in cart_items:",
        "    pass",
        "class Price:",
        "    def set_amount(self, value, *args, **kwargs):",
        "        self.data = value",
        "    def __str__(self):",
        "        return str(self.data)",
      ],
      "price.py",
    );
    expect(names).toEqual([]);
  });

  it("flags generic class names", async () => {
    expect(await vagueNames(["class Data:", "    pass"], "models.py")).toEqual(["Data"]);
  });

  it("accepts names listed in allowedNames", async () => {
    expect(await vagueNames(["df = load()"], "load.py", { allowedNames: ["df"] })).toEqual([]);
  });

  it("accepts technical names that end with a number", async () => {
    expect(await vagueNames(["sha256 = digest(text)", "utf8 = text.encode()"], "hash.py")).toEqual([]);
  });
});

describe("HR003 vague-name in JavaScript and TypeScript", () => {
  it("flags vague names in a JavaScript function", async () => {
    const names = await vagueNames(["function handleStuff(obj) {", "  const res = obj.total;", "  return res;", "}"], "app.js");
    expect(names).toEqual(["handleStuff", "obj", "res"]);
  });

  it("uses camelCase in the examples", async () => {
    const issues = await analyzeSource("const data = load();\n", language("load.js"));
    expect(issues[0]?.message).toContain('"unpaidInvoices" rather than "data"');
  });

  it("judges a function stored in a variable as a function", async () => {
    expect(await vagueNames(["const processAll = () => {};"], "app.js")).toEqual(["processAll"]);
  });

  it("ignores names that come from another object, but checks renamed ones", async () => {
    const names = await vagueNames(
      ["const { data } = response;", "const { data: info } = response;", "const { total: orderTotal } = response;"],
      "api.js",
    );
    expect(names).toEqual(["info"]);
  });

  it("accepts short parameters in one-line callbacks and in catch", async () => {
    const names = await vagueNames(
      ["const ordered = prices.sort((a, b) => a - b);", "try {", "  run();", "} catch (e) {", "  report(e);", "}"],
      "sort.js",
    );
    expect(names).toEqual([]);
  });

  it("checks TypeScript parameters, including numbered ones", async () => {
    const names = await vagueNames(
      ["function lineTotal(price: number, qty2: number, info?: string): number {", "  return price * qty2;", "}"],
      "cart.ts",
    );
    expect(names).toEqual(["qty2", "info"]);
  });
});
