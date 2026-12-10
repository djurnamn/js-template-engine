import type * as sass from "sass";

import type {
  ClaimedStyles,
  NestedSelectorBlock,
  NestedStyleObject,
  ResolvedStyles,
  StylesheetTools,
} from "@js-template-engine/types";

import { sassPreamble, SCSS_DIALECT } from "./scss-writer";

/**
 * The placeholder root each style is compiled under. Sass expands `&` (and
 * `#{&}` interpolations) against it; the compiled selectors are then
 * re-relativized back to `&` so the result is selector-agnostic and is a
 * nested-`&` style object again. A class selector survives interpolation
 * cleanly (`#{&}--soft` becomes `....--soft`) and cannot occur in real
 * authored CSS.
 */
const PLACEHOLDER = ".JTE_SASS_ROOT_PLACEHOLDER";

/** What every compile of a component's Sass resolves loads against. */
export interface SassCompiler {
  /** The stylesheet language the resolved styles are written in. */
  language: string;
  /** The directories loads resolve against. */
  loadPaths: readonly string[];
  /** The importers tried beside the load paths. */
  importers: readonly unknown[];
}

/** A `@use`, `@forward` or `@import` of a `pkg:` URL in a preamble. */
const PACKAGE_URL_LOAD = /@(?:use|forward|import)\s+["']pkg:/;

/**
 * Resolves the Sass source in a component's styles to flat CSS, for a build
 * that writes a language other than SCSS or places its styles inline:
 * mixins, functions and `$variables` expanded against the load paths by
 * Dart Sass. Each style comes back as an ordinary nested-`&` style object.
 *
 * Nothing is resolved when nothing asks for it: no load paths are
 * configured, no style holds an include, and the preamble loads no `pkg:`
 * URL.
 *
 * @param styles - The component's styles.
 * @param options - The load paths and importers.
 * @param tools - The engine's serializers.
 * @returns The styles as CSS, or `undefined` when nothing is resolved.
 * @throws The engine's error when Sass fails to compile a style.
 *
 * @example
 * resolveSassStyles(
 *   { language: 'css', componentStyle: "@use 'mixins' as *;", overrides: {}, styles: [{ '@include focus-ring': true }] },
 *   { loadPaths: ['styles'], importers: [] },
 *   tools
 * );
 * // { componentStyle: undefined, styles: [{ outline: '2px solid' }] }
 */
export function resolveSassStyles(
  styles: ClaimedStyles,
  options: Pick<SassCompiler, "loadPaths" | "importers">,
  tools: StylesheetTools,
): ResolvedStyles | undefined {
  const preamble = sassPreamble(styles.overrides, styles.componentStyle);
  if (
    options.loadPaths.length === 0 &&
    !styles.styles.some(objectHasInclude) &&
    !PACKAGE_URL_LOAD.test(preamble)
  ) {
    return undefined;
  }
  const compiler: SassCompiler = { ...options, language: styles.language };
  return {
    styles: styles.styles.map((style) =>
      resolveStyleObject(style, preamble, compiler, tools),
    ),
    // The preamble's definitions (`@use`, `$variables`, mixins) emit no
    // CSS. Whatever it does emit on its own (`@keyframes`) is the resolved
    // component style.
    componentStyle: emptyToUndefined(
      compilePreamble(preamble, compiler, tools),
    ),
  };
}

/** Whether a value is a runtime `{ $expression }` binding. */
function isExpressionBinding(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    "$expression" in value
  );
}

/**
 * Resolves one static style object to its flat-CSS nested-`&` form.
 *
 * Splits off `$expression`-valued top-level properties (runtime values, never
 * Sass), compiles the static remainder under {@link PLACEHOLDER} with the
 * preamble in scope, reconstructs the flat CSS into a nested-`&` style object,
 * then merges the dynamic properties back. A style with no static content
 * (only expression properties) is returned unchanged.
 */
function resolveStyleObject(
  style: NestedStyleObject,
  preamble: string,
  compiler: SassCompiler,
  tools: StylesheetTools,
): NestedStyleObject {
  const dynamic: NestedStyleObject = {};
  const staticStyle: NestedStyleObject = {};
  for (const [key, value] of Object.entries(style)) {
    if (value === undefined) {
      continue;
    }
    // The whole-object `$expression` (a string) and per-property expression
    // values are runtime values, never Sass - split them off and merge back.
    if (key === "$expression" || isExpressionBinding(value)) {
      dynamic[key] = value;
    } else {
      staticStyle[key] = value;
    }
  }

  if (Object.keys(staticStyle).length === 0) {
    return style;
  }

  const block = tools
    .nestedRules({ selector: PLACEHOLDER, style: staticStyle }, SCSS_DIALECT)
    .join("\n\n");
  const source = preamble === "" ? block : `${preamble}\n${block}`;
  const css = compile(source, compiler, tools);
  const resolved = reconstruct(parseCss(css), authoredKeysOf(staticStyle));

  return { ...resolved, ...dynamic };
}

/** Compiles the preamble alone, returning the CSS its own rules emit. */
function compilePreamble(
  preamble: string,
  compiler: SassCompiler,
  tools: StylesheetTools,
): string {
  if (preamble === "") {
    return "";
  }
  return compile(preamble, compiler, tools).trim();
}

/** Dart Sass, once a compile has needed it. */
let compiler: typeof sass | undefined;

/**
 * Dart Sass, loaded when the first compile runs: a build that resolves no
 * Sass source never loads it.
 */
function loadSass(): typeof sass {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  compiler ??= require("sass") as typeof sass;
  return compiler;
}

/** Runs Dart Sass, reporting a compile failure as the engine's error. */
function compile(
  source: string,
  { language, loadPaths, importers }: SassCompiler,
  tools: StylesheetTools,
): string {
  try {
    return loadSass().compileString(source, {
      loadPaths: [...loadPaths],
      importers: importers as sass.Options<"sync">["importers"],
      style: "expanded",
    }).css;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return tools.fail(
      `Sass resolution failed (styling.language: '${language}'): ${detail}`,
    );
  }
}

/**
 * Reconstructs compiled CSS into a node's nested-`&` style object. The rule
 * matching the placeholder root exactly contributes its declarations as
 * top-level plain properties (so they inline under the `inline` placement);
 * every other placeholder-rooted rule becomes a nested-`&` key (so it routes
 * to a stylesheet). Rules with no placeholder reference (preamble output, e.g.
 * keyframes) are dropped - the preamble is compiled separately.
 *
 * A key the author wrote without its `&` (`':hover'`) comes back as written,
 * not as the `'&:hover'` the compiled selector spells, so what reads the
 * resolved style (a message naming the key) sees the author's key.
 */
function reconstruct(
  nodes: CssNode[],
  authoredKeys: ReadonlySet<string>,
): NestedStyleObject {
  const keyOf = (selector: string): string => {
    const key = relativize(selector);
    const withoutAmpersand = key.slice(1);
    return key.startsWith("&:") &&
      !authoredKeys.has(key) &&
      authoredKeys.has(withoutAmpersand)
      ? withoutAmpersand
      : key;
  };
  const style: NestedStyleObject = {};
  for (const node of nodes) {
    if (node.type === "atRule") {
      // Sass emits a separate at-rule block per source branch, so the same
      // `@media ...` appears more than once; merge their inner rules under one
      // key (object keys are unique, and one combined block is equivalent).
      const existing = style[node.name];
      const inner: NestedSelectorBlock =
        typeof existing === "object" &&
        existing !== null &&
        !Array.isArray(existing)
          ? (existing as NestedSelectorBlock)
          : {};
      for (const rule of node.nodes) {
        if (rule.type === "rule" && referencesPlaceholder(rule.selector)) {
          inner[keyOf(rule.selector)] = declarationsToStyle(rule.declarations);
        }
      }
      if (Object.keys(inner).length > 0) {
        style[node.name] = inner;
      }
      continue;
    }
    if (!referencesPlaceholder(node.selector)) {
      continue;
    }
    const declarations = declarationsToStyle(node.declarations);
    if (isPlaceholderRoot(node.selector)) {
      Object.assign(style, declarations);
    } else {
      style[keyOf(node.selector)] = declarations;
    }
  }
  return style;
}

function declarationsToStyle(declarations: Declaration[]): NestedSelectorBlock {
  const style: NestedSelectorBlock = {};
  for (const { property, value } of declarations) {
    style[property] = value;
  }
  return style;
}

function referencesPlaceholder(selector: string): boolean {
  return selector.includes(PLACEHOLDER);
}

/** True when the selector is the placeholder root alone (the node itself). */
function isPlaceholderRoot(selector: string): boolean {
  return selector.trim() === PLACEHOLDER;
}

/** Re-relativizes a compiled selector: the placeholder root becomes `&`. */
function relativize(selector: string): string {
  return selector.split(PLACEHOLDER).join("&").trim();
}

/**
 * The nested keys a style is written with: its own, and those of the
 * at-rule blocks among them, which are where a compiled rule comes back.
 */
function authoredKeysOf(style: NestedStyleObject): Set<string> {
  const keys = new Set<string>();
  for (const [key, value] of Object.entries(style)) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      continue;
    }
    keys.add(key);
    if (key.startsWith("@")) {
      for (const [innerKey, innerValue] of Object.entries(value)) {
        if (typeof innerValue === "object" && innerValue !== null) {
          keys.add(innerKey);
        }
      }
    }
  }
  return keys;
}

function emptyToUndefined(value: string): string | undefined {
  return value === "" ? undefined : value;
}

/** A declaration, or a statement at-rule under `property` with `true`. */
interface Declaration {
  property: string;
  value: string | true;
}

type CssNode =
  | { type: "rule"; selector: string; declarations: Declaration[] }
  | { type: "atRule"; name: string; nodes: CssNode[] };

/**
 * A minimal parser for the regular, expanded CSS Dart Sass emits: style rules
 * (`selector { prop: value; ... }`) and nested at-rules (`@media ... { ... }`).
 * Declarations split on top-level semicolons (paren-aware, so `rgb(a, b)` and
 * `calc(... )` values stay intact). Sufficient for compiled Sass output; not a
 * general CSS parser.
 */
function parseCss(css: string): CssNode[] {
  const nodes: CssNode[] = [];
  let index = 0;

  const parseBlock = (): CssNode[] => {
    const result: CssNode[] = [];
    let prelude = "";
    while (index < css.length) {
      const char = css[index];
      if (char === "}") {
        index += 1;
        break;
      }
      if (char === "{") {
        index += 1;
        const head = prelude.trim();
        prelude = "";
        if (head.startsWith("@")) {
          result.push({ type: "atRule", name: head, nodes: parseBlock() });
        } else {
          result.push({
            type: "rule",
            selector: head,
            declarations: parseDeclarations(),
          });
        }
        continue;
      }
      prelude += char;
      index += 1;
    }
    return result;
  };

  // Parse declarations of a style rule, stopping at the closing brace. A
  // nested block would mean an at-rule inside a style rule (not emitted for
  // these inputs); declarations are split on paren-aware top-level `;`.
  const parseDeclarations = (): Declaration[] => {
    let body = "";
    while (index < css.length && css[index] !== "}") {
      body += css[index];
      index += 1;
    }
    index += 1; // consume '}'
    return splitDeclarations(body);
  };

  while (index < css.length) {
    const before = index;
    nodes.push(...parseBlock());
    if (index === before) {
      index += 1;
    }
  }
  return nodes;
}

function splitDeclarations(body: string): Declaration[] {
  const declarations: Declaration[] = [];
  let depth = 0;
  let current = "";
  const flush = (): void => {
    const trimmed = current.trim();
    current = "";
    if (trimmed === "") {
      return;
    }
    // A statement at-rule Sass passed through (`@apply px-4 hover:m-0`).
    if (trimmed.startsWith("@")) {
      declarations.push({ property: trimmed, value: true });
      return;
    }
    const colon = trimmed.indexOf(":");
    if (colon === -1) {
      return;
    }
    declarations.push({
      property: trimmed.slice(0, colon).trim(),
      value: trimmed.slice(colon + 1).trim(),
    });
  };
  for (const char of body) {
    if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
    }
    if (char === ";" && depth === 0) {
      flush();
      continue;
    }
    current += char;
  }
  flush();
  return declarations;
}

/**
 * Whether a style object holds a Sass include at any depth: the `$include`
 * key or an `@include ...` at-rule key.
 */
function objectHasInclude(style: NestedStyleObject): boolean {
  for (const [key, value] of Object.entries(style)) {
    if (key === "$include" || key.startsWith("@include")) {
      return true;
    }
    if (
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      !isExpressionBinding(value) &&
      objectHasInclude(value as NestedStyleObject)
    ) {
      return true;
    }
  }
  return false;
}
