import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { languageFromFileName, reviewChanges, reviewMarkdown, testRunner, type Review, type SourceFile } from "../src";
import { applyChecked } from "../src/checkedChange";
import { changedFacts, readFacts } from "../src/behavior";

async function differences(fileName: string, before: string, after: string): Promise<string[]> {
  const language = languageFromFileName(fileName)!;
  const changes = changedFacts(await readFacts(before, language), await readFacts(after, language));
  return changes.map(({ kind, fact, before: earlier, after: later }) => `${kind} ${fact} ${earlier}>${later}`);
}

describe("what a correction should not change", () => {
  it("accepts renames, extracted functions and constants", async () => {
    const before = 'def total(d):\n    """Sums."""\n    for x in d:\n        save(x, 45)\n        print(f"Paid {x}")\n';
    const after = 'LIMIT = 45\n\ndef total(prices):\n    """Sums the prices."""\n    for price in prices:\n        pay(price)\n\ndef pay(price):\n    # Paid at once.\n    save(price, LIMIT)\n    print(f"Paid {price}")\n';
    expect(await differences("cart.py", before, after)).toEqual([]);
    expect(await differences("cart.js", "var showCart = pick(); showCart();", "var show_cart = pick(); show_cart();")).toEqual([]);
  });

  it("shows a changed limit, text, comparison or call, in every language", async () => {
    const samples: Record<string, [string, string]> = {
      "a.py": ['if a < 45:\n    save("ok")\n', 'if a <= 46:\n    send("no")\n'],
      "a.js": ['if (a < 45) { shop.save("ok"); }', 'if (a <= 46) { shop.send("no"); }'],
      "a.ts": ['if (a < 45) { shop.save("ok"); }', 'if (a <= 46) { shop.send("no"); }'],
      "a.rb": ['shop.save("ok") if a < 45', 'shop.send("no") if a <= 46'],
      "a.java": ['class A { void f() { if (a < 45) { shop.save("ok"); } } }', 'class A { void f() { if (a <= 46) { shop.send("no"); } } }'],
      "a.cs": ['class A { void f() { if (a < 45) { shop.save("ok"); } } }', 'class A { void f() { if (a <= 46) { shop.send("no"); } } }'],
      "a.php": ['<?php if ($a < 45) { $shop->save("ok"); }', '<?php if ($a <= 46) { $shop->send("no"); }'],
      "a.go": ['package a\nfunc f() { if a < 45 { shop.save("ok") } }', 'package a\nfunc f() { if a <= 46 { shop.send("no") } }'],
      "a.c": ['int f() { if (a < 45) { save("ok"); } }', 'int f() { if (a <= 46) { send("no"); } }'],
      "a.rs": ['fn f() { if a < 45 { shop.save("ok"); } }', 'fn f() { if a <= 46 { shop.send("no"); } }'],
      "a.kt": ['fun f() { if (a < 45) { shop.save("ok") } }', 'fun f() { if (a <= 46) { shop.send("no") } }'],
      "a.swift": ['func f() { if a < 45 { shop.save("ok") } }', 'func f() { if a <= 46 { shop.send("no") } }'],
    };
    for (const [fileName, [before, after]] of Object.entries(samples)) {
      const found = (await differences(fileName, before, after)).sort();
      expect([fileName, ...found]).toEqual([fileName, "call save 1>0", "call send 0>1", "number 45 1>0", "number 46 0>1", "operator < 1>0", "operator <= 0>1", "text no 0>1", "text ok 1>0"]);
    }
  });
});

describe("small changes that change everything", () => {
  it("sees a swapped yes and no, a forgotten error and a lost not", async () => {
    expect(await differences("a.py", "def f():\n    return True\n", "def f():\n    return False\n")).toEqual(["operator true 1>0", "operator false 0>1"]);
    expect(await differences("a.js", "function f() { throw problem; }", "function f() { problem; }")).toEqual(["operator raise 1>0"]);
    expect(await differences("a.py", "x = cart.total\n", "x = cart.count\n")).toEqual(["property total 1>0", "property count 0>1"]);
    expect(await differences("a.py", "def f():\n    return x\n", "def f():\n    return None\n")).toEqual(["operator none 0>1"]);
    expect(await differences("a.py", "if not paid:\n    ship()\n", "if paid:\n    ship()\n")).toEqual(["operator not 1>0"]);
    expect(await differences("a.py", "if paid is not None:\n    ship()\n", "if paid is None:\n    ship()\n")).toEqual(["operator is not 1>0", "operator is 0>1"]);
    expect(await differences("a.rb", "ship if !paid", "ship if paid")).toEqual(["operator not 1>0"]);
  });
});

describe("the review of a batch", () => {
  function project(): { write: (name: string, source: string) => void; remove: (name: string) => void; review: (failure?: string) => Promise<Review>; root: string } {
    const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), "humanreadable-")));
    const sources = new Map<string, string>();
    const git = (...args: string[]): void => void execFileSync("git", ["-C", root, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", ...args], { stdio: "ignore" });
    const write = (name: string, source: string): void => {
      sources.set(name, source);
      writeFileSync(path.join(root, name), source);
    };
    write("cart.py", "def total_price(cart):\n    return cart.sum() * 45\n");
    write("page.py", "from cart import total_price\n\n\ndef show(cart):\n    print(total_price(cart))\n");
    git("init", "-q");
    git("add", "-A");
    git("commit", "-q", "-m", "first");
    return {
      root,
      write,
      remove: (name) => {
        sources.delete(name);
        rmSync(path.join(root, name));
      },
      review: async (failure) => {
        const files: SourceFile[] = [...sources].map(([name, source]) => ({ fileName: path.join(root, name), source, language: languageFromFileName(name)! }));
        return reviewChanges({ root, files, options: {}, runTests: async () => failure });
      },
    };
  }

  it("finds the uses of a function that is gone", async () => {
    const { root, write, review } = project();
    write("cart.py", "def cart_price(cart):\n    return cart.sum() * 45\n");
    const found = await review();
    expect(found.brokenUses).toEqual([{ name: "total_price", file: "page.py", line: 1 }]);
    expect(reviewMarkdown(root, found)).toContain("probably broken");
  });

  it("sees that a function only moved to another file", async () => {
    const { root, write, remove, review } = project();
    remove("cart.py");
    write("prices.py", "def total_price(cart):\n    return cart.sum() * 45\n");
    write("page.py", "from prices import total_price\n\n\ndef show(cart):\n    print(total_price(cart))\n");
    const found = await review();
    expect([found.facts, found.brokenUses]).toEqual([[], []]);
    expect(reviewMarkdown(root, found)).toContain("a good sign, not a proof");
  });

  it("keeps the changes only when the tests still pass", async () => {
    const { root } = project();
    const cart = path.join(root, "cart.py");
    const original = readFileSync(cart, "utf8");
    const change = { contents: new Map([[cart, "changed\n"]]), deleted: [path.join(root, "page.py")] };
    const isChanged = (): boolean => readFileSync(cart, "utf8") !== original;
    // Tests that fail once the files are changed: everything comes back.
    expect(await applyChecked(change, async () => (isChanged() ? "2 tests failed" : undefined))).toContain("2 tests failed");
    expect([isChanged(), existsSync(path.join(root, "page.py"))]).toEqual([false, true]);
    // Tests that already failed say nothing: nothing is tried.
    expect(await applyChecked(change, async () => "1 test failed")).toContain("already fail");
    expect(isChanged()).toBe(false);
    expect(await applyChecked(change, async () => undefined)).toBeUndefined();
    expect([isChanged(), existsSync(path.join(root, "page.py"))]).toEqual([true, false]);
  });

  it("runs the test command of the project", async () => {
    const { root } = project();
    expect(await testRunner(root, "node -e 0")()).toBeUndefined();
    expect(await testRunner(root, 'node -e "console.log(12345);process.exit(1)"')()).toContain("12345");
  });

  it("puts the files to check first, and tells what the tests say", async () => {
    const { root, write, review } = project();
    write("cart.py", "# The price.\ndef total_price(cart):\n    return cart.sum() * 45\n");
    write("page.py", "from cart import total_price\n\n\ndef show(cart):\n    print(total_price(cart) + 1)\n");
    const found = await review("1 test failed");
    expect(found.files.map(({ name, addedLines, removedLines }) => [name, addedLines, removedLines])).toEqual([["page.py", 1, 1], ["cart.py", 1, 0]]);
    const text = reviewMarkdown(root, found);
    expect(text).toContain("1 test failed");
    expect(text).toContain("- number `1`: new");
  });

  it("says when nothing changed", async () => {
    const { root, review } = project();
    expect(reviewMarkdown(root, await review())).toContain("No code file changed");
  });
});
