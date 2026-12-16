/** A position in a file. Rows and columns are zero-based, like in Tree-sitter and VS Code. */
export interface Point {
  row: number;
  column: number;
}

/**
 * The small part of a syntax tree node that the rules need.
 * Tree-sitter nodes have this shape, and tests can build plain objects with it too.
 */
export interface CodeNode {
  type: string;
  text: string;
  startPosition: Point;
  endPosition: Point;
  parent: CodeNode | null;
  namedChildren: CodeNode[];
  childForFieldName(fieldName: string): CodeNode | null;
}

export type Severity = "info" | "warning";

/** One readability problem found in a file. */
export interface Issue {
  ruleId: string;
  ruleName: string;
  severity: Severity;
  message: string;
  start: Point;
  end: Point;
}

export type LanguageId = "python" | "javascript" | "typescript" | "tsx";

/**
 * Everything the engine needs to know about one programming language.
 * Rules only use these generic lists, so adding a language means adding one entry here.
 */
export interface LanguageSpec {
  id: LanguageId;
  displayName: string;
  extensions: string[];
  /** Grammar file name inside the tree-sitter-wasms package. */
  wasmFile: string;
  /** Node types that define a function or a method. */
  functionTypes: string[];
  /** Node types that open one more level of nesting: conditions, loops, try blocks… */
  nestingTypes: string[];
  /**
   * Node types that wrap the `if` of an `else if`. Such an `if` continues a chain of choices
   * instead of opening a new level, so it is not counted as nesting.
   */
  elseIfWrapperTypes: string[];
}

export interface RuleContext {
  language: LanguageSpec;
}

export interface Rule {
  id: string;
  name: string;
  description: string;
  check(root: CodeNode, context: RuleContext): Issue[];
}
