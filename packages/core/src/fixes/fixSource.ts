import { analyzeSource, type AnalyzeOptions } from "../analyze";
import { hasSyntaxError } from "../parser";
import { analyzableSource } from "../template";
import type { Fix, Issue, LanguageSpec } from "../types";
import { applyEdits, compatibleFixes } from "./edits";

export interface FixResult {
  source: string;
  /** One entry per fix applied, e.g. "HR005 line 12: Remove the comment that repeats the code". */
  applied: string[];
}

// One fix can open the way to another (merging two `if` can make the next merge possible):
// a few passes are enough in practice, and the limit guarantees the loop ends.
const MAX_PASSES = 10;

function describe(issue: Issue, fix: Fix): string {
  return `${issue.ruleId} line ${issue.start.row + 1}: ${fix.title}`;
}

/** Fixes of the requested safety level, at most one per issue, that do not overlap each other. */
function fixesToApply(issues: Issue[], includeStructural: boolean): [Issue, Fix][] {
  const candidates = issues.flatMap((issue): [Issue, Fix][] => {
    const fix = issue.fix;
    return fix && (fix.safety === "safe" || includeStructural) ? [[issue, fix]] : [];
  });
  const kept = new Set(compatibleFixes(candidates.map(([, fix]) => fix)));
  return candidates.filter(([, fix]) => kept.has(fix));
}

/**
 * Applies every safe fix to a source file, pass after pass, until nothing is left to fix. Each
 * fix is checked on its own: if the file would no longer parse, that fix is dropped and reported
 * nowhere, so the result is always valid code.
 */
export async function fixSource(
  source: string,
  language: LanguageSpec,
  options: AnalyzeOptions = {},
  includeStructural = false,
): Promise<FixResult> {
  let current = source;
  const applied: string[] = [];
  const rejected = new Set<string>();
  const startedBroken = await hasSyntaxError(analyzableSource(source, language), language);
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const issues = await analyzeSource(current, language, options);
    const fixes = fixesToApply(issues, includeStructural).filter(([issue, fix]) => !rejected.has(describe(issue, fix)));
    let changed = false;
    // Apply from the end of the file so earlier fixes keep their positions.
    for (const [issue, fix] of fixes.reverse()) {
      const attempt = applyEdits(current, fix.edits);
      if (!startedBroken && (await hasSyntaxError(analyzableSource(attempt, language), language))) {
        rejected.add(describe(issue, fix));
        continue;
      }
      current = attempt;
      applied.push(describe(issue, fix));
      changed = true;
    }
    if (!changed) {
      break;
    }
  }
  return { source: current, applied };
}
