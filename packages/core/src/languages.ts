import * as path from "node:path";
import type { DeclarationSite, LanguageSpec } from "./types";

// "function" is the name older JavaScript grammars use for function expressions;
// newer grammars call it "function_expression". Listing both keeps us compatible.
const JAVASCRIPT_FUNCTION_TYPES = [
  "function_declaration",
  "function",
  "function_expression",
  "generator_function_declaration",
  "generator_function",
  "arrow_function",
  "method_definition",
];

// In JavaScript grammars, "for_in_statement" covers both `for…in` and `for…of` loops.
const JAVASCRIPT_NESTING_TYPES = [
  "if_statement",
  "for_statement",
  "for_in_statement",
  "while_statement",
  "do_statement",
  "switch_statement",
  "try_statement",
];

// Where JavaScript and TypeScript code declares names. TypeScript wraps each parameter in a
// required_parameter or optional_parameter node; plain JavaScript lists them directly.
const JAVASCRIPT_DECLARATION_SITES: DeclarationSite[] = [
  { nodeType: "function_declaration", field: "name", kind: "function" },
  { nodeType: "generator_function_declaration", field: "name", kind: "function" },
  { nodeType: "function_expression", field: "name", kind: "function" },
  { nodeType: "function", field: "name", kind: "function" },
  { nodeType: "method_definition", field: "name", kind: "function" },
  { nodeType: "class_declaration", field: "name", kind: "class" },
  { nodeType: "class", field: "name", kind: "class" },
  { nodeType: "variable_declarator", field: "name", kind: "variable", valueField: "value" },
  { nodeType: "public_field_definition", field: "name", kind: "variable", valueField: "value" },
  { nodeType: "formal_parameters", kind: "parameter" },
  { nodeType: "required_parameter", field: "pattern", kind: "parameter" },
  { nodeType: "optional_parameter", field: "pattern", kind: "parameter" },
  { nodeType: "arrow_function", field: "parameter", kind: "parameter" },
  { nodeType: "catch_clause", field: "parameter", kind: "variable" },
  { nodeType: "for_in_statement", field: "left", kind: "loop" },
];

const JAVASCRIPT_NAMING = {
  declarationSites: JAVASCRIPT_DECLARATION_SITES,
  identifierTypes: ["identifier", "property_identifier", "type_identifier"],
  // `const { data } = response` is not listed: the name `data` comes from the object, not from this code.
  namePatternTypes: ["object_pattern", "array_pattern", "pair_pattern", "assignment_pattern", "rest_pattern"],
  namePatternFields: { pair_pattern: "value", assignment_pattern: "left" },
  namingStyle: "camelCase" as const,
  // React components are functions written in PascalCase, and so are variables holding classes.
  extraNamingStyles: { function: ["PascalCase"], variable: ["PascalCase"] } as LanguageSpec["extraNamingStyles"],
  numberTypes: ["number"],
  numberWrapperTypes: ["unary_expression", "parenthesized_expression"],
  namedValueSites: [
    { nodeType: "variable_declarator", field: "value" },
    { nodeType: "assignment_expression", field: "right" },
    { nodeType: "public_field_definition", field: "value" },
    { nodeType: "pair", field: "value" },
    { nodeType: "assignment_pattern", field: "right" },
    { nodeType: "required_parameter", field: "value" },
    { nodeType: "optional_parameter", field: "value" },
    { nodeType: "enum_assignment", field: "value" },
  ],
  typeContextTypes: ["literal_type"],
  commentTypes: ["comment"],
  lineCommentPrefix: "//",
};

// Ruby blocks (`items.each do |item| ... end`) are Ruby's loops: they count as a nesting level
// instead of starting a new function like JavaScript callbacks do.
const RUBY_SPEC: Omit<LanguageSpec, "id" | "displayName" | "extensions"> = {
  wasmFile: "tree-sitter-ruby.wasm",
  functionTypes: ["method", "singleton_method", "lambda"],
  nestingTypes: ["if", "unless", "while", "until", "for", "case", "begin", "block", "do_block"],
  elseIfWrapperTypes: [],
  declarationSites: [
    { nodeType: "method", field: "name", kind: "function" },
    { nodeType: "singleton_method", field: "name", kind: "function" },
    { nodeType: "class", field: "name", kind: "class" },
    { nodeType: "module", field: "name", kind: "class" },
    { nodeType: "assignment", field: "left", kind: "variable", valueField: "right" },
    { nodeType: "method_parameters", kind: "parameter" },
    { nodeType: "lambda_parameters", kind: "parameter" },
    { nodeType: "optional_parameter", field: "name", kind: "parameter" },
    { nodeType: "keyword_parameter", field: "name", kind: "parameter" },
    { nodeType: "splat_parameter", field: "name", kind: "parameter" },
    { nodeType: "hash_splat_parameter", field: "name", kind: "parameter" },
    { nodeType: "block_parameter", field: "name", kind: "parameter" },
    { nodeType: "block_parameters", kind: "loop" },
    { nodeType: "exception_variable", kind: "variable" },
    { nodeType: "for", field: "pattern", kind: "loop" },
  ],
  identifierTypes: ["identifier", "constant"],
  namePatternTypes: ["left_assignment_list", "destructured_parameter"],
  namePatternFields: {},
  namingStyle: "snake_case",
  numberTypes: ["integer", "float"],
  numberWrapperTypes: ["unary", "parenthesized_statements"],
  namedValueSites: [
    { nodeType: "assignment", field: "right" },
    { nodeType: "optional_parameter", field: "value" },
    { nodeType: "keyword_parameter", field: "value" },
    { nodeType: "pair", field: "value" },
  ],
  typeContextTypes: [],
  commentTypes: ["comment"],
  lineCommentPrefix: "#",
};

export const LANGUAGES: readonly LanguageSpec[] = [
  {
    ...RUBY_SPEC,
    id: "ruby",
    displayName: "Ruby",
    extensions: [".rb", ".rake", ".gemspec", ".ru"],
    fileNames: ["Gemfile", "Rakefile", "Guardfile"],
  },
  {
    ...RUBY_SPEC,
    id: "erb",
    displayName: "Ruby (ERB template)",
    extensions: [".erb"],
    template: "erb",
  },
  {
    id: "python",
    displayName: "Python",
    extensions: [".py"],
    wasmFile: "tree-sitter-python.wasm",
    functionTypes: ["function_definition"],
    nestingTypes: [
      "if_statement",
      "for_statement",
      "while_statement",
      "try_statement",
      "with_statement",
      "match_statement",
    ],
    // Python writes `elif`, which the grammar already keeps inside the same if_statement.
    elseIfWrapperTypes: [],
    declarationSites: [
      { nodeType: "function_definition", field: "name", kind: "function" },
      { nodeType: "class_definition", field: "name", kind: "class" },
      { nodeType: "assignment", field: "left", kind: "variable", valueField: "right" },
      { nodeType: "named_expression", field: "name", kind: "variable" },
      { nodeType: "as_pattern", field: "alias", kind: "variable" },
      { nodeType: "parameters", kind: "parameter" },
      { nodeType: "lambda_parameters", kind: "parameter" },
      { nodeType: "default_parameter", field: "name", kind: "parameter" },
      { nodeType: "typed_default_parameter", field: "name", kind: "parameter" },
      { nodeType: "typed_parameter", kind: "parameter" },
      { nodeType: "for_statement", field: "left", kind: "loop" },
      { nodeType: "for_in_clause", field: "left", kind: "loop" },
    ],
    identifierTypes: ["identifier"],
    namePatternTypes: [
      "pattern_list",
      "tuple_pattern",
      "list_pattern",
      "as_pattern_target",
      "list_splat_pattern",
      "dictionary_splat_pattern",
    ],
    namePatternFields: {},
    namingStyle: "snake_case",
    // unittest and a few standard modules impose camelCase method names.
    imposedNames: ["setUp", "tearDown", "setUpClass", "tearDownClass", "setUpModule", "tearDownModule", "maxDiff"],
    numberTypes: ["integer", "float"],
    numberWrapperTypes: ["unary_operator", "parenthesized_expression"],
    namedValueSites: [
      { nodeType: "assignment", field: "right" },
      { nodeType: "named_expression", field: "value" },
      { nodeType: "keyword_argument", field: "value" },
      { nodeType: "pair", field: "value" },
      { nodeType: "default_parameter", field: "value" },
      { nodeType: "typed_default_parameter", field: "value" },
    ],
    typeContextTypes: [],
    commentTypes: ["comment"],
    lineCommentPrefix: "#",
  },
  {
    id: "javascript",
    displayName: "JavaScript",
    extensions: [".js", ".mjs", ".cjs", ".jsx"],
    wasmFile: "tree-sitter-javascript.wasm",
    functionTypes: JAVASCRIPT_FUNCTION_TYPES,
    nestingTypes: JAVASCRIPT_NESTING_TYPES,
    elseIfWrapperTypes: ["else_clause"],
    ...JAVASCRIPT_NAMING,
  },
  {
    id: "typescript",
    displayName: "TypeScript",
    extensions: [".ts", ".mts", ".cts"],
    wasmFile: "tree-sitter-typescript.wasm",
    functionTypes: JAVASCRIPT_FUNCTION_TYPES,
    nestingTypes: JAVASCRIPT_NESTING_TYPES,
    elseIfWrapperTypes: ["else_clause"],
    ...JAVASCRIPT_NAMING,
  },
  {
    id: "tsx",
    displayName: "TypeScript (TSX)",
    extensions: [".tsx"],
    wasmFile: "tree-sitter-tsx.wasm",
    functionTypes: JAVASCRIPT_FUNCTION_TYPES,
    nestingTypes: JAVASCRIPT_NESTING_TYPES,
    elseIfWrapperTypes: ["else_clause"],
    ...JAVASCRIPT_NAMING,
  },
];

/** Finds the language of a file from its extension, or returns undefined if it is not supported. */
export function languageFromFileName(fileName: string): LanguageSpec | undefined {
  const extension = path.extname(fileName).toLowerCase();
  const baseName = path.basename(fileName);
  // Type declaration files (.d.ts) only describe types: there is nothing to read as logic.
  if (fileName.toLowerCase().endsWith(".d.ts")) {
    return undefined;
  }
  return LANGUAGES.find(
    (language) => language.extensions.includes(extension) || (language.fileNames ?? []).includes(baseName),
  );
}

// Test files by the usual conventions: a tests/, __tests__/ or spec/ folder, `*.test.ts`,
// `*.spec.js`, `test_*.py`, `*_test.py`, `*_spec.rb` or `*_test.rb`.
const TEST_FILE_PATTERN =
  /(^|[\\/])(tests?|__tests__|spec)[\\/]|\.(test|spec)\.[^.\\/]+$|(^|[\\/])test_[^\\/]*\.py$|_(test|spec)\.(py|rb)$/i;

/** True when a file holds tests rather than application code. */
export function isTestFile(fileName: string): boolean {
  return TEST_FILE_PATTERN.test(fileName);
}
