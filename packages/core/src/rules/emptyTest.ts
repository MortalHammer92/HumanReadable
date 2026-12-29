import { functionHeaderRange, functionName, walk } from "../syntax";
import type { CodeNode, Issue, Rule } from "../types";

export const EMPTY_TEST_RULE_ID = "HR012";

const TEST_NAME = /^(test|it|should)(?=[A-Z_\d]|$)|_test$/;
// Java, Kotlin, C#, Rust and PHP mark their tests above the function.
const TEST_MARK = /@Test\b|\[(Test|Fact|Theory|TestMethod)\b|#\[(\w+::)?test\]|@test\b/;
const TEST_CALL = /^(it|test|specify)(\.only)?$/;
// Anything that can make a test fail, helpers included: `checkCart(cart)`, `cart.should be_empty`, `t.Fatal`.
const CHECKS_SOMETHING = /assert|expect|should|verif|check|valid|ensure|compar|match|raise|throw|fail|must|require|snapshot|equal|same|\bt\.(error|fatal)|\bok\b|\bis\(|xct|approv|panic|test\w*\(|_test|inspect|examine|confirm/i;
// The helper of a test class may check something, and so may what receives a returned value.
const MAY_CHECK = /\b(self|this)\.\w+[!?]?\(|^\s*return\s+\S|\byield\b/m;
// Checks that can never fail.
const ALWAYS_TRUE = /\bassert\s+True\s*(#.*)?$|\bassertTrue\(\s*true\s*\)|\bexpect\(\s*(true|1)\s*\)\s*\.\s*to(Be|Equal|StrictEqual)\(\s*(true|1)\s*\)|\bexpect\(\s*true\s*\)\s*\.\s*toBeTruthy\(\)|\bassert(_eq)?!\(\s*(true|1\s*,\s*1)\s*\)|\bassert\s+true\s*$/gim;
// Some tests only make sure that nothing breaks, and say so. Others say that they are not written yet.
const SAYS_WHY = /smoke|crash|no_?t?_?(error|exception|throw|fail)|without_?(error|exception)|does_?n[o']?t|do_?not|import|compil|builds|runs|skip|pending|todo|xfail|benchmark/i;

function bodyOf(test: CodeNode): CodeNode | null {
  return test.childForFieldName("body") ?? test.namedChildren.find((child) => /body|block|statements/.test(child.type)) ?? null;
}

interface FoundTest {
  body: CodeNode;
  /** What the test says about itself: its name and its marks. */
  title: string;
  range: Pick<Issue, "start" | "end">;
}

/** `it("adds a product", () => { … })` in JavaScript, `it "adds a product" do … end` in Ruby. */
function testFromCall(call: CodeNode): FoundTest | undefined {
  const callee = call.childForFieldName("function") ?? call.childForFieldName("method");
  if (!callee || !TEST_CALL.test(callee.text)) {
    return undefined;
  }
  const passed = call.childForFieldName("arguments")?.namedChildren ?? [];
  const callback = call.childForFieldName("block") ?? passed.find((argument) => /function/.test(argument.type));
  const body = callback && (/block/.test(callback.type) ? callback : bodyOf(callback));
  return body ? { body, title: passed[0]?.text ?? "", range: { start: callee.startPosition, end: callee.endPosition } } : undefined;
}

function testFromFunction(node: CodeNode, lines: readonly string[]): FoundTest | undefined {
  const name = functionName(node);
  const row = node.startPosition.row;
  const marks = `${lines.slice(Math.max(0, row - 2), row).join("\n")}\n${lines[row] ?? ""}`;
  const body = bodyOf(node);
  const isTest = TEST_NAME.test(name) || /^Test[A-Z_]/.test(name) || TEST_MARK.test(marks);
  return body && isTest ? { body, title: `${name} ${marks}`, range: functionHeaderRange(node) } : undefined;
}

/**
 * HR012 empty-test: flags tests that run code without checking its result. They always pass, so they
 * promise a safety that does not exist. AI tools write some to make a coverage number go up.
 */
export function createEmptyTestRule(): Rule {
  return {
    id: EMPTY_TEST_RULE_ID,
    name: "empty-test",
    description: "A test should check something.",
    check(root, { language, isTestFile }) {
      const issues: Issue[] = [];
      const lines = root.text.split("\n");
      for (const node of isTestFile ? walk(root) : []) {
        const isFunction = language.functionTypes.includes(node.type);
        const test = isFunction ? testFromFunction(node, lines) : testFromCall(node);
        if (!test || SAYS_WHY.test(test.title)) {
          continue;
        }
        const written = test.body.text.replace(ALWAYS_TRUE, "");
        if (CHECKS_SOMETHING.test(written) || MAY_CHECK.test(written)) {
          continue;
        }
        issues.push({
          ruleId: EMPTY_TEST_RULE_ID,
          ruleName: "empty-test",
          severity: "warning",
          message: "This test checks nothing: it passes even when the result is wrong. Compare the result with what is expected, or say in its name that it only makes sure nothing breaks.",
          ...test.range,
        });
      }
      return issues;
    },
  };
}
