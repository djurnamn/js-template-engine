import { mergeStyleObjects } from "@js-template-engine/core";
import { propertiesInteract } from "@js-template-engine/core/emitter";
import type {
  NestedSelectorBlock,
  NestedStyleObject,
} from "@js-template-engine/types";

import { splitCandidate } from "./parse";
import { resolveBaseUtility, type Declarations } from "./utilities";
import {
  compareVariants,
  resolveVariant,
  type ConversionFail,
  type ConversionFailure,
  type VariantOptions,
} from "./variants";

/**
 * Converts Tailwind utility classes into one nested style object.
 *
 * Utilities resolve against the bundled Tailwind v4 default theme; variant
 * prefixes become nested pseudo-selector and at-rule blocks, the leftmost
 * variant outermost. The converted rules emit in the order Tailwind v4's
 * stylesheet gives them: sorted by their variants (see
 * {@link compareVariantSets}), so `hover:` rules come before `dark:`
 * rules and a `dark:hover:` rule after both, whatever the class order.
 * Utilities with the same variants keep their declared order, later
 * declarations winning property conflicts. A rule merges into an earlier
 * block of the same key only when no nested block follows that one, so
 * merging never moves it ahead of a rule sorted before it; otherwise it
 * becomes a second rule for that key, nested under a `&` key standing for
 * the selector itself.
 *
 * A utility that cannot be converted - unknown, outside the supported
 * subset, or carrying an unsupported value - is reported through `report`
 * and contributes nothing, and conversion carries on with the next
 * utility, so every unconvertible utility is reported in one run.
 * `options.darkSelector` writes `dark:` under that selector instead of the
 * `prefers-color-scheme` media query.
 */
export function convertUtilityClasses(
  classes: readonly string[],
  report: (message: string) => void,
  options: VariantOptions = {},
): NestedStyleObject {
  const converted: Array<{ variants: string[]; style: NestedStyleObject }> = [];
  for (const candidate of classes) {
    try {
      converted.push({
        variants: splitCandidate(candidate).variants,
        style: convertCandidate(candidate, conversionFail, options),
      });
    } catch (error) {
      if (error instanceof ConversionError) {
        report(error.message);
        continue;
      }
      throw error;
    }
  }
  // Array.prototype.sort is stable, so equal variant sets keep class order.
  converted.sort((first, second) =>
    compareVariantSets(first.variants, second.variants),
  );
  let merged: NestedStyleObject = {};
  for (const { style } of converted) {
    merged = appendInOrder(merged, style);
  }
  return merged;
}

/**
 * Compares two utilities' variants as Tailwind v4 sorts its rules: each
 * set of distinct variants is read from its latest-registered variant
 * down ({@link compareVariants}), and the set whose first differing
 * variant comes later sorts later, a set extending the other one last. No
 * variants sort first, and the order the variants are written in does not
 * matter: `dark:hover:` and `hover:dark:` sort together, after `hover:`
 * and after `dark:`.
 *
 * @param first - One utility's variants, as written.
 * @param second - Another utility's variants.
 * @returns A negative number when `first` sorts first, a positive one
 *   when `second` does, zero for the same set of variants.
 * @example
 * compareVariantSets(['hover'], ['dark', 'hover']); // < 0
 */
export function compareVariantSets(
  first: readonly string[],
  second: readonly string[],
): number {
  const firstDescending = distinctDescending(first);
  const secondDescending = distinctDescending(second);
  const length = Math.min(firstDescending.length, secondDescending.length);
  for (let index = 0; index < length; index += 1) {
    const comparison = compareVariants(
      firstDescending[index],
      secondDescending[index],
    );
    if (comparison !== 0) {
      return comparison;
    }
  }
  return firstDescending.length - secondDescending.length;
}

function distinctDescending(variants: readonly string[]): string[] {
  const sorted = [...variants].sort((first, second) =>
    compareVariants(second, first),
  );
  return sorted.filter(
    (variant, index) =>
      index === 0 || compareVariants(sorted[index - 1], variant) !== 0,
  );
}

/**
 * Appends one utility's style after the rules already merged, keeping
 * emitted order. Declarations merge as {@link mergeStyleObjects} merges
 * them. A nested block merges into the block of the same key when no
 * nested block follows that one, or into a trailing `&` block standing for
 * the selector itself; otherwise it is appended under a new `&` key (or
 * `:is(&)` when `&` is taken), a second rule for the same selector that
 * emits after everything before it.
 *
 * A style that repeats one body under several nested keys, as a utility
 * whose variant reaches the element through more than one selector does
 * (`selection:` gives `& ::selection` and `&::selection`), in itself or in
 * the style `options.partOf` names it a rule of, merges each of
 * its blocks into the block of the same key although others follow it,
 * where every block that follows is one the style repeats that body under:
 * whichever of those rules applies last then declares the same, so the
 * merged blocks cascade as the rules in emitted order do.
 *
 * A stylesheet writes an object's declarations ahead of its nested blocks.
 * With `options.declarationsFollowBlocks`, a declaration appended after a
 * nested block that declares a property it interacts with goes into a
 * trailing `&` rule, so it stays after that block; this is for utilities
 * that bring nested blocks of their own (`container max-w-none`).
 *
 * @param base - The rules merged so far.
 * @param addition - One utility's style, emitted after them.
 * @param options - Whether a declaration stays after an interacting block.
 * @returns The merged style object.
 */
export function appendInOrder(
  base: NestedStyleObject,
  addition: NestedStyleObject,
  options: AppendOptions = {},
): NestedStyleObject {
  return appendEntries(base, addition, options, options.partOf ?? addition);
}

/**
 * Appends the entries of `addition`, which is all or part of the style
 * `whole` being appended at this selector: the blocks `whole` repeats one
 * body under are told from it.
 */
function appendEntries(
  base: NestedStyleObject,
  addition: NestedStyleObject,
  options: AppendOptions,
  whole: NestedStyleObject,
): NestedStyleObject {
  let merged = base;
  for (const [key, value] of Object.entries(addition)) {
    const blockKeys = Object.keys(merged).filter((entryKey) =>
      isNestedBlock(merged[entryKey]),
    );
    const lastBlockKey = blockKeys[blockKeys.length - 1];
    if (!isNestedBlock(value)) {
      if (
        options.declarationsFollowBlocks === true &&
        blockDeclares(merged, key)
      ) {
        const selfKey =
          lastBlockKey !== undefined && isSelfKey(lastBlockKey)
            ? lastBlockKey
            : unusedSelfKey(merged);
        merged = {
          ...merged,
          [selfKey]: appendEntries(
            (merged[selfKey] as NestedStyleObject | undefined) ?? {},
            { [key]: value },
            options,
            whole,
          ) as NestedSelectorBlock,
        };
      } else {
        merged = appendDeclaration(merged, key, value, options);
      }
      continue;
    }
    if (!(key in merged)) {
      if (lastBlockKey !== undefined && isSelfKey(lastBlockKey)) {
        merged = {
          ...merged,
          [lastBlockKey]: appendEntries(
            merged[lastBlockKey] as NestedStyleObject,
            { [key]: value },
            options,
            whole,
          ) as NestedSelectorBlock,
        };
      } else {
        merged = { ...merged, [key]: value };
      }
      continue;
    }
    if (
      key === lastBlockKey ||
      repeatsUnderLaterBlocks(merged, key, value, whole)
    ) {
      merged = {
        ...merged,
        [key]: appendEntries(
          merged[key] as NestedStyleObject,
          value as NestedStyleObject,
          options,
          isNestedBlock(whole[key])
            ? (whole[key] as NestedStyleObject)
            : (value as NestedStyleObject),
        ) as NestedSelectorBlock,
      };
      continue;
    }
    if (isSelfKey(lastBlockKey)) {
      merged = {
        ...merged,
        [lastBlockKey]: appendEntries(
          merged[lastBlockKey] as NestedStyleObject,
          { [key]: value },
          {},
          whole,
        ) as NestedSelectorBlock,
      };
      continue;
    }
    merged = {
      ...merged,
      [unusedSelfKey(merged)]: { [key]: value } as NestedSelectorBlock,
    };
  }
  return merged;
}

/**
 * Whether every nested block after `key` in `merged` is one the style being
 * appended repeats the body of its own `key` block under, so merging that
 * body into the earlier block leaves the cascade as it is.
 */
function repeatsUnderLaterBlocks(
  merged: NestedStyleObject,
  key: string,
  value: NestedStyleObject[string],
  whole: NestedStyleObject,
): boolean {
  const keys = Object.keys(merged);
  const later = keys
    .slice(keys.indexOf(key) + 1)
    .filter((entryKey) => isNestedBlock(merged[entryKey]));
  const body = JSON.stringify(value);
  return later.every(
    (entryKey) =>
      isNestedBlock(whole[entryKey]) &&
      JSON.stringify(whole[entryKey]) === body,
  );
}

/** Options for {@link appendInOrder}. */
export interface AppendOptions {
  /**
   * Keeps a declaration after an earlier nested block that declares a
   * property it interacts with, by putting it into a trailing `&` rule.
   */
  declarationsFollowBlocks?: boolean;
  /**
   * Keeps an `!important` declaration when a later declaration of the same
   * property is not important, as the cascade does between two rules.
   */
  importantWins?: boolean;
  /**
   * The whole style the addition is one rule of, when a utility's rules are
   * appended one at a time: the nested blocks it repeats one body under are
   * read from it. The addition itself when left out.
   */
  partOf?: NestedStyleObject;
}

/** Whether a nested block of the style declares an interacting property. */
function blockDeclares(style: NestedStyleObject, property: string): boolean {
  return Object.values(style).some(
    (value) =>
      isNestedBlock(value) &&
      Object.entries(value as NestedStyleObject).some(
        ([entryKey, entryValue]) =>
          isNestedBlock(entryValue)
            ? blockDeclares({ [entryKey]: entryValue }, property)
            : propertiesInteract(entryKey, property),
      ),
  );
}

/**
 * Sets one converted declaration so the later utility wins: in place when
 * no declaration it interacts with ({@link propertiesInteract}: the same
 * property, or a shorthand, longhand, logical or physical form of it)
 * follows the one it replaces, otherwise removed and appended, so
 * `px-4 p-2 px-8` ends with `padding-inline` after `padding`. With
 * `options.importantWins`, an earlier `!important` declaration of the
 * property stays when the later one is not important.
 */
function appendDeclaration(
  style: NestedStyleObject,
  key: string,
  value: NestedStyleObject[string],
  options: AppendOptions = {},
): NestedStyleObject {
  const entries = Object.entries(style);
  const existingIndex = entries.findIndex(
    ([entryKey, entryValue]) =>
      !isNestedBlock(entryValue) && toKebabCase(entryKey) === toKebabCase(key),
  );
  if (existingIndex === -1) {
    return mergeStyleObjects(style, { [key]: value });
  }
  if (
    options.importantWins === true &&
    isImportant(entries[existingIndex][1]) &&
    !isImportant(value)
  ) {
    return style;
  }
  const blocked = entries
    .slice(existingIndex + 1)
    .some(
      ([entryKey, entryValue]) =>
        !isNestedBlock(entryValue) && propertiesInteract(entryKey, key),
    );
  if (!blocked) {
    return mergeStyleObjects(style, { [key]: value });
  }
  entries.splice(existingIndex, 1);
  entries.push([key, value]);
  return Object.fromEntries(entries);
}

function isImportant(value: unknown): boolean {
  return typeof value === "string" && /!\s*important\s*$/.test(value);
}

function toKebabCase(property: string): string {
  return property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

function isNestedBlock(value: unknown): boolean {
  return typeof value === "object" && value !== null;
}

/** Whether a key is `&`, or `&` wrapped in `:is()`. */
function isSelfKey(key: string): boolean {
  let inner = key;
  while (inner.startsWith(":is(") && inner.endsWith(")")) {
    inner = inner.slice(4, -1);
  }
  return inner === "&";
}

function unusedSelfKey(style: NestedStyleObject): string {
  let key = "&";
  while (key in style) {
    key = `:is(${key})`;
  }
  return key;
}

/**
 * Returns true when a class reads as a Tailwind utility: it converts; it
 * is a utility the conversion knows but leaves out of its subset
 * (`rotate-45`, `has-checked:underline`); or it is a known root with a value
 * outside the default theme, or a Tailwind v4 utility the conversion does
 * not map, that carries a variant or a leading `!`
 * (`data-[state=open]:bg-accent`, `!bg-brand`, `hover:float-left`). A name
 * the conversion does not know, or one of those without a variant or `!`
 * (`content-wrapper`, a theme token such as `bg-primary`, `container`),
 * does not.
 */
export function looksLikeUtilityClass(candidate: string): boolean {
  const important = candidate.startsWith("!");
  const unprefixed = important ? candidate.slice(1) : candidate;
  try {
    convertCandidate(unprefixed, conversionFail);
    return true;
  } catch (error) {
    if (!(error instanceof ConversionError)) {
      throw error;
    }
    if (error.failure === undefined) {
      return true;
    }
    return (
      (error.failure === "unsupported-value" ||
        error.failure === "unsupported-utility") &&
      (important || splitCandidate(unprefixed).variants.length > 0)
    );
  }
}

/**
 * Why the built-in conversion table cannot convert a utility, when it
 * cannot.
 *
 * @param candidate - The utility class.
 * @param options - The variant options the conversion runs with.
 * @returns The table's message and the kind of failure, or `undefined`
 *   when the table converts the utility.
 * @example
 * tableFailureOf('bogus:p-2')?.message;
 * // "Cannot convert Tailwind utility 'bogus:p-2': unknown variant 'bogus'"
 */
export function tableFailureOf(
  candidate: string,
  options: VariantOptions = {},
): { message: string; failure?: ConversionFailure } | undefined {
  try {
    convertCandidate(candidate, conversionFail, options);
    return undefined;
  } catch (error) {
    if (error instanceof ConversionError) {
      return { message: error.message, failure: error.failure };
    }
    throw error;
  }
}

class ConversionError extends Error {
  constructor(
    message: string,
    readonly failure?: ConversionFailure,
  ) {
    super(message);
  }
}

const conversionFail: ConversionFail = (message, failure) => {
  throw new ConversionError(message, failure);
};

function convertCandidate(
  candidate: string,
  fail: ConversionFail,
  options: VariantOptions = {},
): NestedStyleObject {
  const { variants, base } = splitCandidate(candidate);
  const { declarations, nested, important } = resolveBaseUtility(
    base,
    candidate,
    fail,
    options,
  );

  let result: NestedSelectorBlock = important
    ? markImportant(declarations)
    : declarations;
  for (const [atRule, nestedDeclarations] of Object.entries(nested ?? {})) {
    result = {
      ...result,
      [atRule]: important
        ? markImportant(nestedDeclarations)
        : nestedDeclarations,
    };
  }

  for (let index = variants.length - 1; index >= 0; index -= 1) {
    const wrappers = resolveVariant(variants[index], candidate, fail, options);
    for (
      let wrapperIndex = wrappers.length - 1;
      wrapperIndex >= 0;
      wrapperIndex -= 1
    ) {
      result = { [wrappers[wrapperIndex]]: result };
    }
  }
  return result;
}

function markImportant(declarations: Declarations): Declarations {
  return Object.fromEntries(
    Object.entries(declarations).map(([property, value]) => [
      property,
      `${value} !important`,
    ]),
  );
}
