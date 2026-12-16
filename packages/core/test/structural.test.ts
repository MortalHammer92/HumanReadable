import { describe, expect, it } from "vitest";
import {
  analyzeSource,
  applyEdits,
  extractConstant,
  extractPartial,
  findRepeatedMarkup,
  languageFromFileName,
  unifiedDiff,
  type LanguageSpec,
} from "../src";

async function withConstant(source: string, fileName: string, name: string, line: number): Promise<string | undefined> {
  const language: LanguageSpec = languageFromFileName(fileName)!;
  const numbers = (await analyzeSource(source, language)).filter((issue) => issue.ruleId === "HR004");
  const picked = numbers.find((issue) => issue.start.row === line - 1);
  const fix = picked ? await extractConstant(source, language, picked, name, numbers) : undefined;
  return fix ? applyEdits(source, fix.edits) : undefined;
}

describe("extract a constant (HR004)", () => {
  it("declares the constant after the imports and uses it for every copy of the number (Python)", async () => {
    const source = '"""Prices."""\nimport math\n\n\ndef with_vat(price):\n    return price * 1.2\n\n\ndef vat_of(price):\n    return price * 1.2 - price\n';
    expect(await withConstant(source, "prices.py", "VAT_MULTIPLIER", 6)).toBe(
      '"""Prices."""\nimport math\n\nVAT_MULTIPLIER = 1.2\n\n\ndef with_vat(price):\n    return price * VAT_MULTIPLIER\n\n\ndef vat_of(price):\n    return price * VAT_MULTIPLIER - price\n',
    );
  });

  it("writes a JavaScript constant at the top when there is no import", async () => {
    const source = "function delay() {\n  return 250 * 4;\n}\n";
    expect(await withConstant(source, "delay.js", "RETRY_DELAY_MS", 2)).toBe("const RETRY_DELAY_MS = 250;\n\nfunction delay() {\n  return RETRY_DELAY_MS * 4;\n}\n");
  });

  it("refuses names that are not constants", async () => {
    expect(await withConstant("x = y * 1.2\n", "a.py", "vatRate", 1)).toBeUndefined();
  });
});

describe("unifiedDiff", () => {
  it("shows the removed and added lines with a little context", () => {
    const diff = unifiedDiff("a.py", "one\ntwo\nthree\n", "one\n2\nthree\n");
    expect(diff).toBe("--- a.py\n+++ a.py\n one\n-two\n+2\n three\n ");
    expect(unifiedDiff("a.py", "same\n", "same\n")).toBe("");
  });
});

describe("partials for repeated view markup (HR104)", () => {
  const card = ['<div class="card">', "  <h2><%= product.name %></h2>", "  <p><%= product.price %></p>", '  <%= link_to "See", product %>', "</div>"];
  const index = { fileName: "/app/views/products/index.html.erb", source: ["<h1>Products</h1>", "<% @products.each do |product| %>", ...card.map((line) => `  ${line}`), "<% end %>", ""].join("\n") };
  const featured = { fileName: "/app/views/home/featured.html.erb", source: ["<section>", ...card.map((line) => `    ${line}`), "</section>", ""].join("\n") };
  const views = [index, featured].map((view) => ({ ...view, language: languageFromFileName(view.fileName)! }));

  it("finds the block repeated across views, at its full length", () => {
    const groups = findRepeatedMarkup(views);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.map((copy) => [copy.firstRow, copy.lastRow])).toEqual([[2, 6], [1, 5]]);
  });

  it("moves the block into a partial and renders it from both views", () => {
    const [group] = findRepeatedMarkup(views);
    const sources = new Map(views.map((view) => [view.fileName, view.source]));
    const extraction = extractPartial(group!, "product_card", sources)!;
    expect(extraction.partialFile.replace(/\\/g, "/")).toBe("/app/views/products/_product_card.html.erb");
    expect(extraction.partialSource).toBe(`${card.join("\n")}\n`);
    expect(applyEdits(index.source, extraction.editsByFile.get(index.fileName)!)).toBe(
      '<h1>Products</h1>\n<% @products.each do |product| %>\n  <%= render "products/product_card", product: product %>\n<% end %>\n',
    );
    expect(applyEdits(featured.source, extraction.editsByFile.get(featured.fileName)!)).toBe(
      '<section>\n    <%= render "products/product_card", product: product %>\n</section>\n',
    );
  });
});
