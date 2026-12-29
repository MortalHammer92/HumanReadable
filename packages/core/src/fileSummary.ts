// What a file says about itself: its first comment, and the names it defines.
import type { SourceFile } from "./duplicates";
import { collectDeclaredNames } from "./rules/vagueName";
import { withSyntaxTree } from "./parser";
import { isInside } from "./syntax";
import { analyzableSource } from "./template";
import type { CodeNode, LanguageSpec } from "./types";

const MAX_SUMMARY_LENGTH = 180;
const MIN_SUMMARY_WORDS = 3;
const MAX_NAMES = 6;
// Legal notices, instructions for tools and separators say nothing about the role of a file.
const NOT_A_SUMMARY = /^-\*-|^\$\w+:|copyright|licen[sc]e|spdx|all rights reserved|coding[:=]|eslint|prettier|@ts-|frozen_string|^!|use strict|generated|pylint|noqa|<reference|^[\W_]*$/i;
// Lines that open a file: what is written above them is about the whole file.
const FILE_START = /import|package|include|require|use_|using|namespace|expression_statement|extern|mod_item/;
const COMMENT_SIGNS = /^\s*(\/\*+|\*+\/|\*|\/\/+!?|#+!?|--|<!--)\s?|\s*(\*+\/|-->)\s*$/g;
const PUBLIC_LINE = /^\s*(export|public|pub)\b/;
const CLASS_BODIES = ["class_body", "class_definition", "class_declaration", "declaration_list", "field_declaration_list", "class", "interface_body"];
const QUOTES = /^[a-z]*("""|'''|"|')|("""|'''|"|')$/gi;

export interface FileSummary {
  /** First statement of the comment at the top of the file, when it has one. */
  text?: string;
  /** Main functions and classes, in the order of the file. */
  names: string[];
}

function firstSentence(lines: readonly string[]): string | undefined {
  const paragraphs = lines.map((line) => line.replace(COMMENT_SIGNS, "").trim()).join("\n").split(/\n\s*\n/);
  const useful = paragraphs.map((text) => text.replace(/\s+/g, " ").trim()).find((text) => text !== "" && !NOT_A_SUMMARY.test(text));
  if (useful === undefined || useful.split(" ").length < MIN_SUMMARY_WORDS) {
    return undefined;
  }
  const sentence = /^.*?[.!?](?=\s|$)/.exec(useful)?.[0] ?? useful;
  return sentence.length > MAX_SUMMARY_LENGTH ? `${sentence.slice(0, MAX_SUMMARY_LENGTH).replace(/\s+\S*$/, "")}…` : sentence;
}

/** The comments at the very top of a file, or the documentation text of a Python module. */
function openingText(root: CodeNode, language: LanguageSpec): string[] {
  const lines: string[] = [];
  let lastRow = -1;
  for (const node of root.namedChildren) {
    const text = node.type === "expression_statement" ? node.namedChildren[0] : undefined;
    if (language.id === "python" && text?.type === "string") {
      return text.text.replace(QUOTES, "").split("\n");
    }
    if (!language.commentTypes.includes(node.type)) {
      // Right above a function or a type, the comment is about it, not about the file.
      const isAboutNext = node.startPosition.row === lastRow + 1 && !FILE_START.test(node.type);
      return isAboutNext ? lines.slice(0, Math.max(0, lines.lastIndexOf(""))) : lines;
    }
    // A blank line between two comments starts a new paragraph.
    lines.push(...(lastRow >= 0 && node.startPosition.row > lastRow + 1 ? [""] : []), ...node.text.split("\n"));
    lastRow = node.endPosition.row;
  }
  return lines;
}

type DeclaredName = ReturnType<typeof collectDeclaredNames>[number];

/** What other files can use: not the methods of a class, nor what is defined inside a function. */
function isTopLevel(name: CodeNode, language: LanguageSpec): boolean {
  const definition = name.parent ?? name;
  return !name.text.startsWith("_") && !isInside(definition, language.functionTypes) && !isInside(definition, CLASS_BODIES);
}

export function summarizeFile({ source, language }: SourceFile): Promise<FileSummary> {
  return withSyntaxTree(analyzableSource(source, language), language, (root) => {
    const lines = source.split("\n");
    const isPublic = ({ node }: DeclaredName): boolean => PUBLIC_LINE.test(lines[node.startPosition.row] ?? "");
    const defined = collectDeclaredNames(root, language).filter(({ kind, node }) => (kind === "function" || kind === "class") && isTopLevel(node, language));
    const shown = defined.some(isPublic) ? defined.filter(isPublic) : defined;
    const names = [...new Set(shown.map(({ node }) => node.text))].slice(0, MAX_NAMES);
    const text = firstSentence(openingText(root, language));
    return { names, ...(text === undefined ? {} : { text }) };
  });
}
