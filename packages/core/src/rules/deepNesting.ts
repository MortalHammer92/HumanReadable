import { nestingFix } from "../fixes/nesting";
import { functionName, isTestBlockCallback } from "../syntax";
import type { CodeNode, Issue, LanguageSpec, Rule } from "../types";

export const DEEP_NESTING_RULE_ID = "HR002";
export const DEFAULT_MAX_NESTING_DEPTH = 3;

/** True when the node opens a new level of nesting (an `else if` only continues a chain). */
function opensNestingLevel(node: CodeNode, language: LanguageSpec): boolean {
  if (!language.nestingTypes.includes(node.type) || isTestBlockCallback(node)) {
    return false;
  }
  // Ruby's `rows.map { |row| row.total }` reads like an expression, not like a loop.
  if (node.type === "block" && node.startPosition.row === node.endPosition.row) {
    return false;
  }
  const parentType = node.parent?.type;
  return parentType === undefined || !language.elseIfWrapperTypes.includes(parentType);
}

/** Underlines only the keyword that opens the block (`if`, `for`, `while`…). */
function keywordRange(node: CodeNode): Pick<Issue, "start" | "end"> {
  const keyword = /^\w+/.exec(node.text)?.[0] ?? "";
  return {
    start: node.startPosition,
    end: { row: node.startPosition.row, column: node.startPosition.column + Math.max(keyword.length, 1) },
  };
}

/**
 * HR002 deep-nesting: flags code nested too deeply (an `if` inside a `for` inside an `if`…).
 * Depth is counted from the start of each function, so a callback starts again at zero.
 * Only the outermost block that goes past the limit is reported, not every block inside it.
 */
export function createDeepNestingRule(maxDepth: number = DEFAULT_MAX_NESTING_DEPTH): Rule {
  return {
    id: DEEP_NESTING_RULE_ID,
    name: "deep-nesting",
    description: `Code should not be nested more than ${maxDepth} levels deep.`,
    check(root, { language }) {
      const issues: Issue[] = [];

      const visit = (node: CodeNode, depth: number, scopeName: string, alreadyReported: boolean): void => {
        for (const child of node.namedChildren) {
          if (language.functionTypes.includes(child.type)) {
            visit(child, 0, `"${functionName(child)}"`, false);
            continue;
          }
          const childDepth = opensNestingLevel(child, language) ? depth + 1 : depth;
          const goesPastLimit = childDepth > maxDepth && childDepth > depth;
          if (goesPastLimit && !alreadyReported) {
            issues.push({
              ruleId: DEEP_NESTING_RULE_ID,
              ruleName: "deep-nesting",
              severity: "warning",
              message:
                `Code in ${scopeName} is nested ${childDepth} levels deep here (limit: ${maxDepth}). ` +
                "Deeply nested code is hard to follow: return early, or move the inner part into its own function.",
              ...keywordRange(child),
              excess: childDepth / maxDepth,
              fix: nestingFix(child, language, language.functionTypes),
            });
          }
          visit(child, childDepth, scopeName, alreadyReported || goesPastLimit);
        }
      };

      visit(root, 0, "top-level code", false);
      return issues;
    },
  };
}
