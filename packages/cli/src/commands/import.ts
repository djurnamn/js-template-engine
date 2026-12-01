import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";

import { lessSourceCompilers } from "@js-template-engine/extension-less";
import { sassSourceCompilers } from "@js-template-engine/extension-sass";
import {
  importedFiles,
  importHtmlFile,
  summarizeReport,
  templateFileStem,
  type StylesMode,
} from "@js-template-engine/html-importer";

import { Option, type Command } from "commander";

import { errorLines, sourceLabel } from "../reporting";

/** The conventions `--convention` takes. */
export const importConventions = ["bem", "suit", "none"] as const;

/** Where `--styles` keeps the styles an import reads. */
export const importStyles = ["sibling", "inline"] as const;

/** The `import` command's parsed options. */
export interface ImportCommandOptions {
  /** The component's stylesheet: a CSS, SCSS, Sass or Less file. */
  stylesheet?: string;
  /** The component's name; defaults to the HTML file's name in PascalCase. */
  name?: string;
  /** The naming convention to read the classes with; both are tried when omitted. */
  convention?: (typeof importConventions)[number];
  /** A word the convention puts in front of every component's name. */
  namingNamespace?: string;
  /** Where the styles are kept; defaults to `'sibling'`. */
  styles?: StylesMode;
  /** The template file to write; defaults to `<name>.ts` in the working directory. */
  output?: string;
  /** A selector naming the one element to import. */
  select?: string;
  /** Whether the report is also written beside the template. */
  report?: boolean;
  /** Whether existing files are overwritten. */
  force?: boolean;
  /** The cascade layer the build wraps the component's rules in. */
  stylingLayer?: string;
  /** The layer order the build declares ahead of the wrapper. */
  stylingLayerOrder: string[];
  /**
   * Whether the input is read as the engine's own html output, its
   * comments and placeholders as the nodes they stand for.
   */
  engineAnnotations?: boolean;
  /** The directories an SCSS, Sass or Less stylesheet's imports resolve against. */
  loadPath: string[];
}

/**
 * Imports a static HTML file as a template for a person to finish.
 *
 * The template is written as a TypeScript module, or as JSON when
 * `--output` names a `.json` file, with the stylesheet beside it as
 * `<name>.styles.css` unless `--styles inline` writes the rules into the
 * template. What was guessed and what is left for a person is printed, and
 * written beside the template with `--report`. An existing file is not
 * overwritten without `--force`. The command exits non-zero when the HTML
 * cannot be imported or a file would be overwritten.
 *
 * @param source - The HTML file.
 * @param options - The parsed command options.
 */
export async function importCommand(
  source: string,
  options: ImportCommandOptions,
): Promise<void> {
  const filePath = resolve(source);
  const label = sourceLabel(filePath);
  try {
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      throw new Error(`No HTML file found at '${source}'`);
    }
    const result = await importHtmlFile(filePath, {
      name: options.name,
      select: options.select,
      styles: options.styles,
      convention: options.convention,
      namespace: options.namingNamespace,
      engineAnnotations: options.engineAnnotations,
      layer:
        options.stylingLayer === undefined
          ? undefined
          : {
              name: options.stylingLayer,
              order:
                options.stylingLayerOrder.length > 0
                  ? options.stylingLayerOrder
                  : undefined,
            },
      stylesheetPath:
        options.stylesheet === undefined
          ? undefined
          : resolve(options.stylesheet),
      loadPaths: options.loadPath.map((path) => resolve(path)),
      compilers: { ...sassSourceCompilers(), ...lessSourceCompilers() },
    });
    const templatePath = resolve(
      options.output ?? `${templateFileStem(result.name)}.ts`,
    );
    const files = importedFiles(result, templatePath, {
      report: options.report,
    });
    const existing = files.filter((file) => existsSync(file.path));
    if (existing.length > 0 && options.force !== true) {
      throw new Error(
        `${existing.map((file) => sourceLabel(file.path)).join(" and ")} already ${existing.length === 1 ? "exists" : "exist"}; pass --force to overwrite, or --output to write elsewhere`,
      );
    }
    for (const file of files) {
      mkdirSync(dirname(file.path), { recursive: true });
      writeFileSync(file.path, file.content);
      console.log(`wrote ${relative(process.cwd(), file.path)}`);
    }
    for (const line of summarizeReport(result.report)) {
      console.log(line);
    }
  } catch (error) {
    for (const line of errorLines(error)) {
      console.error(`${label}: error: ${line}`);
    }
    process.exitCode = 1;
  }
}

/**
 * Adds the `import` command to the program.
 *
 * @param program - The `js-template-engine` program.
 */
export function registerImportCommand(program: Command): void {
  program
    .command("import")
    .description(
      "Write a template from a static HTML file and its stylesheet, for a person to finish",
    )
    .argument(
      "<source>",
      "HTML file: a fragment, or a document whose body is read",
    )
    .option(
      "--stylesheet <path>",
      "a CSS, SCSS, Sass or Less stylesheet holding the component's styles; omitted, the HTML's own style elements are read",
    )
    .option(
      "--name <name>",
      "component name; defaults to the source filename in PascalCase",
    )
    .addOption(
      new Option(
        "--convention <name>",
        "naming convention the classes are read with, or none to keep every class as written; omitted, bem and suit are both tried and the one explaining the most classes is used",
      ).choices([...importConventions]),
    )
    .option(
      "--naming-namespace <word>",
      "word the convention puts in front of every component's name, as render takes it",
    )
    .addOption(
      new Option(
        "--styles <mode>",
        "where the styles are kept: a stylesheet beside the template, <name>.styles.css, or style objects in the template (default 'sibling')",
      ).choices([...importStyles]),
    )
    .option(
      "--output <path>",
      "template file to write, a .ts module or a .json file; defaults to <name>.ts in the working directory",
    )
    .option(
      "--select <selector>",
      "selector naming the one element to import, for HTML that holds more than the component",
    )
    .option(
      "--report",
      "also write the report beside the template, as <name>.import.md",
    )
    .option("--force", "overwrite existing files")
    .option(
      "--styling-layer <name>",
      "cascade layer the build wraps the component's rules in, as render takes it: the import checks its result built in that layer, and reads a stylesheet whose rules sit in one @layer block of that name without the block",
    )
    .option(
      "--styling-layer-order <names>",
      "comma-separated cascade layer order the build declares ahead of the wrapper",
      (value: string) =>
        value
          .split(",")
          .map((name) => name.trim())
          .filter((name) => name.length > 0),
      [] as string[],
    )
    .option(
      "--engine-annotations",
      "read the input as the engine's own html output: its marker comments and {{ expression }} placeholders become the nodes and expressions they stand for, each listed in the report; without it every comment stays a comment and every brace stays text",
    )
    .option(
      "--load-path <path>",
      "directory the imports of an SCSS, Sass or Less --stylesheet resolve against (repeatable)",
      (value: string, previous: string[]) => [...previous, value],
      [] as string[],
    )
    .action(importCommand);
}
