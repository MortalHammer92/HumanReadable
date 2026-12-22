import { describe, expect, it } from "vitest";
import { analyzeProject, analyzeSource, languageFromFileName } from "@humanreadable/core";
import { cleanupView, fileView, fixPreview, projectView } from "../src/panelState";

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

  it("groups the cleanup plan and leaves out empty groups", () => {
    const view = cleanupView("/shop", [{ confidence: "safe", kind: "file", fileName: "/shop/old.py", reason: "no file imports it" }]);
    expect(view.safeCount).toBe(1);
    expect(view.groups.map((group) => group.label)).toEqual(["Safe to remove"]);
  });
});
