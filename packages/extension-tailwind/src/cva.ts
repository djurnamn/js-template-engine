/**
 * A cva configuration as template data: `fromCva` takes the arguments of
 * `cva(base, { variants, defaultVariants, compoundVariants })` and returns
 * the node fields and the prop declarations a template writes by hand for
 * the same component, so a component written with cva keeps its
 * configuration as written.
 */
import {
  applyCasing,
  RESERVED_PASSTHROUGH_PROPS,
  resolveCasing,
  splitWords,
  type NameCasing,
} from "@js-template-engine/core";
import {
  isBindableName,
  isEngineReservedName,
} from "@js-template-engine/core/emitter";
import type { Variant, VariantStyling } from "@js-template-engine/types";

import type { TailwindNodeOverrides } from "./overrides";

/** A class value of a cva configuration: a string, a list of strings, or nothing. */
export type CvaClassValue = string | readonly string[] | null | undefined;

/** The `variants` of a cva configuration: per variant, the classes of each value. */
export type CvaVariantShape = Record<string, Record<string, CvaClassValue>>;

/**
 * The value a variant takes, from one of its value keys: `true` and
 * `false` keys are booleans, a numeric key is its number, and any other
 * key is its string.
 */
export type CvaValue<Key> = Key extends "true" | "false"
  ? boolean
  : Key extends number
    ? Key
    : Key extends `${infer Value extends number}`
      ? Value
      : Key;

/** The values a variant takes, from its value keys. */
export type CvaVariantValue<Values> = CvaValue<keyof Values>;

/**
 * One entry of `compoundVariants`: the value, or a list of values any of
 * which matches, of each variant it names, and the classes that apply
 * while every named variant matches, under `class`, `className` or both.
 */
export type CvaCompoundVariant<Variants extends CvaVariantShape> = {
  [Name in keyof Variants]?:
    | CvaVariantValue<Variants[Name]>
    | readonly CvaVariantValue<Variants[Name]>[];
} & {
  class?: CvaClassValue;
  className?: CvaClassValue;
};

/** The second argument of `cva()`. */
export interface CvaConfiguration<Variants extends CvaVariantShape> {
  /** Per variant, the classes of each of its values. */
  variants?: Variants;
  /** The value each variant takes when its prop is not given. */
  defaultVariants?: {
    [Name in keyof Variants]?: CvaVariantValue<Variants[Name]> | null;
  };
  /** Classes that apply while several variants hold given values together. */
  compoundVariants?: readonly CvaCompoundVariant<Variants>[];
}

/** The declaration of one variant's prop: its values as a type, and its default. */
export interface CvaPropDefinition {
  /**
   * A union of the variant's values, `"'default' | 'outline'"` or
   * `'1 | 2'`, or `'boolean'`.
   */
  type: string;
  /** The value from `defaultVariants`, when it names one. */
  default?: string | number | boolean;
}

/** The node fields of a cva configuration, to spread onto an element node. */
export interface CvaNodeFields {
  /** The base classes, as the node's Tailwind utilities. */
  extensions?: { tailwind: TailwindNodeOverrides };
  /** One variant per cva variant, then one per compound entry. */
  variants?: Variant[];
}

/** What `fromCva` returns: the element's fields and the component's props. */
export interface CvaTemplate<Variants extends CvaVariantShape> {
  /** The fields to spread onto the element node: `...button.node`. */
  node: CvaNodeFields;
  /** One prop declaration per variant, to spread into the component's `props`. */
  props: { [Name in keyof Variants & string]: CvaPropDefinition };
}

/** What a variant's value keys are, which decides its prop's type. */
type VariantKind = "string" | "number" | "boolean";

/**
 * The casings a naming convention can write a modifier in: two modifiers
 * written alike under any of them would share one class.
 */
const MODIFIER_CASINGS: Array<[string, ReturnType<typeof resolveCasing>]> = (
  [
    ["kebab casing", "kebab"],
    ["snake casing", "snake"],
    ["camel casing", "camel"],
    ["pascal casing", "pascal"],
    ["camel casing with acronyms", { case: "camel", acronyms: "upper" }],
    ["pascal casing with acronyms", { case: "pascal", acronyms: "upper" }],
  ] as Array<[string, NameCasing]>
).map(([label, casing]) => [label, resolveCasing(casing, "casing")]);

/**
 * Converts a cva configuration into template data: the element's base
 * utilities and `variants`, and a prop declaration per variant.
 *
 * - Each variant becomes a prop variant whose arms carry their classes
 *   under `extensions.tailwind.classes`; a value whose classes are empty
 *   gets an arm all the same. A variant whose value keys are `true`,
 *   `false` or both is a boolean prop instead, and becomes condition variants:
 *   `<name>` with the modifier `<name>`, and `<name> === false` with the
 *   modifier `not-<name>`.
 * - A variant whose value keys are all numbers (`1`, `2`) is a prop typed
 *   as those numbers, compared as numbers, as cva compares them.
 * - An arm's modifier is its value key. When a value key of a variant is
 *   already the modifier of an earlier variant (`size.default` after
 *   `variant.default`), or one some casing writes alike, every arm of the
 *   later variant is named `<variant>-<value>` instead (`size-default`,
 *   `size-sm`), so each arm has a class of its own when a naming convention
 *   writes modifiers. Two modifiers are the same when a casing of any
 *   naming convention writes them alike (`iconSm` and `icon-sm`).
 * - A default or a compound value is the variant's value as cva compares
 *   it: a string for a variant of strings, a number for one of numbers,
 *   `true` or `false` for a boolean variant.
 * - Each compound entry becomes a condition variant holding while every
 *   variant it names has the value it gives (`variant === 'outline' &&
 *   size === 'sm'`, a list of values as alternatives), with its `class`
 *   then `className` as utilities and the modifier `<variant>-<value>`
 *   joined for each variant it names (`variant-outline-size-sm`), followed
 *   by `-compound` where an arm already has that name. Compound
 *   arms come after every variant's, as cva's classes do.
 * - The props are typed as the union of each variant's value keys, with
 *   the default `defaultVariants` gives.
 *
 * @param base - The classes every instance has, cva's first argument.
 * @param configuration - cva's second argument: `variants`,
 * `defaultVariants` and `compoundVariants`.
 * @returns `node`, the fields to spread onto the element, and `props`, the
 * declarations to spread into the component's `props`.
 * @throws When a variant name is not an identifier or is a name the
 * generated components reserve (a JavaScript reserved word, `class`,
 * `className`, `style`, `ref`, `element`, or a name the engine declares), a
 * value key has no letter or digit, a variant mixes kinds of value keys, a
 * class value is not a string or a list of strings, a default or a compound
 * entry names a variant or a value the configuration does not have, or a
 * value of another kind than the variant's, a compound entry names no
 * variant, or two arms would get the same modifier under some casing.
 *
 * @example
 * const buttonVariants = fromCva('inline-flex rounded-md', {
 *   variants: { size: { default: 'h-9 px-4', sm: 'h-8 px-3' } },
 *   defaultVariants: { size: 'default' },
 * });
 * defineTemplate({
 *   type: 'component',
 *   name: 'Button',
 *   props: { ...buttonVariants.props },
 *   children: [{ type: 'element', tag: 'button', naming: {}, ...buttonVariants.node }],
 * });
 */
export function fromCva<
  const Variants extends CvaVariantShape = Record<never, never>,
>(
  base: CvaClassValue,
  configuration: CvaConfiguration<Variants> = {},
): CvaTemplate<Variants> {
  const variants: CvaVariantShape = configuration.variants ?? {};
  const defaults = (configuration.defaultVariants ?? {}) as Record<
    string,
    unknown
  >;
  const compounds = (configuration.compoundVariants ?? []) as readonly Record<
    string,
    unknown
  >[];

  for (const name of Object.keys(defaults)) {
    if (!(name in variants)) {
      throw new Error(
        `fromCva: defaultVariants names the variant '${name}', which the configuration does not declare.`,
      );
    }
  }

  const node: CvaNodeFields = {};
  const baseClasses = classesOf(base, "the base classes");
  if (baseClasses !== undefined) {
    node.extensions = { tailwind: { classes: baseClasses } };
  }

  const props: Record<string, CvaPropDefinition> = {};
  const lowered: Variant[] = [];
  /** Each modifier as each casing writes it, with the arm and its modifier. */
  const written = new Map<string, { arm: string; modifier: string }>();
  const writings = (modifier: string) =>
    MODIFIER_CASINGS.map(([label, casing]) => {
      const text = applyCasing(modifier, casing);
      return { label, text, key: `${label}\u0000${text}` };
    });
  /** Whether a modifier given so far is written as this one under some casing. */
  const taken = (modifier: string): boolean =>
    writings(modifier).some(({ key }) => written.has(key));
  const claim = (modifier: string, arm: string): void => {
    for (const { label, text, key } of writings(modifier)) {
      const holder = written.get(key);
      if (holder !== undefined) {
        throw new Error(
          holder.modifier === modifier
            ? `fromCva: ${arm} and ${holder.arm} would both have the modifier '${modifier}', so a naming convention would write one class for both. Rename a variant or a value.`
            : `fromCva: ${arm} has the modifier '${modifier}' and ${holder.arm} the modifier '${holder.modifier}', which ${label} writes alike ('${text}'), so a naming convention would write one class for both. Rename a variant or a value.`,
        );
      }
    }
    for (const { key } of writings(modifier)) {
      written.set(key, { arm, modifier });
    }
  };

  for (const [name, values] of Object.entries(variants)) {
    checkVariantName(name);
    if (
      values === null ||
      typeof values !== "object" ||
      Array.isArray(values)
    ) {
      throw new Error(
        `fromCva: the variant '${name}' is not an object of values and their classes.`,
      );
    }
    const keys = Object.keys(values);
    if (keys.length === 0) {
      throw new Error(`fromCva: the variant '${name}' has no values.`);
    }
    for (const key of keys) {
      if (splitWords(key).length === 0) {
        throw new Error(
          `fromCva: the variant '${name}' has the value ${stringLiteral(key)}, which has no letter or digit to name its modifier. Give the value a name.`,
        );
      }
    }
    const kind = kindOf(name, keys);
    const defaultValue = defaultOf(name, keys, kind, defaults[name]);

    if (kind === "boolean") {
      props[name] =
        defaultValue === undefined
          ? { type: "boolean" }
          : { type: "boolean", default: defaultValue === "true" };
      if ("true" in values) {
        claim(name, `the variant '${name}' value 'true'`);
        lowered.push({
          condition: name,
          ...armOf(values.true, name, "true", name),
        });
      }
      if ("false" in values) {
        claim(`not-${name}`, `the variant '${name}' value 'false'`);
        lowered.push({
          condition: `${name} === false`,
          ...armOf(values.false, name, "false", `not-${name}`),
        });
      }
      continue;
    }
    props[name] = {
      type: keys
        .map((key) => (kind === "number" ? key : stringLiteral(key)))
        .join(" | "),
      ...(defaultValue === undefined
        ? {}
        : { default: kind === "number" ? Number(defaultValue) : defaultValue }),
    };
    const prefixed = keys.some(taken);
    const arms: Record<string, VariantStyling> = {};
    for (const key of keys) {
      const modifier = prefixed ? `${name}-${key}` : key;
      claim(modifier, `the variant '${name}' value '${key}'`);
      arms[key] = armOf(
        values[key],
        name,
        key,
        prefixed ? modifier : undefined,
      );
    }
    lowered.push({ prop: name, values: arms });
  }

  compounds.forEach((entry, index) => {
    const label = `compoundVariants[${index}]`;
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`fromCva: ${label} is not an object.`);
    }
    const conditions: string[] = [];
    const modifierParts: string[] = [];
    for (const [name, given] of Object.entries(entry)) {
      if (name === "class" || name === "className") continue;
      const values = variants[name];
      if (values === undefined) {
        throw new Error(
          `fromCva: ${label} names the variant '${name}', which the configuration does not declare.`,
        );
      }
      const keys = Object.keys(values);
      const kind = kindOf(name, keys);
      const list = Array.isArray(given) ? given : [given];
      if (list.length === 0) {
        throw new Error(
          `fromCva: ${label} gives the variant '${name}' an empty list of values, which no instance matches.`,
        );
      }
      const matches = list.map((value: unknown) =>
        valueKeyOf(`${label} gives`, name, keys, kind, value),
      );
      const alternatives = matches.map((key) =>
        kind === "boolean"
          ? key === "true"
            ? name
            : `${name} === false`
          : `${name} === ${kind === "number" ? key : stringLiteral(key)}`,
      );
      conditions.push(
        alternatives.length === 1
          ? alternatives[0]
          : `(${alternatives.join(" || ")})`,
      );
      modifierParts.push(`${name}-${matches.join("-or-")}`);
    }
    if (conditions.length === 0) {
      throw new Error(
        `fromCva: ${label} names no variant, so its classes would apply to every instance. Move them into the base classes.`,
      );
    }
    const classes = joinClasses(
      classesOf(entry.class as CvaClassValue, `${label}.class`),
      classesOf(entry.className as CvaClassValue, `${label}.className`),
    );
    // An entry naming one value of one variant would have the name of that
    // value's arm when the variant's arms are named <variant>-<value>.
    const joined = modifierParts.join("-");
    const modifier = taken(joined) ? `${joined}-compound` : joined;
    claim(modifier, label);
    lowered.push({
      condition: conditions.join(" && "),
      modifier,
      ...(classes === undefined
        ? {}
        : { extensions: { tailwind: { classes } } }),
    });
  });

  if (lowered.length > 0) node.variants = lowered;
  return { node, props: props as CvaTemplate<Variants>["props"] };
}

/**
 * Refuses a variant name that cannot name a prop the generated components
 * read under that name: one that is no identifier, a JavaScript reserved
 * word, a name the surface of every target takes (`class`, `style`, ...),
 * or a name the engine's generated code declares.
 */
function checkVariantName(name: string): void {
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) {
    throw new Error(
      `fromCva: the variant '${name}' is not an identifier, so it cannot name a prop. Rename it, as in '${camelCase(name)}'.`,
    );
  }
  if (!isBindableName(name)) {
    throw new Error(
      `fromCva: the variant '${name}' is a JavaScript reserved word, so a condition cannot read it as a prop. Rename it.`,
    );
  }
  if (RESERVED_PASSTHROUGH_PROPS.includes(name)) {
    throw new Error(
      `fromCva: the variant '${name}' is a name every target takes for the element's own attributes, so it cannot name a prop. Rename it.`,
    );
  }
  if (isEngineReservedName(name)) {
    throw new Error(
      `fromCva: the variant '${name}' is a name the generated components declare, so it cannot name a prop. Rename it.`,
    );
  }
}

/**
 * The kind of a variant's value keys: `true` and `false` alone are
 * boolean, decimal numbers alone are numbers, and anything else strings.
 */
function kindOf(name: string, keys: readonly string[]): VariantKind {
  const booleans = keys.filter((key) => key === "true" || key === "false");
  const numbers = keys.filter(isNumberKey);
  if (booleans.length === keys.length) return "boolean";
  if (numbers.length === keys.length) return "number";
  if (booleans.length > 0) {
    throw new Error(
      `fromCva: the variant '${name}' mixes the values 'true' or 'false' with others. A variant's values are all strings, all numbers, or 'true' and 'false'.`,
    );
  }
  if (numbers.length > 0) {
    throw new Error(
      `fromCva: the variant '${name}' mixes number values (${numbers.join(", ")}) with others, so its prop has no one type to compare them as. A variant's values are all strings, all numbers, or 'true' and 'false'.`,
    );
  }
  return "string";
}

/** Whether a value key is a decimal number as JavaScript writes it. */
function isNumberKey(key: string): boolean {
  return /^-?\d/.test(key) && String(Number(key)) === key;
}

/** One arm: its modifier when it is not the value key, and its utilities. */
function armOf(
  value: CvaClassValue,
  variant: string,
  key: string,
  modifier: string | undefined,
): VariantStyling {
  const classes = classesOf(value, `the variant '${variant}' value '${key}'`);
  return {
    ...(modifier === undefined ? {} : { modifier }),
    ...(classes === undefined ? {} : { extensions: { tailwind: { classes } } }),
  };
}

/**
 * A class value as written - a string kept verbatim, a list without its
 * empty strings - or `undefined` when it holds no class.
 */
function classesOf(
  value: CvaClassValue,
  where: string,
): string | string[] | undefined {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string") {
    return value.trim() === "" ? undefined : value;
  }
  if (
    Array.isArray(value) &&
    value.every((entry: unknown) => typeof entry === "string")
  ) {
    const classes = value.filter((entry: string) => entry.trim() !== "");
    return classes.length === 0 ? undefined : classes;
  }
  throw new Error(
    `fromCva: ${where} is ${describe(value)}; classes are a string or a list of strings.`,
  );
}

/** Two class values as one, the first's classes first. */
function joinClasses(
  first: string | string[] | undefined,
  second: string | string[] | undefined,
): string | string[] | undefined {
  if (first === undefined) return second;
  if (second === undefined) return first;
  if (typeof first === "string" && typeof second === "string") {
    return `${first} ${second}`;
  }
  return [first, second].flat();
}

/** The JavaScript type of a variant's values, as the messages name it. */
const KIND_TYPES: Record<VariantKind, string> = {
  string: "string",
  number: "number",
  boolean: "boolean",
};

/**
 * The value key a default or a compound value names. cva compares these
 * values strictly with the prop's, so the value is of the variant's kind:
 * the string `'true'` matches no boolean prop and `'1'` no number.
 */
function valueKeyOf(
  where: string,
  name: string,
  keys: readonly string[],
  kind: VariantKind,
  value: unknown,
): string {
  const key =
    typeof value === "string" ||
    typeof value === "boolean" ||
    typeof value === "number"
      ? String(value)
      : undefined;
  // A boolean variant takes both values, whichever of them has classes.
  const values = kind === "boolean" ? ["true", "false"] : keys;
  if (key === undefined || !values.includes(key)) {
    throw new Error(
      `fromCva: ${where} the variant '${name}' the value ${describe(value)}, which is not one of its values (${values.map((entry) => (kind === "string" ? stringLiteral(entry) : entry)).join(", ")}).`,
    );
  }
  if (typeof value !== KIND_TYPES[kind]) {
    throw new Error(
      `fromCva: ${where} the variant '${name}' the ${typeof value} ${describe(value)}, and its prop is a ${KIND_TYPES[kind]}: cva compares the two strictly, so it never matches. Write ${kind === "string" ? stringLiteral(key) : key}.`,
    );
  }
  return key;
}

/** A variant's default: one of its value keys, or `undefined` for none. */
function defaultOf(
  name: string,
  keys: readonly string[],
  kind: VariantKind,
  value: unknown,
): string | undefined {
  if (value === undefined || value === null) return undefined;
  return valueKeyOf("defaultVariants gives", name, keys, kind, value);
}

/** A single-quoted string literal. */
function stringLiteral(value: string): string {
  return `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
}

/** A value as the messages name it. */
function describe(value: unknown): string {
  if (typeof value === "string") return stringLiteral(value);
  if (Array.isArray(value))
    return "a list holding something other than strings";
  if (value === null) return "null";
  return typeof value === "object" ? "an object" : String(value);
}

/** A kebab- or snake-case name in camel case, for the identifier message. */
function camelCase(name: string): string {
  return name.replace(/[^A-Za-z0-9_$]+(.)?/g, (_, letter?: string) =>
    letter === undefined ? "" : letter.toUpperCase(),
  );
}
