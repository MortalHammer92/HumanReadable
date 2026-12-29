// The language of the panel, the warnings and the messages. The code of every text is its English version.
import { MESSAGE_TEMPLATES, MESSAGE_VALUES } from "./messageTemplates";
import { GERMAN } from "./translations/german";
import { FRENCH } from "./translations/french";
import { ITALIAN } from "./translations/italian";
import { SPANISH } from "./translations/spanish";

export type Language = "en" | "fr" | "es" | "de" | "it";
type Values = Record<string, string | number>;

export const LANGUAGE_NAMES: Record<Language, string> = { en: "English", fr: "Français", es: "Español", de: "Deutsch", it: "Italiano" };
export const TRANSLATIONS: Record<Language, Readonly<Record<string, string>>> = { en: {}, fr: FRENCH, es: SPANISH, de: GERMAN, it: ITALIAN };

let current: Language = "en";

function isLanguage(name: string): name is Language {
  return Object.hasOwn(LANGUAGE_NAMES, name);
}

/** The language asked in the settings, or else the one of VS Code when it is available, or else English. */
export function chooseLanguage(setting: string, editorLanguage: string): Language {
  const editor = editorLanguage.slice(0, 2).toLowerCase();
  const fallback = isLanguage(editor) ? editor : "en";
  return isLanguage(setting) ? setting : fallback;
}

export function setLanguage(language: Language): void {
  current = language;
}

export function currentLanguage(): Language {
  return current;
}

function withValues(text: string, values: Values): string {
  return text.replace(/\{(\w+)\}/g, (written, name: string) => String(values[name] ?? written));
}

/** A text of the interface: `translate("{count} files", { count: 3 })`. */
export function translate(source: string, values: Values = {}): string {
  return withValues(TRANSLATIONS[current][source] ?? source, values);
}

/** The first statement of a text, as `firstStatement` of the core cuts it, but in any language. */
function openingOf(text: string): string {
  return (text.split(/\. |\s?: (?![^(]*\))/)[0] ?? text).replace(/\.$/, "");
}

interface KnownMessage {
  pattern: RegExp;
  names: string[];
  template: string;
  isOpening: boolean;
}

function readTemplate(template: string, isOpening: boolean): KnownMessage {
  const written = isOpening ? openingOf(template) : template;
  const names = [...written.matchAll(/\{(\w+)\}/g)].map(([, name = ""]) => name);
  const pattern = written.split(/\{\w+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(.+?)");
  return { pattern: new RegExp(`^${pattern}$`, "s"), names, template, isOpening };
}

/** How much of a message its template fixes: the more it does, the less it can match another message by chance. */
function fixedLength({ pattern }: KnownMessage): number {
  return pattern.source.replace(/\(\.\+\?\)/g, "").length;
}

// Whole messages first: the opening of one could also be the beginning of another.
const KNOWN_MESSAGES = [false, true].flatMap((isOpening) =>
  MESSAGE_TEMPLATES.map((template) => readTemplate(template, isOpening)).sort((first, second) => fixedLength(second) - fixedLength(first)),
);
// The other values are names and numbers of the code: a variable named "data" keeps its name in every language.
const TRANSLATED_VALUES = new Set(["kind", "language", "written", "problem", "others", "reason"]);

/** Some values are words of the message themselves: `parameters`, `in this file (line 12)`. */
function translateValue(written: string): string {
  const known = translateMessage(written);
  return known !== written ? known : MESSAGE_VALUES.reduce((text, value) => {
    const [start = "", end = ""] = value.split("{count}");
    const pattern = new RegExp(`${start.replace(/[()]/g, "\\$&")}${value.includes("{count}") ? "(\\d+)" : ""}${end.replace(/[()]/g, "\\$&")}`, "g");
    return text.replace(pattern, (_found, count?: string) => translate(value, { count: count ?? "" }));
  }, written);
}

/** Which known message a text is, or undefined: the tests make sure that every message of the core is known. */
export function findTemplate(message: string): string | undefined {
  return KNOWN_MESSAGES.find(({ pattern }) => pattern.test(message))?.template;
}

/** A message written by the core, in the current language. What is not known stays in English. */
export function translateMessage(message: string): string {
  if (current === "en") {
    return message;
  }
  const whole = TRANSLATIONS[current][message];
  if (whole !== undefined) {
    return whole;
  }
  for (const { pattern, names, template, isOpening } of KNOWN_MESSAGES) {
    const found = pattern.exec(message);
    const translated = TRANSLATIONS[current][template];
    if (found && translated !== undefined) {
      const inserted = Object.fromEntries(names.map((name, position) => [name, TRANSLATED_VALUES.has(name) ? translateValue(found[position + 1] ?? "") : found[position + 1] ?? ""]));
      return withValues(isOpening ? openingOf(translated) : translated, inserted);
    }
  }
  return message;
}

// The parts of the state that hold texts of the core or of the panel, and never code or names of files.
const RULE_ID = /^HR\d+$/;
const TEXT_PARTS = new Set(["title", "advice", "summary", "message", "fixTitle", "reason", "label", "explanation", "why"]);

/** The same data with its texts in the current language. */
export function translateTexts<Shown>(shown: Shown): Shown {
  if (current === "en" || shown === null || typeof shown !== "object") {
    return shown;
  }
  if (Array.isArray(shown)) {
    return shown.map(translateTexts) as Shown;
  }
  const translated = Object.entries(shown).map(([part, content]) => {
    const isText = typeof content === "string" && (TEXT_PARTS.has(part) || RULE_ID.test(part));
    return [part, isText ? translateMessage(content) : translateTexts(content)];
  });
  return Object.fromEntries(translated) as Shown;
}
