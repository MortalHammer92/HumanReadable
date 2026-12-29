// A short list of corrections, instead of thousands of issues: the ones that would help readers the most.
import * as path from "node:path";
import { fileReach } from "./priority";
import type { FileReport } from "./project";
import type { Issue } from "./types";

export interface NextStep {
  file: FileReport;
  issue: Issue;
}

// The structure of the code (long, nested, copied) slows readers down much more than one name or one number.
const WEIGHTS = { warning: 1, info: 0.1 };
// Splitting a whole file is a big job: a step should fit in a short sitting.
const LONG_FILE_EASE = 0.3;
// Several files improve at once, instead of a single one being rewritten.
const STEPS_PER_FILE = 2;

function weightOf(issue: Issue): number {
  const ease = issue.ruleId === "HR007" ? LONG_FILE_EASE : 1;
  return WEIGHTS[issue.severity] * (issue.excess ?? 1) * ease;
}

/** Two copies of a function, or of a block of HTML, each have an issue about the other one: a single step settles both. */
function copyKey(file: FileReport, issue: Issue): string | undefined {
  if (issue.ruleId === "HR104") {
    const otherPlace = / in (\S+) \(line (\d+)\)/.exec(issue.message);
    const place = `${path.basename(file.fileName)}:${issue.start.row + 1}`;
    return otherPlace ? [place, `${otherPlace[1]}:${otherPlace[2]}`].sort().join(" ") : undefined;
  }
  const [own, other] = [...issue.message.matchAll(/"([^"]+)"/g)].map(([, name = ""]) => name);
  return issue.ruleId === "HR103" && own && other ? [own, other].sort().join(" ") : undefined;
}

/** The `count` corrections to make first. Copies of the project and protected files are never proposed. */
export function nextSteps(files: readonly FileReport[], count: number): NextStep[] {
  const candidates = files
    .filter((file) => !file.isCopy && !file.isProtected)
    .flatMap((file) => {
      const reach = fileReach(file);
      return file.issues.map((issue) => ({ file, issue, gain: weightOf(issue) * reach }));
    })
    .sort((first, second) => second.gain - first.gain);
  const steps: NextStep[] = [];
  const stepsByFile = new Map<string, number>();
  const settledCopies = new Set<string>();
  for (const { file, issue } of candidates) {
    const key = copyKey(file, issue);
    const taken = stepsByFile.get(file.fileName) ?? 0;
    if (steps.length === count) {
      break;
    }
    if (taken === STEPS_PER_FILE || (key !== undefined && settledCopies.has(key))) {
      continue;
    }
    if (key !== undefined) {
      settledCopies.add(key);
    }
    stepsByFile.set(file.fileName, taken + 1);
    steps.push({ file, issue });
  }
  return steps;
}
