import { describe, expect, it } from "vitest";
import { analyzeSource, languageFromFileName } from "../src";

/** Code that people write well must not be reported: each case comes from a false alarm on a known project. */
async function reported(fileName: string, lines: string[], ruleId: string): Promise<string[]> {
  const issues = await analyzeSource([...lines, ""].join("\n"), languageFromFileName(fileName)!);
  return issues.filter((issue) => issue.ruleId === ruleId).map((issue) => issue.message.split(/ (?=has|is|only|mixes)/)[0] ?? "");
}

describe("numbers that need no name", () => {
  it("accepts tables, named calculations, shifts, masks, statuses and permissions", async () => {
    const lines = [
      "KEYS = {404: 'Not found', 503: 'Busy'}",
      "MOVES = [27, 91, 49, 126]",
      "BUFFER = 1024 * 1024 if WINDOWS else 64 * 1024",
      "day = 24 * 60 * 60",
      "high = (word >> 24) & 0xff",
      "if response.status_code == 404:",
      "    os.chmod(path, 0o755)",
    ];
    expect(await reported("table.py", lines, "HR004")).toEqual([]);
    expect(await reported("table.go", ["package main", "var gammas = [3]int{17, 3312, 2761}", "const Limit = 4 << 20"], "HR004")).toEqual([]);
    expect(await reported("speed.ts", ["const fast = { upload: ((750 * 1000) / 8) * 0.9 };", "const { timeout = 30000 } = options;"], "HR004")).toEqual([]);
  });

  it("still reports the ones hidden in the logic", async () => {
    expect(await reported("price.py", ["total = price * 1.2", "if days > 30:", "    pay(price, 45)"], "HR004")).toEqual(["The number 1.2", "The number 30", "The number 45"]);
  });
});

describe("names that follow a custom", () => {
  it("accepts short names in small functions, not as parameters that callers read", async () => {
    const lines = ["def area(rows):", "    tb = rows[0]", "    return tb.width", "def scale(qz, factor):", "    return qz * factor"];
    expect(await reported("area.py", lines, "HR003")).toEqual(['"qz"']);
  });

  it("accepts Go receivers and type parameters, and numbers that belong to a name", async () => {
    const lines = ["package shop", "func (ct *Cart) Total() int { return ct.total }", "func Max[K comparable, V1 any](first K) {}"];
    expect(await reported("cart.go", lines, "HR003")).toEqual([]);
    expect(await reported("cart.go", lines, "HR101")).toEqual([]);
    expect(await reported("load.py", ["def load_tuple3(source):", "    pass"], "HR003")).toEqual([]);
    expect(await reported("load.py", ["def load_page(source):", "    pass", "def load_page2(source):", "    pass"], "HR003")).toEqual(['"load_page2"']);
  });

  it("accepts names chosen elsewhere: parents, visitors, aliases", async () => {
    const lines = [
      "Rows = list[Row]",
      "class Canvas(Widget):",
      "    def paintEvent(self, event):",
      "        pass",
      "    def visit_ClassDef(self, node):",
      "        pass",
      "class Alone:",
      "    def drawAll(self):",
      "        pass",
    ];
    expect(await reported("canvas.py", lines, "HR101")).toEqual(['"drawAll"']);
  });
});

describe("comments that help", () => {
  it("accepts titles, examples of values and documentation", async () => {
    const lines = ["### Decoding map", "decoding_map = {}", "# flags", "flags = 0", "tag = tag[2:]  # '{}tag' == 'tag'", "# Load the cart.", "def load_cart():", "    pass"];
    expect(await reported("maps.py", lines, "HR005")).toEqual([]);
  });
});

describe("the length of a function", () => {
  it("leaves out documentation, comments, blank lines and the functions defined inside", async () => {
    const body = Array.from({ length: 30 }, (_, position) => `    step_${position}()`);
    const documented = ["def run():", '    """Runs.', ...Array.from({ length: 20 }, () => "    More."), '    """', ...body];
    expect(await reported("run.py", documented, "HR001")).toEqual([]);
    const inner = ["    def helper():", ...Array.from({ length: 30 }, (_, position) => `        part_${position}()`)];
    expect(await reported("run.py", ["def run():", ...inner, ...body], "HR001")).toEqual([]);
    expect(await reported("run.py", ["def run():", ...body, ...body], "HR001")).toEqual(['Function "run"']);
  });
});
