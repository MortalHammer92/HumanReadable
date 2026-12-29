// Thousands of issues often come from a few habits: the same short name or the same number, everywhere.
import type { FileReport } from "./project";
import type { Issue } from "./types";

/** One name or number behind many issues: a single decision settles them all. */
export interface Cause {
  ruleId: string;
  /** The name or the number, as written in the code. */
  subject: string;
  count: number;
  fileCount: number;
  /** Where to see one of them. */
  example: { fileName: string; line: number };
}

// Below this, looking at each issue is as quick as deciding for all of them.
const MIN_REPETITIONS = 5;
const NAME_RULES = new Set(["HR003", "HR101"]);
const NUMBER_RULE = "HR004";

function subjectOf(issue: Issue): string | undefined {
  if (issue.ruleId === NUMBER_RULE) {
    return /^The number (\S+) /.exec(issue.message)?.[1];
  }
  return NAME_RULES.has(issue.ruleId) ? /"([^"]+)"/.exec(issue.message)?.[1] : undefined;
}

/** The names and numbers that come back the most, most frequent first. Copies and protected files do not count. */
export function commonCauses(files: readonly FileReport[], limit: number): Cause[] {
  const causes = new Map<string, Cause & { lastFile: string }>();
  for (const file of files.filter(({ isCopy, isProtected }) => !isCopy && !isProtected)) {
    for (const issue of file.issues) {
      const subject = subjectOf(issue);
      if (subject === undefined) {
        continue;
      }
      const key = `${issue.ruleId} ${subject}`;
      const example = { fileName: file.fileName, line: issue.start.row + 1 };
      const cause = causes.get(key) ?? { ruleId: issue.ruleId, subject, count: 0, fileCount: 0, example, lastFile: "" };
      cause.count += 1;
      cause.fileCount += cause.lastFile === file.fileName ? 0 : 1;
      cause.lastFile = file.fileName;
      causes.set(key, cause);
    }
  }
  return [...causes.values()]
    .filter((cause) => cause.count >= MIN_REPETITIONS)
    .sort((first, second) => second.count - first.count)
    .slice(0, limit)
    .map(({ lastFile: _counted, ...cause }) => cause);
}

/** What to add to the settings to accept a cause, or undefined when the settings have no list for its rule. */
export function acceptedFrom({ ruleId, subject }: Pick<Cause, "ruleId" | "subject">): string | number | undefined {
  if (ruleId === NUMBER_RULE) {
    const parsed = Number(subject.replace(/_/g, ""));
    return Number.isNaN(parsed) ? undefined : parsed;
  }
  return ruleId === "HR003" ? subject : undefined;
}
