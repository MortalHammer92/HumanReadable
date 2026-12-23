// The languages added after 1.0: C, C++ (and MQL5, which shares its syntax), Rust, Kotlin and Swift.
// The Lua, Bash and Dart grammars of tree-sitter-wasms do not work reliably with this version of Tree-sitter.
import type { LanguageSpec, NameKind, NameStyle } from "./types";

type SharedSpec = Omit<LanguageSpec, "id" | "displayName" | "extensions" | "wasmFile">;

/** C and C++ have no single naming style: each project has its own, and all the usual ones are accepted. */
const ANY_STYLE: Partial<Record<NameKind, NameStyle[]>> = {
  function: ["camelCase", "PascalCase", "UPPER_CASE"],
  variable: ["camelCase", "PascalCase"],
  parameter: ["camelCase", "PascalCase"],
  loop: ["camelCase", "PascalCase"],
};

const C_SPEC: SharedSpec = {
  functionTypes: ["function_definition", "lambda_expression"],
  nestingTypes: ["if_statement", "for_statement", "for_range_loop", "while_statement", "do_statement", "switch_statement", "try_statement"],
  elseIfWrapperTypes: ["else_clause"],
  declarationSites: [
    { nodeType: "function_declarator", field: "declarator", kind: "function" },
    // `int first = 1, *second;` holds one declarator per name.
    { nodeType: "declaration", kind: "variable" },
    { nodeType: "parameter_declaration", field: "declarator", kind: "parameter" },
    { nodeType: "optional_parameter_declaration", field: "declarator", kind: "parameter" },
    { nodeType: "for_range_loop", field: "declarator", kind: "loop" },
  ],
  identifierTypes: ["identifier"],
  namePatternTypes: ["init_declarator", "pointer_declarator", "array_declarator", "reference_declarator"],
  namePatternFields: { init_declarator: "declarator", pointer_declarator: "declarator", array_declarator: "declarator" },
  namingStyle: "snake_case",
  extraNamingStyles: ANY_STYLE,
  shortNames: ["c", "f", "p", "s"],
  // `m_lastPrice`, `g_total`: the letter says where the variable lives, the style starts after it.
  namePrefix: /^[a-z]{1,2}_(?=[A-Za-z])/,
  numberTypes: ["number_literal"],
  numberWrapperTypes: ["unary_expression", "parenthesized_expression"],
  namedValueSites: [
    { nodeType: "init_declarator", field: "value" },
    { nodeType: "assignment_expression", field: "right" },
    { nodeType: "enumerator", field: "value" },
    { nodeType: "field_declaration", field: "default_value" },
    { nodeType: "optional_parameter_declaration", field: "default_value" },
    { nodeType: "initializer_pair", field: "value" },
  ],
  typeContextTypes: ["template_argument_list", "bitfield_clause"],
  commentTypes: ["comment"],
  lineCommentPrefix: "//",
  // A macro can use a local variable without showing it.
  fixesLeftOut: ["names"],
};

const RUST_SPEC: SharedSpec = {
  functionTypes: ["function_item", "closure_expression"],
  nestingTypes: ["if_expression", "for_expression", "while_expression", "loop_expression", "match_expression"],
  elseIfWrapperTypes: ["else_clause"],
  declarationSites: [
    { nodeType: "function_item", field: "name", kind: "function" },
    { nodeType: "struct_item", field: "name", kind: "class" },
    { nodeType: "enum_item", field: "name", kind: "class" },
    { nodeType: "trait_item", field: "name", kind: "class" },
    { nodeType: "let_declaration", field: "pattern", kind: "variable", valueField: "value" },
    { nodeType: "const_item", field: "name", kind: "variable" },
    { nodeType: "static_item", field: "name", kind: "variable" },
    { nodeType: "parameter", field: "pattern", kind: "parameter" },
    { nodeType: "closure_parameters", kind: "parameter" },
    { nodeType: "for_expression", field: "pattern", kind: "loop" },
  ],
  identifierTypes: ["identifier", "type_identifier"],
  namePatternTypes: ["tuple_pattern", "mut_pattern", "ref_pattern", "reference_pattern"],
  namePatternFields: {},
  namingStyle: "snake_case",
  // The usual name of a constructor.
  imposedNames: ["new"],
  shortNames: ["c", "f", "s", "t"],
  numberTypes: ["integer_literal", "float_literal"],
  numberWrapperTypes: ["unary_expression", "parenthesized_expression"],
  namedValueSites: [
    { nodeType: "const_item", field: "value" },
    { nodeType: "static_item", field: "value" },
    { nodeType: "let_declaration", field: "value" },
    { nodeType: "assignment_expression", field: "right" },
    { nodeType: "field_initializer", field: "value" },
    { nodeType: "enum_variant", field: "value" },
  ],
  typeContextTypes: ["array_type"],
  commentTypes: ["line_comment", "block_comment"],
  lineCommentPrefix: "//",
  // The compiler already asks for the usual style.
  fixesLeftOut: ["names"],
};

// The Kotlin grammar gives no names to the parts of its nodes: the parts are recognized by their type.
const KOTLIN_SPEC: SharedSpec = {
  functionTypes: ["function_declaration", "anonymous_function", "lambda_literal"],
  nestingTypes: ["if_expression", "for_statement", "while_statement", "do_while_statement", "when_expression", "try_expression"],
  elseIfWrapperTypes: ["control_structure_body"],
  declarationSites: [
    { nodeType: "function_declaration", kind: "function" },
    { nodeType: "class_declaration", kind: "class" },
    { nodeType: "object_declaration", kind: "class" },
    { nodeType: "property_declaration", childTypes: ["variable_declaration", "multi_variable_declaration"], kind: "variable" },
    { nodeType: "parameter", kind: "parameter" },
    { nodeType: "class_parameter", kind: "parameter" },
    { nodeType: "lambda_parameters", kind: "parameter" },
    { nodeType: "for_statement", childTypes: ["variable_declaration", "multi_variable_declaration"], kind: "loop" },
  ],
  identifierTypes: ["simple_identifier", "type_identifier"],
  namePatternTypes: ["variable_declaration", "multi_variable_declaration"],
  namePatternFields: {},
  namingStyle: "camelCase",
  // Compose functions are written in PascalCase.
  extraNamingStyles: { function: ["PascalCase"] },
  numberTypes: ["integer_literal", "long_literal", "real_literal", "hex_literal"],
  numberWrapperTypes: ["prefix_expression", "parenthesized_expression"],
  namedValueSites: [
    { nodeType: "property_declaration" },
    { nodeType: "assignment" },
    { nodeType: "function_value_parameters" },
    { nodeType: "class_parameter" },
    { nodeType: "value_argument", isLabeled: true },
  ],
  typeContextTypes: [],
  commentTypes: ["line_comment", "multiline_comment"],
  lineCommentPrefix: "//",
  fixesLeftOut: ["names", "nesting"],
};

const SWIFT_SPEC: SharedSpec = {
  functionTypes: ["function_declaration", "init_declaration", "lambda_literal"],
  nestingTypes: ["if_statement", "for_statement", "while_statement", "repeat_while_statement", "switch_statement", "do_statement"],
  // An `if` nested in the code of another one sits in a `statements` node; an `else if` does not.
  elseIfWrapperTypes: ["if_statement"],
  declarationSites: [
    { nodeType: "function_declaration", field: "name", kind: "function" },
    { nodeType: "class_declaration", field: "name", kind: "class" },
    { nodeType: "protocol_declaration", field: "name", kind: "class" },
    { nodeType: "property_declaration", field: "name", kind: "variable", valueField: "value" },
    { nodeType: "parameter", field: "name", kind: "parameter" },
    { nodeType: "lambda_parameter", field: "name", kind: "parameter" },
    { nodeType: "for_statement", childTypes: ["pattern"], kind: "loop" },
  ],
  identifierTypes: ["simple_identifier", "type_identifier"],
  namePatternTypes: ["pattern"],
  namePatternFields: {},
  namingStyle: "camelCase",
  numberTypes: ["integer_literal", "real_literal", "hex_literal"],
  numberWrapperTypes: ["prefix_expression", "tuple_expression"],
  namedValueSites: [
    { nodeType: "property_declaration", field: "value" },
    { nodeType: "assignment" },
    { nodeType: "function_declaration", field: "default_value" },
    { nodeType: "enum_entry" },
    { nodeType: "value_argument", isLabeled: true },
  ],
  typeContextTypes: [],
  commentTypes: ["comment", "multiline_comment"],
  lineCommentPrefix: "//",
  fixesLeftOut: ["names", "nesting"],
};

export const MORE_LANGUAGES: readonly LanguageSpec[] = [
  { ...C_SPEC, id: "c", displayName: "C", extensions: [".c"], wasmFile: "tree-sitter-c.wasm" },
  { ...C_SPEC, id: "cpp", displayName: "C++", extensions: [".cpp", ".cc", ".cxx", ".h", ".hpp", ".hh", ".hxx"], wasmFile: "tree-sitter-cpp.wasm" },
  { ...C_SPEC, id: "mql5", displayName: "MQL5", extensions: [".mq5", ".mqh", ".mq4"], wasmFile: "tree-sitter-cpp.wasm" },
  { ...RUST_SPEC, id: "rust", displayName: "Rust", extensions: [".rs"], wasmFile: "tree-sitter-rust.wasm" },
  { ...KOTLIN_SPEC, id: "kotlin", displayName: "Kotlin", extensions: [".kt", ".kts"], wasmFile: "tree-sitter-kotlin.wasm" },
  { ...SWIFT_SPEC, id: "swift", displayName: "Swift", extensions: [".swift"], wasmFile: "tree-sitter-swift.wasm" },
];
