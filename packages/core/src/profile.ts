import type { StyleProfile } from "./config";
import { withSyntaxTree } from "./parser";
import { nameLanguage } from "./rules/mixedLanguage";
import { nameStyle } from "./rules/namingStyle";
import { collectDeclaredNames } from "./rules/vagueName";
import { analyzableSource } from "./template";
import type { LanguageId, LanguageSpec } from "./types";

/** Counts of the habits seen in a set of names. */
export interface NameHabits {
  snakeCase: number;
  camelCase: number;
  french: number;
  english: number;
}

export function emptyHabits(): NameHabits {
  return { snakeCase: 0, camelCase: 0, french: 0, english: 0 };
}

// A language's style is only written to the profile when enough names show it.
const MIN_NAMES_FOR_STYLE = 5;

/** Counts how the names of one file are written: snake_case or camelCase, French or English. */
export async function countNameHabits(source: string, language: LanguageSpec): Promise<NameHabits> {
  return withSyntaxTree(analyzableSource(source, language), language, (root) => {
    const habits = emptyHabits();
    for (const { node, kind } of collectDeclaredNames(root, language)) {
      const style = kind === "class" ? undefined : nameStyle(node.text);
      habits.snakeCase += style === "snake_case" ? 1 : 0;
      habits.camelCase += style === "camelCase" ? 1 : 0;
      const written = nameLanguage(node.text);
      habits.french += written === "french" ? 1 : 0;
      habits.english += written === "english" ? 1 : 0;
    }
    return habits;
  });
}

/** Turns the habits counted per language into the profile written to .humanreadable.json. */
export function buildStyleProfile(habitsByLanguage: ReadonlyMap<LanguageId, NameHabits>): StyleProfile {
  const naming: NonNullable<StyleProfile["naming"]> = {};
  let french = 0;
  let english = 0;
  for (const [languageId, habits] of habitsByLanguage) {
    if (habits.snakeCase + habits.camelCase >= MIN_NAMES_FOR_STYLE) {
      naming[languageId] = habits.snakeCase >= habits.camelCase ? "snake_case" : "camelCase";
    }
    french += habits.french;
    english += habits.english;
  }
  const profile: StyleProfile = Object.keys(naming).length > 0 ? { naming } : {};
  if (french + english > 0) {
    profile.naturalLanguage = french > english ? "french" : "english";
  }
  return profile;
}
