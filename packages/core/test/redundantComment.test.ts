import { describe, expect, it } from "vitest";
import { analyzeSource, languageFromFileName, repeatsCode, type LanguageSpec } from "../src";

function language(fileName: string): LanguageSpec {
  const spec = languageFromFileName(fileName);
  if (!spec) {
    throw new Error(`No language for ${fileName}`);
  }
  return spec;
}

/** Returns the text of every comment flagged by HR005. */
async function redundantComments(lines: string[], fileName: string): Promise<string[]> {
  const source = [...lines, ""].join("\n");
  const issues = await analyzeSource(source, language(fileName));
  return issues
    .filter((issue) => issue.ruleId === "HR005")
    .map((issue) => (source.split("\n")[issue.start.row] ?? "").slice(issue.start.column, issue.end.column));
}

describe("repeatsCode", () => {
  it("recognizes comments that only say what the code says", () => {
    expect(repeatsCode(" increment i", "i += 1")).toBe(true);
    expect(repeatsCode(" return the result", "return result")).toBe(true);
    expect(repeatsCode(" set total to zero", "total = 0")).toBe(true);
    expect(repeatsCode(" loop over the users", "for user in users:")).toBe(true);
    expect(repeatsCode(" add item to the cart items", "cart_items.append(item)")).toBe(true);
  });

  it("keeps comments that add information", () => {
    expect(repeatsCode(" the API counts pages from one", "page = 1")).toBe(false);
    expect(repeatsCode(" retry because the server drops the first call", "send(request)")).toBe(false);
    expect(repeatsCode(" loop", "for user in users:")).toBe(false);
    expect(repeatsCode(" type: ignore", "total = 0")).toBe(false);
    expect(repeatsCode(" TODO: return the result", "return result")).toBe(false);
  });
});

describe("HR005 redundant-comment", () => {
  it("flags redundant Python comments above or after the code", async () => {
    const comments = await redundantComments(
      ["def count(users):", "    # set total to zero", "    total = 0", "    for user in users:", "        total += 1  # increment total", "    return total"],
      "count.py",
    );
    expect(comments).toEqual(["# set total to zero", "# increment total"]);
  });

  it("flags redundant JavaScript line comments but leaves block and doc comments alone", async () => {
    const comments = await redundantComments(
      ["/** Returns the total. */", "function total(prices) {", "  // return the total", "  return prices.total; /* the total */", "}"],
      "total.js",
    );
    expect(comments).toEqual(["// return the total"]);
  });

  it("judges a comment written over several lines as one block", async () => {
    const comments = await redundantComments(
      ["# The pattern below matches the usual test files,", "# like test_*.py or *_test.py.", "PATTERN = 'test_*.py'"],
      "patterns.py",
    );
    expect(comments).toEqual([]);
  });

  it("keeps comments that explain why", async () => {
    const comments = await redundantComments(
      ["# The bank rounds each line, not the total, so we do the same.", "total = sum(round(line, 2) for line in lines)"],
      "bank.py",
    );
    expect(comments).toEqual([]);
  });
});
