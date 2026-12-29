import { readComments } from "../comments";
import type { Issue, Rule } from "../types";

export const PLACEHOLDER_CODE_RULE_ID = "HR014";

// What is written in place of the real thing, in the words that AI tools use.
const SAYS_UNFINISHED = [
  /^(todo|fixme)?:?\s*(implement|add|insert|write|put) (your|(the )?(actual|real)) (\w+ )?(code|logic|implementation|call|query|request|data|here)\b/i,
  /^(todo|fixme):?\s*implement( this| me| it| later)?\.?$/i,
  /^(todo:?\s*)?not (yet )?implemented( yet)?\.?$/i,
  /\byour (own )?(code|logic|implementation) (goes )?here\b/i,
  /^\W*(the )?(rest|remainder) of (the|your) (code|implementation|function|file|logic)( (goes|is|remains|stays|here|unchanged)\b.*)?[.…]*$/i,
  /^\.{3}\s*(existing|other|previous|remaining|rest)\b/i,
  /\bin (a |the )?(real|actual|production)([- ]world)? (app|application|implementation|system|scenario|project|environment|setting)\b/i,
  /\b(mock|dummy|fake|placeholder|hard-?coded) (data|values?|response|results?|implementation|logic) (for now|until)\b/i,
  /^(for now|temporarily),? (we |i |just |simply )*(return|assume|simulate|mock|hard-?code|pretend)\b/i,
  /\breplace (this|it|these|with) (with )?(the |an? |your )?(actual|real) \w+/i,
  /^(simulate|pretend|mock) (an? |the )?(api|network|database|server|http|request|response)\b/i,
];

/**
 * HR014 placeholder-code: flags comments saying that the real code is missing: a fake answer for the
 * moment, an empty place to fill in. The code looks finished, and nobody knows that it is not. Code that
 * stops with "not implemented" is left alone: it says clearly that something is missing.
 */
export function createPlaceholderCodeRule(): Rule {
  return {
    id: PLACEHOLDER_CODE_RULE_ID,
    name: "placeholder-code",
    description: "Code that stands in for the real one should be finished, or say so clearly.",
    check(root, { language, isTestFile }) {
      if (isTestFile) {
        return [];
      }
      const unfinished = readComments(root, language).filter(({ lines }) => lines.some((line) => SAYS_UNFINISHED.some((pattern) => pattern.test(line))));
      return unfinished.map(({ first }): Issue => ({
        ruleId: PLACEHOLDER_CODE_RULE_ID,
        ruleName: "placeholder-code",
        severity: "warning",
        message:
          "This code stands in for the real one, and looks finished to anyone who does not read this line. " +
          "Write the real code, or make it fail clearly until it exists.",
        start: first.startPosition,
        end: first.endPosition,
      }));
    },
  };
}
