import type { CodeNode, Point } from "./types";

/** Visits a node and all the nodes inside it, parents before children. */
export function* walk(node: CodeNode): Generator<CodeNode> {
  yield node;
  for (const child of node.namedChildren) {
    yield* walk(child);
  }
}

/** Number of lines a node spans, counting its first and last line. */
export function lineCount(node: CodeNode): number {
  return node.endPosition.row - node.startPosition.row + 1;
}

// Nodes that give their name to an anonymous function stored in them,
// e.g. `const total = () => ...` or `{ total: function () { ... } }`.
const NAMING_PARENTS: Record<string, string> = {
  variable_declarator: "name",
  pair: "key",
  assignment_expression: "left",
  public_field_definition: "name",
  assignment: "left",
};

/** Finds the node that holds a function's name: its own name, or the variable or key it is stored in. */
function functionNameNode(node: CodeNode): CodeNode | null {
  const ownName = node.childForFieldName("name");
  if (ownName) {
    return ownName;
  }
  // C and C++ wrap the name in declarators; Kotlin puts it first, without saying that it is the name.
  let declarator = node.childForFieldName("declarator");
  while (declarator?.childForFieldName("declarator")) {
    declarator = declarator.childForFieldName("declarator");
  }
  const kotlinName = node.type === "function_declaration" ? node.namedChildren.find((child) => child.type === "simple_identifier") : undefined;
  if (declarator?.type.endsWith("identifier") || kotlinName) {
    return declarator ?? kotlinName ?? null;
  }
  const parent = node.parent;
  const nameField = parent ? NAMING_PARENTS[parent.type] : undefined;
  return parent && nameField ? parent.childForFieldName(nameField) : null;
}

/** Returns the name a reader would use for a function, or "anonymous function". */
export function functionName(node: CodeNode): string {
  return functionNameNode(node)?.text ?? "anonymous function";
}

/** Range to underline for a function: its name if it has one, otherwise its first line. */
export function functionHeaderRange(node: CodeNode): { start: Point; end: Point } {
  const nameNode = functionNameNode(node);
  if (nameNode) {
    return { start: nameNode.startPosition, end: nameNode.endPosition };
  }
  const firstLine = node.text.split("\n")[0] ?? "";
  return {
    start: node.startPosition,
    end: { row: node.startPosition.row, column: node.startPosition.column + firstLine.length },
  };
}

// Test frameworks group tests in blocks like `describe("cart", () => { ... })` or RSpec's
// `describe "cart" do ... end`: their size comes from the number of tests inside, not from logic.
const TEST_BLOCK_CALL = /^(describe|context|suite|it|test|specify|feature|scenario)(\.\w+)?$/;

/** True for the anonymous function or block given straight to `describe`, `it`, `test`… */
export function isTestBlockCallback(node: CodeNode): boolean {
  if (node.childForFieldName("name") !== null) {
    return false;
  }
  // JavaScript passes the callback inside the call's arguments; Ruby attaches the block to the call.
  for (const call of [node.parent, node.parent?.parent]) {
    const callee = call?.childForFieldName("function") ?? call?.childForFieldName("method");
    if (callee && TEST_BLOCK_CALL.test(callee.text)) {
      return true;
    }
  }
  return false;
}

/** Same node? web-tree-sitter creates a new object each time a node is read, so compare positions. */
export function sameNode(candidate: CodeNode | null | undefined, target: CodeNode): boolean {
  return (
    candidate !== null &&
    candidate !== undefined &&
    candidate.type === target.type &&
    candidate.startPosition.row === target.startPosition.row &&
    candidate.startPosition.column === target.startPosition.column
  );
}
