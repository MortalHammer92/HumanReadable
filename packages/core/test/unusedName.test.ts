import { describe, expect, it } from "vitest";
import { analyzeSource, languageFromFileName, type AnalyzeOptions } from "../src";

async function messages(fileName: string, lines: string[], ruleId: string, options: AnalyzeOptions = {}): Promise<string[]> {
  const issues = await analyzeSource([...lines, ""].join("\n"), languageFromFileName(fileName)!, { fileName, ...options });
  return issues.filter((issue) => issue.ruleId === ruleId).map((issue) => issue.message);
}

/** The names that HR006 reports, in reading order. */
async function unusedNames(fileName: string, lines: string[]): Promise<string[]> {
  return (await messages(fileName, lines, "HR006")).map((message) => /"([^"]+)"/.exec(message)![1]!);
}

const PYTHON_CART = [
  "import os",
  "import os.path as paths",
  "import json, sys",
  "from decimal import Decimal, ROUND_UP as rounding",
  "from tqdm import tqdm",
  "def total(cart):",
  "    before = cart.total()",
  "    amount = Decimal(cart.price)",
  "    print(json.dumps(cart))",
  "    return amount",
];

describe("HR006 unused-name", () => {
  it("finds unused imports and variables in Python", async () => {
    expect(await unusedNames("cart.py", PYTHON_CART)).toEqual(["os", "paths", "sys", "rounding", "tqdm", "before"]);
  });

  it("finds them in JavaScript, TypeScript and TSX", async () => {
    const lines = [
      'import cartStore, { price, tax as vat } from "./cart";',
      'import * as dates from "./dates";',
      'import "./styles.css";',
      "export function total(cart) {",
      "  const before = cart.count;",
      "  const { left, right } = cart;",
      "  return price(cart);",
      "}",
    ];
    for (const fileName of ["cart.js", "cart.ts", "cart.tsx"]) {
      expect(await unusedNames(fileName, lines)).toEqual(["cartStore", "vat", "dates", "before"]);
    }
  });

  it("finds them in files that use require", async () => {
    const lines = [
      'const fs = require("fs");',
      'const { join, /* the "/" */ sep: separator } = require("path");',
      "function read(name) {",
      '  const os = require("os");',
      "  return fs.readFileSync(name);",
      "}",
    ];
    expect(await unusedNames("read.js", lines)).toEqual(["join", "separator", "os"]);
  });

  it("finds them in Java", async () => {
    const lines = [
      "import java.util.List;",
      "import java.util.Map;",
      "import java.io.*;",
      "class Cart {",
      "  private int stock = 3;",
      "  int total(List<Integer> prices) {",
      "    int before = prices.size();",
      "    return prices.get(0);",
      "  }",
      "}",
    ];
    expect(await unusedNames("Cart.java", lines)).toEqual(["Map", "before"]);
  });

  it("counts a mention in a text, a comment, a type or JSX as a use", async () => {
    const python = ["from shop import Cart, Price", "def total(cart: 'Cart'):", "    # type: (Price) -> int", "    return cart.total"];
    expect(await unusedNames("cart.py", python)).toEqual([]);
    const view = ['import React from "react";', 'import { Button } from "./button";', "export const Cart = () => <Button />;"];
    expect(await unusedNames("cart.tsx", view)).toEqual([]);
  });

  it("leaves imports made for other files, for a side effect or to test a module", async () => {
    const attempt = ["try:", "    import numpy", "except ImportError:", "    pass", "def total(cart):", "    return cart.total"];
    expect(await unusedNames("cart.py", attempt)).toEqual([]);
    const versions = ["if OLD:", "    from collections import Mapping", "def total(cart):", "    return cart.total"];
    expect(await unusedNames("cart.py", versions)).toEqual([]);
    expect(await unusedNames("shop/__init__.py", PYTHON_CART)).toEqual(["before"]);
    expect(await unusedNames("api.py", ["from .cart import total", "from .price import tax"])).toEqual([]);
    const kept = ["import signals  # noqa: F401", "from cart import total as total", "from __future__ import annotations", "def price(cart):", "    return cart.price"];
    expect(await unusedNames("cart.py", kept)).toEqual([]);
  });

  it("leaves names that others can read, and code that reads names from a text", async () => {
    const shared = ["LIMIT = 3", "class Cart:", "    size = 4", "    def fill(self):", "        class Meta:", "            ordering = 1", "        _ignored = self.load()", "        return Meta"];
    expect(await unusedNames("cart.py", shared)).toEqual([]);
    expect(await unusedNames("cart.py", ["def show(cart):", "    price = cart.price", "    return template % locals()"])).toEqual([]);
    expect(await unusedNames("counter.py", ["def outer():", "    count = 0", "    def inner():", "        nonlocal count", "    return inner"])).toEqual([]);
  });
});

describe("HR007 long-file", () => {
  const functions = (total: number): string[] => Array.from({ length: total }, (_, position) => [`def step_${position}(cart):`, "    # The reason.", "", "    return cart"]).flat();

  it("counts lines of code only, and names the file", async () => {
    const found = await messages("shop/cart.py", functions(20), "HR007", { maxFileLines: 30 });
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('File "cart.py" has 40 lines of code (limit: 30)');
    expect(await messages("shop/cart.py", functions(20), "HR007", { maxFileLines: 40 })).toEqual([]);
  });

  it("leaves tests and tables of values alone", async () => {
    const table = ["PRICES = {", ...Array.from({ length: 60 }, (_, position) => `    'item_${position}': 1,`), "}"];
    expect(await messages("prices.py", table, "HR007", { maxFileLines: 30 })).toEqual([]);
    expect(await messages("test_cart.py", functions(20), "HR007", { maxFileLines: 30 })).toEqual([]);
  });
});
