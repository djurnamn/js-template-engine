/**
 * Reads the generated tables of Tailwind's own utilities in both
 * directions: the named utility a declaration, or a set of declarations,
 * is; and the declarations such a utility compiles to, which is how a
 * utility the conversion table does not map is still checked against the
 * style it came from.
 */

import { addWhitespaceAroundMathOperators } from "./data-types";
import { SPACING_UNIT_REM } from "./default-theme";
import { decodeArbitraryValue } from "./parse";
import {
  TAILWIND_FUNCTIONAL_ROOTS,
  TAILWIND_STATIC_UTILITIES,
  type TailwindFunctionalRoot,
} from "./tailwind-utilities";

/** A zero length, with or without a unit. */
const ZERO_LENGTH = /^[+-]?0(?:\.0+)?(?:px|rem|em)?$/;
/** A zero as a number or a percentage. */
const ZERO_AMOUNT = /^[+-]?0(?:\.0+)?%?$/;

/**
 * Whether an authored value and the value a utility writes are the same
 * declaration of a property: the same text, the authored one with the
 * spacing Tailwind gives math operators, or two zeros - a zero length is
 * the same in every unit (`0`, `0px`, `0rem`), and for `opacity` a number
 * and a percentage (`0`, `0%`). `flex` is left out, where `0` is a growth
 * factor and `0px` a basis.
 *
 * @param property - The property, kebab-case.
 * @param authored - The authored value.
 * @param written - The value the utility writes.
 * @returns Whether the two declare the same.
 * @example
 * sameDeclarationValue('opacity', '0', '0%'); // true
 * sameDeclarationValue('opacity', '0.6', '60%'); // false
 */
export function sameDeclarationValue(
  property: string,
  authored: string,
  written: string,
): boolean {
  if (
    authored === written ||
    addWhitespaceAroundMathOperators(authored) === written
  ) {
    return true;
  }
  if (property === "opacity") {
    return ZERO_AMOUNT.test(authored) && ZERO_AMOUNT.test(written);
  }
  return (
    property !== "flex" &&
    ZERO_LENGTH.test(authored) &&
    ZERO_LENGTH.test(written)
  );
}

/**
 * The properties whose declarations are written as an arbitrary property
 * whatever utility Tailwind has for them: `mask-type`, the conversion's
 * own example of the arbitrary-property form (`[mask-type:luminance]`).
 */
const ARBITRARY_PROPERTY_ONLY: ReadonlySet<string> = new Set(["mask-type"]);

/** The static utilities of one declaration, by its property. */
const SINGLE_STATICS = new Map<string, Array<[name: string, value: string]>>();
/** The static utilities of several declarations, the longest first. */
const COMPOSITE_STATICS: Array<
  [name: string, declarations: Array<[property: string, value: string]>]
> = [];
for (const [name, declarations] of Object.entries(TAILWIND_STATIC_UTILITIES)) {
  const entries = Object.entries(declarations);
  if (entries.length === 1) {
    const [property, value] = entries[0];
    SINGLE_STATICS.set(property, [
      ...(SINGLE_STATICS.get(property) ?? []),
      [name, value],
    ]);
  } else {
    COMPOSITE_STATICS.push([name, entries]);
  }
}
COMPOSITE_STATICS.sort(([, first], [, second]) => second.length - first.length);

/** The functional root writing each property. */
const ROOT_OF_PROPERTY = new Map<
  string,
  [root: string, definition: TailwindFunctionalRoot]
>(
  Object.entries(TAILWIND_FUNCTIONAL_ROOTS).map(([root, definition]) => [
    definition.property,
    [root, definition],
  ]),
);

/**
 * The named utilities of Tailwind that declare exactly one declaration: a
 * static utility (`cursor-pointer`), or a functional root with a value its
 * default theme names (`opacity-0`) or a multiple of the spacing unit
 * (`ms-1`, `-ms-1`).
 *
 * @param property - The property, kebab-case.
 * @param value - The value, without `!important`.
 * @returns The utilities, the static one first.
 * @example
 * namedUtilitiesFor('margin-inline-start', '0.25rem'); // ['ms-1']
 */
export function namedUtilitiesFor(property: string, value: string): string[] {
  const names: string[] = [];
  if (ARBITRARY_PROPERTY_ONLY.has(property)) {
    return names;
  }
  for (const [name, written] of SINGLE_STATICS.get(property) ?? []) {
    if (sameDeclarationValue(property, value, written)) {
      names.push(name);
    }
  }
  const [root, definition] = ROOT_OF_PROPERTY.get(property) ?? [];
  if (root === undefined || definition === undefined) {
    return names;
  }
  for (const [suffix, written] of Object.entries(definition.values ?? {})) {
    if (sameDeclarationValue(property, value, written)) {
      names.push(`${root}-${suffix}`);
    }
  }
  if (definition.spacing !== undefined) {
    const multiple = ZERO_LENGTH.test(value)
      ? 0
      : Number(/^(-?\d*\.?\d+)rem$/.exec(value)?.[1] ?? Number.NaN) /
        SPACING_UNIT_REM;
    // Tailwind takes a multiple in quarter steps.
    if (Number.isInteger(multiple * 4)) {
      if (multiple >= 0) {
        names.push(`${root}-${multiple}`);
      } else if (definition.spacing === "signed") {
        names.push(`-${root}-${-multiple}`);
      }
    }
  }
  return names;
}

/**
 * The functional root whose arbitrary value writes a property as it is
 * (`tracking` for `letter-spacing`), when Tailwind has one that does so
 * whatever the type of the value.
 *
 * @param property - The property, kebab-case.
 * @returns The root, or `undefined`.
 */
export function arbitraryRootFor(property: string): string | undefined {
  return ARBITRARY_PROPERTY_ONLY.has(property)
    ? undefined
    : ROOT_OF_PROPERTY.get(property)?.[0];
}

/**
 * The static utilities of several declarations (`truncate`, `size-full`),
 * each with its declarations, the one declaring most first.
 */
export const COMPOSITE_STATIC_UTILITIES: ReadonlyArray<
  readonly [
    name: string,
    declarations: ReadonlyArray<readonly [property: string, value: string]>,
  ]
> = COMPOSITE_STATICS;

/**
 * The declarations a utility of the generated tables compiles to, by
 * kebab-case property: a static utility, a functional root with a named
 * value, a multiple of the spacing unit or an arbitrary value.
 *
 * @param base - The utility, without variants and without `!`.
 * @returns The declarations, or `undefined` for a utility the tables do
 *   not hold.
 * @example
 * generatedUtilityDeclarations('ms-[3px]'); // { 'margin-inline-start': '3px' }
 */
export function generatedUtilityDeclarations(
  base: string,
): Record<string, string> | undefined {
  const fixed = TAILWIND_STATIC_UTILITIES[base];
  if (fixed !== undefined) {
    return { ...fixed };
  }
  const negative = base.startsWith("-");
  const body = negative ? base.slice(1) : base;
  const arbitrary = /^([a-z][a-z0-9-]*)-\[(.+)\]$/.exec(body);
  if (arbitrary !== null) {
    const definition = TAILWIND_FUNCTIONAL_ROOTS[arbitrary[1]];
    return definition === undefined || negative
      ? undefined
      : { [definition.property]: decodeArbitraryValue(arbitrary[2]) };
  }
  for (let index = body.length - 1; index > 0; index -= 1) {
    if (body[index] !== "-") {
      continue;
    }
    const definition = TAILWIND_FUNCTIONAL_ROOTS[body.slice(0, index)];
    const suffix = body.slice(index + 1);
    if (definition === undefined) {
      continue;
    }
    if (!negative && definition.values?.[suffix] !== undefined) {
      return { [definition.property]: definition.values[suffix] };
    }
    if (
      definition.spacing !== undefined &&
      /^\d+(\.\d+)?$/.test(suffix) &&
      Number.isInteger(Number(suffix) * 4) &&
      (!negative || definition.spacing === "signed")
    ) {
      const amount = Number(suffix) * SPACING_UNIT_REM * (negative ? -1 : 1);
      return { [definition.property]: `${parseFloat(amount.toFixed(4))}rem` };
    }
  }
  return undefined;
}
