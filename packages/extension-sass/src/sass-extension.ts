import type {
  AtRuleClaim,
  Extension,
  StylesheetLanguageExtension,
  Template,
  TemplateViolation,
} from "@js-template-engine/types";

import { resolveSassStyles } from "./resolve-sass";
import { scssWriter } from "./scss-writer";

export { SASS_LAYER_ORDER_FILE } from "./scss-writer";

/** The options of {@link sass}. */
export interface SassOptions {
  /**
   * Directories Sass resolves `@use`, `@forward`, `@import` and `@include`
   * against, matching Sass's own load-path model. Under SCSS output they
   * are the consumer's own Sass build's to set; they are read here when
   * Sass source is resolved to CSS.
   */
  loadPaths?: readonly string[];
  /**
   * Sass importers tried beside the load paths on every compile, such as
   * one that resolves a package's `pkg:` URLs. Each is a Dart Sass importer
   * object (an `Importer` or a `FileImporter`).
   */
  importers?: readonly unknown[];
  /**
   * Whether the build's stylesheets are written as SCSS. `true` (default)
   * selects the `scss` language. `false` leaves the language to the build,
   * and resolves the Sass source in a template to CSS for it.
   */
  output?: boolean;
}

/** The Sass extension that writes SCSS: a stylesheet language extension. */
export type SassExtension = StylesheetLanguageExtension;

/**
 * The Sass extension that writes no stylesheet of its own: it resolves the
 * Sass source in a template to CSS for the language the build writes.
 */
export type SassSourceExtension = Extension & {
  readonly atRules: AtRuleClaim;
};

/**
 * The warning for a selector key still holding Sass interpolation
 * (`#{&}--dense`) in a build no Sass compile reads: it reaches the
 * stylesheet as written and matches nothing.
 */
function unresolvedKeyWarning(
  key: string,
  { hasClass }: { readonly hasClass: boolean },
): string | undefined {
  if (!key.includes("#{")) {
    return undefined;
  }
  return (
    `The selector '${key}' holds Sass interpolation, and these styles are not compiled through Sass, ` +
    `so it is written to the stylesheet as it stands and matches nothing. ` +
    (hasClass
      ? `Set the styling language to 'scss', or write the selector without #{...}`
      : `The element has no class for Sass to build on, so the 'scss' language would not help: ` +
        `give the element a class, or write the selector without #{...}`)
  );
}

/**
 * Checks the value of an `@include ...` key: `true`, a statement with no
 * content, or an object, the include's content block.
 */
function validateValue(_key: string, value: unknown): string | undefined {
  return value === true ||
    (typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      !("$expression" in value))
    ? undefined
    : "An '@include' value must be `true` (a no-content statement) or an object (a content block)";
}

/** Whether a value is a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Checks a template's `extensions.sass` blocks: the component's holds a
 * `preamble` that is a string, and no node below it holds one, since the
 * preamble is the component's.
 */
function validateOverrides(template: Template): TemplateViolation[] {
  const violations: TemplateViolation[] = [];
  const visit = (value: unknown, path: string, root: boolean): void => {
    if (Array.isArray(value)) {
      value.forEach((entry, index) => visit(entry, `${path}[${index}]`, root));
      return;
    }
    if (!isRecord(value)) {
      return;
    }
    const block = isRecord(value.extensions)
      ? value.extensions.sass
      : undefined;
    const blockPath = `${path === "" ? "" : `${path}.`}extensions.sass`;
    if (block !== undefined && typeof value.type === "string") {
      if (!root) {
        violations.push({
          message:
            "'extensions.sass' is read on the component alone, where its 'preamble' is the component's Sass preamble; a node takes none",
          nodePath: blockPath,
        });
      } else if (!isRecord(block)) {
        violations.push({
          message:
            "'extensions.sass' must be an object, such as { preamble: \"@use 'tokens';\" }",
          nodePath: blockPath,
        });
      } else if (
        block.preamble !== undefined &&
        typeof block.preamble !== "string"
      ) {
        violations.push({
          message:
            "'extensions.sass.preamble' must be a string of Sass: the @use lines, variables and mixins the component's styles resolve against",
          nodePath: `${blockPath}.preamble`,
        });
      }
    }
    for (const [key, entry] of Object.entries(value)) {
      if (key !== "extensions" && (Array.isArray(entry) || isRecord(entry))) {
        visit(entry, path === "" ? key : `${path}.${key}`, false);
      }
    }
  };
  if (Array.isArray(template)) {
    template.forEach((node, index) => visit(node, `[${index}]`, false));
  } else {
    visit(template, "", true);
  }
  return violations;
}

/**
 * Creates the Sass extension.
 *
 * With no options it selects the `scss` stylesheet language: each
 * component's stylesheet is written as nested SCSS blocks in a `.scss`
 * file, for the consumer's own Sass build, with `@include` keys and the
 * component's Sass preamble written as they stand.
 *
 * With `output: false` it writes no stylesheet. The build writes its own
 * language, and the extension resolves `@include` keys, Sass functions and
 * `$variables` to plain CSS first, against `loadPaths` and `importers`.
 *
 * Either way the extension claims the `@include` at-rule key of a style
 * object, and reads a component's `extensions.sass.preamble` as its Sass
 * preamble: `@use` lines, variables and mixins at file scope.
 *
 * @param options - The load paths, the importers and whether SCSS is
 *   written.
 * @returns The extension.
 *
 * @example
 * process(template, {
 *   extensions: [react(), sass({ loadPaths: ['styles'] })],
 *   styling: { placement: 'separate-file' },
 * });
 * // files: Button.tsx, Button.scss
 *
 * @example
 * process(template, {
 *   extensions: [react(), sass({ loadPaths: ['styles'], output: false })],
 * });
 * // files: Button.tsx, its styles resolved to CSS
 */
export function sass(
  options: SassOptions & { output: false },
): SassSourceExtension;
export function sass(options?: SassOptions): SassExtension;
export function sass(
  options: SassOptions = {},
): SassExtension | SassSourceExtension {
  const compiler = {
    loadPaths: options.loadPaths ?? [],
    importers: options.importers ?? [],
  };
  const source: SassSourceExtension = {
    key: "sass",
    overrideKeys: { component: ["preamble"] },
    validateOverrides,
    atRules: {
      names: ["include"],
      resolve: (styles, tools) => resolveSassStyles(styles, compiler, tools),
      unresolvedKeyWarning,
      validateValue,
    },
  };
  return options.output === false
    ? source
    : { ...source, kind: "stylesheet-language", writer: scssWriter() };
}
