import postcss, { type AtRule, type ChildNode, type Container } from "postcss";

import { resolveNestedSelector } from "./selectors";
import { StylesheetError } from "./stylesheet-error";

/** One declaration of a rule. */
export interface StylesheetDeclaration {
  /** The property, lower case unless it is a custom property. */
  property: string;
  /** The value as written, `!important` included. */
  value: string;
  /** Whether the declaration is `!important`. */
  important: boolean;
}

/**
 * One rule of a stylesheet, flattened: one selector, the at-rules around it
 * and its declarations.
 */
export interface StylesheetRule {
  kind: "rule";
  /** The rule's place among the stylesheet's flattened rules. */
  index: number;
  /** The at-rules around the rule, outermost first: `'@media (width > 40rem)'`. */
  atRules: string[];
  /** The cascade layer the rule is in, `'base.reset'`, or `''` for none. */
  layer: string;
  /** One complex selector, nesting resolved. */
  selector: string;
  declarations: StylesheetDeclaration[];
  /** The line the rule starts on in the stylesheet, when known. */
  line?: number;
}

/** A part of a stylesheet that holds no rule to attach, kept as written. */
export interface StylesheetPassage {
  kind: "passage";
  /** The at-rule's name, lower case: `'import'`, `'keyframes'`. */
  name: string;
  /** The at-rules around it, outermost first. */
  atRules: string[];
  /** The CSS as written, a statement with its semicolon. */
  css: string;
}

/** A stylesheet's content in order. */
export type StylesheetItem = StylesheetRule | StylesheetPassage;

/** A stylesheet as the loader reads it. */
export interface ParsedStylesheet {
  /** The rules and passages in stylesheet order. */
  items: StylesheetItem[];
  /**
   * The cascade layers the stylesheet names, in the order it first names
   * them, by a layer block or a layer statement: the order they take in
   * the cascade. A nested layer is named with its parents, `'base.reset'`.
   */
  layers: string[];
  /** Whether the stylesheet states a layer order (`@layer a, b;`). */
  statesLayerOrder: boolean;
}

/**
 * The at-rules that group rules under a condition or a layer. Their rules
 * are read one by one, each keeping the at-rules around it.
 */
const GROUPING_AT_RULES = new Set([
  "media",
  "supports",
  "container",
  "layer",
  "starting-style",
]);

function atRuleHeader(atRule: AtRule): string {
  const parameters = atRule.params.replace(/\s+/g, " ").trim();
  return parameters === ""
    ? `@${atRule.name.toLowerCase()}`
    : `@${atRule.name.toLowerCase()} ${parameters}`;
}

/**
 * Reads a stylesheet into flat rules: a selector list gives one rule per
 * selector, a nested rule is resolved against its parent by the CSS Nesting
 * rules, and `@media`, `@supports`, `@container`, `@layer` and
 * `@starting-style` blocks give their rules with the at-rule recorded on
 * each. Declarations written after a nested rule form a rule of their own
 * at that place, as a browser reads them. Everything else at the top level
 * or inside those blocks (`@font-face`, `@keyframes`, `@property`,
 * `@import`) is kept as a passage, as written, a statement with its
 * semicolon. A layer order statement (`@layer a, b;`) is read into the
 * layer order and is no passage, and `@charset` is left out: it means
 * something only as the first bytes of a stylesheet file.
 *
 * @param css - The stylesheet text.
 * @returns The rules and passages in stylesheet order, and the layer order.
 * @throws {StylesheetError} When the text does not parse, holds an at-rule
 *   inside a rule that is not one of the grouping at-rules, or holds a
 *   layer without a name.
 *
 * @example
 * parseStylesheet('.card { color: red; &:hover { color: blue } }').items;
 * // rules '.card' and '.card:hover'
 */
export function parseStylesheet(css: string): ParsedStylesheet {
  let root: postcss.Root;
  try {
    root = postcss.parse(css);
  } catch (error) {
    throw new StylesheetError([
      `The stylesheet does not parse: ${error instanceof Error ? error.message : String(error)}`,
    ]);
  }
  const items: StylesheetItem[] = [];
  const layers: string[] = [];
  let statesLayerOrder = false;
  let ruleCount = 0;

  const nameLayer = (name: string): void => {
    // Naming a nested layer names its parents first.
    const parts = name.split(".");
    parts.forEach((_part, index) => {
      const layer = parts.slice(0, index + 1).join(".");
      if (!layers.includes(layer)) {
        layers.push(layer);
      }
    });
  };

  const pushRules = (
    selectors: readonly string[],
    atRules: string[],
    layer: string,
    declarations: StylesheetDeclaration[],
    line: number | undefined,
  ): void => {
    if (declarations.length === 0) {
      return;
    }
    for (const selector of selectors) {
      items.push({
        kind: "rule",
        index: ruleCount,
        atRules,
        layer,
        selector,
        declarations,
        ...(line === undefined ? {} : { line }),
      });
      ruleCount += 1;
    }
  };

  const walk = (
    container: Container<ChildNode>,
    atRules: string[],
    layer: string,
    parents: readonly string[] | undefined,
  ): void => {
    let pending: StylesheetDeclaration[] = [];
    let pendingLine: number | undefined;
    const flush = (): void => {
      if (parents !== undefined) {
        pushRules(parents, atRules, layer, pending, pendingLine);
      }
      pending = [];
      pendingLine = undefined;
    };
    container.each((node) => {
      if (node.type === "comment") {
        return;
      }
      if (node.type === "decl") {
        if (parents === undefined) {
          throw new StylesheetError([
            `The declaration '${node.prop}: ${node.value}'${lineSuffix(node.source?.start?.line)} stands outside a rule`,
          ]);
        }
        pendingLine ??= container.source?.start?.line;
        // A value keeps its spelling; a line break inside it reads as a space.
        const value = node.value.replace(/\s*\n\s*/g, " ").trim();
        pending.push({
          property: node.prop.startsWith("--")
            ? node.prop
            : node.prop.toLowerCase(),
          value: node.important ? `${value} !important` : value,
          important: node.important === true,
        });
        return;
      }
      flush();
      if (node.type === "rule") {
        const selectors = node.selectors
          .map((selector) => selector.trim())
          .filter((selector) => selector !== "");
        const resolved =
          parents === undefined
            ? selectors
            : selectors.flatMap((selector) =>
                resolveNestedSelector(parents, selector),
              );
        walk(node, atRules, layer, resolved);
        return;
      }
      const name = node.name.toLowerCase();
      if (name === "charset") {
        return;
      }
      const qualified = (layerName: string): string =>
        layer === "" ? layerName : `${layer}.${layerName}`;
      if (name === "layer" && node.nodes === undefined) {
        statesLayerOrder = true;
        for (const layerName of node.params.split(",")) {
          if (layerName.trim() !== "") {
            nameLayer(qualified(layerName.trim()));
          }
        }
        return;
      }
      if (GROUPING_AT_RULES.has(name) && node.nodes !== undefined) {
        let inner = layer;
        if (name === "layer") {
          const layerName = node.params.trim();
          if (layerName === "") {
            throw new StylesheetError([
              `The layer${lineSuffix(node.source?.start?.line)} has no name, so its rules cannot be kept apart from another unnamed layer's; give it a name`,
            ]);
          }
          inner = qualified(layerName);
          nameLayer(inner);
        }
        walk(node, [...atRules, atRuleHeader(node)], inner, parents);
        return;
      }
      if (parents !== undefined) {
        throw new StylesheetError([
          `The at-rule '@${node.name}'${lineSuffix(node.source?.start?.line)} stands inside the rule '${parents.join(", ")}', where only @media, @supports, @container, @layer and @starting-style are read`,
        ]);
      }
      const written = node.toString().trim();
      items.push({
        kind: "passage",
        name,
        atRules,
        css:
          node.nodes === undefined && !written.endsWith(";")
            ? `${written};`
            : written,
      });
    });
    flush();
  };

  walk(root, [], "", undefined);
  return { items, layers, statesLayerOrder };
}

function lineSuffix(line: number | undefined): string {
  return line === undefined ? "" : ` (line ${line})`;
}

/**
 * Writes a passage or a rule as CSS text, inside the at-rules around it.
 *
 * @param item - The rule or passage.
 * @returns Its CSS.
 *
 * @example
 * writeItem({ kind: 'passage', name: 'page', atRules: ['@media print'], css: '@page { margin: 0 }' });
 * // '@media print {\n  @page { margin: 0 }\n}'
 */
export function writeItem(item: StylesheetItem): string {
  let css =
    item.kind === "passage"
      ? item.css
      : `${item.selector} {\n${item.declarations
          .map(({ property, value }) => `  ${property}: ${value};`)
          .join("\n")}\n}`;
  for (const atRule of [...item.atRules].reverse()) {
    css = `${atRule} {\n${css
      .split("\n")
      .map((line) => (line === "" ? line : `  ${line}`))
      .join("\n")}\n}`;
  }
  return css;
}
