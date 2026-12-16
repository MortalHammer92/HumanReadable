import { describe, expect, it } from "vitest";
import { analyzeSource, languageFromFileName, type Issue, type LanguageSpec } from "../src";

function language(fileName: string): LanguageSpec {
  const spec = languageFromFileName(fileName);
  if (!spec) {
    throw new Error(`No language for ${fileName}`);
  }
  return spec;
}

/** Keeps only the HR002 issues, so other rules cannot interfere with these tests. */
async function nestingIssues(source: string, fileName: string, maxNestingDepth?: number): Promise<Issue[]> {
  const issues = await analyzeSource(source, language(fileName), { maxNestingDepth });
  return issues.filter((issue) => issue.ruleId === "HR002");
}

describe("HR002 deep-nesting", () => {
  it("flags the fourth level in a Python function and underlines its keyword", async () => {
    const source = [
      "def check_access(user, documents):",
      "    for document in documents:",
      "        if document.is_shared:",
      "            for reader in document.readers:",
      "                if reader == user:",
      "                    return True",
      "    return False",
      "",
    ].join("\n");
    const issues = await nestingIssues(source, "access.py");

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      ruleName: "deep-nesting",
      start: { row: 4, column: 16 },
      end: { row: 4, column: 18 },
    });
    expect(issues[0]?.message).toContain('"check_access" is nested 4 levels deep');
  });

  it("accepts three levels", async () => {
    const source = [
      "def first_shared(documents):",
      "    for document in documents:",
      "        if document.is_shared:",
      "            while document.is_locked:",
      "                document.wait()",
      "    return None",
      "",
    ].join("\n");
    expect(await nestingIssues(source, "access.py")).toEqual([]);
  });

  it("reports only the outermost block that goes past the limit", async () => {
    const source = [
      "def deep(rows):",
      "    for row in rows:",
      "        if row:",
      "            for cell in row:",
      "                if cell:",
      "                    while cell.busy:",
      "                        cell.wait()",
      "",
    ].join("\n");
    const issues = await nestingIssues(source, "deep.py");

    expect(issues).toHaveLength(1);
    expect(issues[0]?.start.row).toBe(4);
  });

  it("does not count `else if` chains as nesting", async () => {
    const source = [
      "function grades(scores) {",
      "  for (const score of scores) {",
      "    if (score !== null) {",
      "      if (score > 90) {",
      '        console.log("A");',
      "      } else if (score > 80) {",
      '        console.log("B");',
      "      } else if (score > 70) {",
      '        console.log("C");',
      "      } else {",
      '        console.log("D");',
      "      }",
      "    }",
      "  }",
      "}",
      "",
    ].join("\n");
    expect(await nestingIssues(source, "grades.js")).toEqual([]);
  });

  it("starts counting again inside a callback", async () => {
    const source = [
      "function sendAll(groups: Group[]): void {",
      "  for (const group of groups) {",
      "    if (group.active) {",
      "      group.members.forEach((member) => {",
      "        if (member.email) {",
      "          if (member.optIn) {",
      "            send(member);",
      "          }",
      "        }",
      "      });",
      "    }",
      "  }",
      "}",
      "",
    ].join("\n");
    expect(await nestingIssues(source, "mail.ts")).toEqual([]);
  });

  it("checks top-level code outside functions too", async () => {
    const source = [
      "for user in users:",
      "    if user.active:",
      "        for order in user.orders:",
      "            if order.late:",
      "                notify(user)",
      "",
    ].join("\n");
    const issues = await nestingIssues(source, "script.py");

    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain("top-level code");
  });

  it("uses the limit given in the options", async () => {
    const source = ["def sign(x):", "    if x:", "        if x > 0:", "            return 1", "    return 0", ""].join(
      "\n",
    );
    const issues = await nestingIssues(source, "sign.py", 1);

    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain("nested 2 levels deep here (limit: 1)");
  });
});
