// Finds, in some lines of an ERB view, a part that could live in its own file: every tag that it opens, it closes.

// Tags that never close, in HTML and in the drawings of SVG when they are written without a slash.
const VOID_TAG = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
const TOKEN = /<!--[\s\S]*?-->|<%(?!=?\s*#)([\s\S]*?)%>|<(\/?)([a-zA-Z][\w-]*)((?:<%[\s\S]*?%>|"(?:<%[\s\S]*?%>|[^"])*"|[^<>"])*)>/g;
const RUBY_OPENS = /\bdo\s*(\|[^|]*\|)?\s*$|^\s*(if|unless|case|while|until|for|begin)\b/;
const RUBY_CLOSES = /^\s*end\b/;
const RUBY_CONTINUES = /^\s*(else|elsif|when|in|rescue|ensure)\b/;
// Lines that say nothing by themselves: closing tags, `else`, a lone opening tag without attributes.
const EMPTY_LINE = /^((<\/[\w-]+>|<%-?\s*(end|else)\s*-?%>|<[a-z]+>)\s*)*$/i;
const MIN_TELLING_LINES = 3;

interface Step {
  row: number;
  lastRow: number;
  /** 1 opens, -1 closes, 0 must stay inside its block, like `else`. */
  change: -1 | 0 | 1;
  name: string;
}

function rubyStep(code: string): Pick<Step, "change" | "name"> | undefined {
  if (RUBY_CLOSES.test(code)) {
    return { change: -1, name: "ruby" };
  }
  if (RUBY_CONTINUES.test(code)) {
    return { change: 0, name: "ruby" };
  }
  return RUBY_OPENS.test(code.replace(/^[=-]+/, "")) ? { change: 1, name: "ruby" } : undefined;
}

/** The tags of the lines, in order, and the rows that each one covers. */
function readSteps(lines: readonly string[]): Step[] {
  const text = lines.join("\n");
  const steps: Step[] = [];
  for (const found of text.matchAll(TOKEN)) {
    const [whole, ruby, slash, tag, attributes = ""] = found;
    const row = text.slice(0, found.index).split("\n").length - 1;
    const isAlone = tag !== undefined && (VOID_TAG.test(tag) || attributes.trimEnd().endsWith("/"));
    const tagStep = tag === undefined || isAlone ? undefined : { change: slash ? (-1 as const) : (1 as const), name: tag.toLowerCase() };
    const step = ruby === undefined ? tagStep : rubyStep(ruby);
    const lastRow = row + whole.split("\n").length - 1;
    steps.push({ row, lastRow, ...(step ?? { change: 0, name: "" }) });
  }
  return steps;
}

/** The last row of the longest balanced part that starts at a row, or undefined. */
function balancedEnd(steps: readonly Step[], first: number, rowTotal: number): number | undefined {
  const open: string[] = [];
  let end: number | undefined;
  let next = steps.findIndex((step) => step.row >= first);
  if (steps.some((step) => step.row < first && step.lastRow >= first)) {
    return undefined;
  }
  for (let row = first; row < rowTotal; row += 1) {
    let coversNextRow = false;
    for (let step = steps[next]; next >= 0 && step && step.row === row; step = steps[++next]) {
      const isOutsideItsBlock = step.name === "ruby" && step.change === 0 && !open.includes("ruby");
      if (isOutsideItsBlock || (step.change === -1 && open.pop() !== step.name)) {
        return end;
      }
      if (step.change === 1) {
        open.push(step.name);
      }
      coversNextRow = step.lastRow > row;
    }
    if (open.length === 0 && !coversNextRow) {
      end = row;
    }
  }
  return end;
}

/** The longest part of the lines that stands on its own and says something, or undefined. */
export function balancedBlock(lines: readonly string[], minLines: number): { first: number; last: number } | undefined {
  const steps = readSteps(lines);
  let longest: { first: number; last: number } | undefined;
  for (let first = 0; first + minLines <= lines.length; first += 1) {
    const last = balancedEnd(steps, first, lines.length);
    const isLonger = last !== undefined && last - first + 1 >= minLines && (!longest || last - first > longest.last - longest.first);
    if (isLonger && lines.slice(first, last + 1).filter((line) => !EMPTY_LINE.test(line)).length >= MIN_TELLING_LINES) {
      longest = { first, last };
    }
  }
  return longest;
}
