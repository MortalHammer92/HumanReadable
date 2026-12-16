import { promises as fs } from "node:fs";
import {
  configToAnalyzeOptions,
  findConfig,
  isIgnored,
  languageFromFileName,
  mergeAnalyzeOptions,
  type AnalyzeOptions,
  type LoadedConfig,
  type SourceFile,
} from "@humanreadable/core";
import { findSourceFiles } from "./files";

export interface LoadedProject {
  files: SourceFile[];
  /** Settings from .humanreadable.json, with the command-line options applied over them. */
  options: AnalyzeOptions;
  config: LoadedConfig | undefined;
}

/** Reads every supported file under `target`, skipping the files the project config ignores. */
export async function loadProject(target: string, commandLineOptions: AnalyzeOptions): Promise<LoadedProject> {
  const config = await findConfig(target);
  const options = mergeAnalyzeOptions(config ? configToAnalyzeOptions(config.config) : {}, commandLineOptions);
  const files: SourceFile[] = [];
  for await (const fileName of findSourceFiles(target)) {
    const language = languageFromFileName(fileName);
    if (language && !(config && isIgnored(fileName, config.directory, config.config.ignore ?? []))) {
      files.push({ fileName, source: await fs.readFile(fileName, "utf8"), language });
    }
  }
  return { files, options, config };
}
