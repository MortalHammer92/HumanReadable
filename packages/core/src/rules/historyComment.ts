import { readComments } from "../comments";
import type { Rule } from "../types";

export const HISTORY_COMMENT_RULE_ID = "HR013";

// What a comment about the last change starts with, instead of saying what the code is for.
const TELLS_A_CHANGE = [
  /^(changed|updated|switched|migrated|renamed|refactored|rewritten|simplified|reverted)\b.*\b(from|to|into)\b/i,
  /^replaced\b.*\b(with|by)\b/i,
  /^(fixed|corrected|resolved)\s+(a |an |the |this )?(\w+ )?(bug|issue|error|problem|crash|typo|warning)\b/i,
  /^now (uses|using|returns|handles|supports|accepts|calls|works|includes)\b/i,
  /^(previously|formerly)\b/i,
  /^(old|new|updated|improved|fixed|refactored) (code|version|logic|implementation|approach)\b/i,
  /^(removed|added|deleted) .*\b(from (the )?previous|in this (version|change))\b/i,
  /\b((as|like) (you|the user) (requested|asked)|per your request|as requested)\b/i,
];
// The history matters when it explains the present: a reason, an outside system, a version to support.
const GIVES_A_REASON = /\b(because|since|so that|avoid|prevent|otherwise|compat\w*|due to|in order to|needed|required?|must|should|deprecated|backport\w*|upstream|issue ?#|#\d+|https?:|if|when|until|instead of)\b/i;
const MAX_LINES = 3;

/**
 * HR013 history-comment: flags comments that tell what was changed instead of what the code does.
 * AI tools write them for the person they are answering; the next reader never saw the earlier version.
 */
export function createHistoryCommentRule(): Rule {
  return {
    id: HISTORY_COMMENT_RULE_ID,
    name: "history-comment",
    description: "Comments should explain the code as it is, not how it changed.",
    check(root, { language }) {
      return readComments(root, language)
        .filter(({ lines }) => lines.length <= MAX_LINES)
        .filter(({ lines }) => TELLS_A_CHANGE.some((pattern) => pattern.test(lines.join(" "))) && !GIVES_A_REASON.test(lines.join(" ")))
        .map(({ first, last }) => ({
          ruleId: HISTORY_COMMENT_RULE_ID,
          ruleName: "history-comment",
          severity: "info" as const,
          message:
            "This comment tells how the code changed, not what it does now. A new reader never saw the earlier version: " +
            "explain the code as it is, and leave the history to git.",
          start: first.startPosition,
          end: first === last ? first.endPosition : last.endPosition,
        }));
    },
  };
}
