// Word lists used by HR003 vague-name. Each list is short on purpose: every word in it must be
// vague on its own in almost any project. Projects can allow extra names with `allowedNames`.

/** Words that say nothing about what a value holds when they make up the whole name. */
export const GENERIC_WORDS = new Set([
  "arr",
  "array",
  "bar",
  "baz",
  "blah",
  "data",
  "datum",
  "dict",
  "el",
  "elem",
  "element",
  "elements",
  "entries",
  "entry",
  "foo",
  "info",
  "information",
  "input",
  "item",
  "items",
  "list",
  "lst",
  "map",
  "misc",
  "my",
  "new",
  "num",
  "number",
  "obj",
  "object",
  "objs",
  "old",
  "output",
  "qux",
  "res",
  "result",
  "results",
  "ret",
  "retval",
  "some",
  "something",
  "str",
  "string",
  "stuff",
  "temp",
  "the",
  "thing",
  "things",
  "tmp",
  "val",
  "vals",
  "value",
  "values",
  "var",
  "variable",
  "whatever",
]);

/**
 * Generic words that are the usual, accepted name for a loop variable or a parameter:
 * `for key, value in prices.items()` or `def set_price(self, value)` read fine.
 */
export const FRIENDLY_WORDS = new Set(["elem", "element", "elements", "entries", "entry", "input", "item", "k", "key", "output", "v", "val", "value", "values"]);

/** Verbs that only say "something happens" when the rest of a function name is generic too. */
export const GENERIC_VERBS = new Set(["deal", "do", "execute", "handle", "manage", "perform", "process"]);

/** Extra filler words that make a function name generic after a generic verb, as in `doWork`. */
export const GENERIC_FUNCTION_WORDS = new Set(["all", "everything", "it", "logic", "task", "tasks", "with", "work"]);

/** Names imposed by the language or by a strong convention: never reported. */
export const ALWAYS_ALLOWED = new Set(["self", "cls", "args", "kwargs", "this", "main"]);

/** Short names that every reader understands. */
export const SHORT_ALLOWED = new Set([
  "i",
  "j",
  "k",
  "n",
  "x",
  "y",
  "z",
  "dx",
  "dy",
  "dz",
  "xs",
  "ys",
  "x1",
  "x2",
  "y1",
  "y2",
  "z1",
  "z2",
  "e",
  "ex",
  "id",
  "db",
  "ok",
  "io",
  "ui",
  "os",
  "fs",
  "at",
  "by",
  "cb",
  "ch",
  "dt",
  "fd",
  "fn",
  "fp",
  "h",
  "hi",
  "ip",
  "lo",
  "ms",
  "ns",
  "on",
  "op",
  "pi",
  "px",
  "re",
  "to",
  "ts",
  "up",
  "vm",
  "w",
]);

/** Short names also accepted for loop variables, as in `for k, v in pairs`. */
export const SHORT_LOOP_ALLOWED = new Set(["k", "v"]);

/** Technical names that end with a number as part of their meaning: `sha256`, `utf8`, `int64`… */
export const NUMBERED_TECH_BASES = new Set([
  "atan",
  "base",
  "crc",
  "ec",
  "es",
  "float",
  "h",
  "hsl",
  "http",
  "int",
  "ipv",
  "log",
  "mat",
  "md",
  "oauth",
  "py",
  "rgb",
  "rgba",
  "s",
  "sha",
  "uint",
  "utf",
  "vec",
  "web",
]);
