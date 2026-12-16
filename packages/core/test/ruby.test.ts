import { describe, expect, it } from "vitest";
import { analyzeSource, erbToRuby, languageFromFileName, type Issue, type LanguageSpec } from "../src";

function language(fileName: string): LanguageSpec {
  const spec = languageFromFileName(fileName);
  if (!spec) {
    throw new Error(`No language for ${fileName}`);
  }
  return spec;
}

/** "HR003 data" for each issue, to compare results in one line. */
function summarize(source: string, issues: Issue[]): string[] {
  const lines = source.split("\n");
  return issues.map((issue) => `${issue.ruleId} ${(lines[issue.start.row] ?? "").slice(issue.start.column, issue.end.column)}`);
}

describe("Ruby support", () => {
  it("recognizes Ruby files, Gemfiles and ERB views", () => {
    expect(languageFromFileName("app/models/cart.rb")?.id).toBe("ruby");
    expect(languageFromFileName("Gemfile")?.id).toBe("ruby");
    expect(languageFromFileName("lib/tasks/import.rake")?.id).toBe("ruby");
    expect(languageFromFileName("app/views/carts/show.html.erb")?.id).toBe("erb");
  });

  it("runs every rule on Ruby code", async () => {
    const source = [
      "class Cart",
      "  def process_data(data)",
      "    # set total to zero",
      "    total = 0",
      "    data.each do |line|",
      "      if line.active",
      "        line.items.each do |item|",
      "          if item.price > 500",
      "            total += item.price",
      "          end",
      "        end",
      "      end",
      "    end",
      "    total",
      "  end",
      "end",
      "",
    ].join("\n");
    const issues = await analyzeSource(source, language("cart.rb"));
    expect(summarize(source, issues)).toEqual([
      "HR003 process_data",
      "HR003 data",
      "HR005 # set total to zero",
      "HR002 if",
      "HR004 500",
    ]);
  });

  it("does not count RSpec describe and it blocks as nesting or as long functions", async () => {
    const source = [
      'describe "Cart" do',
      '  context "with items" do',
      '    it "adds prices" do',
      "      if ready",
      "        expect(total).to eq(sum)",
      "      end",
      "    end",
      "  end",
      "end",
      "",
    ].join("\n");
    const issues = await analyzeSource(source, language("cart_spec.rb"), { fileName: "spec/cart_spec.rb" });
    expect(issues).toEqual([]);
  });

  it("accepts short block parameters in one-line blocks", async () => {
    const source = "prices = items.map { |it| it.price }\n";
    expect(await analyzeSource(source, language("cart.rb"))).toEqual([]);
  });
});

describe("ERB views", () => {
  it("keeps only the Ruby code, at the same positions", () => {
    const template = "<li><%= item.name %></li>\n<% if ready %>ok<% end %>";
    const ruby = erbToRuby(template);
    expect(ruby.length).toBe(template.length);
    expect(ruby).toBe("        item.name ;      \n   if ready ;      end ; ");
  });

  it("analyzes the Ruby code of a view and reports issues at their place in the view", async () => {
    const template = ["<ul>", "<% data.each do |entry| %>", "  <li><%= entry.price * 1.2 %></li>", "<% end %>", "</ul>", ""].join("\n");
    const issues = await analyzeSource(template, language("index.html.erb"));
    expect(summarize(template, issues)).toEqual(["HR004 1.2"]);
  });
});
