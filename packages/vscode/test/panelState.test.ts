import { describe, expect, it } from "vitest";
import { analyzeProject, analyzeSource, languageFromFileName } from "@humanreadable/core";
import { withToday } from "../src/projectHistory";
import { cleanupView, fileView, fixPreview, projectView, withLiveFile } from "../src/panelState";

const SOURCE = [
  "def editors(users):",
  "    found = []",
  "    for user in users:",
  "        if user.active:",
  "            if user.admin:",
  "                if user.verified:",
  "                    found.append(user)",
  "    # return found",
  "    return found",
  "",
  "",
  "def price(amount):",
  "    return amount * 1.35",
  "",
].join("\n");

const language = languageFromFileName("editors.py")!;

describe("the file tab", () => {
  it("announces the score after the safe fixes, and what is left", async () => {
    const issues = await analyzeSource(SOURCE, language, {});
    const view = await fileView({ name: "editors.py", version: 1, source: SOURCE, language }, issues, {});
    expect(view.issueTotal).toBe(3);
    expect(view.safeFixCount).toBe(2);
    expect(view.leftAfterFix).toBe(1);
    expect(view.scoreAfterFix > view.score).toBe(true);
    const magicNumber = view.issues.find((issue) => issue.title === "Magic numbers")!;
    expect(magicNumber.code).toBe("return amount * 1.35");
    expect(magicNumber.fixTitle).toBeUndefined();
  });

  it("previews only the lines a fix changes", async () => {
    const issues = await analyzeSource(SOURCE, language, {});
    const comment = issues.find((issue) => issue.ruleId === "HR005")!;
    expect(fixPreview(SOURCE, comment.fix!)).toEqual({ before: ["# return found"], after: [] });
  });
});

describe("the project and cleanup tabs", () => {
  it("counts the issues of each file by rule, with paths from the project folder", async () => {
    const report = await analyzeProject([{ fileName: "/shop/users/editors.py", source: SOURCE, language }]);
    const view = projectView("/shop", report, report.files);
    expect(view.name).toBe("shop");
    expect(view.quickFixes).toBe(2);
    expect(view.files[0]!.path).toBe("users/editors.py");
    expect(view.files[0]!.rules).toEqual({ HR002: 1, HR004: 1, HR005: 1 });
  });

  it("starts with a short goal and what comes back the most", async () => {
    const files = [1, 2, 3].map((position) => ({ fileName: `/shop/price_${position}.py`, source: `${SOURCE}\n\ndef tax(amount):\n    return amount * 1.35\n`, language }));
    const report = await analyzeProject(files);
    const view = projectView("/shop", report, report.files);
    expect(view.steps[0]!.title).toBe("Deep nesting");
    expect([view.steps[0]!.path, view.steps[0]!.line]).toEqual(["price_1.py", 6]);
    expect(view.causes).toEqual([
      { subject: "1.35", title: "Magic numbers", count: 6, fileCount: 3, path: "price_1.py", line: 13, accept: 1.35 },
    ]);
  });

  it("follows a file while it is being corrected", async () => {
    const report = await analyzeProject([{ fileName: "/shop/editors.py", source: SOURCE, language }]);
    const corrected = SOURCE.replace("1.35", "VAT_RATE");
    const live = withLiveFile(report, "/shop/editors.py", await analyzeSource(corrected, language, {}), corrected.split("\n").length)!;
    expect([report.issueTotal, live.issueTotal]).toEqual([3, 2]);
    expect(live.score > report.score).toBe(true);
    expect(withLiveFile(live, "/shop/editors.py", live.files[0]!.issues, 14)).toBeUndefined();
    expect(withLiveFile(live, "/shop/other.py", [], 1)).toBeUndefined();
  });

  it("groups the cleanup plan and leaves out empty groups", () => {
    const view = cleanupView("/shop", [{ confidence: "safe", kind: "file", fileName: "/shop/old.py", reason: "no file imports it" }]);
    expect(view.safeCount).toBe(1);
    expect(view.groups.map((group) => group.label)).toEqual(["Safe to remove"]);
    expect(view.safeKeys).toEqual(["file old.py "]);
  });
});

describe("the curve of the score", () => {
  it("keeps one point per day, and only compares scores counted the same way", () => {
    const point = (day: string, score: number, measure = "a") => ({ day, score, issueTotal: 1, measure });
    const saved = [point("2026-12-01", 60), point("2026-12-02", 70), point("2026-12-02", 40, "b")];
    expect(withToday(saved, point("2026-12-02", 75)).map(({ score }) => score)).toEqual([60, 40, 75]);
  });
});
