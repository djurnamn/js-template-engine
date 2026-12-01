import { readFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";

import {
  compileStylesheetSource,
  type CompileStylesheetSourceOptions,
} from "@js-template-engine/stylesheet-loader";

import {
  importHtml,
  type ImportHtmlOptions,
  type ImportResult,
} from "./import-html";
import { formatReport } from "./report";
import { writeTemplateModule } from "./write-template-module";

/** What {@link importHtmlFile} takes beside the file. */
export interface ImportHtmlFileOptions
  extends Omit<ImportHtmlOptions, "stylesheet" | "fileName"> {
  /**
   * The path of the component's stylesheet: a `.css`, `.scss`, `.sass` or
   * `.less` file, compiled to CSS before it is read.
   */
  stylesheetPath?: string;
  /** The directories an SCSS, Sass or Less stylesheet's imports resolve against. */
  loadPaths?: string[];
  /**
   * The compilers of the languages the stylesheet may be written in beside
   * CSS, as `compileStylesheetSource` takes them: `sassSourceCompilers()`
   * of `@js-template-engine/extension-sass` reads `.scss` and `.sass`, and
   * `lessSourceCompilers()` of `@js-template-engine/extension-less` reads
   * `.less`.
   */
  compilers?: CompileStylesheetSourceOptions["compilers"];
}

/** One file an import writes. */
export interface ImportedFile {
  /** The file's path. */
  path: string;
  /** Its text. */
  content: string;
  /** What the file is. */
  kind: "template" | "stylesheet" | "report";
}

/**
 * Imports an HTML file: reads it, compiles the stylesheet beside it when
 * one is given, and reads both with {@link importHtml}. The component is
 * named after the file unless `name` says otherwise.
 *
 * @param filePath - The HTML file's path.
 * @param options - The stylesheet's path, and what `importHtml` takes.
 * @returns The import's result.
 * @throws When a file cannot be read, the stylesheet does not compile, or
 *   `importHtml` refuses the HTML.
 *
 * @example
 * const result = await importHtmlFile('card.html', {
 *   stylesheetPath: 'card.scss',
 * });
 */
export async function importHtmlFile(
  filePath: string,
  options: ImportHtmlFileOptions = {},
): Promise<ImportResult> {
  const { stylesheetPath, loadPaths, compilers, ...rest } = options;
  const html = readFileSync(filePath, "utf8");
  const stylesheet =
    stylesheetPath === undefined
      ? undefined
      : await compileStylesheetSource(stylesheetPath, { loadPaths, compilers });
  return importHtml(html, {
    ...rest,
    fileName: filePath,
    ...(stylesheet === undefined ? {} : { stylesheet }),
  });
}

/**
 * The file name a component's template takes: its name in kebab case,
 * `MediaCard` giving `media-card`.
 *
 * @param name - The component's name.
 * @returns The file's base name, without an extension.
 */
export function templateFileStem(name: string): string {
  return (
    name
      .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
      .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase() || "component"
  );
}

/**
 * The files an import writes: the template at the path given, as a
 * TypeScript module or, for a `.json` path, as JSON; the stylesheet beside
 * it as `<stem>.styles.css`, when the import keeps one; and, when asked
 * for, the report beside it as `<stem>.import.md`.
 *
 * @param result - The import's result.
 * @param templatePath - Where the template is written.
 * @param options - Whether the report is written as a file.
 * @returns The files, the template first.
 *
 * @example
 * importedFiles(result, 'src/components/card.ts').map((file) => file.path);
 * // ['src/components/card.ts', 'src/components/card.styles.css']
 */
export function importedFiles(
  result: ImportResult,
  templatePath: string,
  options: { report?: boolean } = {},
): ImportedFile[] {
  const extension = extname(templatePath);
  const stem = join(dirname(templatePath), basename(templatePath, extension));
  const files: ImportedFile[] = [
    {
      path: templatePath,
      kind: "template",
      content: writeTemplateModule(result.template, {
        format: extension === ".json" ? "json" : "typescript",
        report: result.report,
      }),
    },
  ];
  if (result.stylesheet !== undefined) {
    files.push({
      path: `${stem}.styles.css`,
      kind: "stylesheet",
      content: `${result.stylesheet.trimEnd()}\n`,
    });
  }
  if (options.report === true) {
    files.push({
      path: `${stem}.import.md`,
      kind: "report",
      content: formatReport(result.report),
    });
  }
  return files;
}
