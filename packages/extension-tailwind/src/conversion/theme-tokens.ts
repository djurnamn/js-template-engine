/**
 * The named utilities of theme variables: a declaration whose value is a
 * theme variable, `background-color: var(--color-zinc-900)`, is the
 * variable's utility, `bg-zinc-900`, where the utility Tailwind generates
 * declares exactly that declaration. The variables of Tailwind's default
 * theme resolve through the generated tables; a kit's theme resolves through
 * a loaded compiler, which tells what its utilities declare.
 */

import { sameDeclarationValue } from "./named-utilities";
import {
  TAILWIND_FUNCTIONAL_ROOTS,
  TAILWIND_THEME_NAMESPACES,
} from "./tailwind-utilities";

/**
 * Resolves declarations to the named utilities of a theme's variables, and
 * reads such a utility back, for style conversion. The conversion falls
 * back to the default theme's variables when it is given none.
 */
export interface ThemeUtilities {
  /**
   * The named utility of a theme variable that declares exactly the
   * declaration, without variants.
   *
   * @param property - The property, kebab-case.
   * @param value - The value, without `!important`.
   * @returns The utility, or `undefined` for none.
   */
  utilityFor(property: string, value: string): string | undefined;
  /**
   * The declarations a utility {@link utilityFor} returned declares.
   *
   * @param utility - The utility, without variants and without `!`.
   * @returns The declarations by kebab-case property, or `undefined` for a
   *   utility it did not return.
   */
  declarationsOf(utility: string): Record<string, string> | undefined;
}

/** A value that is a reference to one custom property, without fallback. */
const VARIABLE_REFERENCE = /^var\(\s*(--[\w-]+)\s*\)$/;

/** A multiple of the spacing unit as Tailwind writes it. */
const SPACING_MULTIPLE =
  /^calc\(\s*var\(--spacing\)\s*\*\s*(-?\d*\.?\d+)\s*\)$/;

/**
 * A value with the whitespace inside each `var()` of a variable left out:
 * `var( --color-primary )` is `var(--color-primary)`, as Tailwind writes it.
 *
 * @param value - The value.
 * @returns The value, each such reference written without whitespace.
 */
export function normalizeVariableReferences(value: string): string {
  return value.trim().replace(/var\(\s*(--[\w-]+)\s*\)/g, "var($1)");
}

/** The variable a value refers to, when the value is one `var()`. */
function referencedVariable(value: string): string | undefined {
  return VARIABLE_REFERENCE.exec(value.trim())?.[1];
}

/** A variable read as each of its namespaces, the shortest first, with the suffix. */
function namespaceSplits(
  variable: string,
): Array<[namespace: string, suffix: string]> {
  const words = variable.slice(2).split("-");
  const splits: Array<[string, string]> = [];
  for (let index = 1; index < words.length; index += 1) {
    const suffix = words.slice(index).join("-");
    if (suffix !== "" && !suffix.includes("--")) {
      splits.push([`--${words.slice(0, index).join("-")}`, suffix]);
    }
  }
  return splits;
}

/**
 * Whether a variable is one of Tailwind's default theme that the generated
 * tables resolve: a value of a namespace with roots, or `--spacing`.
 *
 * @param variable - The variable, `--color-zinc-900`.
 * @returns Whether the tables resolve it.
 */
export function isDefaultThemeVariable(variable: string): boolean {
  return (
    variable === "--spacing" ||
    namespaceSplits(variable).some(([namespace, suffix]) =>
      TAILWIND_THEME_NAMESPACES[namespace]?.values.includes(suffix),
    )
  );
}

/**
 * The named utility of a variable of Tailwind's default theme for a
 * declaration, as a build that loads the default theme generates it: a
 * value that refers to the variable (`var(--color-zinc-900)` as
 * `bg-zinc-900`), or a multiple of the spacing unit
 * (`calc(var(--spacing) * 4)` as `p-4`, `var(--spacing)` as `p-1`).
 *
 * @param property - The property, kebab-case.
 * @param value - The value, without `!important`.
 * @returns The utility, the variable it refers to and the value it
 *   declares, or `undefined`.
 * @example
 * defaultThemeUtility('border-radius', 'var(--radius-md)');
 * // { utility: 'rounded-md', variable: '--radius-md', declares: 'var(--radius-md)' }
 */
export function defaultThemeUtility(
  property: string,
  value: string,
): { utility: string; variable: string; declares: string } | undefined {
  const variable = referencedVariable(value);
  if (variable !== undefined) {
    for (const [namespace, suffix] of namespaceSplits(variable)) {
      const definition = TAILWIND_THEME_NAMESPACES[namespace];
      if (definition === undefined || !definition.values.includes(suffix)) {
        continue;
      }
      for (const [root, written] of Object.entries(definition.roots)) {
        if (written === property) {
          return {
            utility: `${root}-${suffix}`,
            variable,
            declares: `var(${variable})`,
          };
        }
      }
    }
  }
  const multiple =
    variable === "--spacing" ? "1" : SPACING_MULTIPLE.exec(value.trim())?.[1];
  if (multiple === undefined) {
    return undefined;
  }
  const amount = Number(multiple);
  // Tailwind takes a multiple in quarter steps and writes one of 1 as
  // `var(--spacing)`, so `calc(var(--spacing) * 1)` is no utility's.
  if (
    String(amount) !== multiple.replace(/^(-?)\./, "$10.") ||
    amount === 0 ||
    !Number.isInteger(amount * 4) ||
    (variable === undefined && amount === 1)
  ) {
    return undefined;
  }
  for (const [root, definition] of Object.entries(TAILWIND_FUNCTIONAL_ROOTS)) {
    if (definition.property !== property || definition.spacing === undefined) {
      continue;
    }
    const declares =
      amount === 1 ? "var(--spacing)" : `calc(var(--spacing) * ${amount})`;
    if (amount > 0) {
      return { utility: `${root}-${amount}`, variable: "--spacing", declares };
    }
    if (definition.spacing === "signed") {
      return {
        utility: `-${root}-${-amount}`,
        variable: "--spacing",
        declares,
      };
    }
  }
  return undefined;
}

/**
 * The declaration a utility of a default theme variable declares, as a
 * build that loads the default theme generates it.
 *
 * @param base - The utility, without variants and without `!`.
 * @returns The declaration by kebab-case property, or `undefined`.
 * @example
 * defaultThemeDeclarations('bg-zinc-900'); // { 'background-color': 'var(--color-zinc-900)' }
 */
export function defaultThemeDeclarations(
  base: string,
): Record<string, string> | undefined {
  for (const [namespace, definition] of Object.entries(
    TAILWIND_THEME_NAMESPACES,
  )) {
    for (const [root, property] of Object.entries(definition.roots)) {
      const suffix = base.startsWith(`${root}-`)
        ? base.slice(root.length + 1)
        : undefined;
      if (suffix !== undefined && definition.values.includes(suffix)) {
        return { [property]: `var(${namespace}-${suffix})` };
      }
    }
  }
  return undefined;
}

/** A variable of a loaded theme. */
export interface ThemeVariable {
  /** The value the theme declares. */
  value: string;
  /** Whether a utility writes the value in place of a reference (`@theme inline`). */
  inline: boolean;
  /** Whether the variable is the default theme's, as Tailwind brings it. */
  fromDefaultTheme: boolean;
}

/** What {@link compiledThemeUtility} reads from a loaded compiler. */
export interface CompiledTheme {
  /** A variable of the theme, `undefined` for one it does not declare. */
  variable(name: string): ThemeVariable | undefined;
  /** The variables of the kit's theme declared inline with this value. */
  inlineVariables(value: string): readonly string[];
  /**
   * What a utility compiles to when it is one rule of plain declarations on
   * its own class, a `--tw-*` property repeating the value beside it left
   * out; `undefined` otherwise.
   */
  declarations(candidate: string): ReadonlyArray<[string, string]> | undefined;
}

/** The roots that write a property from a theme variable. */
function themeRootsFor(property: string): string[] {
  const roots = new Set<string>();
  for (const definition of Object.values(TAILWIND_THEME_NAMESPACES)) {
    for (const [root, written] of Object.entries(definition.roots)) {
      if (written === property) {
        roots.add(root);
      }
    }
  }
  for (const [root, definition] of Object.entries(TAILWIND_FUNCTIONAL_ROOTS)) {
    if (definition.property === property) {
      roots.add(root);
    }
  }
  return [...roots];
}

/**
 * The named utility of a theme variable for a declaration, read from a
 * loaded compiler: a variable of the default theme that the kit's theme
 * leaves as it is resolves through the generated tables, and one the kit's
 * theme declares through what the compiler generates for its utility, which
 * must declare exactly the declaration. A variable declared with
 * `@theme inline` is written by its utility as its value, so its utility is
 * the one of a declaration with that value (`var(--primary)` for
 * `--color-primary: var(--primary)`).
 *
 * @param property - The property, kebab-case.
 * @param value - The value, without `!important`.
 * @param theme - The loaded theme.
 * @param kitTheme - Whether a variable the kit's theme declares resolves;
 *   `false`, the default, resolves the default theme's alone, still checked
 *   against the kit's theme.
 * @returns The utility, or `undefined`.
 */
export function compiledThemeUtility(
  property: string,
  value: string,
  theme: CompiledTheme,
  kitTheme = false,
): string | undefined {
  const declares = (candidate: string, expected: string): boolean => {
    const declarations = theme.declarations(candidate);
    return (
      declarations?.length === 1 &&
      declarations[0][0] === property &&
      sameDeclarationValue(property, expected, declarations[0][1])
    );
  };
  const exact = (candidate: string): boolean => declares(candidate, value);
  const kitDeclares = (name: string): boolean => {
    const variable = theme.variable(name);
    return (
      variable !== undefined &&
      !(variable.fromDefaultTheme && isDefaultThemeVariable(name))
    );
  };

  // A utility of the default theme is checked against the compiler too:
  // the kit's theme can remove its variable, declare it again, or give the
  // utility another variable to read (`--spacing-md` makes `max-w-md`
  // declare `var(--spacing-md)`). The compiler writes the default theme's
  // variables inline, so the value the utility declares in a Tailwind build
  // is compared with each such variable written as its value.
  const fromDefault = defaultThemeUtility(property, value);
  if (
    fromDefault !== undefined &&
    theme.variable(fromDefault.variable) !== undefined &&
    declares(
      fromDefault.utility,
      fromDefault.declares.replace(
        /var\((--[\w-]+)\)/g,
        (reference, name: string) => {
          const variable = theme.variable(name);
          return variable !== undefined && !kitDeclares(name)
            ? variable.value
            : reference;
        },
      ),
    )
  ) {
    return fromDefault.utility;
  }

  if (!kitTheme) {
    return undefined;
  }
  const referenced = referencedVariable(value);
  const variables = [
    ...(referenced !== undefined &&
    kitDeclares(referenced) &&
    theme.variable(referenced)?.inline === false
      ? [referenced]
      : []),
    ...theme.inlineVariables(value).filter(kitDeclares),
  ];
  const roots = themeRootsFor(property);
  for (const variable of variables) {
    for (const [, suffix] of namespaceSplits(variable)) {
      for (const root of roots) {
        const candidate = `${root}-${suffix}`;
        if (exact(candidate)) {
          return candidate;
        }
      }
    }
  }
  return undefined;
}

/**
 * The theme a loaded compiler converts a style's variables with, keeping
 * what each utility it named declares, so a converted style reads back.
 *
 * @param themeUtility - The compiler's `themeUtility`.
 * @returns The theme utilities.
 */
export function themeUtilitiesOf(
  themeUtility: (property: string, value: string) => string | undefined,
): ThemeUtilities {
  const written = new Map<string, Record<string, string>>();
  return {
    utilityFor(property, value) {
      const utility = themeUtility(property, value);
      if (utility !== undefined) {
        written.set(utility, { [property]: value });
      }
      return utility;
    },
    declarationsOf: (utility) => written.get(utility),
  };
}
