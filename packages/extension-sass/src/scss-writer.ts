import type {
  NestingDialect,
  Stylesheet,
  StylesheetSourceSyntax,
  StylesheetWriter,
} from "@js-template-engine/types";

/** Sass load at-rules, which must precede everything else in a `.scss` file. */
const SASS_LOAD_PATTERN = /^@(?:use|forward)\b/;

/**
 * The generated Sass module stating the cascade layer order, written beside
 * each SCSS stylesheet that loads it: a partial, so no component's file
 * name can meet it.
 */
export const SASS_LAYER_ORDER_FILE = "_layer-order.scss";

/**
 * The load each SCSS stylesheet starts with under a layer order, a separate
 * one or a component file's style block. Loaded without a namespace
 * (`as *`): the module has no members, and a stylesheet whose preamble
 * loads a module of the kit's own named `layer-order` would otherwise meet
 * its namespace twice.
 */
const LAYER_ORDER_LOAD = "@use './layer-order' as *;";

/**
 * What SCSS makes of a style object: every nested key a nested block, and a
 * selector that extends `&` joined to it.
 */
export const SCSS_DIALECT: NestingDialect = {
  unspellable: "suffix",
  nestsUnderComplexParent: true,
};

/**
 * What SCSS adds to CSS where the names a stylesheet defines are read: its
 * comments, interpolation and variables, the statements and blocks that
 * write nothing where they stand, and the blocks written only where a
 * mixin is included or a condition holds.
 */
export const SCSS_SOURCE_SYNTAX: StylesheetSourceSyntax = {
  lineComments: true,
  interpolation: {
    open: "#{",
    close: "}",
    description:
      "a selector with Sass interpolation, whose class names the engine cannot read ahead of the Sass build",
  },
  variableDeclaration: /^\$/,
  silentStatements: /^@(?:use|forward|debug|warn|error|extend|return)\b/,
  rulelessAtRules: /^@function\b/,
  expandedAtRules: /^@include\b/,
  conditionalAtRules: {
    pattern: /^@(?:mixin|if|else|each|for|while|include|at-root)\b/,
    description:
      "a selector inside a @mixin, a control rule or an include's content block, which the engine cannot tell is built",
  },
};

/**
 * Splits the leading run of Sass loads off a preamble: its `@use` and
 * `@forward` statements, each to its closing `;`, with the blank lines and
 * comments between them. Anything else ends the run.
 */
function splitLoads(text: string): { loads: string; rest: string } {
  const lines = text.split("\n");
  let index = 0;
  let lastLoad = -1;
  while (index < lines.length) {
    const line = lines[index].trim();
    if (line === "" || line.startsWith("//") || line.startsWith("/*")) {
      index += 1;
      continue;
    }
    if (!SASS_LOAD_PATTERN.test(line)) {
      break;
    }
    while (index < lines.length && !lines[index].trimEnd().endsWith(";")) {
      index += 1;
    }
    lastLoad = index;
    index += 1;
  }
  return {
    loads: lines
      .slice(0, lastLoad + 1)
      .join("\n")
      .trim(),
    rest: lines
      .slice(lastLoad + 1)
      .join("\n")
      .trim(),
  };
}

/**
 * The Sass preamble of a component: the `preamble` of its `extensions.sass`
 * block, ahead of its component-level style, which is written at file scope
 * too. Sass takes its loads before anything else, so where both are
 * present the `@use` and `@forward` statements that lead each of them lead
 * the result, the preamble's first, and the rest of each follows in the
 * same order. One of them alone is written as it stands.
 *
 * @param overrides - The component's `extensions` blocks.
 * @param componentStyle - The component-level style, trimmed.
 * @returns The preamble; empty when there is neither.
 *
 * @example
 * sassPreamble({ sass: { preamble: '$gap: 4px;' } }, "@use 'tokens';\n.x {}");
 * // "@use 'tokens';\n\n$gap: 4px;\n\n.x {}"
 */
export function sassPreamble(
  overrides: Readonly<Record<string, unknown>>,
  componentStyle: string | undefined,
): string {
  const authored = (overrides.sass as { preamble?: unknown } | undefined)
    ?.preamble;
  const preamble = typeof authored === "string" ? authored.trim() : "";
  const style = componentStyle ?? "";
  if (preamble === "" || style === "") {
    return preamble === "" ? style : preamble;
  }
  const first = splitLoads(preamble);
  const second = splitLoads(style);
  return [
    [first.loads, second.loads].filter((part) => part !== "").join("\n"),
    first.rest,
    second.rest,
  ]
    .filter((part) => part !== "")
    .join("\n\n");
}

/**
 * Creates the SCSS stylesheet writer: nested style objects written as
 * nested SCSS blocks, for the consumer's own Sass build, with `@include`
 * keys and the preamble written as they stand. Pseudo-selector keys become
 * `&:hover`, and parent-modifier keys (`.ancestor &`) and at-rule keys
 * (`@media ...`) nest verbatim. The cascade layer order is stated by
 * loading {@link SASS_LAYER_ORDER_FILE} first.
 *
 * @returns The writer.
 *
 * @example
 * scssWriter().fileExtension; // 'scss'
 */
export function scssWriter(): StylesheetWriter {
  return {
    language: "scss",
    fileExtension: "scss",
    styleBlockLanguage: "scss",
    needsCompilation: true,
    carriesStatements: true,
    passesThrough: ["include"],
    unresolvedSource: SCSS_SOURCE_SYNTAX,
    // Sass allows nothing before a stylesheet's loads and writes each
    // loaded module's CSS ahead of the stylesheet's own, so the layer order
    // is stated in a module of its own, loaded first.
    companionFiles: (css, { layer }) =>
      layer?.order !== undefined &&
      layer.order.length > 0 &&
      css.startsWith(LAYER_ORDER_LOAD)
        ? [
            {
              path: SASS_LAYER_ORDER_FILE,
              content: `@layer ${layer.order.join(", ")};\n`,
            },
          ]
        : [],
    write: (stylesheet, tools) => {
      const preamble = sassPreamble(
        stylesheet.overrides,
        stylesheet.componentStyle,
      );
      const source: Stylesheet = {
        ...stylesheet,
        componentStyle: preamble === "" ? undefined : preamble,
        classNames: () => stylesheet.classNames(),
        carriedTogether: (first, second) =>
          stylesheet.carriedTogether(first, second),
      };
      return tools.textStylesheet(source, {
        rule: (rule) => tools.nestedRules(rule, SCSS_DIALECT),
        leadingStatements: SASS_LOAD_PATTERN,
        layerOrderLoad: LAYER_ORDER_LOAD,
      });
    },
  };
}
