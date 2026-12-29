import { readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeProject, findAllFiles, firstStatement, languageFromFileName, type SourceFile } from "@humanreadable/core";
import { chooseLanguage, findTemplate, setLanguage, translate, translateMessage, translateTexts, TRANSLATIONS, type Language } from "../src/language";
import { MESSAGE_TEMPLATES, MESSAGE_VALUES } from "../src/messageTemplates";

const OTHER_LANGUAGES: Language[] = ["fr", "es", "de", "it"];

/** The `packages` folder, found from the root of the repository or from the compiled tests. */
function packagesFolder(): string {
  let folder = __dirname;
  while (!readdirSync(folder).includes("packages") || !readdirSync(path.join(folder, "packages")).includes("vscode")) {
    folder = path.dirname(folder);
  }
  return path.join(folder, "packages");
}

function readText(quotedText: string): string {
  return JSON.parse(quotedText) as string;
}

/** The texts written in `translate("…")` and `say("…")`, and both forms of the words given to `counted`. */
function textsOf(source: string): string[] {
  const whole = [...source.matchAll(/\b(?:translate|say)\(\s*("(?:[^"\\]|\\.)*")/g)].map(([, text = ""]) => readText(text));
  const calls = [...source.matchAll(/\bcounted\(([^;]*?"[a-z ]+")\)/g)].map(([, call = ""]) => call);
  // The other short words of these calls are conditions, like `scope === "new"`.
  const words = calls.flatMap((call) => [...call.matchAll(/"([a-z ]{4,})"/g)].map(([, word = ""]) => word)).concat("fix");
  return [...whole, ...words.flatMap((word) => [`{count} ${word}`, `{count} ${word}${word.endsWith("x") ? "es" : "s"}`])];
}

/** Every text that the code asks to translate. */
function askedTexts(): string[] {
  const asked = new Set<string>([...MESSAGE_TEMPLATES, ...MESSAGE_VALUES]);
  const vscode = path.join(packagesFolder(), "vscode");
  const sources = ["src", "media"].flatMap((folder) =>
    readdirSync(path.join(vscode, folder))
      .filter((file) => /\.(ts|js)$/.test(file) && !file.startsWith("language."))
      .map((file) => readFileSync(path.join(vscode, folder, file), "utf8")),
  );
  for (const source of sources) {
    textsOf(source).forEach((text) => asked.add(text));
  }
  const panelState = readFileSync(path.join(vscode, "src", "panelState.ts"), "utf8");
  for (const [, text = ""] of panelState.matchAll(/(?:title|advice|label|explanation): ("(?:[^"\\]|\\.)*")/g)) {
    asked.add(readText(text));
  }
  return [...asked];
}

function places(text: string): string {
  return [...new Set(text.match(/\{\w+\}/g) ?? [])].sort().join(" ");
}

describe("the languages", () => {
  it("follows the settings, or else VS Code, or else English", () => {
    expect([chooseLanguage("de", "fr"), chooseLanguage("auto", "fr-CA"), chooseLanguage("auto", "ja")]).toEqual(["de", "fr", "en"]);
  });

  it("has every text in every language, with the same values in it", () => {
    const asked = askedTexts();
    expect(asked.length > 250).toBe(true);
    for (const language of OTHER_LANGUAGES) {
      const texts = TRANSLATIONS[language];
      expect([language, asked.filter((text) => !texts[text])]).toEqual([language, []]);
      expect([language, Object.entries(texts).filter(([english, text]) => places(english) !== places(text))]).toEqual([language, []]);
    }
  });

  it("has the same commands and settings in every language", () => {
    const vscode = path.join(packagesFolder(), "vscode");
    const readNames = (file: string): string[] => Object.keys(JSON.parse(readFileSync(path.join(vscode, file), "utf8")) as object).sort();
    const english = readNames("package.nls.json");
    for (const language of OTHER_LANGUAGES) {
      expect([language, readNames(`package.nls.${language}.json`)]).toEqual([language, english]);
    }
    const used = [...readFileSync(path.join(vscode, "package.json"), "utf8").matchAll(/"%([^%"]+)%"/g)].map(([, name = ""]) => name);
    expect([...new Set(used)].sort()).toEqual(english);
  });

  it("recognizes every message that the core writes about the examples", async () => {
    const files: SourceFile[] = [];
    for await (const fileName of findAllFiles(path.join(packagesFolder(), "core", "test", "samples"))) {
      const language = languageFromFileName(fileName);
      if (language) {
        files.push({ fileName, language, source: readFileSync(fileName, "utf8") });
      }
    }
    const { files: reports } = await analyzeProject(files, { maxFunctionLines: 5, maxFileLines: 20, maxParameters: 1 });
    const messages = reports.flatMap(({ issues }) => issues.flatMap((issue) => [issue.message, firstStatement(issue.message), ...(issue.fix ? [issue.fix.title] : [])]));
    expect(messages.length > 200).toBe(true);
    expect(messages.filter((message) => findTemplate(message) === undefined)).toEqual([]);
  });

  it("translates a message, but never the names of the code", () => {
    setLanguage("fr");
    expect(translateMessage('"data" is a generic name')).toBe('"data" est un nom passe-partout');
    expect(translateMessage('"pay" has the same code as "send" in this file (line 12) and 3 more')).toBe('"pay" a le même code que "send" dans ce fichier (ligne 12) et 3 de plus');
    expect(translateMessage('"prix" is written in French, while the names here are in English')).toBe('"prix" est écrit en français, alors que les noms sont ici en anglais');
    expect(translate("Line {line}", { line: 4 })).toBe("Ligne 4");
    expect(translateTexts({ name: "File", title: "Magic numbers", titles: { HR004: "Magic numbers" } })).toEqual({ name: "File", title: "Nombres magiques", titles: { HR004: "Nombres magiques" } });
    expect(translateMessage("something new")).toBe("something new");
    setLanguage("en");
    expect(translateMessage("Magic numbers")).toBe("Magic numbers");
  });
});
