import type {
  NamingTokenResolver,
  NestedStyleObject,
  NestingDialect,
  SelfCompoundClassReader,
} from "@js-template-engine/types";

import { isExpressionBinding } from "../../expression-binding";
import {
  deprecatedStatementAtRule,
  transitionResolvedAtRules,
} from "../../sass-transition";
import {
  type CollapseVocabulary,
  selfCompoundClassReadersOf,
} from "../../self-compound-class";
import {
  isAtRuleKeyOf,
  isDroppedKey,
  isSelfKey,
  isStatementKey,
  listMembers,
  hasAmpersand,
  hasInterpolatedParent,
  hasNamingToken,
  interpolatedParentMessage,
  readNamingTokens,
  relativeForm,
  resolveAtRuleKey,
  resolveKey,
  singleClassOf,
  toKebabCaseProperty,
} from "./style-keys";

/*
 * The nested-block serialization every nesting stylesheet writer shares
 * (css under native nesting, and a preprocessor's nested blocks): a node's
 * declarations first, then
 * each nested key as a nested block, composing recursively. A dialect states
 * what differs between the languages.
 */

/** A selector extending `&` with a name, as `&--brand` or `&__title` do. */
const SELECTOR_SUFFIX = /&[-_A-Za-z0-9]/;

/** The at-rules every nesting writer nests: the conditional group rules a
 * nested block resolves exactly as the flat output does. */
export const NESTABLE_AT_RULE = /^@(?:media|supports|container|layer)\b/i;

/**
 * Whether a selector is one compound selector: no selector list, no
 * combinator and no pseudo-element, so `:is(<selector>)` matches the same
 * elements with the same specificity.
 *
 * @param selector - A resolved selector.
 * @returns Whether it is one compound selector.
 */
export function isSingleCompound(selector: string): boolean {
  const text = selector.trim();
  let depth = 0;
  let quote: string | undefined;
  for (let i = 0; i < text.length; i += 1) {
    const character = text[i];
    if (quote !== undefined) {
      if (character === "\\") i += 1;
      else if (character === quote) quote = undefined;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "(" || character === "[") depth += 1;
    else if (character === ")" || character === "]") depth -= 1;
    else if (depth === 0 && /[\s,>+~]/.test(character)) return false;
    else if (
      depth === 0 &&
      character === ":" &&
      (text[i + 1] === ":" ||
        /^:(?:before|after|first-line|first-letter)\b/i.test(text.slice(i)))
    ) {
      return false;
    }
  }
  return true;
}

/**
 * A run of a node's serialized output: a nested block's text, or a rule the
 * dialect writes at the top level, with the at-rules wrapping it.
 */
type Piece =
  | { readonly kind: "block"; readonly text: string }
  | {
      readonly kind: "top-level";
      readonly wrappers: readonly string[];
      readonly selector: string;
      readonly style: NestedStyleObject;
    };

/**
 * Serializes a node's style object as nested blocks under its selector.
 *
 * @param selector - The node's stylesheet selector.
 * @param style - The node's style object.
 * @param collapse - What a naming extension makes of a class a key
 *   compounds with `&`: a readers, or separator vocabularies.
 * @param dialect - What the language makes of the style object.
 * @param resolved - The at-rule names an extension of the build resolves.
 * @param passedThrough - The at-rule names written where they stand, for
 *   the language's own build to expand; a key an extension resolves and
 *   these do not hold is left out.
 * @param namingTokens - Writes the naming tokens in the style's keys as
 *   classes; without it a token is written as it stands.
 * @returns The top-level blocks, in order; none for a style with nothing to
 *   write.
 *
 * @example
 * serializeNestedRules('.card', { ':hover': { color: 'blue' } }, undefined, dialect);
 * // ['.card {\n  &:hover {\n    color: blue;\n  }\n}']
 */
export function serializeNestedRules(
  selector: string,
  style: NestedStyleObject,
  collapse:
    | readonly SelfCompoundClassReader[]
    | readonly CollapseVocabulary[]
    | undefined,
  dialect: NestingDialect,
  resolved: readonly string[] = transitionResolvedAtRules(),
  passedThrough: readonly string[] = [],
  namingTokens?: NamingTokenResolver,
): string[] {
  dialect.checkPrelude?.(selector);
  const readers = selfCompoundClassReadersOf(collapse);
  return blockPieces(selector, style, 0, selector, readers, dialect, {
    resolved,
    passedThrough,
    namingTokens,
  }).flatMap((piece) =>
    piece.kind === "block"
      ? [piece.text]
      : serializeNestedRules(
          piece.selector,
          piece.style,
          readers,
          dialect,
          resolved,
          passedThrough,
          namingTokens,
        ).map((block) => wrapIn(block, piece.wrappers, dialect)),
  );
}

/** Wraps a top-level block in at-rules, the first outermost. */
function wrapIn(
  block: string,
  wrappers: readonly string[],
  dialect: NestingDialect,
): string {
  return wrappers.reduceRight((inner, wrapper) => {
    const { header, definition } = dialect.atRuleHeader?.(wrapper) ?? {
      header: wrapper,
    };
    const opened = `${header} {\n${indent(inner)}\n}`;
    return definition === undefined ? opened : `${definition}\n${opened}`;
  }, block);
}

/** Indents each non-empty line of a block by one level. */
function indent(block: string): string {
  return block
    .split("\n")
    .map((line) => (line === "" ? line : `  ${line}`))
    .join("\n");
}

/**
 * @param ampSelector - The absolute selector `&` resolves to at this nesting
 *   level (the node selector at the top, unchanged through at-rules). Drives
 *   what a class compounded with `&` is read against, and the resolved
 *   selector of a top-level rule.
 */
function blockPieces(
  selector: string,
  style: NestedStyleObject,
  depth: number,
  ampSelector: string,
  readers: readonly SelfCompoundClassReader[] | undefined,
  dialect: NestingDialect,
  claims: {
    readonly resolved: readonly string[];
    readonly passedThrough: readonly string[];
    readonly namingTokens: NamingTokenResolver | undefined;
  },
): Piece[] {
  const { resolved, passedThrough, namingTokens } = claims;
  const outer = "  ".repeat(depth);
  const inner = "  ".repeat(depth + 1);
  const declarations: string[] = [];
  const items: Piece[] = [];
  // Whether a nested key may nest here at all: under a parent `&` cannot
  // stand for, each is written at the top level instead.
  const nestsHere =
    dialect.nestsUnderComplexParent || isSingleCompound(ampSelector);

  // An at-rule key the language passes through for its own build is
  // written where it stands; one an extension resolved is left out.
  const passesThrough = (key: string): boolean =>
    isAtRuleKeyOf(key, passedThrough);
  const owned = (key: string): boolean =>
    deprecatedStatementAtRule(key) !== undefined ||
    passesThrough(key) ||
    isAtRuleKeyOf(key, resolved);

  for (const [key, value] of Object.entries(style)) {
    const deprecated = deprecatedStatementAtRule(key);
    if (deprecated !== undefined) {
      if (passesThrough(`@${deprecated}`)) {
        for (const statement of statementsOf(value)) {
          declarations.push(`${inner}@${deprecated} ${statement};`);
        }
      }
      continue;
    }
    if (passesThrough(key)) {
      // The at-rule key is itself the statement (a mixin's name and
      // arguments). A non-empty object value is a content block, written in
      // authored order among the sibling declarations so a key followed by
      // an overriding declaration cascades as written. `true` or an empty
      // object is a statement with no braces, which a preprocessor rejects
      // around no content.
      if (hasContent(value)) {
        declarations.push(
          blockPieces(
            key,
            value,
            depth + 1,
            ampSelector,
            readers,
            dialect,
            claims,
          )
            .map((piece) => (piece.kind === "block" ? piece.text : ""))
            .join(""),
        );
      } else {
        declarations.push(`${inner}${key};`);
      }
      continue;
    }
    if (isAtRuleKeyOf(key, resolved)) {
      continue;
    }
    if (isStatementKey(key, value, resolved)) {
      declarations.push(`${inner}${dialect.statement?.(key) ?? key};`);
      continue;
    }
    if (
      key === "$expression" ||
      value === undefined ||
      typeof value === "object" ||
      typeof value === "boolean"
    ) {
      continue;
    }
    const property = toKebabCaseProperty(key);
    const written =
      dialect.value === undefined
        ? String(value)
        : dialect.value(String(value), property);
    declarations.push(`${inner}${property}: ${written};`);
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
      const atRule = resolveAtRuleKey(key, ampSelector, namingTokens);
      dialect.checkPrelude?.(atRule);
      if (!nestsHere || dialect.nestsAtRule?.(atRule) === false) {
        // Written around this block's selector at the top level, as the
        // flat output writes it.
        items.push({
          kind: "top-level",
          wrappers: [atRule],
          selector: ampSelector,
          style: value,
        });
        continue;
      }
      const { header, definition } = dialect.atRuleHeader?.(atRule) ?? {
        header: atRule,
      };
      // `&` is unchanged through an at-rule; a rule written at the top level
      // from inside it keeps the at-rule around it.
      for (const piece of blockPieces(
        header,
        value,
        depth + 1,
        ampSelector,
        readers,
        dialect,
        claims,
      )) {
        items.push(
          piece.kind === "block"
            ? definition === undefined
              ? piece
              : { kind: "block", text: `${inner}${definition}\n${piece.text}` }
            : { ...piece, wrappers: [atRule, ...piece.wrappers] },
        );
      }
      continue;
    }
    // Each selector of a list (`&.a--x, &.b--y`) nests and collapses on its
    // own, its naming tokens written as classes first.
    const members = listMembers(key)
      .map((written) => ({
        written,
        ...readNamingTokens(written, ampSelector, namingTokens),
      }))
      .filter(
        (member) =>
          member.absolute || !isDroppedKey(member.key, ampSelector, readers),
      );
    type Member = (typeof members)[number];
    // A class that is the node's own is written as a suffix of `&` where
    // its name continues the selector `&` denotes (`&--featured`), which a
    // preprocessor resolves to the class alone. So is a selector that
    // stands by itself, such as a part's own rule (`&__title`).
    const suffixOf = (member: Member): string | undefined | "unspellable" => {
      if (member.absolute) {
        return relativeForm(member.key, ampSelector) ?? "unspellable";
      }
      const single = singleClassOf(member.key, ampSelector, readers);
      if (single === undefined) {
        return undefined;
      }
      const resolved = `.${single.className}`;
      return resolved.startsWith(ampSelector) &&
        resolved.length > ampSelector.length
        ? `&${resolved.slice(ampSelector.length)}${member.key.slice(`&.${single.written}`.length)}`
        : "unspellable";
    };
    // A list holding a selector the nesting cannot spell is written whole
    // at the top level, so it stays one rule, as in the flat output.
    const topLevel =
      !nestsHere ||
      members.some((member) => suffixOf(member) === "unspellable") ||
      (dialect.unspellable === "top-level" &&
        members.some(
          (member) =>
            suffixOf(member) !== undefined || SELECTOR_SUFFIX.test(member.key),
        ))
        ? members
        : [];
    // A token key holding `#{&}` that cannot nest as `&<rest>` would be
    // written at the top level, where `#{&}` is empty: it is refused, as
    // validation refuses it.
    if (
      hasNamingToken(key) &&
      hasInterpolatedParent(key) &&
      members.some((member) => suffixOf(member) === "unspellable")
    ) {
      throw new Error(interpolatedParentMessage(key));
    }
    const nestedMembers = members.filter(
      (member) => !topLevel.includes(member),
    );
    const nestedSelector = nestedMembers
      .map((member) => {
        const suffix = suffixOf(member);
        return suffix !== undefined
          ? suffix // &.card--featured → &--featured
          : isSelfKey(member.key)
            ? "&" // `:is(&)` too, so a class compounded inside still reads against the base
            : nestedSelectorOf(member.key);
      })
      .join(", ");
    if (nestedSelector !== "") {
      dialect.checkPrelude?.(nestedSelector);
      // What `&` resolves to inside the child block: the child's own
      // resolved selector.
      const childAmp = resolveKey(
        nestedMembers.map((member) => member.written).join(", "),
        ampSelector,
        readers,
        namingTokens,
      );
      items.push(
        ...blockPieces(
          nestedSelector,
          value,
          depth + 1,
          childAmp,
          readers,
          dialect,
          claims,
        ),
      );
    }
    if (topLevel.length > 0) {
      const resolved = resolveKey(
        topLevel.map((member) => member.written).join(", "),
        ampSelector,
        readers,
        namingTokens,
      );
      if (resolved !== "") {
        items.push({
          kind: "top-level",
          wrappers: [],
          selector: resolved,
          style: value,
        });
      }
    }
  }

  // A blank line separates the declaration group from each nested block,
  // matching idiomatic (prettier-style) nested stylesheets. A rule written
  // at the top level closes the block, which opens again after it; an empty
  // block emits nothing.
  const pieces: Piece[] = [];
  let groups: string[] =
    declarations.length > 0 ? [declarations.join("\n")] : [];
  const close = (): void => {
    if (groups.length > 0) {
      pieces.push({
        kind: "block",
        text: `${outer}${selector} {\n${groups.join("\n\n")}\n${outer}}`,
      });
    }
    groups = [];
  };
  for (const item of items) {
    if (item.kind === "block") {
      groups.push(item.text);
    } else {
      close();
      pieces.push(item);
    }
  }
  close();
  return pieces;
}

/**
 * The selector a nested style key takes inside a parent block. At-rules
 * (`@media ...`) and keys carrying an explicit parent reference (`.x &`)
 * nest verbatim; a bare pseudo/attribute key is prefixed with `&` so it
 * attaches to the parent (`:hover` → `&:hover`).
 */
function nestedSelectorOf(key: string): string {
  if (key.startsWith("@") || hasAmpersand(key)) {
    return key;
  }
  return `&${key}`;
}

/** The statements of a deprecated statement key's value, a string or a list. */
function statementsOf(value: unknown): string[] {
  const statements = Array.isArray(value) ? value : [value];
  return statements.filter(
    (statement): statement is string => typeof statement === "string",
  );
}

/**
 * Whether a passed-through at-rule key's value is a content block: a
 * non-empty plain object. `true`, an empty object, an array and an
 * expression binding are all no content (the key is written as a bare
 * statement).
 */
function hasContent(value: unknown): value is NestedStyleObject {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    !isExpressionBinding(value) &&
    Object.keys(value).length > 0
  );
}
