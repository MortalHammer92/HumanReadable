import { describe, expect, it } from "vitest";
import {
  agentPrompt,
  analyzeProject,
  buildStyleProfile,
  countNameHabits,
  fileScore,
  languageFromFileName,
  projectScore,
  toAgentTasks,
  type Issue,
  type NameHabits,
  type SourceFile,
} from "../src";

function sourceFile(fileName: string, lines: string[]): SourceFile {
  return { fileName, source: [...lines, ""].join("\n"), language: languageFromFileName(fileName)! };
}

const SHIPPING = [
  "def shipping_cost(order):",
  "    weight = order.weight",
  "    if weight > order.limit:",
  "        return order.base + weight * order.rate",
  "    if order.express:",
  "        return order.base + order.extra",
  "    return order.base",
];

// The same code as SHIPPING, with other names: a copy made by renaming.
const DELIVERY = [
  "def delivery_price(parcel):",
  "    mass = parcel.mass",
  "    if mass > parcel.maximum:",
  "        return parcel.start + mass * parcel.per_kilo",
  "    if parcel.urgent:",
  "        return parcel.start + parcel.bonus",
  "    return parcel.start",
];

describe("HR103 duplicate-code", () => {
  it("finds a function copied into another file under other names", async () => {
    const report = await analyzeProject([sourceFile("orders/shipping.py", SHIPPING), sourceFile("parcels/delivery.py", DELIVERY)]);
    const copies = report.files.flatMap((file) => file.issues.filter((issue) => issue.ruleId === "HR103"));
    expect(copies).toHaveLength(2);
    expect(copies[0]?.message).toContain('"delivery_price" in delivery.py (line 1)');
  });

  it("ignores test files and can be turned off", async () => {
    const files = [sourceFile("shipping.py", SHIPPING), sourceFile("tests/test_delivery.py", DELIVERY)];
    const inTests = await analyzeProject(files);
    expect(inTests.files.flatMap((file) => file.issues).filter((issue) => issue.ruleId === "HR103")).toEqual([]);
    const turnedOff = await analyzeProject([sourceFile("a.py", SHIPPING), sourceFile("b.py", DELIVERY)], { disabledRules: ["HR103"] });
    expect(turnedOff.files.flatMap((file) => file.issues).filter((issue) => issue.ruleId === "HR103")).toEqual([]);
  });
});

describe("scores", () => {
  const warning = { severity: "warning" } as Issue;
  const notice = { severity: "info" } as Issue;

  it("gives 100 to a file without issues and less for each issue", () => {
    expect(fileScore([], 200)).toBe(100);
    expect(fileScore([warning, notice], 100)).toBe(93);
    expect(fileScore([warning], 5)).toBe(90);
    expect(fileScore(Array.from({ length: 40 }, () => warning), 100)).toBe(0);
  });

  it("weighs bigger files more in the project score", () => {
    expect(projectScore([{ score: 100, lineTotal: 300 }, { score: 60, lineTotal: 100 }])).toBe(90);
    expect(projectScore([])).toBe(100);
  });
});

describe("style profile", () => {
  it("learns the naming style and the language of a project", async () => {
    const python = await countNameHabits("def calculer_prix(liste_produits):\n    prix_total = 0\n", languageFromFileName("a.py")!);
    expect(python).toEqual({ snakeCase: 3, camelCase: 0, french: 3, english: 0 });
    const many: NameHabits = { snakeCase: 2, camelCase: 8, french: 0, english: 1 };
    const profile = buildStyleProfile(new Map([["python", python], ["javascript", many]]));
    expect(profile).toEqual({ naming: { javascript: "camelCase" }, naturalLanguage: "french" });
  });
});

describe("agentPrompt", () => {
  it("writes one section per file, with what to do at each line", async () => {
    const report = await analyzeProject([sourceFile("price.py", ["def price(amount):", "    return amount * 1.35"])]);
    const prompt = agentPrompt(toAgentTasks("price.py", report.files[0]!.issues));
    expect(prompt).toContain("## price.py\n- Line 2: The number 1.35 has no name");
    expect(prompt).toContain("What to do: Move this number into a constant");
  });

  it("leaves out the last tasks when the text would be too long", async () => {
    const numbers = Array.from({ length: 40 }, (_unused, position) => `    price = amount * ${position + 3}.35`);
    const report = await analyzeProject([sourceFile("price.py", ["def price(amount):", ...numbers])]);
    const prompt = agentPrompt(toAgentTasks("price.py", report.files[0]!.issues), 3000);
    expect(prompt.length <= 3100).toBe(true);
    expect(prompt).toContain("more issues are left for another time.");
  });
});
