import * as path from "node:path";
import { MORE_LANGUAGES } from "./moreLanguages";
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
  // A parameter can hold a class too, and a constant can hold a function.
  extraNamingStyles: { function: ["PascalCase", "UPPER_CASE"], variable: ["PascalCase"], parameter: ["PascalCase"], loop: ["PascalCase"] } as LanguageSpec["extraNamingStyles"],
  numberTypes: ["number"],
  numberWrapperTypes: ["unary_expression", "parenthesized_expression"],
  namedValueSites: [
    { nodeType: "variable_declarator", field: "value" },
    { nodeType: "assignment_expression", field: "right" },
    { nodeType: "public_field_definition", field: "value" },
    { nodeType: "pair", field: "value" },
    { nodeType: "assignment_pattern", field: "right" },
    { nodeType: "object_assignment_pattern", field: "right" },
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
  // Constants can hold a class or a lambda.
  extraNamingStyles: { function: ["UPPER_CASE"], variable: ["PascalCase"] },
  // Rails: `create_table do |t|` and `form_with do |f|`.
  shortNames: ["f", "t"],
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

// Java, C#, PHP and Go write `else if` as an `if` placed straight in the `else` branch.
const C_LIKE_ELSE_IF = ["if_statement"];

const JAVA_SPEC: Omit<LanguageSpec, "id" | "displayName" | "extensions"> = {
  wasmFile: "tree-sitter-java.wasm",
  functionTypes: ["method_declaration", "constructor_declaration", "lambda_expression"],
  nestingTypes: ["if_statement", "for_statement", "enhanced_for_statement", "while_statement", "do_statement", "switch_expression", "try_statement", "try_with_resources_statement", "synchronized_statement"],
  elseIfWrapperTypes: C_LIKE_ELSE_IF,
  declarationSites: [
    { nodeType: "method_declaration", field: "name", kind: "function" },
    { nodeType: "constructor_declaration", field: "name", kind: "function" },
    { nodeType: "class_declaration", field: "name", kind: "class" },
    { nodeType: "interface_declaration", field: "name", kind: "class" },
    { nodeType: "enum_declaration", field: "name", kind: "class" },
    { nodeType: "record_declaration", field: "name", kind: "class" },
    { nodeType: "variable_declarator", field: "name", kind: "variable", valueField: "value" },
    { nodeType: "formal_parameter", field: "name", kind: "parameter" },
    { nodeType: "catch_formal_parameter", field: "name", kind: "variable" },
    { nodeType: "enhanced_for_statement", field: "name", kind: "loop" },
    { nodeType: "inferred_parameters", kind: "parameter" },
  ],
  identifierTypes: ["identifier"],
  namePatternTypes: [],
  namePatternFields: {},
  namingStyle: "camelCase",
  numberTypes: ["decimal_integer_literal", "hex_integer_literal", "octal_integer_literal", "binary_integer_literal", "decimal_floating_point_literal", "hex_floating_point_literal"],
  numberWrapperTypes: ["unary_expression", "parenthesized_expression"],
  namedValueSites: [
    { nodeType: "variable_declarator", field: "value" },
    { nodeType: "assignment_expression", field: "right" },
    { nodeType: "element_value_pair", field: "value" },
  ],
  typeContextTypes: [],
  commentTypes: ["line_comment", "block_comment", "comment"],
  lineCommentPrefix: "//",
};

const CSHARP_SPEC: Omit<LanguageSpec, "id" | "displayName" | "extensions"> = {
  wasmFile: "tree-sitter-c_sharp.wasm",
  functionTypes: ["method_declaration", "constructor_declaration", "local_function_statement", "lambda_expression", "anonymous_method_expression"],
  nestingTypes: ["if_statement", "for_statement", "for_each_statement", "while_statement", "do_statement", "switch_statement", "try_statement", "using_statement", "lock_statement"],
  elseIfWrapperTypes: C_LIKE_ELSE_IF,
  declarationSites: [
    { nodeType: "method_declaration", field: "name", kind: "function" },
    { nodeType: "constructor_declaration", field: "name", kind: "function" },
    { nodeType: "local_function_statement", field: "name", kind: "function" },
    { nodeType: "class_declaration", field: "name", kind: "class" },
    { nodeType: "struct_declaration", field: "name", kind: "class" },
    { nodeType: "interface_declaration", field: "name", kind: "class" },
    { nodeType: "record_declaration", field: "name", kind: "class" },
    { nodeType: "enum_declaration", field: "name", kind: "class" },
    // C# puts the name first in a variable_declarator, without a field name.
    { nodeType: "variable_declarator", kind: "variable" },
    { nodeType: "parameter", field: "name", kind: "parameter" },
    { nodeType: "catch_declaration", field: "name", kind: "variable" },
    { nodeType: "for_each_statement", field: "left", kind: "loop" },
  ],
  identifierTypes: ["identifier"],
  namePatternTypes: [],
  namePatternFields: {},
  namingStyle: "camelCase",
  // Methods, properties and constants are written in PascalCase in C#.
  extraNamingStyles: { function: ["PascalCase"], variable: ["PascalCase"] },
  numberTypes: ["integer_literal", "real_literal"],
  numberWrapperTypes: ["prefix_unary_expression", "parenthesized_expression"],
  namedValueSites: [{ nodeType: "equals_value_clause" }, { nodeType: "assignment_expression", field: "right" }],
  typeContextTypes: [],
  commentTypes: ["comment"],
  lineCommentPrefix: "//",
};

const PHP_SPEC: Omit<LanguageSpec, "id" | "displayName" | "extensions"> = {
  wasmFile: "tree-sitter-php.wasm",
  functionTypes: ["function_definition", "method_declaration", "anonymous_function_creation_expression", "arrow_function"],
  nestingTypes: ["if_statement", "for_statement", "foreach_statement", "while_statement", "do_statement", "switch_statement", "try_statement"],
  elseIfWrapperTypes: [],
  declarationSites: [
    { nodeType: "function_definition", field: "name", kind: "function" },
    { nodeType: "method_declaration", field: "name", kind: "function" },
    { nodeType: "class_declaration", field: "name", kind: "class" },
    { nodeType: "interface_declaration", field: "name", kind: "class" },
    { nodeType: "trait_declaration", field: "name", kind: "class" },
    { nodeType: "assignment_expression", field: "left", kind: "variable", valueField: "right" },
    { nodeType: "simple_parameter", field: "name", kind: "parameter" },
    { nodeType: "variadic_parameter", field: "name", kind: "parameter" },
    { nodeType: "property_promotion_parameter", field: "name", kind: "parameter" },
    { nodeType: "const_element", kind: "variable" },
  ],
  // PHP writes variables as `$name`: the name sits inside a variable_name node.
  identifierTypes: ["name"],
  namePatternTypes: ["variable_name"],
  namePatternFields: {},
  namingStyle: "camelCase",
  // Many PHP projects (WordPress, older code) use snake_case: both are accepted.
  extraNamingStyles: { function: ["snake_case"], variable: ["snake_case"], parameter: ["snake_case"], loop: ["snake_case"] },
  numberTypes: ["integer", "float"],
  numberWrapperTypes: ["unary_op_expression", "parenthesized_expression"],
  namedValueSites: [
    { nodeType: "assignment_expression", field: "right" },
    { nodeType: "simple_parameter", field: "default_value" },
    { nodeType: "const_element" },
    { nodeType: "array_element_initializer" },
  ],
  typeContextTypes: [],
  commentTypes: ["comment"],
  lineCommentPrefix: "//",
};

const GO_SPEC: Omit<LanguageSpec, "id" | "displayName" | "extensions"> = {
  wasmFile: "tree-sitter-go.wasm",
  functionTypes: ["function_declaration", "method_declaration", "func_literal"],
  nestingTypes: ["if_statement", "for_statement", "expression_switch_statement", "type_switch_statement", "select_statement"],
  elseIfWrapperTypes: C_LIKE_ELSE_IF,
  declarationSites: [
    { nodeType: "function_declaration", field: "name", kind: "function" },
    { nodeType: "method_declaration", field: "name", kind: "function" },
    { nodeType: "type_spec", field: "name", kind: "class" },
    { nodeType: "short_var_declaration", field: "left", kind: "variable", valueField: "right" },
    { nodeType: "var_spec", field: "name", kind: "variable" },
    { nodeType: "const_spec", field: "name", kind: "variable" },
    // `a, b int` declares several parameters in one node: take every identifier in it.
    { nodeType: "parameter_declaration", kind: "parameter" },
    { nodeType: "range_clause", field: "left", kind: "loop" },
  ],
  identifierTypes: ["identifier"],
  namePatternTypes: ["expression_list"],
  namePatternFields: {},
  namingStyle: "camelCase",
  shortNames: ["b", "c", "f", "p", "r", "s", "t", "w", "mu", "wg"],
  shortNameLines: 25,
  // Exported names start with a capital letter in Go.
  extraNamingStyles: { function: ["PascalCase"], variable: ["PascalCase"] },
  numberTypes: ["int_literal", "float_literal", "imaginary_literal"],
  numberWrapperTypes: ["unary_expression", "parenthesized_expression", "expression_list"],
  namedValueSites: [
    { nodeType: "short_var_declaration", field: "right" },
    { nodeType: "var_spec", field: "value" },
    { nodeType: "const_spec", field: "value" },
    { nodeType: "keyed_element" },
  ],
  typeContextTypes: ["array_type"],
  commentTypes: ["comment"],
  lineCommentPrefix: "//",
};

export const LANGUAGES: readonly LanguageSpec[] = [
  { ...JAVA_SPEC, id: "java", displayName: "Java", extensions: [".java"] },
  { ...CSHARP_SPEC, id: "csharp", displayName: "C#", extensions: [".cs"] },
  { ...PHP_SPEC, id: "php", displayName: "PHP", extensions: [".php"] },
  { ...GO_SPEC, id: "go", displayName: "Go", extensions: [".go"] },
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
    aliasStyle: "PascalCase",
    shortNames: ["f", "m"],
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
  ...MORE_LANGUAGES,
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
// `*.spec.js`, `test_*.py`, `*_test.go`, `*_spec.rb`, `CartTest.java`…
const TEST_FILE_PATTERN =
  /(^|[\\/])(tests?|__tests__|spec)[\\/]|\.(test|spec)\.[^.\\/]+$|(^|[\\/])test_[^\\/]*\.py$|_(test|spec)\.[a-z]+$/i;
const TEST_CLASS_PATTERN = /[a-z0-9]Tests?\.(java|kt|cs|swift|php)$/;

/** True when a file holds tests rather than application code. */
export function isTestFile(fileName: string): boolean {
  return TEST_FILE_PATTERN.test(fileName) || TEST_CLASS_PATTERN.test(fileName);
}
