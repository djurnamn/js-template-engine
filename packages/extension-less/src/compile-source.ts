/** A Less source to compile to CSS. */
export interface LessSource {
  /** The source text. */
  text: string;
  /** The source file's absolute path, when the source is a file. */
  filePath?: string;
  /** The absolute directories `@import` resolves against. */
  loadPaths: string[];
  /**
   * Whether the CSS ends with an inline source map, so a position in it can
   * be read back as a line of the source.
   */
  sourceMap?: boolean;
}

/** The parts of the `less` package the compile calls. */
interface LessCompiler {
  render(
    source: string,
    options: {
      paths: string[];
      filename?: string;
      sourceMap?: { sourceMapFileInline: boolean };
    },
  ): Promise<{ css: string }>;
}

/**
 * The compiler of Less sources, under its language's name and file
 * extension: what a reader of stylesheet sources takes to read `.less`
 * files. It compiles with the `less` package, an optional peer dependency
 * needed only here; writing Less needs none.
 *
 * @returns The compiler, `{ less }`, resolving to CSS.
 * @throws When the `less` package is not installed, once a source is
 *   compiled.
 *
 * @example
 * await lessSourceCompilers().less({
 *   text: '.card { &--large { margin: 0; } }',
 *   loadPaths: [],
 * }); // '.card--large {\n  margin: 0;\n}\n'
 */
export function lessSourceCompilers(): Record<
  "less",
  (source: LessSource) => Promise<string>
> {
  return {
    less: async (source) => {
      let compiler: LessCompiler;
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const loaded = require("less") as LessCompiler & {
          default?: LessCompiler;
        };
        compiler = loaded.default ?? loaded;
      } catch {
        throw new Error(
          "a Less stylesheet is compiled with the 'less' package, which is not installed. Install it beside @js-template-engine/extension-less, or compile the stylesheet to CSS first",
        );
      }
      const { css } = await compiler.render(source.text, {
        paths: source.loadPaths,
        ...(source.filePath === undefined ? {} : { filename: source.filePath }),
        ...(source.sourceMap === true
          ? { sourceMap: { sourceMapFileInline: true } }
          : {}),
      });
      return css;
    },
  };
}
