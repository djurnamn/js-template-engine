import { pathToFileURL } from "node:url";

import type * as sass from "sass";

/** A Sass source to compile to CSS. */
export interface SassSource {
  /** The source text. */
  text: string;
  /** `'sass'` for the indented syntax; anything else is SCSS. */
  language: string;
  /** The source file's absolute path, when the source is a file. */
  filePath?: string;
  /** The absolute directories `@use`, `@forward` and `@import` resolve against. */
  loadPaths: string[];
  /**
   * Whether the CSS ends with an inline source map, so a position in it can
   * be read back as a line of the source.
   */
  sourceMap?: boolean;
}

/** What {@link sassSourceCompilers} reads. */
export interface SassSourceCompilerOptions {
  /**
   * Sass importers tried beside the load paths, such as one that resolves a
   * package's own `pkg:` URLs. Each is a Dart Sass importer object.
   */
  importers?: readonly unknown[];
}

/**
 * The compilers of Sass's two syntaxes, SCSS and the indented one, each
 * under its language's name and file extension: what a reader of
 * stylesheet sources takes to read `.scss` and `.sass` files.
 *
 * @param options - The importers tried beside the load paths.
 * @returns The compilers, `{ scss, sass }`, each returning CSS.
 *
 * @example
 * sassSourceCompilers().scss({
 *   text: '.card { &:hover { color: red; } }',
 *   language: 'scss',
 *   loadPaths: [],
 * }); // '.card:hover {\n  color: red;\n}'
 */
export function sassSourceCompilers(
  options: SassSourceCompilerOptions = {},
): Record<"scss" | "sass", (source: SassSource) => string> {
  const compile = (source: SassSource): string => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const compiler = require("sass") as typeof sass;
    const result = compiler.compileString(source.text, {
      syntax: source.language === "sass" ? "indented" : "scss",
      loadPaths: source.loadPaths,
      ...(options.importers === undefined
        ? {}
        : {
            importers: options.importers as sass.Options<"sync">["importers"],
          }),
      style: "expanded",
      ...(source.filePath === undefined
        ? {}
        : { url: pathToFileURL(source.filePath) }),
      ...(source.sourceMap === true ? { sourceMap: true } : {}),
    });
    if (source.sourceMap !== true || result.sourceMap === undefined) {
      return result.css;
    }
    const map = Buffer.from(JSON.stringify(result.sourceMap)).toString(
      "base64",
    );
    return `${result.css}\n/*# sourceMappingURL=data:application/json;base64,${map} */`;
  };
  return { scss: compile, sass: compile };
}
