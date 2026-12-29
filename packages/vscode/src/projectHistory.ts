// The score of the project day after day, kept by VS Code outside the project, to draw its curve.
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { CACHE_FORMAT } from "@humanreadable/core";

export interface ScorePoint {
  /** Day of the analysis: 2026-12-29. */
  day: string;
  score: number;
  issueTotal: number;
}

interface SavedPoint extends ScorePoint {
  /** Settings and rules of the analysis: scores counted differently must not be compared. */
  measure: string;
}

const MAX_SAVED_DAYS = 365;
const DAY_LENGTH = "2026-12-29".length;

/** Identifies how the score is counted: the same settings and the same version of the rules. */
export function measureOf(settings: unknown): string {
  return createHash("sha1").update(CACHE_FORMAT).update(JSON.stringify(settings)).digest("hex");
}

/** Adds the score of today, which replaces an earlier one of the same day. Gives back the points that can be compared with it. */
export function withToday(saved: readonly SavedPoint[], today: SavedPoint): SavedPoint[] {
  const others = saved.filter((point) => point.day !== today.day || point.measure !== today.measure);
  return [...others, today].slice(-MAX_SAVED_DAYS);
}

/** Records the score of an analysis, and gives back the curve so far. */
export async function recordScore(historyFile: string, report: { score: number; issueTotal: number }, measure: string, now: Date): Promise<ScorePoint[]> {
  const saved = await fs.readFile(historyFile, "utf8").then((text) => JSON.parse(text) as SavedPoint[]).catch(() => []);
  const today = { day: now.toISOString().slice(0, DAY_LENGTH), score: report.score, issueTotal: report.issueTotal, measure };
  const points = withToday(Array.isArray(saved) ? saved : [], today);
  await fs.mkdir(path.dirname(historyFile), { recursive: true });
  await fs.writeFile(historyFile, JSON.stringify(points));
  return points.filter((point) => point.measure === measure).map(({ measure: _same, ...point }) => point);
}
