import { functionHeaderRange, functionName, lineCount, walk } from "../syntax";
import type { CodeNode, Issue, Rule } from "../types";

export const LONG_FUNCTION_RULE_ID = "HR001";

// Test frameworks group tests in callbacks like `describe("cart", () => { ... })`: their length
// comes from the number of tests inside, not from tangled logic.
const TEST_BLOCK_CALL = /^(describe|context|suite|it|test)(\.\w+)?$/;

/** True for an anonymous function passed straight to `describe`, `it`, `test`… */
function isTestBlockCallback(node: CodeNode): boolean {
  const callee = node.parent?.parent?.childForFieldName("function");
  return node.childForFieldName("name") === null && Boolean(callee && TEST_BLOCK_CALL.test(callee.text));
}
export const DEFAULT_MAX_FUNCTION_LINES = 40;

/**
 * HR001 long-function: flags functions that are too long to keep in mind at once.
 * AI tools often produce one big function where a person would write several small ones.
 */
export function createLongFunctionRule(maxLines: number = DEFAULT_MAX_FUNCTION_LINES): Rule {
  return {
    id: LONG_FUNCTION_RULE_ID,
    name: "long-function",
    description: `Functions should not be longer than ${maxLines} lines.`,
    check(root, { language }) {
      const issues: Issue[] = [];
      for (const node of walk(root)) {
        if (!language.functionTypes.includes(node.type) || isTestBlockCallback(node)) {
          continue;
        }
        const length = lineCount(node);
        if (length <= maxLines) {
          continue;
        }
        const { start, end } = functionHeaderRange(node);
        issues.push({
          ruleId: LONG_FUNCTION_RULE_ID,
          ruleName: "long-function",
          severity: "warning",
          message:
            `Function "${functionName(node)}" is ${length} lines long (limit: ${maxLines}). ` +
            "A reader has to keep all of it in mind at once: split it into smaller functions with clear names.",
          start,
          end,
        });
      }
      return issues;
    },
  };
}
