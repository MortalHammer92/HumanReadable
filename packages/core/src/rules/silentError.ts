import { walk } from "../syntax";
import type { CodeNode, Issue, Rule } from "../types";

export const SILENT_ERROR_RULE_ID = "HR011";

const BODY_TYPES = new Set(["block", "statement_block", "compound_statement"]);
const NOTHING = new Set(["pass_statement", "ellipsis"]);
// In Python, ignoring one precise error (`except KeyError: pass`) is a common and clear habit.
const ANY_PYTHON_ERROR = /^except(\s*:|\s*\(?\s*(Base)?Exception\b)/;

function isNothing(statement: CodeNode): boolean {
  return NOTHING.has(statement.type) || (statement.type === "expression_statement" && statement.text === "...");
}

const IS_SILENT: Record<string, (node: CodeNode) => boolean> = {
  except_clause: (node) => {
    const body = node.namedChildren.find((child) => child.type === "block");
    return ANY_PYTHON_ERROR.test(node.text) && body !== undefined && body.namedChildren.every(isNothing);
  },
  catch_clause: (node) => {
    const body = node.namedChildren.find((child) => BODY_TYPES.has(child.type));
    // A comment inside counts as content: it is the explanation this rule asks for.
    return body !== undefined && body.namedChildren.length === 0;
  },
  rescue: (node) => node.namedChildren.every((child) => child.type === "exceptions" || child.type === "exception_variable"),
  catch_block: (node) => !node.namedChildren.some((child) => child.type === "statements"),
};

/**
 * HR011 silent-error: flags errors that are caught and ignored without a word. The reader cannot
 * tell whether it is on purpose, and AI tools often write it to make an error message go away.
 */
export function createSilentErrorRule(): Rule {
  return {
    id: SILENT_ERROR_RULE_ID,
    name: "silent-error",
    description: "An error that is ignored should say why.",
    check(root, { language, isTestFile }) {
      const issues: Issue[] = [];
      const lines = root.text.split("\n");
      for (const node of isTestFile ? [] : walk(root)) {
        const isSilent = IS_SILENT[node.type];
        if (!isSilent?.(node)) {
          continue;
        }
        const written = lines.slice(node.startPosition.row, node.endPosition.row + 1).join("\n");
        if (written.includes(language.lineCommentPrefix)) {
          continue;
        }
        const firstLine = node.text.split("\n")[0] ?? "";
        issues.push({
          ruleId: SILENT_ERROR_RULE_ID,
          ruleName: "silent-error",
          severity: "warning",
          message:
            "This error is caught and ignored without a word. A reader cannot tell whether it is on purpose: " +
            "handle it, or say in a comment why it can be ignored.",
          start: node.startPosition,
          end: { row: node.startPosition.row, column: node.startPosition.column + firstLine.trimEnd().length },
        });
      }
      return issues;
    },
  };
}
