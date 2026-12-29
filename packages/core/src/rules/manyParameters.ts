import { functionHeaderRange, functionName, walk } from "../syntax";
import type { CodeNode, Issue, Rule } from "../types";

export const MANY_PARAMETERS_RULE_ID = "HR009";
export const DEFAULT_MAX_PARAMETERS = 6;

const OPTIONAL_TYPE = /optional|default|variadic|splat|rest_pattern|keyword_parameter|block_parameter|self|receiver|comment|attribute|annotation|modifier/;
// After it, Python callers have to write the name of each argument, which says what it is.
const NAMES_REQUIRED_AFTER = /^(keyword_separator|list_splat_pattern)$/;
// A constructor often just stores what it receives, one value after the other.
const CONSTRUCTOR = /^(constructor|__init__|__new__|initialize|__construct|init)$/;
const CONSTRUCTOR_TYPES = new Set(["constructor_declaration", "init_declaration"]);
const RECEIVERS = new Set(["self", "cls", "this"]);

function parameterNodes(functionNode: CodeNode): CodeNode[] {
  let declarator: CodeNode | null = functionNode;
  while (declarator) {
    const parameters = declarator.childForFieldName("parameters");
    if (parameters) {
      return parameters.namedChildren;
    }
    declarator = declarator.childForFieldName("declarator");
  }
  // Kotlin wraps its parameters without saying so; Swift puts them straight in the function.
  const wrapper = functionNode.namedChildren.find((child) => child.type === "function_value_parameters");
  return wrapper?.namedChildren ?? functionNode.namedChildren.filter((child) => /^parameter$/.test(child.type) || /_literal$/.test(child.type));
}

/** How many values a caller has to give in the right order: the ones with a default do not count. */
function requiredCount(functionNode: CodeNode): number {
  let count = 0;
  for (const parameter of parameterNodes(functionNode)) {
    if (NAMES_REQUIRED_AFTER.test(parameter.type)) {
      break;
    }
    const hasDefault = ["value", "default_value"].some((field) => parameter.childForFieldName(field)) || parameter.namedChildren.some((child) => child.type === "equals_value_clause");
    if (!/param|ident|pattern|typed/.test(parameter.type)) {
      // Kotlin and Swift write the default value next to the parameter it belongs to.
      count -= 1;
    } else if (!hasDefault && !OPTIONAL_TYPE.test(parameter.type) && !RECEIVERS.has(parameter.text)) {
      // Go declares several parameters at once: `first, second int`.
      const names = parameter.type === "parameter_declaration" ? parameter.namedChildren.filter((child) => child.type === "identifier").length : 1;
      count += Math.max(1, names);
    }
  }
  return count;
}

/**
 * HR009 many-parameters: flags functions that need many values in the right order. At the place of the
 * call, `create(true, 3, null, "a", 7, x, y)` says nothing, and two values are easily swapped.
 */
export function createManyParametersRule(maxParameters: number = DEFAULT_MAX_PARAMETERS): Rule {
  return {
    id: MANY_PARAMETERS_RULE_ID,
    name: "many-parameters",
    description: `Functions should not need more than ${maxParameters} values in the right order.`,
    check(root, { language, isTestFile }) {
      const issues: Issue[] = [];
      for (const node of isTestFile ? [] : walk(root)) {
        if (!language.functionTypes.includes(node.type) || CONSTRUCTOR_TYPES.has(node.type)) {
          continue;
        }
        const name = functionName(node);
        const count = requiredCount(node);
        // The parameters of an anonymous function are chosen by the code that calls it.
        if (count <= maxParameters || name === "anonymous function" || CONSTRUCTOR.test(name)) {
          continue;
        }
        issues.push({
          ruleId: MANY_PARAMETERS_RULE_ID,
          ruleName: "many-parameters",
          severity: "warning",
          message:
            `Function "${name}" needs ${count} values in the right order (limit: ${maxParameters}). ` +
            "Group the ones that go together in an object, or give the usual ones a default value.",
          excess: count / maxParameters,
          ...functionHeaderRange(node),
        });
      }
      return issues;
    },
  };
}
