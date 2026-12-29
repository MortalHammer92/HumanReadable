import { describe, expect, it } from "vitest";
import { analyzeProject, analyzeSource, findRepeatedMarkup, languageFromFileName } from "../src";
import { balancedBlock } from "../src/markupBalance";

function view(name: string, lines: string[]) {
  const fileName = `/app/views/${name}.html.erb`;
  return { fileName, source: lines.join("\n"), language: languageFromFileName(fileName)! };
}

async function numbers(fileName: string, lines: string[]): Promise<string[]> {
  const issues = await analyzeSource(`${lines.join("\n")}\n`, languageFromFileName(fileName)!, { fileName });
  return issues.map(({ ruleId, message }) => `${ruleId} ${/number (\S+)|"([^"]+)"/.exec(message)?.slice(1).find(Boolean)}`);
}

describe("HR104 in real views", () => {
  const card = ['<article class="card">', "  <h2><%= city.name %></h2>", "  <p><%= city.text %></p>", "</article>"];
  const pageEnd = ["      <% end %>", "    </ul>", "  </div>", "</section>"];

  it("leaves two pages that only end the same way", () => {
    expect(findRepeatedMarkup([view("home", ["<h1>Home</h1>", ...pageEnd]), view("index", ["<h1>Cities</h1>", ...pageEnd])])).toEqual([]);
    const emptyTags = ["<div>", "<ul>", "<li>", "</li>", "</ul>", "</div>"];
    expect(findRepeatedMarkup([view("home", emptyTags), view("index", emptyTags)])).toEqual([]);
  });

  it("keeps the part that can become a partial, without the closing tags after it", () => {
    const groups = findRepeatedMarkup([view("home", ["<h1>Home</h1>", ...card, ...pageEnd]), view("index", ["<h1>Cities</h1>", "<hr>", ...card, ...pageEnd])]);
    expect(groups.map((group) => group.map((copy) => [copy.firstRow, copy.lastRow]))).toEqual([[[1, 4], [2, 5]]]);
  });

  it("follows tags on several lines, blocks of Ruby and tags that never close", () => {
    const lines = ['<div class="<%= "a > b" %>"', '     id="x">', '<img src="a.png">', "<% if ready %>", "<p>Yes</p>", "<% else %>", "<br>", "<% end %>", "</div>", "</main>"];
    expect(balancedBlock(lines, 4)).toEqual({ first: 0, last: 8 });
    expect(balancedBlock(["<% else %>", "<p>1</p>", "<p>2</p>", "<p>3</p>"], 4)).toBeUndefined();
    expect(balancedBlock(['<path d="M1 2" />', "<p>1</p>", "<%= form_with(url: x) do |form| %>", "<%= form.submit %>", "<% end %>"], 4)).toEqual({ first: 0, last: 4 });
  });
});

describe("the conventions of Rails", () => {
  it("accepts migrations and generated schemas", async () => {
    const columns = Array.from({ length: 12 }, (_, position) => `      t.string :name_${position}, limit: 80`);
    const migration = ["class CreateCities < ActiveRecord::Migration[8.1]", "  def change", "    create_table :cities do |t|", ...columns, "    end", "  end", "end"];
    expect(await numbers("/shop/db/migrate/20261201_create_cities.rb", migration)).toEqual([]);
    const schema = { fileName: "/shop/db/queue_schema.rb", source: "ActiveRecord::Schema[7.1].define(version: 1) do\nend\n", language: languageFromFileName("a.rb")! };
    expect((await analyzeProject([schema])).skipped).toHaveLength(1);
  });

  it("accepts settings whose name is on the same line", async () => {
    const settings = ["config.stretches = Rails.env.test? ? 1 : 12", "config.password_length = 6..128", "config.timeout_in = 30.minutes", 'threads_count = ENV.fetch("RAILS_MAX_THREADS", 3)', "threads 3, 5", 'port ENV.fetch("PORT", 3000)'];
    expect(await numbers("/shop/config/puma.rb", settings)).toEqual([]);
  });

  it("still flags the numbers of the logic", async () => {
    expect(await numbers("/shop/app/models/city.rb", ["def price", "  wait 45", "  total * 1.35", "  total > 45 ? 1 : 2", "end"])).toEqual(["HR004 45", "HR004 1.35", "HR004 45"]);
  });

  it("knows the half turn and the lists of coordinates", async () => {
    expect(await numbers("/shop/map.py", ["def radians(points, angle):", "    xs = [point.x for point in points]", "    return angle * math.pi / 180, xs"])).toEqual([]);
    expect(await numbers("/shop/map.py", ["def far(angle):", "    return angle > 180"])).toEqual(["HR004 180"]);
  });
});
