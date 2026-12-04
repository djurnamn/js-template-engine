import type {
  NamingTokenResolver,
  SelfCompoundClassReader,
} from "@js-template-engine/types";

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
 * A selector with its quoted strings and attribute selectors blanked out,
 * character for character, so what stands inside them (an `&`, a token's
 * name) is never read as selector syntax.
 *
 * @param selector - A selector, or any text of one.
 * @returns The text, as long as the selector, with those parts as spaces.
 * @example
 * maskStrings('&[data-x="&"]'); // '&            '
 */
export function maskStrings(selector: string): string {
  let masked = "";
  let index = 0;
  while (index < selector.length) {
    const character = selector[index];
    if (character === "\\") {
      // An escaped character is part of a name, never selector syntax.
      masked += selector.slice(index, index + 2).replace(/(?<=^.)./, " ");
      index += 2;
      continue;
    }
    if (character === '"' || character === "'" || character === "[") {
      const close = character === "[" ? "]" : character;
      let end = index + 1;
      while (end < selector.length && selector[end] !== close) {
        end +=
          selector[end] === "\\"
            ? 2
            : (selector[end] === '"' || selector[end] === "'") &&
                character === "["
              ? stringLength(selector, end)
              : 1;
      }
      end = Math.min(end + 1, selector.length);
      masked += " ".repeat(end - index);
      index = end;
      continue;
    }
    masked += character;
    index += 1;
  }
  return masked;
}

/** The length of the quoted string that opens at `start`. */
function stringLength(text: string, start: number): number {
  let end = start + 1;
  while (end < text.length && text[end] !== text[start]) {
    end += text[end] === "\\" ? 2 : 1;
  }
  return end + 1 - start;
}

/**
 * Whether a selector writes `&`, outside its strings and attribute
 * selectors.
 *
 * @param selector - The selector.
 * @returns Whether an `&` stands in it as selector syntax.
 * @example
 * hasAmpersand('&:hover'); // true
 * hasAmpersand('.a[data-x="&"]'); // false
 */
export function hasAmpersand(selector: string): boolean {
  return maskStrings(selector).includes("&");
}

/**
 * Whether a selector refers to its parent the way Sass reads it: an `&`
 * outside its strings, its attribute selectors and its `#{…}`
 * interpolations. Sass reads `#{&}` as the parent's text pasted in, not as
 * a parent reference, so a nested selector whose only `&` stands in
 * `#{&}` is the parent's descendant there.
 *
 * @param selector - The selector.
 * @returns Whether a bare `&` stands in it.
 * @example
 * hasParentReference('&:not(#{&}--dense)'); // true
 * hasParentReference('.a:not(#{&}--dense)'); // false
 */
export function hasParentReference(selector: string): boolean {
  return maskInterpolations(maskStrings(selector)).includes("&");
}

/**
 * Whether a selector holds `&` inside a Sass `#{…}` interpolation.
 *
 * @param selector - The selector.
 * @returns Whether `#{&}`, or another interpolation reading `&`, stands in
 *   it outside its strings and attribute selectors.
 * @example
 * hasInterpolatedParent('&:not(#{&}--dense)'); // true
 * hasInterpolatedParent('&:not(&--dense)'); // false
 */
export function hasInterpolatedParent(selector: string): boolean {
  const masked = maskStrings(selector);
  const ampersands = (text: string): number => text.split("&").length;
  return ampersands(maskInterpolations(masked)) < ampersands(masked);
}

/**
 * Replaces each `&` of a selector that refers to its parent (see
 * {@link hasParentReference}), leaving one inside a string, an attribute
 * selector or a `#{…}` interpolation as it is.
 *
 * @param selector - The selector.
 * @param replacement - What each such `&` becomes.
 * @returns The selector with those `&`s replaced.
 * @example
 * replaceParentReferences('&:not(#{&}--x)', '.a'); // '.a:not(#{&}--x)'
 */
export function replaceParentReferences(
  selector: string,
  replacement: string,
): string {
  const masked = maskInterpolations(maskStrings(selector));
  let written = "";
  for (let index = 0; index < selector.length; index += 1) {
    written +=
      masked[index] === "&" && selector[index] === "&"
        ? replacement
        : selector[index];
  }
  return written;
}

/** A text with each `#{…}` interpolation blanked out, braces matched. */
function maskInterpolations(text: string): string {
  let masked = "";
  let index = 0;
  while (index < text.length) {
    if (text.startsWith("#{", index)) {
      let depth = 0;
      let end = index + 1;
      for (; end < text.length; end += 1) {
        if (text[end] === "{") depth += 1;
        else if (text[end] === "}" && --depth === 0) break;
      }
      end = Math.min(end + 1, text.length);
      masked += " ".repeat(end - index);
      index = end;
      continue;
    }
    masked += text[index];
    index += 1;
  }
  return masked;
}

/**
 * Replaces each `&` of a selector, leaving one inside a string or an
 * attribute selector as it is.
 *
 * @param selector - The selector.
 * @param replacement - What each `&` becomes.
 * @returns The selector with its `&`s replaced.
 * @example
 * replaceAmpersands('&[data-x="&"]:hover', '.a'); // '.a[data-x="&"]:hover'
 */
export function replaceAmpersands(
  selector: string,
  replacement: string,
): string {
  const masked = maskStrings(selector);
  let written = "";
  for (let index = 0; index < selector.length; index += 1) {
    written +=
      masked[index] === "&" && selector[index] === "&"
        ? replacement
        : selector[index];
  }
  return written;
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
  if (parts.length < 2 || !parts.some(hasAmpersand)) {
    return parts;
  }
  return parts.map((part) =>
    hasAmpersand(part) || /^[:[]/.test(part) ? part : `& ${part}`,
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
 *
 * Naming tokens are written as classes first, each selector on its own
 * (see {@link readNamingTokens}), so a token that names the node's own
 * modifier is written as that class alone, as a class written by hand is.
 */
export function resolveKey(
  key: string,
  ampSelector: string,
  readers: readonly SelfCompoundClassReader[] | undefined,
  namingTokens?: NamingTokenResolver,
): string {
  const parts = listMembers(key);
  // Under a parent list, each selector resolves against each parent one.
  return splitSelectorList(ampSelector)
    .flatMap((parent) =>
      parts
        .map((part) => readNamingTokens(part, parent, namingTokens))
        .filter(
          (read) => read.absolute || !isDroppedKey(read.key, parent, readers),
        )
        .map((read) =>
          read.absolute
            ? replaceAmpersands(read.key, parent)
            : resolveSelector(
                read.key,
                parent,
                singleClassOf(read.key, parent, readers),
              ),
        ),
    )
    .join(", ");
}

/** A naming token: `:--part(`, `:--modifier(` or `:--state(`. */
const NAMING_TOKEN = /:--(?:part|modifier|state)\(/;

/**
 * Whether a style key, or any text, holds a naming token.
 *
 * @param text - A style key.
 * @returns Whether a token stands in it.
 * @example
 * hasNamingToken('&:--modifier(dense)'); // true
 * hasNamingToken('&:hover'); // false
 */
export function hasNamingToken(text: string): boolean {
  return NAMING_TOKEN.test(text);
}

/**
 * Whether one selector of a style key is a part's own rule: its first
 * compound is `:--part(name)` or `&:--part(name)`. A selector that opens
 * with `:--part(name)` and writes `&` elsewhere is not: it says where the
 * node stands itself, and the token is that part's class
 * (`:--part(grid):has(> &:active)`).
 *
 * @param member - One selector of a key.
 * @returns Whether it opens with a part token and is that part's rule.
 * @example
 * isPartKey(':--part(tab):hover'); // true
 * isPartKey('&:--part(tab)'); // true
 * isPartKey('& > :--part(tab)'); // false
 * isPartKey(':--part(grid):has(> &)'); // false
 */
export function isPartKey(member: string): boolean {
  return (
    member.startsWith("&:--part(") ||
    (member.startsWith(":--part(") && !hasAmpersand(member))
  );
}

/**
 * Writes the naming tokens of one selector of a style key as classes.
 *
 * A selector that opens with a part token is the rule of that part's
 * class and comes back `absolute`: it is written as it stands, not
 * compounded with the selector `&` denotes. So does a selector whose every
 * `&` the node's classes are written in place of, which names the node by
 * itself (`.badge--dense`, `:where(.Button).is-open`). Any other selector
 * comes back as a key without tokens, read as one written by hand is; a
 * selector without `&` stands on the node, as a bare pseudo-class key does.
 *
 * @param member - One selector of a key.
 * @param ampSelector - The selector `&` denotes where the key stands.
 * @param namingTokens - The node's token resolver; without one the selector
 *   comes back as it is.
 * @returns The selector with its tokens written, and whether it is absolute.
 * @example
 * readNamingTokens('&:--modifier(dense)', '.badge', resolve);
 * // { key: '.badge--dense', absolute: true }
 * readNamingTokens('&:--modifier(dense)', '.badge:hover', resolve);
 * // { key: '&.badge--dense', absolute: false }
 * readNamingTokens(':--part(icon)', '.badge', resolve);
 * // { key: '.badge__icon', absolute: true }
 */
export function readNamingTokens(
  member: string,
  ampSelector: string,
  namingTokens: NamingTokenResolver | undefined,
): { key: string; absolute: boolean } {
  if (namingTokens === undefined || !hasNamingToken(member)) {
    return { key: member, absolute: false };
  }
  if (isPartKey(member)) {
    return {
      key: namingTokens(
        member.startsWith("&") ? member.slice(1) : member,
        ampSelector,
      ),
      absolute: true,
    };
  }
  const key = namingTokens(
    hasParentReference(member) ? member : `&${member}`,
    ampSelector,
  );
  // A `#{&}` is no parent reference: a selector whose tokens leave only
  // that names the node by itself, and nests only as `&<rest>`.
  return { key, absolute: !hasParentReference(key) };
}

/**
 * An absolute selector written relative to the selector `&` denotes, as a
 * suffix of `&` (`.badge--dense:hover` against `.badge` is
 * `&--dense:hover`), which Sass resolves back to the selector, its `#{&}`
 * read as that parent.
 *
 * @param key - An absolute selector, its tokens written.
 * @param ampSelector - The selector `&` denotes where the key stands.
 * @returns The `&` form; `undefined` where the selector does not continue
 *   the one `&` denotes with a name.
 * @example
 * relativeForm('.badge--dense:not(#{&}--x)', '.badge'); // '&--dense:not(#{&}--x)'
 * relativeForm(':where(.badge).is-open', '.badge'); // undefined
 */
export function relativeForm(
  key: string,
  ampSelector: string,
): string | undefined {
  const rest = key.slice(ampSelector.length);
  return key.startsWith(ampSelector) &&
    /^[-_A-Za-z0-9]/.test(rest) &&
    !hasParentReference(key)
    ? `&${rest}`
    : undefined;
}

/**
 * The message refusing a style key that mixes naming tokens with Sass's
 * `#{&}` where its tokens leave `#{&}` to stand for the parent in a
 * selector no nested rule can write: written at the top level, `#{&}` is
 * empty, and nested, Sass reads the selector as the parent's descendant.
 * A selector the tokens write as a suffix of `&` (`&--flush:not(#{&}--x)`)
 * nests, and its `#{&}` reads the parent, as the author meant.
 *
 * @param key - The style key, a selector list.
 * @param ampSelector - The selector `&` denotes where the key stands.
 * @param namingTokens - The node's token resolver.
 * @returns The message; `undefined` where the key can be written as meant.
 * @example
 * interpolatedParentProblem('&:--state(open):not(#{&}--x)', '.badge', resolve);
 * // "The selector '&:--state(open):not(#{&}--x)' mixes naming tokens ..."
 */
export function interpolatedParentProblem(
  key: string,
  ampSelector: string,
  namingTokens: NamingTokenResolver | undefined,
): string | undefined {
  if (
    namingTokens === undefined ||
    !hasNamingToken(key) ||
    !hasInterpolatedParent(key)
  ) {
    return undefined;
  }
  const members = listMembers(key).map((member) =>
    readNamingTokens(member, ampSelector, namingTokens),
  );
  if (
    !members.some(
      (member) =>
        member.absolute && relativeForm(member.key, ampSelector) === undefined,
    )
  ) {
    return undefined;
  }
  return interpolatedParentMessage(key);
}

/**
 * The message for a key mixing naming tokens with `#{&}` that cannot be
 * written as meant, naming the token to write in its place.
 *
 * @param key - The style key.
 * @returns The message.
 */
export function interpolatedParentMessage(key: string): string {
  const name = /#\{&\}--([A-Za-z0-9][A-Za-z0-9_-]*)/.exec(key)?.[1];
  const token =
    name === undefined ? "&:--modifier(name)" : `&:--modifier(${name})`;
  return `The selector '${key}' mixes naming tokens with Sass's '#{&}', and its tokens write it as a selector that is no suffix of the parent's, so it would be written at the top level, where '#{&}' is empty, or nested, where Sass reads it as the parent's descendant; write the class '#{&}' builds with a naming token instead ('${token}')`;
}

/**
 * An at-rule key with the naming tokens of its prelude written as classes.
 * Only `@scope` takes selectors in its prelude; any other key comes back as
 * it is.
 *
 * @param key - The at-rule key.
 * @param ampSelector - The selector `&` denotes where the key stands.
 * @param namingTokens - The node's token resolver.
 * @returns The key to write.
 * @example
 * resolveAtRuleKey('@scope (:--part(list))', '.tabs', resolve);
 * // '@scope (.tabs__list)'
 */
export function resolveAtRuleKey(
  key: string,
  ampSelector: string,
  namingTokens: NamingTokenResolver | undefined,
): string {
  return namingTokens === undefined ||
    !/^@scope\b/i.test(key) ||
    !hasNamingToken(key)
    ? key
    : mapScopeSelectors(key, (selector) =>
        replaceAmpersands(namingTokens(selector, ampSelector), ampSelector),
      );
}

/**
 * An `@scope` prelude with each of its selector lists, the text between a
 * pair of its parentheses, replaced by what a function makes of it.
 *
 * @param prelude - The prelude, with or without `@scope` before it.
 * @param write - Called with each selector list.
 * @returns The prelude with the lists replaced.
 * @example
 * mapScopeSelectors('@scope (.a) to (.b)', (list) => list.toUpperCase());
 * // '@scope (.A) to (.B)'
 */
export function mapScopeSelectors(
  prelude: string,
  write: (selectors: string) => string,
): string {
  let written = "";
  let depth = 0;
  let start = 0;
  let quote: string | undefined;
  for (let index = 0; index < prelude.length; index += 1) {
    const character = prelude[index];
    if (quote !== undefined) {
      if (character === "\\") index += 1;
      else if (character === quote) quote = undefined;
    } else if (character === "\\") {
      index += 1;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "(") {
      if (depth === 0) {
        written += prelude.slice(start, index + 1);
        start = index + 1;
      }
      depth += 1;
    } else if (character === ")") {
      depth -= 1;
      if (depth === 0) {
        written += write(prelude.slice(start, index));
        start = index;
      }
    }
  }
  return written + prelude.slice(start);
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
    const rest = replaceAmpersands(key.slice(`&.${single.written}`.length), "");
    return `.${single.className}${rest}`;
  }
  if (isSelfKey(key)) {
    return ampSelector;
  }
  if (hasAmpersand(key)) {
    return replaceAmpersands(key, ampSelector);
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
