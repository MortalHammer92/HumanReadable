// Tells the issues that a change added from the ones that were already there.
import { firstStatement } from "./diagnosis";
import type { Issue } from "./types";

/** What stays the same when the code around an issue moves or grows: its rule and the name it is about. */
export function issueIdentity(issue: Issue): string {
  const about = /"([^"]+)"/.exec(issue.message)?.[1] ?? firstStatement(issue.message);
  return `${issue.ruleId} ${about}`;
}

/** How many issues there are of each identity. */
export function countIdentities(issues: readonly Issue[]): Map<string, number> {
  const counts = new Map<string, number>();
  issues.forEach((issue) => counts.set(issueIdentity(issue), (counts.get(issueIdentity(issue)) ?? 0) + 1));
  return counts;
}

/** The issues that are not among the known ones. Two equal issues need to be known twice. */
export function issuesBeyond(known: ReadonlyMap<string, number>, issues: readonly Issue[]): Issue[] {
  const left = new Map(known);
  return issues.filter((issue) => {
    const count = left.get(issueIdentity(issue)) ?? 0;
    left.set(issueIdentity(issue), count - 1);
    return count <= 0;
  });
}

/** The issues of `after` that `before` did not have. */
export function addedIssues(before: readonly Issue[], after: readonly Issue[]): Issue[] {
  return issuesBeyond(countIdentities(before), after);
}
