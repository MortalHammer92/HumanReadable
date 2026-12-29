import { analyzeSource, type AnalyzeOptions } from "../analyze";
import { isProtected } from "../config";
import { hasSyntaxError } from "../parser";
import { analyzableSource } from "../template";
import type { Fix, Issue, LanguageSpec, Point } from "../types";
import { applyEdits } from "./edits";
import { keepsProgram } from "./safety";

export interface FixResult {
  source: string;
  /** One entry per fix applied, e.g. "HR005 line 12: Remove the comment that repeats the code". */
  applied: string[];
}

// One fix can open the way to another, and fixes in the same place wait for the next pass. Real
// files need a few passes; the limit guarantees the loop ends.
const MAX_PASSES = 100;

function comparePoints(first: Point, second: Point): number {
  return first.row - second.row || first.column - second.column;
}

/** From the first to the last character a fix touches. */
function reachOf(fix: Fix): { start: Point; end: Point } {
  const starts = fix.edits.map((edit) => edit.start).sort(comparePoints);
  const ends = fix.edits.map((edit) => edit.end).sort(comparePoints);
  return { start: starts[0]!, end: ends[ends.length - 1]! };
}

function describe(issue: Issue, fix: Fix): string {
  return `${issue.ruleId} line ${issue.start.row + 1}: ${fix.title}`;
}

/**
 * Fixes of the requested safety level, last one first. Two renames in the same function have their
 * edits mixed together: only fixes whose whole reach is apart can be applied one after the other.
 */
function fixesToApply(issues: readonly Issue[], isAllowed: (issue: Issue, fix: Fix) => boolean): [Issue, Fix][] {
  const chosen: [Issue, Fix][] = [];
  for (const issue of issues) {
    const fix = issue.fix;
    if (!fix || fix.edits.length === 0 || !isAllowed(issue, fix)) {
      continue;
    }
    const reach = reachOf(fix);
    const isApart = chosen.every(([, other]) => {
      const taken = reachOf(other);
      return comparePoints(reach.end, taken.start) <= 0 || comparePoints(taken.end, reach.start) <= 0;
    });
    if (isApart) {
      chosen.push([issue, fix]);
    }
  }
  return chosen.sort(([, first], [, second]) => comparePoints(reachOf(second).start, reachOf(first).start));
}

interface ProvenFixes {
  source: string;
  applied: string[];
  refused: string[];
}

/**
 * Applies fixes of one rule that are apart from each other. All together first, which is fast; if
 * the result is not proven, in two halves, down to the single fix to refuse.
 */
async function applyProven(source: string, fixes: readonly [Issue, Fix][], language: LanguageSpec): Promise<ProvenFixes> {
  const attempt = fixes.reduce((text, [, fix]) => applyEdits(text, fix.edits), source);
  const described = fixes.map(([issue, fix]) => describe(issue, fix));
  const isValid = !(await hasSyntaxError(analyzableSource(attempt, language), language));
  if (isValid && (await keepsProgram(fixes[0]![0].ruleId, source, attempt, language, fixes.length))) {
    return { source: attempt, applied: described, refused: [] };
  }
  if (fixes.length === 1) {
    return { source, applied: [], refused: described };
  }
  const middle = Math.ceil(fixes.length / 2);
  // The fixes come last one first, so the second half is still at its original place.
  const first = await applyProven(source, fixes.slice(0, middle), language);
  const second = await applyProven(first.source, fixes.slice(middle), language);
  return { source: second.source, applied: [...first.applied, ...second.applied], refused: [...first.refused, ...second.refused] };
}

/**
 * Applies every safe fix to a source file, pass after pass, until nothing is left to fix. Each
 * fix is checked on its own: if the file would no longer parse, or would no longer say the same
 * thing, that fix is dropped. A file that cannot be parsed to begin with, or that is protected, is left alone.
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
  if (isProtected(options.fileName, options) || (await hasSyntaxError(analyzableSource(source, language), language))) {
    return { source, applied };
  }
  const isAllowed = (issue: Issue, fix: Fix): boolean => (fix.safety === "safe" || includeStructural) && !rejected.has(describe(issue, fix));
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const fixes = fixesToApply(await analyzeSource(current, language, options), isAllowed);
    // One rule per pass: each rule makes its own promise about what stays the same.
    const ruleId = fixes[0]?.[0].ruleId;
    const batch = fixes.filter(([issue]) => issue.ruleId === ruleId);
    if (batch.length === 0) {
      break;
    }
    const proven = await applyProven(current, batch, language);
    current = proven.source;
    applied.push(...proven.applied);
    proven.refused.forEach((refused) => rejected.add(refused));
  }
  return { source: current, applied };
}

/** Checks one fix the same way before it is applied alone, from a light bulb or a button. */
export async function isProvenFix(source: string, issue: Issue, language: LanguageSpec): Promise<boolean> {
  return issue.fix !== undefined && (await applyProven(source, [[issue, issue.fix]], language)).applied.length === 1;
}
