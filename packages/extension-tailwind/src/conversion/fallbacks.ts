import { toKebabCaseProperty } from "@js-template-engine/core";
import type {
  NestedSelectorBlock,
  NestedStyleObject,
} from "@js-template-engine/types";

import { literalOf, literalsExclusive } from "./conditions";
import { isSelectorBlock } from "./from-styles";
import { propertiesOverlap } from "./property-order";

/*
 * What the fallbacks share: reading the properties a style declares, telling
 * the part of a style that has no utility form from the part that converts,
 * and finding two declarations that can set the same value.
 */

/** One declaration of a style: its property and the nested keys leading to it. */
export interface StyleDeclaration {
  /** The nested keys leading to the declaration, outermost first. */
  keyPath: readonly string[];
  /** The property, kebab-case. */
  property: string;
}

/**
 * The declarations of a style object, at every depth, in written order.
 * Statement at-rules, Sass includes and expression values are no
 * declarations.
 *
 * @param style - The style object.
 * @param keyPath - The nested keys leading to it.
 * @returns Each declaration with its property in kebab-case.
 * @example
 * declarationsOf({ color: 'red', ':hover': { paddingLeft: '1rem' } });
 * // [{ keyPath: [], property: 'color' },
 * //  { keyPath: [':hover'], property: 'padding-left' }]
 */
export function declarationsOf(
  style: NestedStyleObject,
  keyPath: readonly string[] = [],
): StyleDeclaration[] {
  const declarations: StyleDeclaration[] = [];
  for (const [key, value] of Object.entries(style)) {
    if (key.startsWith("$") || key.startsWith("@include")) {
      continue;
    }
    if (typeof value === "string" || typeof value === "number") {
      declarations.push({ keyPath, property: toKebabCaseProperty(key) });
    } else if (isSelectorBlock(value)) {
      declarations.push(
        ...declarationsOf(value as NestedStyleObject, [...keyPath, key]),
      );
    }
  }
  return declarations;
}

/**
 * Whether the rule under a path of nested keys styles the element itself,
 * and not another element reached from it. A bare pseudo-class or attribute
 * key and a key whose last compound selector holds `&` (`&:nth-child(2)`,
 * `.theme &`, `& + &`) keep the element as their subject; a key ending in
 * another compound (`& .icon`, `& > svg`, `.icon`) names a descendant or a
 * sibling. A list is read as the element's own when any member is, and
 * at-rules do not change the subject.
 *
 * @param keyPath - The nested keys, outermost first.
 * @returns Whether the declarations under the path apply to the element.
 * @example
 * selectsElementItself(['@media print', '& + &']); // true
 * selectsElementItself([':hover', '& > .icon']); // false
 */
export function selectsElementItself(keyPath: readonly string[]): boolean {
  return keyPath.every((key) => {
    if (key.startsWith("@")) {
      return true;
    }
    return selectorMembers(key).some((member) => {
      if (!member.includes("&")) {
        return /^[:[]/.test(member);
      }
      return lastCompound(member).includes("&");
    });
  });
}

/** The members of a selector list, split at its top-level commas. */
function selectorMembers(selector: string): string[] {
  return splitOutside(selector, (character) => character === ",").map(
    (member) => member.trim(),
  );
}

/** The compound selector a complex selector ends with: its subject. */
function lastCompound(selector: string): string {
  const compounds = splitOutside(selector.trim(), (character) =>
    /[\s>+~]/.test(character),
  ).filter((compound) => compound !== "");
  return compounds[compounds.length - 1] ?? "";
}

/** Splits text where `separates` holds, outside brackets and quotes. */
function splitOutside(
  text: string,
  separates: (character: string) => boolean,
): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | undefined;
  let current = "";
  for (const character of text) {
    if (quote !== undefined) {
      current += character;
      if (character === quote) quote = undefined;
    } else if (character === '"' || character === "'") {
      quote = character;
      current += character;
    } else if (character === "(" || character === "[") {
      depth += 1;
      current += character;
    } else if (character === ")" || character === "]") {
      depth -= 1;
      current += character;
    } else if (depth === 0 && separates(character)) {
      parts.push(current);
      current = "";
    } else {
      current += character;
    }
  }
  parts.push(current);
  return parts;
}

/** How a message names a declaration: its property, and its nested keys. */
export function describeDeclaration(declaration: StyleDeclaration): string {
  return declaration.keyPath.length === 0
    ? `'${declaration.property}'`
    : `'${declaration.property}' under '${declaration.keyPath.join(" ")}'`;
}

/**
 * The first pair of declarations, one of each list, that can set the same
 * value where both apply: the same property, a shorthand and something it
 * sets, or a flow-relative and a physical edge of one box. The nested keys
 * are not compared, so a pair under different variants counts.
 *
 * @param first - One list of declarations.
 * @param second - The other list.
 * @returns The pair, or `undefined` when no two interact.
 */
export function interactingPair<
  First extends StyleDeclaration,
  Second extends StyleDeclaration,
>(
  first: readonly First[],
  second: readonly Second[],
): [First, Second] | undefined {
  for (const one of first) {
    for (const other of second) {
      if (propertiesOverlap(one.property, other.property)) {
        return [one, other];
      }
    }
  }
  return undefined;
}

/**
 * Whether two conditions can never hold together, so what is carried under
 * one never meets what is carried under the other. `undefined` stands for
 * what the element always carries.
 */
export function conditionsExclusive(
  first: string | undefined,
  second: string | undefined,
): boolean {
  return (
    first !== undefined &&
    second !== undefined &&
    literalsExclusive(literalOf(first), literalOf(second))
  );
}

/** One entry of a style that has no utility form. */
export interface KeptStyleEntry {
  /** The nested keys leading to the entry, outermost first. */
  keyPath: readonly string[];
  /** The entry's key: a property, a selector or an at-rule. */
  key: string;
  /** Why the entry does not convert. */
  reason: string;
}

/** A style told apart into what converts to utilities and what does not. */
export interface StyleSplit {
  /** The part that converts; `undefined` when nothing does. */
  convertible: NestedStyleObject | undefined;
  /** The part with no utility form; `undefined` when everything converts. */
  kept: NestedStyleObject | undefined;
  /** Each entry of the kept part. */
  entries: KeptStyleEntry[];
}

/**
 * Tells the entries of a style that have no utility form from those that
 * convert. A declaration is tried on its own; a nested block is tried
 * whole, and when it does not convert though its key has a variant, its
 * entries are tried one by one, so only what has no utility form is kept.
 * Expression values stay with the convertible part, which leaves them on
 * the style itself.
 *
 * @param style - The authored style.
 * @param failure - Converts a style on its own and returns why it does not
 *   convert, or `undefined` when it does.
 * @returns The two parts and the kept entries.
 * @example
 * splitUnconvertedStyle({ color: 'red', '& .icon': { margin: '0' } }, failure);
 * // { convertible: { color: 'red' }, kept: { '& .icon': { margin: '0' } },
 * //   entries: [{ keyPath: [], key: '& .icon', reason: '...' }] }
 */
export function splitUnconvertedStyle(
  style: NestedStyleObject,
  failure: (probe: NestedStyleObject) => string | undefined,
): StyleSplit {
  const entries: KeptStyleEntry[] = [];
  const wrap = (
    keyPath: readonly string[],
    block: NestedStyleObject,
  ): NestedStyleObject =>
    keyPath.reduceRight<NestedStyleObject>(
      (inner, key) => ({ [key]: inner as NestedSelectorBlock }),
      block,
    );
  const split = (
    block: NestedStyleObject,
    keyPath: readonly string[],
  ): { convertible: NestedStyleObject; kept: NestedStyleObject } => {
    const convertible: NestedStyleObject = {};
    const kept: NestedStyleObject = {};
    for (const [key, value] of Object.entries(block)) {
      if (value === undefined) {
        continue;
      }
      const isBlock = isSelectorBlock(value);
      if (
        keyPath.length === 0 &&
        (key === "$expression" || (typeof value === "object" && !isBlock))
      ) {
        convertible[key] = value;
        continue;
      }
      const reason = failure(wrap(keyPath, { [key]: value }));
      if (typeof value === "boolean") {
        // A statement at-rule or a Sass include is no declaration.
        kept[key] = value;
        entries.push({
          keyPath,
          key,
          reason: reason ?? `'${key}' is a statement, which no utility writes`,
        });
        continue;
      }
      if (reason === undefined) {
        convertible[key] = value;
        continue;
      }
      const keyReason = isBlock
        ? failure(wrap(keyPath, { [key]: { display: "block" } }))
        : reason;
      if (!isBlock || keyReason !== undefined) {
        kept[key] = value;
        entries.push({ keyPath, key, reason: keyReason ?? reason });
        continue;
      }
      const inner = split(value as NestedStyleObject, [...keyPath, key]);
      if (Object.keys(inner.convertible).length > 0) {
        convertible[key] = inner.convertible as NestedSelectorBlock;
      }
      if (Object.keys(inner.kept).length > 0) {
        kept[key] = inner.kept as NestedSelectorBlock;
      }
    }
    return { convertible, kept };
  };
  const { convertible, kept } = split(style, []);
  return {
    convertible: Object.keys(convertible).length > 0 ? convertible : undefined,
    kept: Object.keys(kept).length > 0 ? kept : undefined,
    entries,
  };
}
