import type { LanguageSpec } from "./types";

// ERB tags: `<%= output %>`, `<% code %>`, `<%# comment %>`, with optional `-` to trim spaces.
const ERB_TAG = /<%(?!%)([=#-]?)([\s\S]*?)(-?%>)/g;

/** Replaces every character except line breaks with a space, so lines and columns do not move. */
function blank(text: string): string {
  return text.replace(/[^\n]/g, " ");
}

/**
 * Turns an ERB view into plain Ruby at the same positions: the HTML becomes spaces and each tag's
 * code stays in place. Every tag ends with `;`, so that two tags on one line stay two statements.
 * Example: `<li><%= item.name %></li>` becomes `       item.name ;      `.
 */
export function erbToRuby(template: string): string {
  let ruby = "";
  let copiedUpTo = 0;
  for (const match of template.matchAll(ERB_TAG)) {
    const [whole, marker = "", code = "", closer = ""] = match;
    const start = match.index ?? 0;
    ruby += blank(template.slice(copiedUpTo, start));
    const opener = blank(`<%${marker}`);
    const body = marker === "#" ? blank(code) : code;
    ruby += opener + body + ";" + " ".repeat(closer.length - 1);
    copiedUpTo = start + whole.length;
  }
  return ruby + blank(template.slice(copiedUpTo));
}

/** The source the parser should read: templates keep only their code, at the same positions. */
export function analyzableSource(source: string, language: LanguageSpec): string {
  return language.template === "erb" ? erbToRuby(source) : source;
}
