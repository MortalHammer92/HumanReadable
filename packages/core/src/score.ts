import type { Issue, Severity } from "./types";

// How much each issue costs. Warnings (long functions, deep nesting, copies) hurt reading more.
const PENALTY: Record<Severity, number> = { warning: 5, info: 2 };
// Penalties are counted per hundred lines; tiny files count as this many lines so one issue
// in a five-line file does not sink its score.
const LINES_PER_PENALTY_UNIT = 100;
const MIN_COUNTED_LINES = 50;
export const PERFECT_SCORE = 100;

/** A readability score from 0 to 100 for one file: 100 means no issue at all. */
export function fileScore(issues: readonly Issue[], lineTotal: number): number {
  const penalty = issues.reduce((sum, issue) => sum + PENALTY[issue.severity], 0);
  const penaltyPerUnit = (penalty * LINES_PER_PENALTY_UNIT) / Math.max(lineTotal, MIN_COUNTED_LINES);
  return Math.max(0, Math.round(PERFECT_SCORE - penaltyPerUnit));
}

/** The score of a whole project: the average of its files, where bigger files weigh more. */
export function projectScore(files: readonly { score: number; lineTotal: number }[]): number {
  const totalLines = files.reduce((sum, file) => sum + file.lineTotal, 0);
  if (totalLines === 0) {
    return PERFECT_SCORE;
  }
  const weighted = files.reduce((sum, file) => sum + file.score * file.lineTotal, 0);
  // Rounding must not hide the last issues: only a project without any gets the perfect score.
  const highest = files.every((file) => file.score === PERFECT_SCORE) ? PERFECT_SCORE : PERFECT_SCORE - 1;
  return Math.min(highest, Math.round(weighted / totalLines));
}
