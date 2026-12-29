import { describe, expect, it } from "vitest";
import { analyzeSource, languageFromFileName, type AnalyzeOptions, type Issue } from "../src";

async function found(ruleId: string, fileName: string, lines: string[], options: AnalyzeOptions = {}): Promise<Issue[]> {
  const issues = await analyzeSource([...lines, ""].join("\n"), languageFromFileName(fileName)!, { fileName, ...options });
  return issues.filter((issue) => issue.ruleId === ruleId);
}

describe("HR008 complex-condition", () => {
  it("counts the parts of a condition in every language", async () => {
    const samples: Record<string, string> = {
      "a.py": "if (a and b) or c or (d and not e):\n    pass",
      "a.js": "if ((a && b) || c || (d && !e)) {}",
      "a.tsx": "if ((a && b) || c || (d && !e)) {}",
      "a.rb": "x if (a && b) || c || (d && !e)",
      "A.java": "class A { void f() { if ((a && b) || c || (d && !e)) {} } }",
      "a.cs": "class A { void F() { if ((a && b) || c || (d && !e)) {} } }",
      "a.php": "<?php if (($a && $b) || $c || ($d && !$e)) {}",
      "a.go": "package m\nfunc f() { if (a && b) || c || (d && !e) {} }",
      "a.c": "void f() { if ((a && b) || c || (d && !e)) {} }",
      "a.rs": "fn f() { if (a && b) || c || (d && !e) {} }",
      "a.kt": "fun f() { if ((a && b) || c || (d && !e)) {} }",
      "a.swift": "func f() { if (a && b) || c || (d && !e) {} }",
    };
    for (const [fileName, source] of Object.entries(samples)) {
      const issues = await found("HR008", fileName, [source]);
      expect([fileName, issues.length]).toEqual([fileName, 1]);
      expect(issues[0]!.message).toContain("combines 5 parts");
    }
  });

  it("accepts lists of the same operator, comparisons and sums", async () => {
    expect(await found("HR008", "a.js", ["const ok = a && b && c && d && e && f;", "const sum = a + b + c + d + e + f + g + h + i;"])).toEqual([]);
    expect(await found("HR008", "a.js", ["const ok = (a || b) && c === d;"])).toEqual([]);
  });
});

describe("HR009 many-parameters", () => {
  it("counts the values a caller has to give in order", async () => {
    const samples: Record<string, string> = {
      "a.py": "def f(a, b, c, d, e, g, h):\n    pass",
      "a.ts": "function f(a: A, b: B, c: C, d: D, e: E, g: G, h: H) {}",
      "a.rb": "def f(a, b, c, d, e, g, h)\nend",
      "A.java": "class A { void f(int a, int b, int c, int d, int e, int g, int h) {} }",
      "a.go": "package m\nfunc f(a, b, c int, d, e string, g, h bool) {}",
      "a.c": "void f(int a, int b, int c, int d, int e, int g, int h) {}",
      "a.kt": "fun f(a: Int, b: Int, c: Int, d: Int, e: Int, g: Int, h: Int) {}",
      "a.swift": "func f(a: Int, b: Int, c: Int, d: Int, e: Int, g: Int, h: Int) {}",
    };
    for (const [fileName, source] of Object.entries(samples)) {
      const issues = await found("HR009", fileName, [source]);
      expect([fileName, issues.length]).toEqual([fileName, 1]);
      expect(issues[0]!.message).toContain("needs 7 values");
    }
  });

  it("leaves out defaults, named arguments, constructors and tests", async () => {
    expect(await found("HR009", "a.py", ["def f(self, a, b, c, d, e, g, h=1, i=2):", "    pass"])).toEqual([]);
    expect(await found("HR009", "a.py", ["def f(a, *, b, c, d, e, g, h, i):", "    pass"])).toEqual([]);
    expect(await found("HR009", "a.py", ["class A:", "    def __init__(self, a, b, c, d, e, g, h):", "        pass"])).toEqual([]);
    expect(await found("HR009", "a.kt", ["fun f(a: Int, b: Int, c: Int, d: Int, e: Int, g: Int, h: Int = 1) {}"])).toEqual([]);
    expect(await found("HR009", "a.ts", ["function f(a, b, c, d, e, g, h = 1, i?: I) {}"])).toEqual([]);
    expect(await found("HR009", "a.ts", ["function f(a, b, c) {}"], { maxParameters: 2 })).toHaveLength(1);
  });
});

describe("HR010 commented-code", () => {
  it("finds code turned into comments, and offers to remove it after a preview", async () => {
    const python = await found("HR010", "a.py", ["total = 1", "# if user.active:", "#     total = total + 1", "#     save(total)", "print(total)"]);
    expect(python).toHaveLength(1);
    expect(python[0]!.fix!.safety).toBe("structural");
    expect(await found("HR010", "a.js", ["// const total = 1;", "// if (total) {", "//   save(total);", "// }"])).toHaveLength(1);
  });

  it("leaves explanations, examples and short notes alone", async () => {
    const kept = [
      ["# The total is saved when the user is active:", "# total = total + 1", "# save(total)"],
      ["# indent = current indentation", "# addindent = indentation to add", "# newl = newline string"],
      ["# >>> total(3)", "# >>> total(4)", "# >>> total(5)"],
      ["# save(total)"],
    ];
    for (const lines of kept) {
      expect(await found("HR010", "a.py", [...lines, "print(1)"])).toEqual([]);
    }
  });
});

describe("HR011 silent-error", () => {
  it("finds errors ignored without a word", async () => {
    const samples: Record<string, string> = {
      "a.py": "try:\n    f()\nexcept Exception:\n    pass",
      "a.js": "try { f(); } catch (error) {}",
      "a.rb": "begin\n  f\nrescue => error\nend",
      "A.java": "class A { void f() { try { f(); } catch (Exception error) {} } }",
      "a.cs": "class A { void F() { try { F(); } catch { } } }",
      "a.php": "<?php try { f(); } catch (Exception $error) {}",
      "a.cpp": "void f() { try { f(); } catch (...) {} }",
      "a.kt": "fun f() { try { f() } catch (error: Exception) {} }",
      "a.swift": "func f() { do { try f() } catch {} }",
    };
    for (const [fileName, source] of Object.entries(samples)) {
      expect([fileName, (await found("HR011", fileName, [source])).length]).toEqual([fileName, 1]);
    }
  });

  it("accepts a reason, a precise Python error, and tests", async () => {
    expect(await found("HR011", "a.js", ["try { f(); } catch {", "  // The file may not exist yet.", "}"])).toEqual([]);
    expect(await found("HR011", "a.py", ["try:", "    f()", "except Exception:", "    pass  # Best effort."])).toEqual([]);
    expect(await found("HR011", "a.py", ["try:", "    f()", "except KeyError:", "    pass"])).toEqual([]);
    expect(await found("HR011", "a.test.js", ["try { f(); } catch {}"])).toEqual([]);
  });
});
