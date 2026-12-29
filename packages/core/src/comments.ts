// Reads the comments of a file as a person does: lines that follow each other are one text.
import { walk } from "./syntax";
import type { CodeNode, LanguageSpec } from "./types";

export interface CommentBlock {
  first: CodeNode;
  last: CodeNode;
  /** The lines without their signs, empty ones left out. */
  lines: string[];
}

const SIGNS = /^\s*(\/\*+|\*+\/|\*|\/\/+!?|#+!?|<!--)\s?|\s*(\*+\/|-->)\s*$/g;

function writtenLines(comment: CodeNode): string[] {
  return comment.text.split("\n").map((line) => line.replace(SIGNS, "").trim()).filter((line) => line !== "");
}

/** Every comment of the file, block comments included. Comments alone on lines that follow each other make one block. */
export function readComments(root: CodeNode, language: LanguageSpec): CommentBlock[] {
  const sourceLines = root.text.split("\n");
  const isAlone = (comment: CodeNode): boolean => (sourceLines[comment.startPosition.row] ?? "").slice(0, comment.startPosition.column).trim() === "";
  const blocks: CommentBlock[] = [];
  for (const comment of walk(root)) {
    if (!language.commentTypes.includes(comment.type)) {
      continue;
    }
    const current = blocks[blocks.length - 1];
    const follows = current !== undefined && current.last.startPosition.row === comment.startPosition.row - 1 && isAlone(current.last) && isAlone(comment);
    if (follows) {
      current.last = comment;
      current.lines.push(...writtenLines(comment));
    } else {
      blocks.push({ first: comment, last: comment, lines: writtenLines(comment) });
    }
  }
  return blocks;
}
