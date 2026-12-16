import type { StyleProfile } from "../config";
import type { Issue, Rule } from "../types";
import { ENGLISH_WORDS, FRENCH_WORDS } from "./naturalLanguageWords";
import { collectDeclaredNames, splitWords } from "./vagueName";

export const MIXED_LANGUAGE_RULE_ID = "HR102";

type NaturalLanguage = "english" | "french";

/** Which language a name is written in, judged from words that belong to only one language. */
export function nameLanguage(name: string): NaturalLanguage | "both" | undefined {
  // `prénom` and `prenom` are the same word: compare without accents.
  const words = splitWords(name.normalize("NFD").replace(/[̀-ͯ]/g, ""));
  const french = words.some((word) => FRENCH_WORDS.has(word));
  const english = words.some((word) => ENGLISH_WORDS.has(word));
  if (french && english) {
    return "both";
  }
  return french ? "french" : english ? "english" : undefined;
}

const LANGUAGE_LABEL: Record<NaturalLanguage, string> = { english: "English", french: "French" };

/**
 * HR102 mixed-language: flags names in French in code written in English, or the other way round,
 * and names mixing both (`get_prix`). The expected language is the project's (from
 * `humanreadable init`) or else the one most names of the file use.
 */
export function createMixedLanguageRule(profile?: StyleProfile): Rule {
  return {
    id: MIXED_LANGUAGE_RULE_ID,
    name: "mixed-language",
    description: "Names should all be written in the same human language.",
    check(root, { language }) {
      const named = collectDeclaredNames(root, language).map(({ node }) => ({ node, written: nameLanguage(node.text) }));
      const frenchCount = named.filter(({ written }) => written === "french").length;
      const englishCount = named.filter(({ written }) => written === "english").length;
      const expected: NaturalLanguage = profile?.naturalLanguage ?? (frenchCount > englishCount ? "french" : "english");
      const issues: Issue[] = [];
      const reported = new Set<string>();
      for (const { node, written } of named) {
        if (written === undefined || written === expected || reported.has(node.text)) {
          continue;
        }
        reported.add(node.text);
        const problem =
          written === "both"
            ? "mixes French and English words"
            : `is written in ${LANGUAGE_LABEL[written]}, while the names here are in ${LANGUAGE_LABEL[expected]}`;
        issues.push({
          ruleId: MIXED_LANGUAGE_RULE_ID,
          ruleName: "mixed-language",
          severity: "info",
          message: `"${node.text}" ${problem}. Write every name in ${LANGUAGE_LABEL[expected]}, so readers do not have to guess which word was used.`,
          start: node.startPosition,
          end: node.endPosition,
        });
      }
      return issues;
    },
  };
}
