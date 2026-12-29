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

/** Replace the text between two positions with new text (empty text deletes). */
export interface TextEdit {
  start: Point;
  end: Point;
  newText: string;
}

/**
 * A ready-made correction. "safe" fixes keep the program's behavior exactly (removing a comment,
 * renaming a local variable everywhere it is used, merging two nested `if`); "structural" fixes
 * reorganize code and are only applied after the user has seen them.
 */
export interface Fix {
  title: string;
  safety: "safe" | "structural";
  edits: TextEdit[];
}

/** One readability problem found in a file. */
export interface Issue {
  ruleId: string;
  ruleName: string;
  severity: Severity;
  message: string;
  start: Point;
  end: Point;
  /** For issues with a limit, how far past it: 2 for a function twice as long as allowed. */
  excess?: number;
  fix?: Fix;
}

export type LanguageId =
  | "python" | "javascript" | "typescript" | "tsx" | "ruby" | "erb" | "java" | "csharp" | "php" | "go"
  | "c" | "cpp" | "mql5" | "rust" | "kotlin" | "swift";

/** What a declared name stands for. It changes which names are acceptable and how the advice is worded. */
export type NameKind = "function" | "class" | "variable" | "parameter" | "loop";

/** How a name is written: user_name, userName, UserName, USER_NAME. */
export type NameStyle = "snake_case" | "camelCase" | "PascalCase" | "UPPER_CASE";

/**
 * A place in the syntax tree where the code gives a new name to something.
 * Example: in Python, the `name` field of a `function_definition` node.
 */
export interface DeclarationSite {
  nodeType: string;
  /** Field holding the name or the destructuring pattern. Without a field, the node's own children are used. */
  field?: string;
  /** Without a field, only the children of these types are used. */
  childTypes?: string[];
  kind: NameKind;
  /** Field holding the assigned value: if it is a function, the name is judged as a function name. */
  valueField?: string;
}

/**
 * Everything the engine needs to know about one programming language.
 * Rules only use these generic lists, so adding a language means adding one entry here.
 */
export interface LanguageSpec {
  id: LanguageId;
  displayName: string;
  extensions: string[];
  /** Whole file names that belong to the language even without an extension, like `Gemfile`. */
  fileNames?: string[];
  /**
   * Set for templates that mix markup and code (ERB views): only the code between the template
   * tags is analyzed, the rest of the file is blanked out so that positions stay the same.
   */
  template?: "erb";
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
  /** Places where the code declares a new name (functions, variables, parameters…). */
  declarationSites: DeclarationSite[];
  /** Node types that are a single name. */
  identifierTypes: string[];
  /** Node types that hold several names at once, e.g. `x, y = point` or `const [first, second] = list`. */
  namePatternTypes: string[];
  /** For pattern nodes whose names sit in one field only, e.g. `{ key: localName }` keeps it in `value`. */
  namePatternFields: Record<string, string>;
  /** Usual style of function and variable names in this language (HR101 checks it). */
  namingStyle: "snake_case" | "camelCase";
  /** Other styles accepted for some kinds of names, e.g. PascalCase React components in JavaScript. */
  extraNamingStyles?: Partial<Record<NameKind, NameStyle[]>>;
  /** Start of a name that says where it lives, like `m_` in C++: the naming style begins after it. */
  namePrefix?: RegExp;
  /** Style accepted outside functions for names of types or classes kept in variables: `Rows = list[Row]`. */
  aliasStyle?: NameStyle;
  /** Very short names that people of this language read without thinking, like `f` for a file in Python. */
  shortNames?: string[];
  /** Functions up to this length can use short names anywhere: the custom in Go, where a name's length follows its reach. */
  shortNameLines?: number;
  /** Names fixed by a framework, whatever their style: `setUp` in Python's unittest. */
  imposedNames?: string[];
  /** Node types of number literals. */
  numberTypes: string[];
  /** Nodes that can wrap a number without changing its role: a minus sign, parentheses. */
  numberWrapperTypes: string[];
  /**
   * Places where a number gets a name right away, e.g. `VAT_RATE = 0.2` or `round(x, digits=2)`.
   * Without a field, anything inside the node counts as named (C#'s `= 0.2` clause); with `isLabeled`,
   * only when something else stands before it (Kotlin's `size = 12` argument).
   */
  namedValueSites: { nodeType: string; field?: string; isLabeled?: boolean }[];
  /** Nodes that hold types, not values, e.g. the TypeScript literal type in `type Level = 1 | 2`. */
  typeContextTypes: string[];
  /** Node types of comments. */
  commentTypes: string[];
  /** How a one-line comment starts (`#`, `//`). Block comments and doc comments are left alone. */
  lineCommentPrefix: string;
  /** Automatic fixes that HumanReadable cannot prove in this language yet: the issues are shown, a person or an AI fixes them. */
  fixesLeftOut?: ("names" | "nesting")[];
}

export interface RuleContext {
  language: LanguageSpec;
  /** True for test files, where numbers are test data and `describe`/`it` blocks are long by design. */
  isTestFile: boolean;
  /** Path of the file, when it is known. */
  fileName?: string;
}

export interface Rule {
  id: string;
  name: string;
  description: string;
  check(root: CodeNode, context: RuleContext): Issue[];
}
