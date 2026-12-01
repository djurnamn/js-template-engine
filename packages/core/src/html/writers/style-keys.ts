import type { SelfCompoundClassReader } from "@js-template-engine/types";

import { answerSelfCompoundClass } from "../../self-compound-class";

import { transitionResolvedAtRules } from "../../sass-transition";

/*
 * How a style object's keys read, shared by every stylesheet writer: a
 * property name's CSS form, and a nested key's selector resolved against the
 * selector `&` denotes, with what a naming extension makes of a class
 * compounded with the node's own selector.
 */

/**
 * The at-rules that take a block of rules or declarations. One of them
 * under a key whose value is `true` has no block to write and is no
 * statement.
 */
const BLOCK_AT_RULE =
  /^@(?:media|supports|container|scope|starting-style|font-face|(?:-[a-z]+-)?keyframes|property|page|counter-style|font-feature-values|font-palette-values|position-try|view-transition|document|-moz-document)\b/i;

/** A `@layer` naming one layer, which takes a block; a list is a statement. */
const LAYER_BLOCK = /^@layer(?:\s+[^\s,]+)?\s*$/i;

/**
 * Whether a style key is an at-rule key under one of a list of at-rule
 * names: `@apply px-4` under `apply`.
 *
 * @param key - The style key.
 * @param names - At-rule names, without the `@`.
 * @returns Whether the key starts with one of them.
 * @example
 * isAtRuleKeyOf('@apply px-4', ['apply']); // true
 * isAtRuleKeyOf('@media print', ['apply']); // false
 */
export function isAtRuleKeyOf(key: string, names: readonly string[]): boolean {
  return names.some((name) => key.startsWith(`@${name}`));
}

/**
 * Whether a style entry is a statement at-rule: an at-rule key whose value
 * is `true`, which every stylesheet writer writes as the key followed by
 * `;` among the block's declarations, in place (`'@apply px-4': true` is
 * `@apply px-4;`). Only an at-rule that is a statement by nature or by form
 * is one: a key an extension resolves keeps the meaning the extension gives
 * it, and an at-rule that takes a block (`@media`, `@supports`,
 * `@container`, `@scope`, `@starting-style`, `@font-face`, `@keyframes`,
 * `@property`, `@page`, a `@layer` of one name) writes nothing under
 * `true`.
 *
 * @param key - The style key.
 * @param value - The key's value.
 * @param resolved - The at-rule names an extension of the build resolves.
 * @returns Whether the entry is written as a statement.
 * @example
 * isStatementKey('@apply px-4 py-2', true); // true
 * isStatementKey('@media print', true); // false
 * isStatementKey('@media print', { display: 'none' }); // false
 */
export function isStatementKey(
  key: string,
  value: unknown,
  resolved: readonly string[] = transitionResolvedAtRules(),
): boolean {
  return (
    value === true &&
    key.startsWith("@") &&
    !isAtRuleKeyOf(key, resolved) &&
    !BLOCK_AT_RULE.test(key) &&
    !LAYER_BLOCK.test(key.trim())
  );
}

/**
 * The selectors of a nested style key's comma-separated list. In a list where
 * some member holds `&`, a member without one that isn't a bare
 * pseudo/attribute selector keeps its nested-selector meaning, a descendant
 * of the parent (`&:disabled, a.x` → `&:disabled, & a.x`), as it does when
 * the list nests whole.
 */
export function listMembers(key: string): string[] {
  const parts = splitSelectorList(key);
  if (parts.length < 2 || !parts.some((part) => part.includes("&"))) {
    return parts;
  }
  return parts.map((part) =>
    part.includes("&") || /^[:[]/.test(part) ? part : `& ${part}`,
  );
}

/**
 * Resolves a nested style key (other than an at-rule) to its absolute
 * selector against the selector `&` currently denotes, each selector of a
 * comma-separated list on its own: a self-compound class the node's naming
 * extension calls the node's own is written as that class alone (see
 * {@link singleClassOf}) and the others resolve as {@link resolveSelector}
 * does, so `&.cell--numeric, &.is-numeric` on a `.cell` node gives
 * `.cell--numeric, .cell.is-numeric`. A selector compounding a class the
 * node can never carry is dropped (see {@link isDroppedKey}), so
 * `&.table__cell--numeric, &.table__header--numeric` on the `table__cell`
 * node gives `.table__cell--numeric`. Where `&` denotes a list itself (a
 * key nested under a list key), each selector resolves against each of the
 * list's selectors.
 */
export function resolveKey(
  key: string,
  ampSelector: string,
  readers: readonly SelfCompoundClassReader[] | undefined,
): string {
  const parts = listMembers(key);
  // Under a parent list, each selector resolves against each parent one.
  return splitSelectorList(ampSelector)
    .flatMap((parent) =>
      parts
        .filter((part) => !isDroppedKey(part, parent, readers))
        .map((part) =>
          resolveSelector(part, parent, singleClassOf(part, parent, readers)),
        ),
    )
    .join(", ");
}

/** The class a nested key compounds with `&` (`&.card--large:hover`). */
const SELF_COMPOUND_CLASS = /^&\.((?:\\.|[^\s.:#[\]>+~,()&\\])+)/;

/** A self-compound key's class with what the node's reader makes of it. */
function readSelfCompound(
  key: string,
  ampSelector: string,
  readers: readonly SelfCompoundClassReader[] | undefined,
): { written: string; form: string; className?: string } | undefined {
  if (readers === undefined) {
    return undefined;
  }
  const written = SELF_COMPOUND_CLASS.exec(key)?.[1];
  if (written === undefined) {
    return undefined;
  }
  return {
    written,
    ...answerSelfCompoundClass(readers, written, ampSelector),
  };
}

/**
 * Whether a self-compound nested key names a class the node can never
 * carry, as its naming extension says (`&.table__header--numeric` on the
 * `table__cell` node): the selector can never match, and is dropped, so a
 * style object shared between elements may key each element's modifier,
 * and each node keeps its own.
 */
export function isDroppedKey(
  key: string,
  ampSelector: string,
  readers: readonly SelfCompoundClassReader[] | undefined,
): boolean {
  return readSelfCompound(key, ampSelector, readers)?.form === "dropped";
}

/**
 * The single class a self-compound nested key is written under and the
 * class the key names, when the node's naming extension calls the class the
 * node's own (`&.card--large` where `&` denotes `.card`). Returns
 * `undefined` for any other key, which is written as the compound it is.
 */
export function singleClassOf(
  key: string,
  ampSelector: string,
  readers: readonly SelfCompoundClassReader[] | undefined,
): { written: string; className: string } | undefined {
  const read = readSelfCompound(key, ampSelector, readers);
  return read?.form === "single-class" && read.className !== undefined
    ? { written: read.written, className: read.className }
    : undefined;
}

/**
 * Splits a selector list at its top-level commas, leaving the commas inside
 * parentheses, brackets and quoted strings (`:is(&, .x)`, `[data-a="1,2"]`)
 * and an escaped comma (`.a\,b`),
 * each selector trimmed. A key without a top-level comma is one selector.
 */
export function splitSelectorList(key: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  let quote: string | undefined;
  for (let i = 0; i < key.length; i += 1) {
    const character = key[i];
    if (quote !== undefined) {
      if (character === "\\") i += 1;
      else if (character === quote) quote = undefined;
    } else if (character === "\\") {
      // An escaped character is part of a name, whatever it is.
      i += 1;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "(" || character === "[") depth += 1;
    else if (character === ")" || character === "]") depth -= 1;
    else if (character === "," && depth === 0) {
      parts.push(key.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (parts.length === 0) {
    return [key];
  }
  parts.push(key.slice(start).trim());
  // An empty selector (a trailing or doubled comma) would stand for the
  // whole parent selector, widening the rule, so it is dropped.
  const selectors = parts.filter((part) => part !== "");
  // A key of commas alone has no selector, and emits nothing.
  return selectors;
}

/**
 * Resolves a nested style key (other than an at-rule) to its absolute
 * selector against the selector `&` currently denotes. A class that is the
 * node's own stands alone (`&.Block--mod` → `.Block--mod`); otherwise `&`
 * substitutes and a bare pseudo/attribute key appends.
 */
function resolveSelector(
  key: string,
  ampSelector: string,
  single: { written: string; className: string } | undefined,
): string {
  if (single !== undefined) {
    const rest = key.slice(`&.${single.written}`.length).replace(/&/g, "");
    return `.${single.className}${rest}`;
  }
  if (isSelfKey(key)) {
    return ampSelector;
  }
  if (key.includes("&")) {
    return key.replace(/&/g, ampSelector);
  }
  return `${ampSelector}${key}`;
}

/**
 * Whether a nested key stands for the selector itself - `&`, or `&` wrapped
 * in `:is()` (`:is(&)`, `:is(:is(&))`), which matches the same elements
 * with the same specificity. Such a key leaves the selector `&` denotes
 * unchanged, so a class compounded inside it is still read against the
 * node's own selector.
 */
export function isSelfKey(key: string): boolean {
  let inner = key;
  while (inner.startsWith(":is(") && inner.endsWith(")")) {
    inner = inner.slice(4, -1);
  }
  return inner === "&";
}

/**
 * Converts a camelCase CSS property name to its kebab-case form. A CSS custom
 * property (`--badge-size`, `--kit-component--Badge--size`) passes through
 * untouched: custom property names are case-sensitive, and a capital in one
 * is part of the name, not a word boundary.
 */
export function toKebabCaseProperty(propertyName: string): string {
  if (propertyName.startsWith("--")) return propertyName;
  return propertyName.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}
