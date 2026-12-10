import { readFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";

import { markLessRoot, unmarkLessRoot } from "./less-root";
import { StylesheetError } from "./stylesheet-error";

/**
 * The language a stylesheet source is written in, by the name its file
 * extension gives it: `'css'`, which the loader reads as it is, or the name
 * a compiler was passed under (`'scss'`).
 */
export type StylesheetSourceLanguage = "css" | (string & {});

/** A stylesheet source given as text. */
export interface StylesheetSourceText {
  /** The source text. */
  text: string;
  /** The language the text is written in. */
  language: StylesheetSourceLanguage;
}

/** What a {@link StylesheetSourceCompiler} is handed. */
export interface StylesheetSourceToCompile {
  /** The source text. */
  text: string;
  /** The language the text is written in, as the compiler was passed. */
  language: string;
  /** The source file's absolute path, when the source is a file. */
  filePath?: string;
  /**
   * The absolute directories the source's imports resolve against, the
   * source file's own first.
   */
  loadPaths: string[];
  /**
   * Whether the CSS is asked to end with an inline source map, so the
   * loader can name the line of the source a rule was written on. A
   * compiler may leave it out; errors then give lines of the CSS.
   */
  sourceMap?: boolean;
}

/**
 * Compiles a stylesheet source of one language to CSS.
 *
 * @param source - The source text, with where its imports resolve.
 * @returns The CSS.
 */
export type StylesheetSourceCompiler = (
  source: StylesheetSourceToCompile,
) => string | Promise<string>;

/** What {@link compileStylesheetSource} reads beside the source. */
export interface CompileStylesheetSourceOptions {
  /**
   * Directories the source's imports resolve against, after the source
   * file's own directory.
   */
  loadPaths?: string[];
  /**
   * The compilers of the languages a source may be written in beside CSS,
   * each under its language's name, which is also the file extension it is
   * found by: `{ scss: compile }` reads `card.styles.scss`.
   */
  compilers?: Readonly<Record<string, StylesheetSourceCompiler>>;
}

/** Where compilers come from, for an error about a missing one. */
const COMPILER_SOURCES =
  "Pass compilers in the 'compilers' option: sassSourceCompilers() from @js-template-engine/extension-sass reads .scss and .sass, and lessSourceCompilers() from @js-template-engine/extension-less reads .less. Or compile the stylesheet to CSS first";

/** The extensions a set of compilers reads, as an error lists them. */
function readableExtensions(
  compilers: Readonly<Record<string, StylesheetSourceCompiler>>,
): string {
  const extensions = ["css", ...Object.keys(compilers)].map(
    (language) => `.${language}`,
  );
  return extensions.length === 1
    ? extensions[0]
    : `${extensions.slice(0, -1).join(", ")} and ${extensions[extensions.length - 1]}`;
}

/**
 * Compiles a stylesheet source to CSS, ready for `attachStylesheet`. CSS is
 * returned as it is, and a source in another language goes through the
 * compiler passed for that language, such as the ones the Sass and Less
 * extension packages export.
 *
 * @param source - The path of a stylesheet file, whose extension names its
 *   language, or the source text with its language.
 * @param options - The load paths imports resolve against, and the
 *   compilers.
 * @returns The CSS.
 * @throws {StylesheetError} When no compiler was passed for the source's
 *   language, the file cannot be read, or the source does not compile.
 *
 * @example
 * const css = await compileStylesheetSource('src/components/card.styles.scss', {
 *   loadPaths: ['src/styles'],
 *   compilers: { ...sassSourceCompilers() },
 * });
 */
export async function compileStylesheetSource(
  source: string | StylesheetSourceText,
  options: CompileStylesheetSourceOptions = {},
): Promise<string> {
  const read = readStylesheetSource(source, options);
  return read.language === "css" ? read.text : compileSource(read, options);
}

/** A stylesheet source as read, ready to parse or compile. */
export interface ReadStylesheetSource {
  /** The source text. */
  text: string;
  /** The language the text is written in. */
  language: StylesheetSourceLanguage;
  /** The source file's absolute path, when the source is a file. */
  filePath?: string;
  /** The source as errors name it: its path as given, when it is a file. */
  label?: string;
}

/**
 * Reads a stylesheet source: a file, whose extension names its language,
 * or text with its language.
 *
 * @param source - The path of a stylesheet file, or the text.
 * @param options - The compilers, which say what languages are read.
 * @returns The text, its language and where it was read from.
 * @throws {StylesheetError} When no compiler was passed for a file's
 *   language, or the file cannot be read.
 */
export function readStylesheetSource(
  source: string | StylesheetSourceText,
  options: CompileStylesheetSourceOptions = {},
): ReadStylesheetSource {
  if (typeof source !== "string") {
    return { text: source.text, language: source.language };
  }
  const compilers = options.compilers ?? {};
  const filePath = resolve(source);
  const language = extname(filePath).toLowerCase().slice(1);
  if (language !== "css" && compilers[language] === undefined) {
    throw new StylesheetError([
      Object.keys(compilers).length === 0
        ? `'${source}' is read with a compiler for '${language}', and none was passed. ${COMPILER_SOURCES}`
        : `'${source}' is not a stylesheet this loader reads as it is called: its extension is none of ${readableExtensions(compilers)}. ${COMPILER_SOURCES}`,
    ]);
  }
  try {
    return {
      text: readFileSync(filePath, "utf8"),
      language,
      filePath,
      label: source,
    };
  } catch (error) {
    throw new StylesheetError([
      `The stylesheet '${source}' cannot be read: ${error instanceof Error ? error.message : String(error)}`,
    ]);
  }
}

/**
 * Compiles a source read by {@link readStylesheetSource} with the compiler
 * of its language, its imports resolving against the source file's
 * directory and the load paths.
 *
 * @param source - The source as read; `text` replaces its text, for
 *   another stylesheet compiled as if it stood in the source's place.
 * @param options - The load paths and the compilers.
 * @param request - Whether to ask for an inline source map, a description
 *   of the text for an error when it is not the source's own, and whether
 *   imports resolve through the load paths alone, as they do for SCSS a
 *   build writes elsewhere, not beside the source file.
 * @returns The CSS.
 * @throws {StylesheetError} When no compiler was passed for the language,
 *   or the text does not compile.
 */
export async function compileSource(
  source: ReadStylesheetSource,
  options: CompileStylesheetSourceOptions,
  request: {
    sourceMap?: boolean;
    label?: string;
    loadPathsOnly?: boolean;
  } = {},
): Promise<string> {
  const { text, language } = source;
  // The file's path makes a compiler resolve imports beside it.
  const filePath = request.loadPathsOnly === true ? undefined : source.filePath;
  const compile = options.compilers?.[language];
  if (compile === undefined) {
    throw new StylesheetError([
      `The ${language} source is read with a compiler for '${language}', and none was passed. ${COMPILER_SOURCES}`,
    ]);
  }
  const loadPaths = [
    ...(filePath === undefined ? [] : [dirname(filePath)]),
    ...(options.loadPaths ?? []).map((path) => resolve(path)),
  ];
  const label =
    request.label ??
    source.label ??
    source.filePath ??
    `the ${language} source`;
  // Less writes a top-level `&` as nothing, so it is marked to come back
  // as `&`, the component's root, as it does from CSS and SCSS.
  const less = language === "less";
  try {
    const css = await compile({
      text: less ? markLessRoot(text) : text,
      language,
      ...(filePath === undefined ? {} : { filePath }),
      loadPaths,
      ...(request.sourceMap === true ? { sourceMap: true } : {}),
    });
    return less ? unmarkLessRoot(css) : css;
  } catch (error) {
    if (error instanceof StylesheetError) {
      throw error;
    }
    throw new StylesheetError([
      `${label} does not compile: ${error instanceof Error ? error.message : String(error)}`,
    ]);
  }
}
