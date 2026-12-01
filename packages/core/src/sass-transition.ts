import {
  sass,
  SASS_LAYER_ORDER_FILE,
  SCSS_DIALECT,
  scssWriter,
  type SassSourceExtension,
} from "@js-template-engine/extension-sass";
import type {
  Extension,
  NestedStyleObject,
  ProcessingOptions,
  StylesheetWriter,
  Warning,
} from "@js-template-engine/types";

import { isExpressionBinding } from "./expression-binding";
import type { CollapseVocabulary } from "./self-compound-class";
import { serializeNestedRules } from "./html/writers/nested-blocks";
import type { NormalizedComponent } from "./normalize";
import { visitElements } from "./traverse";
import { variantStylings } from "./variants";

/*
 * Sass without the Sass extension. `styling.language: 'scss'`,
 * `styling.loadPaths`, `styling.sassImporters`, `@include` style keys and
 * the deprecated `$include` key work in a `process()` call that passes no
 * Sass extension, by handing them to `@js-template-engine/extension-sass`
 * here. This is the one module of the engine that imports that package or
 * names what it owns.
 */

/** The Sass extension as a call that passes none gets it, made once. */
let implied: SassSourceExtension | undefined;

/**
 * The at-rule names an extension resolves in a call that passes no
 * extensions at all: the Sass extension's.
 *
 * @returns The names, without the `@`.
 */
export function transitionResolvedAtRules(): readonly string[] {
  implied ??= sass({ output: false });
  return implied.atRules.names;
}

/**
 * The at-rule a deprecated statement key stands for: `$include`, whose
 * value is one statement or a list of them, is the `@include` at-rule.
 *
 * @param key - A style key.
 * @returns The at-rule's name without the `@`, or `undefined` for any
 *   other key.
 *
 * @example
 * deprecatedStatementAtRule('$include'); // 'include'
 * deprecatedStatementAtRule('color'); // undefined
 */
export function deprecatedStatementAtRule(key: string): string | undefined {
  return key === "$include" ? "include" : undefined;
}

/**
 * The extensions a call's stylesheet is built with: the ones it passes,
 * and, when none of them claims the Sass at-rules, the Sass extension built
 * from `styling.loadPaths` and `styling.sassImporters`.
 *
 * @param options - The call's processing options.
 * @returns The extensions.
 */
export function withImpliedSass(options: ProcessingOptions): Extension[] {
  const extensions = options.extensions ?? [];
  const names = transitionResolvedAtRules();
  if (
    extensions.some((extension) =>
      names.some((name) => extension.atRules?.names.includes(name)),
    )
  ) {
    return extensions;
  }
  return [
    ...extensions,
    sass({
      loadPaths: options.styling?.loadPaths,
      importers: options.styling?.sassImporters,
      output: false,
    }),
  ];
}

/** The `styling.language` values written through the Sass extension. */
export const IMPLIED_LANGUAGES: readonly string[] = ["scss"];

/** The SCSS writer, made once. */
let writer: StylesheetWriter | undefined;

/**
 * The writer of a `styling.language` value that names a language of the
 * Sass extension, for a call that passes no stylesheet language extension.
 *
 * @param language - The `styling.language` value.
 * @returns The writer, or `undefined` for any other language.
 */
export function impliedWriter(
  language: string | undefined,
): StylesheetWriter | undefined {
  if (language !== "scss") {
    return undefined;
  }
  writer ??= scssWriter();
  return writer;
}

/**
 * The generated Sass module stating the layer order, written beside each
 * `scss` stylesheet that loads it.
 *
 * @deprecated Read `SASS_LAYER_ORDER_FILE` of
 * `@js-template-engine/extension-sass`, or the files the build's stylesheet
 * writer gives through `companionFiles`. Removed in 3.0.0.
 */
export const LAYER_ORDER_MODULE_FILE = SASS_LAYER_ORDER_FILE;

/**
 * Serializes a nested style object into a single nested SCSS rule block for
 * a selector.
 *
 * @deprecated The SCSS writer belongs to
 * `@js-template-engine/extension-sass`. Removed in 3.0.0.
 *
 * @param selector - The node's stylesheet selector.
 * @param style - The node's style object.
 * @param collapse - The vocabularies a self-compound modifier key collapses
 *   against.
 * @returns The block; empty for a style with nothing to write.
 */
export function serializeRulesScss(
  selector: string,
  style: NestedStyleObject,
  collapse?: readonly CollapseVocabulary[],
): string {
  return serializeNestedRules(
    selector,
    style,
    collapse,
    SCSS_DIALECT,
    transitionResolvedAtRules(),
    transitionResolvedAtRules(),
  ).join("\n\n");
}

/**
 * Returns true when a style object carries a top-level Sass include - the
 * `$include` key or an `@include ...` at-rule key. Like a nested selector
 * it must reach a stylesheet, so its presence binds the node to one even
 * under the `inline` placement.
 *
 * @param style - The node's style object.
 * @returns Whether the style holds an include.
 */
export function hasIncludes(style: NestedStyleObject): boolean {
  return Object.keys(style).some(
    (key) => key === "$include" || key.startsWith("@include"),
  );
}

/** The processing warning emitted once per template that uses `$include`. */
const INCLUDE_DEPRECATION_MESSAGE =
  "The '$include' style key is deprecated and will be removed in 3.0.0; " +
  "use an '@include ...' at-rule key instead (e.g. \"@include name\": true for " +
  'a no-content include, or "@include name": { ... } for a content block).';

/**
 * Returns the `$include` deprecation warning when any node's style
 * (top-level or nested, including conditional attributes and variant arms)
 * carries the deprecated `$include` key - a single notice per template, not
 * one per occurrence.
 *
 * @param component - The normalized component.
 * @returns The warning, or none.
 */
export function collectIncludeDeprecations(
  component: NormalizedComponent,
): Warning[] {
  let found = false;
  visitElements(component.children, (element) => {
    if (styleUsesDollarInclude(element.attributes?.style)) {
      found = true;
    }
    for (const conditional of element.conditionalAttributes ?? []) {
      if (styleUsesDollarInclude(conditional.attributes.style)) {
        found = true;
      }
    }
    for (const { styling } of variantStylings(element)) {
      if (styleUsesDollarInclude(styling.style)) {
        found = true;
      }
    }
  });
  return found ? [{ message: INCLUDE_DEPRECATION_MESSAGE }] : [];
}

/** Whether a style value carries a `$include` key, at any nesting depth. */
function styleUsesDollarInclude(style: NestedStyleObject | undefined): boolean {
  if (style === undefined) {
    return false;
  }
  if (style.$include !== undefined) {
    return true;
  }
  for (const value of Object.values(style)) {
    if (
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      !isExpressionBinding(value) &&
      styleUsesDollarInclude(value as NestedStyleObject)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Validates the value of a deprecated statement key, `$include`: a
 * non-empty string, or an array of non-empty strings (several statements
 * in authored order). The statements themselves are opaque source, checked
 * for non-emptiness and never parsed.
 *
 * @param value - The key's value.
 * @returns What is wrong with the value, with the index of the statement
 *   at fault in a list; `undefined` when the value is one the key takes.
 */
export function deprecatedStatementProblem(
  value: unknown,
): { message: string; index?: number } | undefined {
  const statements = Array.isArray(value) ? value : [value];
  if (statements.length === 0) {
    return {
      message:
        "A '$include' value must be a non-empty string or array of strings",
    };
  }
  const index = statements.findIndex(
    (statement) => typeof statement !== "string" || statement.trim() === "",
  );
  return index === -1
    ? undefined
    : {
        message: "A '$include' statement must be a non-empty string",
        ...(Array.isArray(value) ? { index } : {}),
      };
}
