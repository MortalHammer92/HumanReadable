import { describe, expect, it } from "vitest";
import { analyzeSource, languageFromFileName, type Issue } from "../src";

async function found(ruleId: string, fileName: string, source: string): Promise<Issue[]> {
  const issues = await analyzeSource(`${source}\n`, languageFromFileName(fileName)!, { fileName });
  return issues.filter((issue) => issue.ruleId === ruleId);
}

describe("HR012 empty-test", () => {
  it("finds tests that check nothing, in every language with test conventions", async () => {
    const samples: Record<string, string> = {
      "test_cart.py": "def test_total():\n    cart = Cart()\n    cart.total()",
      "cart.test.ts": 'it("adds a product", () => {\n  const cart = new Cart();\n  cart.add(1);\n});',
      "cart_spec.rb": 'it "adds a product" do\n  cart = Cart.new\n  cart.add(1)\nend',
      "CartTest.java": "class CartTest {\n  @Test\n  void addsProduct() {\n    new Cart().add(1);\n  }\n}",
      "CartTests.cs": "class CartTests {\n  [Fact]\n  public void AddsProduct() {\n    new Cart().Add(1);\n  }\n}",
      "cart_test.go": "package shop\nfunc TestTotal(t *testing.T) {\n  cart := New()\n  cart.Total()\n}",
      "CartTest.php": "<?php class CartTest { public function testTotal() { $cart = new Cart(); $cart->total(); } }",
      "tests/cart.rs": "#[test]\nfn total() {\n    let cart = Cart::new();\n    cart.total();\n}",
      "CartTest.kt": "class CartTest {\n  @Test\n  fun addsProduct() {\n    Cart().add(1)\n  }\n}",
    };
    for (const [fileName, source] of Object.entries(samples)) {
      expect([fileName, (await found("HR012", fileName, source)).length]).toEqual([fileName, 1]);
    }
  });

  it("is not fooled by checks that can never fail", async () => {
    expect(await found("HR012", "test_cart.py", "def test_total():\n    Cart().total()\n    assert True")).toHaveLength(1);
    expect(await found("HR012", "cart.test.js", 'test("total", () => {\n  total();\n  expect(true).toBe(true);\n});')).toHaveLength(1);
  });

  it("accepts real checks, helpers, declared smoke tests, and files that are not tests", async () => {
    const accepted = [
      "def test_total():\n    assert Cart().total() == 0",
      "def test_total():\n    check_total(Cart())",
      "def test_total(self):\n    self.run_cart(1)",
      "def test_does_not_crash():\n    Cart().total()",
      "def test_total():\n    with pytest.raises(ValueError):\n        Cart().total()",
    ];
    for (const source of accepted) {
      expect(await found("HR012", "test_cart.py", source)).toEqual([]);
    }
    expect(await found("HR012", "cart.py", "def test_total():\n    Cart().total()")).toEqual([]);
    expect(await found("HR012", "cart.test.js", 'it.todo("adds a product");\nit("later");')).toEqual([]);
  });
});

describe("HR013 history-comment", () => {
  it("finds comments that tell the last change", async () => {
    const told = [
      "Changed from a list to a set",
      "Updated to use the new API",
      "Fixed the bug where the total was wrong",
      "Now uses a dictionary",
      "Previously this returned None",
      "Refactored into smaller functions",
      "New implementation",
      "Sorted by price, as you requested",
      "Replaced the loop with a comprehension",
    ];
    for (const comment of told) {
      expect([comment, (await found("HR013", "cart.py", `# ${comment}\ntotal = 1`)).length]).toEqual([comment, 1]);
    }
    expect(await found("HR013", "cart.ts", "/* Changed from a list to a set */\nconst total = 1;")).toHaveLength(1);
  });

  it("accepts a past that explains the present, and other uses of the same words", async () => {
    const accepted = [
      "Changed from a list to a set because the order does not matter",
      "Now handle the last product",
      "Converted to cents",
      "New products come first",
      "Fixed size of the buffer",
      "Moved here to avoid a circular import",
      "Added by the payment service",
    ];
    for (const comment of accepted) {
      expect([comment, (await found("HR013", "cart.py", `# ${comment}\ntotal = 1`)).length]).toEqual([comment, 0]);
    }
  });
});

describe("HR014 placeholder-code", () => {
  it("finds code that stands in for the real one", async () => {
    const unfinished = [
      "In a real application, this would call the payment service",
      "TODO: implement",
      "Your logic here",
      "... rest of the code",
      "... existing code ...",
      "Rest of the function remains the same",
      "For now, just return a fixed price",
      "Mock data for now",
      "Replace this with your actual key",
      "Simulate an API call",
      "Add your code here",
    ];
    for (const comment of unfinished) {
      expect([comment, (await found("HR014", "cart.js", `// ${comment}\nconst total = 1;`)).length]).toEqual([comment, 1]);
    }
  });

  it("accepts code that fails clearly, notes about later, and tests", async () => {
    const accepted = [
      '// The discount is not implemented for old products.\nthrow new Error("Not implemented");',
      "// TODO: round the total\nconst total = 1;",
      "// The rest of the products are free\nconst total = 1;",
      "// Keep the existing products\nconst total = 1;",
    ];
    for (const source of accepted) {
      expect(await found("HR014", "cart.js", source)).toEqual([]);
    }
    expect(await found("HR014", "cart.test.js", "// Simulate an API call\nconst total = 1;")).toEqual([]);
  });
});
