import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { buildGuide, guideMarkdown, languageFromFileName, type ProjectGuide } from "../src";

async function guideOf(sources: Record<string, string>): Promise<ProjectGuide> {
  const root = mkdtempSync(path.join(tmpdir(), "humanreadable-"));
  const files = [];
  for (const [name, source] of Object.entries(sources)) {
    const fileName = path.join(root, name);
    mkdirSync(path.dirname(fileName), { recursive: true });
    writeFileSync(fileName, source);
    const language = languageFromFileName(fileName);
    if (language) {
      files.push({ fileName, source, language });
    }
  }
  return buildGuide(root, files);
}

const SHOP = {
  "README.md": "# Shop\n",
  "main.py": '"""Starts the shop."""\nfrom orders import cart\nfrom tools.text import clean\n\nif __name__ == "__main__":\n    cart.total()\n',
  "orders/__init__.py": '"""Everything about orders."""\n',
  "orders/cart.py": "# Copyright 2026 Shop\n\n# The cart of a customer. It holds products.\n\nfrom tools.text import clean\n\ndef total():\n    pass\n",
  "orders/invoice.py": "from tools.text import clean\n\ndef _hidden():\n    pass\n\ndef write_invoice():\n    pass\n",
  "tools/README.md": "# Tools\n\n![badge](x)\n\nSmall helpers for texts. More here.\n",
  "tools/text.py": "# Removes the spaces.\ndef clean(text):\n    return text.strip()\n",
  "tests/test_text.py": "from tools.text import clean\n",
};

describe("the guide of a project", () => {
  it("says where to start, what the rest relies on, and what each folder is for", async () => {
    const guide = await guideOf(SHOP);
    expect(guide.readingOrder.map((step) => step.path)).toEqual(["README.md", "main.py", "tools/text.py"]);
    expect(guide.entryPoints.map((file) => [file.path, file.summary, file.reachCount])).toEqual([["main.py", "Starts the shop.", 3]]);
    // Tests do not count: they use everything.
    expect(guide.centralFiles.map((file) => [file.path, file.userCount])).toEqual([["tools/text.py", 3]]);
    const folder = (name: string) => guide.folders.find((found) => found.path === name)!;
    expect(folder("orders").summary).toBe("Everything about orders.");
    expect(folder("orders").uses).toEqual(["tools"]);
    expect(folder("tools").summary).toBe("Small helpers for texts.");
    expect(guide.folders[guide.folders.length - 1]!.isTests).toBe(true);
  });

  it("does not take the comment of a function for the summary of its file", async () => {
    const guide = await guideOf(SHOP);
    const text = guide.centralFiles[0]!;
    expect(text.summary).toBeUndefined();
    expect(text.names).toEqual(["clean"]);
    expect(guideMarkdown(guide)).toContain("`tools/text.py` (used by 3 files). Defines clean.");
  });

  it("follows the links of the other languages", async () => {
    const samples: [Record<string, string>, string][] = [
      [{ "a.ts": 'import { x } from "./lib/core.js";', "b.ts": 'import { x } from "./lib/core";', "lib/core.ts": "export const x = 1;" }, "lib/core.ts"],
      [{ "a.cpp": '#include "core.h"', "b.mq5": '#include "core.h"', "include/core.h": "int x();" }, "include/core.h"],
      [{ "A.java": "import shop.Core;\nclass A {}", "B.java": "import shop.Core;\nclass B {}", "src/shop/Core.java": "package shop;\nclass Core {}" }, "src/shop/Core.java"],
      [{ "a.php": "<?php\nuse App\\Core;", "b.php": "<?php\nuse App\\Core;", "src/App/Core.php": "<?php\nclass Core {}" }, "src/App/Core.php"],
      [{ "a.rb": 'require_relative "core"', "b.rb": 'require_relative "core"', "core.rb": "def x\nend" }, "core.rb"],
    ];
    for (const [sources, central] of samples) {
      expect((await guideOf(sources)).centralFiles.map((file) => file.path)).toEqual([central]);
    }
  });

  it("says which languages it cannot follow", async () => {
    expect((await guideOf({ "main.go": "package main\nfunc main() {}\n" })).unlinkedLanguages).toEqual(["Go"]);
  });
});
