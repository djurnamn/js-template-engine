import type {
  NestedStyleObject,
  StyleLayer,
  Stylesheet,
  StylesheetRule,
  StylesheetTools,
  TextStylesheetFormat,
} from "@js-template-engine/types";

import { isExpressionBinding } from "../expression-binding";
import { deprecatedStatementAtRule } from "../sass-transition";
import { TemplateError } from "../TemplateError";
import { serializeRules } from "./writers/css";
import { parseStylesheet, type CssItem } from "./writers/css-parse";
import { serializeNestedRules } from "./writers/nested-blocks";
import {
  isAtRuleKeyOf,
  isStatementKey,
  resolveAtRuleKey,
  resolveKey,
  toKebabCaseProperty,
} from "./writers/style-keys";

/*
 * What every stylesheet writer shares: the serializers of one rule, the
 * assembly of a stylesheet of text, and the same stylesheet as a tree for a
 * writer whose language is not CSS text.
 */

/**
 * The engine's serializers for one build, as a stylesheet hook receives
 * them.
 *
 * @param resolved - The at-rule names an extension of the build resolves.
 * @param passedThrough - The at-rule names the nested serializer writes
 *   where they stand: the writer's `passesThrough` while it writes, a
 *   claim's own names while it resolves.
 * @returns The tools.
 *
 * @example
 * const tools = stylesheetToolsFor([]);
 * tools.flatRules({ selector: '.card', style: { color: 'red' } });
 * // ['.card {\n  color: red;\n}']
 */
export function stylesheetToolsFor(
  resolved: readonly string[],
  passedThrough: readonly string[] = [],
): StylesheetTools {
  return {
    textStylesheet,
    flatRules: (rule) =>
      serializeRules(
        rule.selector,
        rule.style,
        rule.selfCompoundClasses,
        resolved,
        rule.namingTokens,
      ),
    nestedRules: (rule, dialect) =>
      serializeNestedRules(
        rule.selector,
        rule.style,
        rule.selfCompoundClasses,
        dialect,
        resolved,
        passedThrough,
        rule.namingTokens,
      ),
    fail: (message) => {
      throw new TemplateError(message);
    },
  };
}

/**
 * Assembles a stylesheet of text: the component-level style first, then
 * each rule's blocks in document order, the cascade layer around them, and
 * the trailing CSS outside it.
 *
 * Two nodes sharing a selector class with the same style give identical
 * rules, and each rule is written once, at its last node's place, where the
 * cascade reads it; declarations in another order count as the same rule. A
 * rule inside `@layer` is never merged.
 *
 * @param stylesheet - The stylesheet.
 * @param format - How the language writes each part.
 * @returns The text; empty when there is nothing to write.
 */
function textStylesheet(
  stylesheet: Stylesheet,
  format: TextStylesheetFormat,
): string {
  const chunks: string[] = [];
  if (stylesheet.componentStyle !== undefined) {
    const written =
      format.componentStyle === undefined
        ? stylesheet.componentStyle
        : format.componentStyle(stylesheet.componentStyle);
    if (written !== "") {
      chunks.push(written);
    }
  }
  const blocks = stylesheet.rules.flatMap((rule) => format.rule(rule));
  chunks.push(...withoutRepeats(blocks, ruleIdentity));
  const css = applyLayer(chunks.join("\n\n"), stylesheet.layer, format);
  const trailing = stylesheet.trailingCss;
  if (trailing === undefined) {
    return css;
  }
  return css === "" ? trailing : `${css}\n\n${trailing}`;
}

/**
 * A list without the entries a later one repeats: each entry with an
 * identity is kept at its last place only, where the cascade reads it.
 */
function withoutRepeats<Entry>(
  entries: readonly Entry[],
  identityOf: (entry: Entry) => string | undefined,
): Entry[] {
  const lastIndex = new Map<string, number>();
  const identities = entries.map(identityOf);
  identities.forEach((identity, index) => {
    if (identity !== undefined) {
      lastIndex.set(identity, index);
    }
  });
  return entries.filter((_entry, index) => {
    const identity = identities[index];
    return identity === undefined || lastIndex.get(identity) === index;
  });
}

/**
 * One innermost rule of a serialized rule block: its selector inside any
 * at-rules wrapping it (joined with spaces), the rule's own selector, and
 * its declaration lines.
 */
export interface RuleEntry {
  selector: string;
  rule: string;
  declarations: string[];
}

/** The innermost rules of a serialized rule block; see {@link RuleEntry}. */
export function ruleEntries(rule: string): RuleEntry[] {
  const entries: RuleEntry[] = [];
  const stack: { header: string; declarations: string[] }[] = [];
  for (const line of rule.split("\n")) {
    const text = line.trim();
    if (text.endsWith("{")) {
      stack.push({ header: text.slice(0, -1).trim(), declarations: [] });
    } else if (text === "}") {
      const closed = stack.pop();
      if (closed !== undefined && closed.declarations.length > 0) {
        entries.push({
          selector: [...stack, closed].map((open) => open.header).join(" "),
          rule: closed.header,
          declarations: closed.declarations,
        });
      }
    } else if (text !== "" && stack.length > 0) {
      stack[stack.length - 1].declarations.push(text);
    }
  }
  return entries;
}

/**
 * Declarations in a canonical order, so `{ a; b }` and `{ b; a }` compare
 * equal. A block keeps its order where order matters: one holding a
 * statement (`@apply ...;`) or a preprocessor's variable (`$name: ...;`),
 * or two properties that overlap (see {@link propertiesOverlap}).
 */
export function canonicalDeclarations(declarations: readonly string[]): string {
  const properties = declarations.map((line) => line.split(":")[0].trim());
  const ordered =
    declarations.some((line) => line.startsWith("@") || line.startsWith("$")) ||
    properties.some((property, index) =>
      properties.some(
        (other, otherIndex) =>
          otherIndex !== index && propertiesOverlap(property, other),
      ),
    )
      ? declarations
      : [...declarations].sort();
  return ordered.join("\n");
}

/**
 * Whether two properties can set the same value, so their order matters:
 * equal, or one a shorthand of the other at a `-` boundary (`margin` and
 * `margin-top`, `border` and `border-top-width`).
 */
function propertiesOverlap(first: string, second: string): boolean {
  return (
    first === second ||
    first.startsWith(`${second}-`) ||
    second.startsWith(`${first}-`)
  );
}

/**
 * A serialized node rule's identity for de-duplication: its rules'
 * selectors with their declarations in canonical order. A rule inside
 * `@layer` has none, so it is never merged.
 */
function ruleIdentity(rule: string): string | undefined {
  return identityOf(ruleEntries(rule));
}

/** The identity of a rule block's innermost rules; see {@link ruleIdentity}. */
function identityOf(entries: readonly RuleEntry[]): string | undefined {
  if (entries.some((entry) => /(^| )@layer\b/.test(entry.selector))) {
    return undefined;
  }
  return entries
    .map(
      (entry) =>
        `${entry.selector}{${canonicalDeclarations(entry.declarations)}}`,
    )
    .join("\n");
}

/**
 * A cascade-layer *statement* (`@layer a, b, c;`) - the order-declaring form,
 * as opposed to the `@layer name { ... }` block form, which is rules.
 */
const LAYER_STATEMENT_PATTERN = /^@layer\s+[^{};]+;$/;

/**
 * Wraps collected CSS in its cascade layer, declaring the layer order ahead
 * of the wrapper when one is configured.
 *
 * A leading run of statements that belong at file scope is hoisted above
 * the wrapper and not swept into it:
 *
 * - **Leading statements** (the format's `leadingStatements`, a
 *   preprocessor's loads) must stay at the top of the file, where the
 *   language requires them, and a module loaded before the block emits its
 *   own CSS outside the layer.
 * - **Layer statements** (`@layer a, b, c;`, under every language) declare
 *   order, and nesting one inside a layer block declares *sub*-layers of it
 *   (`kit.components.kit.reset`) - silently, and nothing in the author's
 *   source shows why the cascade then misbehaves. A component style that
 *   already states an order keeps stating the same one.
 *
 * The configured `layer.order` is emitted per stylesheet for the same reason
 * order statements exist at all: cascade order is fixed by first declaration,
 * a per-component stylesheet may be the first thing a consumer loads, and
 * repeating an identical order costs nothing. Where the format has a
 * `layerOrderLoad` it is that load, first of the leading statements, for a
 * language that emits a loaded module's CSS ahead of the stylesheet's own.
 * Otherwise it is the statement itself, ahead of the wrapper.
 */
function applyLayer(
  css: string,
  layer: StyleLayer | undefined,
  format: Pick<TextStylesheetFormat, "leadingStatements" | "layerOrderLoad">,
): string {
  if (layer === undefined || css === "") {
    return css;
  }
  const { hoisted, rules } = splitHoistedAtRules(css, format.leadingStatements);
  if (rules.trim() === "") {
    return css;
  }

  const sections: string[] = [];
  const hasOrder = layer.order !== undefined && layer.order.length > 0;
  const orderLoad = hasOrder ? format.layerOrderLoad : undefined;
  const loads = orderLoad === undefined ? hoisted : [orderLoad, ...hoisted];
  if (loads.length > 0) {
    sections.push(loads.join("\n"));
  }
  if (hasOrder && orderLoad === undefined) {
    sections.push(`@layer ${layer.order!.join(", ")};`);
  }
  const body = rules
    .split("\n")
    .map((line) => (line === "" ? line : `  ${line}`))
    .join("\n");
  sections.push(`@layer ${layer.name} {\n${body}\n}`);
  return sections.join("\n\n");
}

/**
 * Splits the leading run of file-scope at-rules off collected CSS: layer
 * statements, and the loads `leadingStatements` matches. A load may span lines
 * (`@use 'x' with (...)`), so it runs to its terminating `;`; blank lines
 * and comments between them stay in the run, and anything else ends it -
 * including a `@layer name { ... }` block, which is rules and belongs inside
 * the wrapper.
 */
function splitHoistedAtRules(
  css: string,
  leadingStatements: RegExp | undefined,
): { hoisted: string[]; rules: string } {
  const lines = css.split("\n");
  let index = 0;
  let lastHoisted = -1;
  while (index < lines.length) {
    const line = lines[index].trim();
    if (line === "" || line.startsWith("//") || line.startsWith("/*")) {
      index += 1;
      continue;
    }
    if (LAYER_STATEMENT_PATTERN.test(line)) {
      lastHoisted = index;
      index += 1;
      continue;
    }
    if (
      leadingStatements === undefined ||
      !leadingStatements.test(line) ||
      line.includes("{")
    ) {
      break;
    }
    while (index < lines.length && !lines[index].trimEnd().endsWith(";")) {
      index += 1;
    }
    lastHoisted = index;
    index += 1;
  }
  if (lastHoisted === -1) {
    return { hoisted: [], rules: css };
  }
  return {
    hoisted: lines
      .slice(0, lastHoisted + 1)
      .filter((line) => line.trim() !== ""),
    rules: lines
      .slice(lastHoisted + 1)
      .join("\n")
      .replace(/^\n+/, ""),
  };
}

/** A layer order statement's header, as a parsed stylesheet holds it. */
const LAYER_STATEMENT_HEADER = /^@layer\s+[^{};]+$/;

/**
 * A component's stylesheet as a tree of rules, at-rules and declarations:
 * the rules the `css` writer gives, flat, each inside the at-rules around
 * it, with a rule several nodes give kept once and the cascade layer around
 * them. A writer whose language is not CSS text writes from it, so it holds
 * the same rules in the same order with no CSS text read back.
 *
 * The component-level style and the trailing CSS are text an author or an
 * extension wrote, and are parsed.
 *
 * @param stylesheet - The stylesheet.
 * @param resolved - The at-rule names an extension of the build resolves.
 * @returns The stylesheet's top-level items, in order.
 * @throws TemplateError When the component-level style cannot be read as
 *   CSS.
 *
 * @example
 * flattenStylesheet(stylesheet);
 * // [{ type: 'rule', selector: '.card', children: [{ type: 'declaration', property: 'color', value: 'red' }] }]
 */
export function flattenStylesheet(
  stylesheet: Stylesheet,
  resolved: readonly string[] = stylesheet.resolvedAtRules,
): CssItem[] {
  const describe = `The stylesheet of '${stylesheet.componentName}'`;
  const leading =
    stylesheet.componentStyle === undefined
      ? []
      : parseStylesheet(stylesheet.componentStyle, describe);
  const blocks = withoutRepeats(
    stylesheet.rules.flatMap((rule) =>
      flatItems(rule.selector, rule.style, rule, resolved),
    ),
    itemIdentity,
  );
  const items = layered([...leading, ...blocks], stylesheet.layer);
  return stylesheet.trailingCss === undefined
    ? items
    : [...items, ...parseStylesheet(stylesheet.trailingCss, describe)];
}

/** The items of one rule, as {@link serializeRules} writes its blocks. */
function flatItems(
  selector: string,
  style: NestedStyleObject,
  rule: StylesheetRule,
  resolved: readonly string[],
): CssItem[] {
  const items: CssItem[] = [];
  const children: CssItem[] = [];
  const owned = (key: string): boolean =>
    deprecatedStatementAtRule(key) !== undefined ||
    isAtRuleKeyOf(key, resolved);
  for (const [key, value] of Object.entries(style)) {
    if (key === "$expression" || owned(key) || value === undefined) {
      continue;
    }
    if (isStatementKey(key, value, resolved)) {
      children.push({ type: "at-rule", header: key.trim() });
      continue;
    }
    if (typeof value === "object" || typeof value === "boolean") {
      continue;
    }
    children.push({
      type: "declaration",
      property: toKebabCaseProperty(key).trim(),
      value: String(value).trim(),
    });
  }
  if (children.length > 0) {
    items.push({ type: "rule", selector: selector.trim(), children });
  }
  for (const [key, value] of Object.entries(style)) {
    if (
      owned(key) ||
      typeof value !== "object" ||
      value === null ||
      Array.isArray(value) ||
      isExpressionBinding(value)
    ) {
      continue;
    }
    if (key.startsWith("@")) {
      items.push({
        type: "at-rule",
        header: resolveAtRuleKey(key, selector, rule.namingTokens).trim(),
        children: flatItems(selector, value, rule, resolved),
      });
    } else {
      const resolvedKey = resolveKey(
        key,
        selector,
        rule.selfCompoundClasses,
        rule.namingTokens,
      );
      if (resolvedKey !== "") {
        items.push(...flatItems(resolvedKey, value, rule, resolved));
      }
    }
  }
  return items;
}

/** The innermost rules of an item; see {@link RuleEntry}. */
function itemEntries(item: CssItem, around: readonly string[]): RuleEntry[] {
  if (item.type === "declaration" || item.children === undefined) {
    return [];
  }
  const header = item.type === "rule" ? item.selector : item.header;
  const path = [...around, header];
  const declarations = item.children.flatMap((child) =>
    child.type === "declaration"
      ? [`${child.property}: ${child.value};`]
      : child.type === "at-rule" && child.children === undefined
        ? [`${child.header};`]
        : [],
  );
  return [
    ...item.children.flatMap((child) => itemEntries(child, path)),
    ...(declarations.length > 0
      ? [{ selector: path.join(" "), rule: header, declarations }]
      : []),
  ];
}

/** An item's identity for de-duplication, as {@link ruleIdentity} gives a block's. */
function itemIdentity(item: CssItem): string | undefined {
  return identityOf(itemEntries(item, []));
}

/**
 * The items inside their cascade layer, with a leading run of layer order
 * statements above the wrapper and the configured order stated ahead of it,
 * as {@link applyLayer} wraps a stylesheet of text.
 */
function layered(items: CssItem[], layer: StyleLayer | undefined): CssItem[] {
  if (layer === undefined || items.length === 0) {
    return items;
  }
  let hoistedCount = 0;
  while (hoistedCount < items.length) {
    const item = items[hoistedCount];
    if (
      item.type !== "at-rule" ||
      item.children !== undefined ||
      !LAYER_STATEMENT_HEADER.test(item.header)
    ) {
      break;
    }
    hoistedCount += 1;
  }
  const rules = items.slice(hoistedCount);
  if (rules.length === 0) {
    return items;
  }
  return [
    ...items.slice(0, hoistedCount),
    ...(layer.order !== undefined && layer.order.length > 0
      ? [
          {
            type: "at-rule",
            header: `@layer ${layer.order.join(", ")}`,
          } as const,
        ]
      : []),
    { type: "at-rule", header: `@layer ${layer.name}`, children: rules },
  ];
}
