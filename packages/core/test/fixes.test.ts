import { describe, expect, it } from "vitest";
import { applyEdits, fixSource, languageFromFileName, type LanguageSpec } from "../src";

function language(fileName: string): LanguageSpec {
  return languageFromFileName(fileName)!;
}

async function fixed(lines: string[], fileName: string): Promise<string[]> {
  const fixed = await fixSource([...lines, ""].join("\n"), language(fileName), { disabledRules: ["HR003", "HR004"] });
  return fixed.source.split("\n").slice(0, -1);
}

describe("applyEdits", () => {
  it("applies several edits at their original positions", () => {
    const edits = [
      { start: { row: 0, column: 0 }, end: { row: 0, column: 1 }, newText: "first" },
      { start: { row: 1, column: 0 }, end: { row: 1, column: 1 }, newText: "second" },
    ];
    expect(applyEdits("a\nb\n", edits)).toBe("first\nsecond\n");
  });

  it("deletes up to the end of the file when the edit ends after the last line", () => {
    const toTheEnd = [{ start: { row: 1, column: 0 }, end: { row: 5, column: 0 }, newText: "" }];
    expect(applyEdits("keep\nremove\nremove too\n", toTheEnd)).toBe("keep\n");
  });
});

describe("safe fixes", () => {
  it("removes comments that repeat the code, on their own line or after code", async () => {
    const lines = await fixed(["def count(users):", "    # set total to zero", "    total = 0", "    total += 1  # increment total", "    return total"], "count.py");
    expect(lines).toEqual(["def count(users):", "    total = 0", "    total += 1", "    return total"]);
  });

  it("merges nested conditions and skips early in loops until the code is flat enough (Python)", async () => {
    const lines = await fixed(
      [
        "def can_edit(user, document, level):",
        "    for team in user.teams:",
        "        if team.is_active:",
        "            for permission in team.permissions:",
        "                if permission.level >= level:",
        "                    if permission.document_id == document.id:",
        "                        return True",
        "    return False",
      ],
      "access.py",
    );
    expect(lines).toEqual([
      "def can_edit(user, document, level):",
      "    for team in user.teams:",
      "        if not team.is_active:",
      "            continue",
      "        for permission in team.permissions:",
      "            if permission.level >= level and permission.document_id == document.id:",
      "                return True",
      "    return False",
    ]);
  });

  it("merges nested conditions in JavaScript, with parentheses where needed", async () => {
    const lines = await fixed(
      [
        "function check(rows) {",
        "  for (const row of rows) {",
        "    if (row.ready) {",
        "      if (row.a || row.b) {",
        "        if (row.c) {",
        "          send(row);",
        "        }",
        "      }",
        "    }",
        "  }",
        "}",
      ],
      "check.js",
    );
    // Merging the two outer conditions is enough to get back under the limit of three levels.
    expect(lines).toEqual([
      "function check(rows) {",
      "  for (const row of rows) {",
      "    if (row.ready && (row.a || row.b)) {",
      "      if (row.c) {",
      "        send(row);",
      "      }",
      "    }",
      "  }",
      "}",
    ]);
  });

  it("merges nested conditions in Ruby", async () => {
    const lines = await fixed(
      [
        "def check(rows)",
        "  rows.each do |row|",
        "    if row.ready",
        "      if row.valid",
        "        if row.paid",
        "          ship(row)",
        "        end",
        "      end",
        "    end",
        "  end",
        "end",
      ],
      "check.rb",
    );
    // One merge brings the code back to three levels: the block, then two conditions.
    expect(lines).toEqual([
      "def check(rows)",
      "  rows.each do |row|",
      "    if row.ready && row.valid",
      "      if row.paid",
      "        ship(row)",
      "      end",
      "    end",
      "  end",
      "end",
    ]);
  });

  it("skips early but never merges an `if` that has an `else`", async () => {
    const source = [
      "def check(rows):",
      "    for row in rows:",
      "        if row.ready:",
      "            if row.valid:",
      "                if row.paid:",
      "                    ship(row)",
      "                else:",
      "                    remind(row)",
      "            log(row)",
      "",
    ].join("\n");
    const fixed = await fixSource(source, language("check.py"), { disabledRules: ["HR003", "HR004"] });
    expect(fixed.source.split("\n")).toEqual([
      "def check(rows):",
      "    for row in rows:",
      "        if not row.ready:",
      "            continue",
      "        if row.valid:",
      "            if row.paid:",
      "                ship(row)",
      "            else:",
      "                remind(row)",
      "        log(row)",
      "",
    ]);
  });

  it("renames a local variable everywhere in its function, but not attributes or keyword arguments", async () => {
    const lines = await fixed(
      [
        "def total(order):",
        "    itemCount = len(order.items)",
        "    send(itemCount=itemCount, label=order.itemCount)",
        "    return itemCount",
        "",
        "itemCount = 3",
      ],
      "order.py",
    );
    expect(lines).toEqual([
      "def total(order):",
      "    item_count = len(order.items)",
      "    send(itemCount=item_count, label=order.itemCount)",
      "    return item_count",
      "",
      "itemCount = 3",
    ]);
  });

  it("does not rename when the new name is already taken", async () => {
    const source = "function total() {\n  const item_count = 1;\n  const itemCount = 2;\n  return item_count + itemCount;\n}\n";
    const fixed = await fixSource(source, language("a.js"), { disabledRules: ["HR003", "HR004"], style: { naming: { javascript: "snake_case" } } });
    expect(fixed.source).toBe(source);
  });

  it("never makes a comment disappear", async () => {
    const source = [
      "def check(rows):",
      "    for row in rows:",
      "        if row.ready:",
      "            if row.valid:  # noqa: SIM102",
      "                if row.paid:",
      "                    ship(row)",
      "",
    ].join("\n");
    const fixed = await fixSource(source, language("check.py"), { disabledRules: ["HR003", "HR004"] });
    expect(fixed.source).toContain("# noqa: SIM102");
  });

  it("keeps tabs and writes Go's own syntax", async () => {
    const lines = await fixed(
      [
        "package cart",
        "",
        "func sum(data []int) int {",
        "\ttotal := 0",
        "\tfor _, item := range data {",
        "\t\tif item > 0 {",
        "\t\t\tif item < 500 {",
        "\t\t\t\tif item != 7 {",
        "\t\t\t\t\ttotal += item",
        "\t\t\t\t}",
        "\t\t\t}",
        "\t\t}",
        "\t}",
        "\treturn total",
        "}",
      ],
      "sum.go",
    );
    expect(lines).toEqual([
      "package cart",
      "",
      "func sum(data []int) int {",
      "\ttotal := 0",
      "\tfor _, item := range data {",
      "\t\tif item > 0 && item < 500 {",
      "\t\t\tif item != 7 {",
      "\t\t\t\ttotal += item",
      "\t\t\t}",
      "\t\t}",
      "\t}",
      "\treturn total",
      "}",
    ]);
  });
});

