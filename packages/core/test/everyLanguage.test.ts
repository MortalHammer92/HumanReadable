import { promises as fs } from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { analyzableSource, analyzeSource, fixSource, hasSyntaxError, LANGUAGES, languageFromFileName } from "../src";

// Each sample holds the same mistakes: nested ifs, a comment that repeats the code, a vague name,
// a magic number and, where the language has one naming style, a name in the wrong style.
const SAMPLES = path.join(__dirname, "samples");
const CODE_SAMPLES = [
  "finder.py", "finder.rb", "finder.js", "finder.ts", "finder.tsx", "Finder.java", "Finder.cs", "finder.php", "finder.go",
  "finder.c", "finder.cpp", "finder.mq5", "finder.rs", "Finder.kt", "Finder.swift",
];
const VIEW_SAMPLE = "finder.html.erb";

async function check(sample: string, lineEnding = "\n") {
  const source = (await fs.readFile(path.join(SAMPLES, sample), "utf8")).replace(/\r?\n/g, lineEnding);
  const language = languageFromFileName(sample)!;
  const options = { fileName: sample };
  const rulesOf = async (code: string) => (await analyzeSource(code, language, options)).map((issue) => issue.ruleId);
  const fixed = await fixSource(source, language, options);
  const broken = await hasSyntaxError(analyzableSource(fixed.source, language), language);
  return { before: await rulesOf(source), after: await rulesOf(fixed.source), broken, fixed };
}

describe("every language, from detection to correction", () => {
  it("has a sample for each supported language", () => {
    const covered = [...CODE_SAMPLES, VIEW_SAMPLE].map((sample) => languageFromFileName(sample)?.id).sort();
    expect(covered).toEqual(LANGUAGES.map((language) => language.id).sort());
  });

  for (const sample of CODE_SAMPLES) {
    it(`finds and fixes the problems of ${sample}`, async () => {
      const { before, after, broken } = await check(sample);
      for (const rule of ["HR002", "HR003", "HR004", "HR005"]) {
        expect(before).toContain(rule);
      }
      // The names and the numbers need a human (or an AI agent) to choose a good name.
      const leftOut = languageFromFileName(sample)?.fixesLeftOut?.includes("nesting") ? ["HR002"] : [];
      expect([...new Set(after)].sort()).toEqual([...leftOut, "HR003", "HR004"]);
      expect(broken).toBe(false);
    });
  }

  it("gives the same fixes in Windows files, and keeps their line endings", async () => {
    for (const sample of CODE_SAMPLES) {
      const unix = await check(sample);
      const windows = await check(sample, "\r\n");
      expect(windows.fixed.source).toBe(unix.fixed.source.replace(/\n/g, "\r\n"));
    }
  });

  it("reports the problems of an ERB view, and leaves its markup alone", async () => {
    const { before, broken, fixed } = await check(VIEW_SAMPLE);
    expect([...new Set(before)].sort()).toEqual(["HR002", "HR003", "HR004"]);
    expect(fixed.applied).toEqual([]);
    expect(broken).toBe(false);
  });
});
