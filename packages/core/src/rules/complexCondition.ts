import { walk } from "../syntax";
import type { CodeNode, Issue, Rule } from "../types";

export const COMPLEX_CONDITION_RULE_ID = "HR008";
// `a and b and c` reads like a list. With "and" and "or" together, the reader has to work out which goes first.
const MAX_SIMPLE_PARTS = 7;
const MAX_MIXED_PARTS = 4;

const LOGICAL_TYPES = new Set(["binary_expression", "binary", "boolean_operator", "conjunction_expression", "disjunction_expression"]);
const TRANSPARENT_TYPES = /^(parenthesized_\w+|not_operator|unary|unary_\w+|prefix_\w+|tuple_expression|condition|condition_clause)$/;
const OPERATORS = new Map([["&&", "and"], ["and", "and"], ["||", "or"], ["or", "or"]]);

/** The operator between the two sides of a logical expression, or undefined for a sum, a comparison… */
function operatorOf(node: CodeNode): string | undefined {
  const [first, last] = [node.namedChildren[0], node.namedChildren[node.namedChildren.length - 1]];
  if (!LOGICAL_TYPES.has(node.type) || !first || !last || node.namedChildren.length < 2) {
    return undefined;
  }
  const between = node.text.slice(first.text.length, node.text.length - last.text.length);
  return OPERATORS.get(/&&|\|\||\b(?:and|or)\b/.exec(between)?.[0] ?? "");
}

interface Condition {
  partCount: number;
  operators: Set<string>;
}

function readCondition(node: CodeNode, condition: Condition): Condition {
  const operator = operatorOf(node);
  const onlyChild = node.namedChildren.length === 1 ? node.namedChildren[0] : undefined;
  if (operator) {
    condition.operators.add(operator);
    node.namedChildren.forEach((side) => readCondition(side, condition));
  } else if (onlyChild && TRANSPARENT_TYPES.test(node.type)) {
    readCondition(onlyChild, condition);
  } else {
    condition.partCount += 1;
  }
  return condition;
}

/** True when the expression is a side of a larger condition, which is judged as a whole. */
function isPartOfCondition(node: CodeNode): boolean {
  let parent = node.parent;
  while (parent && TRANSPARENT_TYPES.test(parent.type)) {
    parent = parent.parent;
  }
  return parent !== null && operatorOf(parent) !== undefined;
}

/**
 * HR008 complex-condition: flags conditions that combine many parts, which a reader has to evaluate
 * in their head. A variable or a small function with a clear name says what the whole condition means.
 */
export function createComplexConditionRule(): Rule {
  return {
    id: COMPLEX_CONDITION_RULE_ID,
    name: "complex-condition",
    description: "Conditions should not combine too many parts.",
    check(root) {
      const issues: Issue[] = [];
      for (const node of walk(root)) {
        if (operatorOf(node) === undefined || isPartOfCondition(node)) {
          continue;
        }
        const { partCount, operators } = readCondition(node, { partCount: 0, operators: new Set() });
        const isMixed = operators.size > 1;
        const limit = isMixed ? MAX_MIXED_PARTS : MAX_SIMPLE_PARTS;
        if (partCount <= limit) {
          continue;
        }
        const firstLine = node.text.split("\n")[0] ?? "";
        issues.push({
          ruleId: COMPLEX_CONDITION_RULE_ID,
          ruleName: "complex-condition",
          severity: "warning",
          message:
            `This condition combines ${partCount} parts${isMixed ? " with both \"and\" and \"or\"" : ""} (limit: ${limit}). ` +
            "Give a name to the whole, or to its groups, in variables or a small function: the code then says what is being checked.",
          excess: partCount / limit,
          start: node.startPosition,
          end: { row: node.startPosition.row, column: node.startPosition.column + firstLine.trimEnd().length },
        });
      }
      return issues;
    },
  };
}
