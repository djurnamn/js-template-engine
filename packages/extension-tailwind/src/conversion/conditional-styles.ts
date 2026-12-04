/**
 * Converts an element's authored style together with the styles its classes
 * carry under a condition - the styles of its variant arms, and the
 * self-compound keys of its own style that name a class it carries
 * conditionally (`&.button--large`) - into Tailwind utility classes, each
 * carried under the condition its style applies under.
 *
 * A stylesheet settles two rules that set one property by specificity and
 * order. A class list has no such cascade: two utilities are both on the
 * element, and Tailwind's own stylesheet orders them, by their variants and
 * then by their properties. Where that order is not the authored one, the
 * overridden declaration is **gated**: its utility is carried only while
 * the overriding declaration's condition does not hold - under the values
 * of a prop that remain, where the prop's type lists them all and that is
 * the shorter condition, and else under the negation. Where gating cannot
 * give the authored result, the conversion reports an error naming both
 * declarations.
 *
 * The result is checked against the authored styles for every combination
 * of the conditions, up to 4096 of them, and above that for every
 * combination in which at most three conditions hold: the utilities on the
 * element must be the authored declarations that apply, less the overridden
 * ones, and every two that can set the same value must apply in the
 * authored order in Tailwind's stylesheet.
 */

import {
  isExpressionBinding,
  toKebabCaseProperty,
  type VariantArm,
} from "@js-template-engine/core";
import type { NestedStyleObject } from "@js-template-engine/types";

import {
  comparedName,
  comparedString,
  comparisonLiteral,
  guardsExclusive,
  literalOf,
  negationOf,
  renderCondition,
  simplify,
  type Guard,
  type Literal,
} from "./conditions";
import { compareVariantSets, convertUtilityClasses } from "./convert";
import {
  convertStyleDeclarations,
  isSelectorBlock,
  throwingFail,
  walkBlock,
  type WalkContext,
} from "./from-styles";
import { splitCandidate } from "./parse";
import {
  coversProperty,
  expandShorthand,
  propertiesOverlap,
  tailwindSortIndex,
} from "./property-order";
import {
  darkSelectorKey,
  type ConversionFail,
  type VariantOptions,
} from "./variants";

/** What the conditional conversion reads from an element. */
export interface ConditionalStyleInput {
  /** The element's authored style. */
  style: NestedStyleObject | undefined;
  /** The element's variant arms, in order. */
  arms: readonly VariantArm[];
  /**
   * How the element carries a class: always, under conditions, or not at
   * all.
   */
  classConditions(className: string): "always" | readonly string[] | undefined;
  /**
   * Whether a stylesheet writes the self-compound key of a class as that
   * class alone, without the element's own selector before it.
   */
  writtenAsSingleClass(className: string): boolean;
  /**
   * How the element carries a modifier or a state, by its name: always,
   * under the conditions of the variant arms that turn it on, or not at
   * all. A top-level key naming one through a naming token
   * (`&:--modifier(large)`) converts under those conditions.
   */
  nameConditions?(
    kind: "modifier" | "state",
    name: string,
  ): "always" | readonly string[] | undefined;
  /**
   * The utilities the element and its arms carry as authored, which stay
   * on the element whatever the conversion decides.
   */
  utilities?: {
    node: readonly string[];
    arm(arm: VariantArm): readonly string[];
  };
  /**
   * The styles that stay rules of a conditional class: those of the
   * element's `conditionalAttributes` entries.
   */
  conditionalStyles?: ReadonlyArray<{
    condition: string;
    style: NestedStyleObject;
  }>;
  /**
   * The values a name always holds one of, when it is a prop typed as a
   * union of string literals that is required or has a default. With them
   * a utility carried while the prop is none of some values is carried
   * under the values that remain.
   */
  closedPropValues?(name: string): readonly string[] | undefined;
  /** Stops the conversion with a processing error. */
  fail: ConversionFail;
  /** Records a processing error and lets the conversion carry on. */
  report(message: string): void;
  /** The variant options of the build. */
  options: VariantOptions;
}

/** The utilities an element's styles became, by the condition they hold under. */
export interface ConditionalStyleConversion {
  /** The utilities the element always carries. */
  classes: string[];
  /** The part of the element's style that stays a style. */
  remainingStyle?: NestedStyleObject;
  /** Per arm, the utilities carried under the arm's own condition. */
  variants: Array<{ arm: VariantArm; classes: string[] }>;
  /** The utilities carried under any other condition. */
  conditional: Array<{ condition: string; classes: string[] }>;
}

/** One style, or one list of utilities, with the condition it applies under. */
interface Source {
  /** How a message names the source. */
  label: string;
  guard: Guard;
  /**
   * Whether the source's rule is a compound of the element's selector and
   * a second class, one class more specific than a rule of either alone.
   */
  compound: boolean;
  /** Where the source's rule stands in the stylesheet a CSS build writes. */
  place: readonly [group: number, position: number];
  /** The arm the style is of. */
  arm?: VariantArm;
  /** The style, without the keys that are sources of their own. */
  style: NestedStyleObject;
  /** The utilities the style became, in written order. */
  classes: string[];
}

/** One declaration and its utility. */
interface Declaration {
  source: Source;
  /** Whether its utility is authored, and stays on the element as it is. */
  fixed: boolean;
  /** The authored declaration it comes from, within its source. */
  sourceKey: string;
  variants: readonly string[];
  /** The declaration's distinct variants, in one spelling. */
  variantKey: string;
  keyPath: readonly string[];
  property: string;
  value: string;
  important: boolean;
  token: string;
  /**
   * The custom properties a utility composes this property from, when it
   * does: two that compose it from different ones (a shadow, a ring) do not
   * override each other.
   */
  composes?: readonly string[];
  /** Where Tailwind's stylesheet places its utility among the same variants. */
  sortIndex: number;
  /** Whether utilities with this one's signature are ordered by their names. */
  signature: string;
  /** The specificity its nested keys and its source's compound add. */
  specificity: number;
  /** Its place in the stylesheet a CSS build writes. */
  order: number;
  /** The guards of the declarations it gives way to. */
  gates: Array<readonly Literal[]>;
  /** Whether a declaration that always applies overrides it. */
  dropped: boolean;
}

/** A top-level style key naming one class of the element itself. */
const SELF_COMPOUND = /^&\.(-?[_a-zA-Z][\w-]*)$/;

/**
 * A top-level style key naming one modifier or state of the element itself
 * through a naming token.
 */
const SELF_NAMING_TOKEN = /^&:--(modifier|state)\(\s*([^()\s]+)\s*\)$/;

/** The combinations checked in full; above it, those of up to three conditions. */
const MAXIMUM_COMBINATIONS = 4096;

/**
 * Converts an element's style and the styles of its conditional classes.
 *
 * @param input - The element's style, its arms and how it carries a class.
 * @returns The utilities by the condition they are carried under. After a
 *   reported error it holds none.
 *
 * @example
 * convertConditionalStyles({
 *   style: { height: '2.25rem' },
 *   arms: [{ condition: "size === 'md'", classes: [], style: { height: '2.5rem' } }],
 *   ...
 * });
 * // { classes: [],
 * //   conditional: [{ condition: "size !== 'md'", classes: ['h-9'] }],
 * //   variants: [{ arm, classes: ['h-10'] }] }
 */
export function convertConditionalStyles(
  input: ConditionalStyleInput,
): ConditionalStyleConversion {
  // Several declarations of one block may become one static utility of
  // Tailwind's. Where that cannot give the authored result, the conversion
  // is made again without it; any other error is the conversion's own.
  const reports: string[] = [];
  const state = { combined: false };
  let failure: string | undefined;
  let attempt: ConditionalStyleConversion | undefined;
  try {
    attempt = convertSources(
      {
        ...input,
        fail: (message) => {
          throw new AttemptFailure(message);
        },
        report: (message) => reports.push(message),
      },
      true,
      state,
    );
  } catch (error) {
    if (!(error instanceof AttemptFailure)) {
      throw error;
    }
    failure = error.message;
  }
  if (attempt !== undefined && reports.length === 0) {
    return attempt;
  }
  if (state.combined) {
    return convertSources(input, false, state);
  }
  reports.forEach((message) => input.report(message));
  if (failure !== undefined || attempt === undefined) {
    input.fail(failure ?? reports[0]);
  }
  return attempt;
}

/** Thrown by a conversion that is tried before its errors are reported. */
class AttemptFailure extends Error {}

/**
 * Converts the sources of an element once.
 *
 * @param input - The element's style, its arms and how it carries a class.
 * @param combine - Whether declarations may become a static utility of
 *   several declarations.
 * @param state - Set to say whether such a utility was written.
 */
function convertSources(
  input: ConditionalStyleInput,
  combine: boolean,
  state: { combined: boolean },
): ConditionalStyleConversion {
  const { fail, options } = input;
  const convertible: NestedStyleObject = {};
  const remaining: NestedStyleObject = {};
  let hasRemaining = false;
  for (const [key, value] of Object.entries(input.style ?? {})) {
    if (value === undefined) {
      continue;
    }
    if (key === "$expression" || isExpressionBinding(value)) {
      remaining[key] = value;
      hasRemaining = true;
      continue;
    }
    convertible[key] = value;
  }
  const remainingStyle = hasRemaining ? remaining : undefined;

  // The element's own style, with each self-compound key that names a class
  // the element carries taken out as a source of its own, at its place.
  const base: Source = {
    label: "the node's style",
    guard: "always",
    compound: false,
    place: [0, 0],
    style: {},
    classes: [],
  };
  const keys = Object.keys(convertible);
  const compounds: Source[] = [];
  for (const [key, value] of Object.entries(convertible)) {
    const className = SELF_COMPOUND.exec(key)?.[1];
    const carried =
      className === undefined || !isSelectorBlock(value)
        ? undefined
        : input.classConditions(className);
    if (className !== undefined && carried !== undefined) {
      compounds.push({
        label: `the style selector '${key}'`,
        guard: carried === "always" ? "always" : carried.map(literalOf),
        compound: !input.writtenAsSingleClass(className),
        place: [0, 1 + keys.indexOf(key)],
        style: value as NestedStyleObject,
        classes: [],
      });
      continue;
    }
    // A naming token of the element's own modifier or state stands for the
    // class of that name, which weighs one class whatever writes it.
    const token = isSelectorBlock(value) ? SELF_NAMING_TOKEN.exec(key) : null;
    const named =
      token === null
        ? undefined
        : input.nameConditions?.(token[1] as "modifier" | "state", token[2]);
    if (named !== undefined) {
      compounds.push({
        label: `the style selector '${key}'`,
        guard: named === "always" ? "always" : named.map(literalOf),
        compound: false,
        place: [0, 1 + keys.indexOf(key)],
        style: value as NestedStyleObject,
        classes: [],
      });
      continue;
    }
    (base.style as Record<string, unknown>)[key] = value;
  }

  // An `otherwise` rule without a class of its own is written inside the
  // element's rule, ahead of every rule of an arm's class. The rule of an
  // arm's class, a modifier's or a state's, weighs one class and follows in
  // arm order.
  const armSources = input.arms
    .map((arm, index): Source | undefined => {
      if (
        arm.style === undefined &&
        (input.utilities?.arm(arm).length ?? 0) === 0
      ) {
        return undefined;
      }
      const classless =
        arm.complementOf !== undefined &&
        arm.classes.length === 0 &&
        arm.modifier === undefined &&
        arm.state === undefined;
      return {
        label: `the variant arm for '${arm.condition}'`,
        guard: [literalOf(arm.condition)],
        compound: false,
        place: [classless ? 1 : 2, index],
        arm,
        style: (arm.style ?? {}) as NestedStyleObject,
        classes: [],
      };
    })
    .filter((source): source is Source => source !== undefined);
  const styledArms = armSources
    .filter((source) => source.arm?.style !== undefined)
    .map((source) => source.arm as VariantArm);
  const sources: Source[] = [base, ...compounds, ...armSources];

  const walkContext: WalkContext = {
    fail,
    darkKeys:
      options.darkSelector === undefined
        ? undefined
        : new Set([darkSelectorKey(options.darkSelector)]),
    ...(options.themeUtilities === undefined
      ? {}
      : { themeUtilities: options.themeUtilities }),
  };
  const authored = new Map<Source, readonly string[]>([
    [base, input.utilities?.node ?? []],
    ...armSources.map((source): [Source, readonly string[]] => [
      source,
      input.utilities?.arm(source.arm as VariantArm) ?? [],
    ]),
  ]);

  // A shorthand is written as its longhands where only that lets a class
  // list give the authored result, so the sources are read again each time
  // one more declaration has to be.
  const expanded = new Map<Source, Set<string>>();
  let declarations: Declaration[];
  let errors: string[];
  // Every key and declaration of a source that does not convert, once.
  const unconverted = new Set<string>();
  for (;;) {
    declarations = [];
    for (const source of sources) {
      for (const candidate of authored.get(source) ?? []) {
        declarations.push(
          ...utilityDeclarations(candidate, source, walkContext, options),
        );
      }
      // Each source converts on its own first, with the checks a plain
      // style gets.
      const converted = convertStyleDeclarations(
        source.style,
        fail,
        options,
        expanded.get(source),
        {
          combine,
          report: (message) => {
            const key = `${source.label}\u0000${message}`;
            if (!unconverted.has(key)) {
              unconverted.add(key);
              input.report(message);
            }
          },
        },
      );
      state.combined ||= converted.combined;
      source.classes = converted.classes;
      for (const declaration of converted.declarations) {
        const top =
          source === base && declaration.authoredKeyPath.length > 0
            ? 1 + keys.indexOf(declaration.authoredKeyPath[0])
            : source.place[1];
        declarations.push({
          ...declaration,
          source,
          fixed: false,
          ...(declaration.property === "box-shadow"
            ? { composes: ["--tw-shadow"] }
            : {}),
          sortIndex: tailwindSortIndex(
            declaration.utilityProperties ?? [declaration.property],
          ),
          signature: "",
          specificity:
            specificityOf(declaration.keyPath) +
            (source.compound ? CLASS_SPECIFICITY : 0),
          order: orderOf(source.place[0], top, 1, declarations.length),
          gates: [],
          dropped: false,
        });
      }
    }
    declarations.sort((first, second) => first.order - second.order);

    errors = [];
    let grown = false;
    const expand = (declaration: Declaration): boolean => {
      if (
        declaration.fixed ||
        expanded.get(declaration.source)?.has(declaration.sourceKey) ||
        expandShorthand(declaration.property, declaration.value) === undefined
      ) {
        return false;
      }
      expanded.set(
        declaration.source,
        new Set([
          ...(expanded.get(declaration.source) ?? []),
          declaration.sourceKey,
        ]),
      );
      grown = true;
      return true;
    };
    settle: for (const [index, first] of declarations.entries()) {
      for (const second of declarations.slice(index + 1)) {
        const sameSource = first.source === second.source;
        if (
          first.token === second.token ||
          !declarationsOverlap(first, second) ||
          (sameSource
            ? !first.fixed && !second.fixed
            : guardsExclusive(first.source.guard, second.source.guard))
        ) {
          continue;
        }
        const [winner, loser] = authoredWinner(first, second);
        if (tailwindAgrees(winner, loser)) {
          continue;
        }
        const sameVariants = winner.variantKey === loser.variantKey;
        const replaces =
          coversProperty(winner.property, loser.property) &&
          (sameVariants ||
            winner.variants.every((variant) =>
              loser.variants.includes(variant),
            ));
        if (replaces && !loser.fixed) {
          gate(loser, winner);
        } else if (
          expand(loser) ||
          (winner.sortIndex === Infinity && expand(winner))
        ) {
          break settle;
        } else {
          errors.push(
            `Cannot convert the styles to Tailwind utilities: ${describe(winner)} overrides ${describe(loser)} in a stylesheet, and the utilities '${winner.token}' and '${loser.token}' cannot say so: ` +
              (loser.fixed && replaces
                ? `'${loser.token}' is written as a utility and stays on the element while '${winner.token}' does; write both as utilities or both as styles`
                : sameVariants
                  ? `both are on the element while both apply, Tailwind's stylesheet does not place '${loser.token}' before '${winner.token}', and '${winner.property}' does not replace '${loser.property}' whole; write both with the same property`
                  : replaces || loser.fixed
                    ? `Tailwind's stylesheet lets '${loser.token}' win while both apply; give both the same variants`
                    : coversProperty(winner.property, loser.property)
                      ? `Tailwind's stylesheet lets '${loser.token}' win while both apply, and '${loser.token}' cannot be left out under the other condition, since '${winner.token}' applies only under its own variants; give both the same variants`
                      : `Tailwind's stylesheet lets '${loser.token}' win while both apply, and '${winner.property}' does not replace '${loser.property}' whole; write both with the same property`),
          );
        }
      }
    }
    if (!grown) {
      break;
    }
  }

  // A style that stays the rule of a conditional class has no order against
  // a utility that the template controls.
  for (const entry of input.conditionalStyles ?? []) {
    const properties = declaredProperties(entry.style);
    const converted = declarations.find(
      (declaration) =>
        !declaration.fixed &&
        properties.some((property) =>
          propertiesOverlap(property, declaration.property),
        ),
    );
    if (converted !== undefined) {
      const property = properties.find((candidate) =>
        propertiesOverlap(candidate, converted.property),
      );
      errors.push(
        `Cannot convert the styles to Tailwind utilities: the conditionalAttributes entry for '${entry.condition.trim()}' sets '${property}' in its style, which stays a rule of the entry's class, and ${describe(converted)} becomes the utility '${converted.token}'; a rule and a utility have no order between them that the template controls. Move the entry into the node's variants, where its style converts with the others`,
      );
    }
  }
  if (errors.length > 0 || unconverted.size > 0) {
    errors.forEach((message) => input.report(message));
    return emptyConversion(remainingStyle, styledArms);
  }

  // Each utility with the conditions it is carried under.
  const result: ConditionalStyleConversion = {
    classes: [],
    ...(remainingStyle === undefined ? {} : { remainingStyle }),
    variants: [],
    conditional: [],
  };
  const emitted = new Map<string, Literal[][]>();
  const armLiterals = input.arms.map((arm) => literalOf(arm.condition));
  const closed = closedNames(sources, input.closedPropValues);
  const armClasses = new Map<VariantArm, string[]>();
  for (const arm of styledArms) {
    armClasses.set(arm, []);
  }
  const push = (list: string[], token: string): void => {
    if (!list.includes(token)) {
      list.push(token);
    }
  };
  const armOf = (conjunction: readonly Literal[]): VariantArm | undefined =>
    conjunction.length === 1
      ? input.arms[
          armLiterals.findIndex(
            (literal) =>
              literal.key === conjunction[0].key &&
              literal.negated === conjunction[0].negated,
          )
        ]
      : undefined;
  const carry = (
    conjunction: readonly Literal[],
    token: string,
    intoArm: boolean,
  ): void => {
    const arm = intoArm ? armOf(conjunction) : undefined;
    if (arm !== undefined) {
      const classes = armClasses.get(arm) ?? [];
      armClasses.set(arm, classes);
      push(classes, token);
      return;
    }
    const condition = renderCondition(conjunction);
    let entry = result.conditional.find(
      (candidate) => candidate.condition === condition,
    );
    if (entry === undefined) {
      entry = { condition, classes: [] };
      result.conditional.push(entry);
    }
    push(entry.classes, token);
  };
  // A comparison as the arm of its value writes it, where there is one.
  const valueLiteral = (name: string, value: string): Literal => {
    const literal = comparisonLiteral(name, value);
    return (
      armLiterals.find(
        (known) => known.key === literal.key && !known.negated,
      ) ?? literal
    );
  };
  for (const source of sources) {
    const alternativesOf = (
      gates: readonly Literal[],
    ): Array<{ conjunction: Literal[]; shared: boolean }> =>
      (source.guard === "always"
        ? [[]]
        : source.guard.map((literal) => [literal])
      )
        .map((conjunction) =>
          simplify([...conjunction, ...gates.map(negationOf)]),
        )
        .filter(
          (conjunction): conjunction is Literal[] => conjunction !== undefined,
        )
        .flatMap((conjunction) => {
          // A condition is rewritten only where a gate adds to it; a
          // source's own condition stays as authored.
          const alternatives =
            gates.length === 0
              ? [conjunction]
              : withRemainingValues(conjunction, closed, valueLiteral);
          return alternatives.map((alternative) => ({
            conjunction: alternative,
            shared: alternatives.length > 1,
          }));
        });
    for (const candidate of new Set(
      declarations
        .filter(
          (declaration) => declaration.source === source && declaration.fixed,
        )
        .map((declaration) => declaration.token),
    )) {
      emitted.set(candidate, [
        ...(emitted.get(candidate) ?? []),
        ...alternativesOf([]).map(({ conjunction }) => conjunction),
      ]);
    }
    for (const token of new Set(source.classes)) {
      const own = declarations.filter(
        (declaration) =>
          declaration.source === source &&
          !declaration.fixed &&
          declaration.token === token,
      );
      if (own.length > 0 && own.every((declaration) => declaration.dropped)) {
        continue;
      }
      const gates = own.flatMap((declaration) => declaration.gates).flat();
      const alternatives = alternativesOf(gates);
      emitted.set(token, [
        ...(emitted.get(token) ?? []),
        ...alternatives.map(({ conjunction }) => conjunction),
      ]);
      for (const { conjunction, shared } of alternatives) {
        if (conjunction.length === 0) {
          push(result.classes, token);
        } else if (
          gates.length === 0 &&
          source.arm !== undefined &&
          conjunction.length === 1
        ) {
          const classes = armClasses.get(source.arm) ?? [];
          armClasses.set(source.arm, classes);
          push(classes, token);
        } else {
          // A utility carried under several values of one prop stays one
          // condition, ahead of the arms; under one value it joins the
          // utilities of that value's arm.
          carry(conjunction, token, !shared);
        }
      }
    }
  }
  // A utility several arms carry is written once, under those arms'
  // conditions and ahead of the arms, so that each arm's own utilities stay
  // together in one condition.
  const carriers = new Map<string, VariantArm[]>();
  for (const [arm, classes] of armClasses) {
    for (const token of classes) {
      carriers.set(token, [...(carriers.get(token) ?? []), arm]);
    }
  }
  for (const [token, arms] of carriers) {
    if (arms.length < 2) {
      continue;
    }
    for (const arm of arms) {
      const classes = armClasses.get(arm) ?? [];
      classes.splice(classes.indexOf(token), 1);
      carry([literalOf(arm.condition)], token, false);
    }
  }
  for (const [arm, classes] of armClasses) {
    result.variants.push({ arm, classes });
  }
  result.variants.sort(
    (first, second) =>
      input.arms.indexOf(first.arm) - input.arms.indexOf(second.arm),
  );

  const mismatch = verifyConditionalCascade(
    declarations,
    emitted,
    walkContext,
    options,
    closed,
  );
  if (mismatch !== undefined) {
    input.report(mismatch);
    return emptyConversion(remainingStyle, styledArms);
  }
  return result;
}

/** The values each name always holds one of, by the name. */
type ClosedNames = ReadonlyMap<string, readonly string[]>;

/**
 * The names the sources' conditions compare that always hold one of a
 * known list of values: a prop typed as a union of string literals, where
 * every condition on it compares it with one of those values.
 */
function closedNames(
  sources: readonly Source[],
  closedPropValues: ConditionalStyleInput["closedPropValues"],
): ClosedNames {
  const compared = new Map<string, string[]>();
  for (const source of sources) {
    for (const { key } of source.guard === "always" ? [] : source.guard) {
      const name = comparedName(key);
      if (name !== undefined) {
        compared.set(name, [...(compared.get(name) ?? []), key]);
      }
    }
  }
  const closed = new Map<string, readonly string[]>();
  for (const [name, keys] of compared) {
    const values = closedPropValues?.(name);
    if (
      values !== undefined &&
      keys.every((key) => {
        const value = comparedString(key);
        return value !== undefined && values.includes(value);
      })
    ) {
      closed.set(name, values);
    }
  }
  return closed;
}

/** The most conditions one "none of these values" is written out as. */
const MAXIMUM_ALTERNATIVES = 8;

/**
 * Writes a conjunction that holds while a name is none of some values as
 * the values that remain, where the name always holds one of a known list
 * and the remaining values are no more than the excluded ones:
 * `variant !== 'filled' && variant !== 'outline'` over `filled`, `light`
 * and `outline` is `variant === 'light'`. One conjunction comes back for
 * each remaining value, none when no value remains, and the conjunction
 * itself where nothing is rewritten.
 */
function withRemainingValues(
  conjunction: Literal[],
  closed: ClosedNames,
  valueLiteral: (name: string, value: string) => Literal,
): Literal[][] {
  let alternatives: Literal[][] = [conjunction];
  for (const [name, values] of closed) {
    const excluded = conjunction.filter(
      (literal) => literal.negated && comparedName(literal.key) === name,
    );
    if (
      excluded.length === 0 ||
      conjunction.some(
        (literal) => !literal.negated && comparedName(literal.key) === name,
      )
    ) {
      continue;
    }
    const remaining = values.filter(
      (value) =>
        !excluded.some((literal) => comparedString(literal.key) === value),
    );
    if (
      remaining.length > excluded.length ||
      alternatives.length * remaining.length > MAXIMUM_ALTERNATIVES
    ) {
      continue;
    }
    alternatives = alternatives.flatMap((alternative) =>
      remaining.map((value) => [
        ...alternative.filter((literal) => !excluded.includes(literal)),
        valueLiteral(name, value),
      ]),
    );
  }
  return alternatives;
}

/**
 * The result of a conversion that reported an error: no utilities, and each
 * styled arm listed without any, so the error is the only one its style
 * raises.
 */
function emptyConversion(
  remainingStyle: NestedStyleObject | undefined,
  styledArms: readonly VariantArm[],
): ConditionalStyleConversion {
  return {
    classes: [],
    ...(remainingStyle === undefined ? {} : { remainingStyle }),
    variants: styledArms.map((arm) => ({ arm, classes: [] })),
    conditional: [],
  };
}

/**
 * A declaration's place as one number: its source's group and position,
 * utilities before the style they are merged beneath, then its own index.
 */
function orderOf(
  group: number,
  position: number,
  phase: number,
  index: number,
): number {
  return ((group * 1000 + position) * 2 + phase) * 100000 + index;
}

/** Every property a style declares, at any depth, kebab-case. */
function declaredProperties(style: NestedStyleObject): string[] {
  return Object.entries(style).flatMap(([key, value]) =>
    isSelectorBlock(value)
      ? declaredProperties(value as NestedStyleObject)
      : value === undefined || key.startsWith("$") || key.startsWith("@include")
        ? []
        : [toKebabCaseProperty(key)],
  );
}

/**
 * The declarations of an authored utility, as the built-in table reads it;
 * none for a class the table does not convert.
 */
function utilityDeclarations(
  candidate: string,
  source: Source,
  walkContext: WalkContext,
  options: VariantOptions,
): Declaration[] {
  let converts = true;
  const style = convertUtilityClasses(
    [candidate],
    () => {
      converts = false;
    },
    options,
  );
  if (!converts) {
    return [];
  }
  const walked: Array<{
    keyPath: readonly string[];
    property: string;
    value: string;
  }> = [];
  try {
    walkBlock(
      style,
      "",
      [],
      { ...walkContext, fail: throwingFail },
      "emitted",
      (declaration) => {
        walked.push({
          keyPath: declaration.keyPath,
          property: toKebabCaseProperty(declaration.property),
          value: String(declaration.value),
        });
      },
    );
  } catch {
    return [];
  }
  const variants = splitCandidate(candidate).variants;
  const properties = walked.map((declaration) => declaration.property);
  const composed = properties.filter((property) =>
    property.startsWith("--tw-"),
  );
  return walked
    .filter((declaration) => !declaration.property.startsWith("--tw-"))
    .map((declaration, index) => ({
      source,
      fixed: true,
      sourceKey: candidate,
      variants,
      variantKey: [...new Set(variants)].sort().join(":"),
      keyPath: declaration.keyPath,
      property: declaration.property,
      value: declaration.value,
      important: /!important\s*$/.test(declaration.value),
      token: candidate,
      ...(declaration.value.includes("var(--tw-")
        ? { composes: composed }
        : {}),
      sortIndex: tailwindSortIndex(properties),
      signature: [...properties].sort().join(" "),
      specificity:
        specificityOf(declaration.keyPath) +
        (source.compound ? CLASS_SPECIFICITY : 0),
      order: orderOf(source.place[0], source.place[1], 0, index),
      gates: [],
      dropped: false,
    }));
}

/** Whether two declarations can set the same value where both apply. */
function declarationsOverlap(first: Declaration, second: Declaration): boolean {
  return (
    propertiesOverlap(first.property, second.property) &&
    !(
      first.composes !== undefined &&
      second.composes !== undefined &&
      !first.composes.some((property) => second.composes?.includes(property))
    )
  );
}

/** How a message names a declaration: its property, its key and its source. */
function describe(declaration: Declaration): string {
  return declaration.fixed
    ? `the utility '${declaration.token}' of ${declaration.source.label.replace(/ style$/, "").replace("the node's", "the node")}`
    : `'${declaration.property}'` +
        (declaration.keyPath.length === 0
          ? ""
          : ` under '${declaration.keyPath.join(" ")}'`) +
        ` in ${declaration.source.label}`;
}

/** Makes the loser give way while the winner's condition holds. */
function gate(loser: Declaration, winner: Declaration): void {
  if (winner.source.guard === "always" || winner.source === loser.source) {
    loser.dropped = true;
  } else {
    loser.gates.push(winner.source.guard);
  }
}

/**
 * The two declarations as the stylesheet of a CSS build settles them: the
 * important one, else the more specific one, else the later one wins.
 */
function authoredWinner(
  first: Declaration,
  second: Declaration,
): [winner: Declaration, loser: Declaration] {
  const firstWins =
    first.important !== second.important
      ? first.important
      : first.specificity !== second.specificity
        ? first.specificity > second.specificity
        : first.order > second.order;
  return firstWins ? [first, second] : [second, first];
}

/**
 * The specificity a declaration's utility has in Tailwind's stylesheet,
 * beyond the utility's own class: that of its variants, which is that of the
 * nested keys they are written as.
 */
function utilitySpecificity(declaration: Declaration): number {
  return (
    declaration.specificity -
    (declaration.source.compound ? CLASS_SPECIFICITY : 0)
  );
}

/**
 * Whether Tailwind's stylesheet lets the winner's utility override the
 * loser's where both are on the element: the important one; between
 * different variants the more specific, else the one whose variants Tailwind
 * sorts later; between the same variants the one whose property Tailwind
 * lists later. Two utilities of the same variants and place are taken not
 * to be ordered.
 */
function tailwindAgrees(winner: Declaration, loser: Declaration): boolean {
  if (winner.important !== loser.important) {
    return winner.important;
  }
  if (winner.variantKey === loser.variantKey) {
    return loser.sortIndex < winner.sortIndex;
  }
  const difference = utilitySpecificity(winner) - utilitySpecificity(loser);
  return difference !== 0
    ? difference > 0
    : compareVariantSets(winner.variants, loser.variants) > 0;
}

function specificityOf(keyPath: readonly string[]): number {
  return keyPath.reduce((sum, key) => sum + selectorSpecificity(key), 0);
}

// --- Specificity ------------------------------------------------------------

const ID_SPECIFICITY = 10000;
const CLASS_SPECIFICITY = 100;
const TYPE_SPECIFICITY = 1;

/**
 * The specificity a nested style key adds to the selector it nests in, as
 * one number (ids, then classes, attributes and pseudo-classes, then types
 * and pseudo-elements). An at-rule adds none, `:where()` none, and `:is()`,
 * `:not()` and `:has()` that of their most specific argument.
 *
 * @param key - A nested style key: a selector, with `&` for the element,
 *   or an at-rule.
 * @returns The specificity, 100 for each class, attribute or pseudo-class.
 * @example
 * selectorSpecificity('&:is(:where(.group):hover *)'); // 100
 */
export function selectorSpecificity(key: string): number {
  if (key.startsWith("@")) {
    return 0;
  }
  return Math.max(
    0,
    ...splitTopLevel(key, ",").map((member) => compoundSpecificity(member)),
  );
}

function compoundSpecificity(text: string): number {
  let specificity = 0;
  let index = 0;
  while (index < text.length) {
    const character = text[index];
    if (character === "[") {
      specificity += CLASS_SPECIFICITY;
      index = closingIndex(text, index, "[", "]") + 1;
    } else if (character === ".") {
      specificity += CLASS_SPECIFICITY;
      index = identifierEnd(text, index + 1);
    } else if (character === "#") {
      specificity += ID_SPECIFICITY;
      index = identifierEnd(text, index + 1);
    } else if (character === ":") {
      const element = text[index + 1] === ":";
      const nameStart = index + (element ? 2 : 1);
      let end = identifierEnd(text, nameStart);
      const name = text.slice(nameStart, end).toLowerCase();
      let argument: string | undefined;
      if (text[end] === "(") {
        const close = closingIndex(text, end, "(", ")");
        argument = text.slice(end + 1, close);
        end = close + 1;
      }
      if (element || LEGACY_PSEUDO_ELEMENTS.has(name)) {
        specificity += TYPE_SPECIFICITY;
      } else if (name === "where") {
        // Adds none.
      } else if (
        argument !== undefined &&
        (name === "is" || name === "not" || name === "has")
      ) {
        specificity += selectorSpecificity(argument);
      } else {
        specificity += CLASS_SPECIFICITY;
      }
      index = Math.max(end, index + 1);
    } else if (/[A-Za-z]/.test(character)) {
      specificity += TYPE_SPECIFICITY;
      index = identifierEnd(text, index);
    } else {
      index += 1;
    }
  }
  return specificity;
}

const LEGACY_PSEUDO_ELEMENTS = new Set([
  "before",
  "after",
  "first-line",
  "first-letter",
]);

function identifierEnd(text: string, start: number): number {
  let index = start;
  while (index < text.length) {
    if (text[index] === "\\") {
      index += 2;
    } else if (/[\w-]/.test(text[index]) || text.charCodeAt(index) > 127) {
      index += 1;
    } else {
      break;
    }
  }
  return index;
}

/** The index of the bracket closing the one at `start`, quotes skipped. */
function closingIndex(
  text: string,
  start: number,
  open: string,
  close: string,
): number {
  let depth = 0;
  let quote: string | undefined;
  for (let index = start; index < text.length; index += 1) {
    const character = text[index];
    if (quote !== undefined) {
      if (character === "\\") {
        index += 1;
      } else if (character === quote) {
        quote = undefined;
      }
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === open) {
      depth += 1;
    } else if (character === close) {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return text.length - 1;
}

function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | undefined;
  let current = "";
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quote !== undefined) {
      current += character;
      if (character === "\\") {
        current += text[index + 1] ?? "";
        index += 1;
      } else if (character === quote) {
        quote = undefined;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "(" || character === "[") {
      depth += 1;
    } else if (character === ")" || character === "]") {
      depth -= 1;
    } else if (character === separator && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += character;
  }
  parts.push(current);
  return parts;
}

// --- The check --------------------------------------------------------------

/**
 * Checks the utilities against the authored styles for every combination
 * of the conditions (every combination in which at most three hold when
 * there are more than {@link MAXIMUM_COMBINATIONS}): each utility on the
 * element must be an authored declaration that applies; an authored
 * declaration that applies must be on the element unless one that replaces
 * it whole, wherever it applies, overrides it; and every two on the element
 * that can set the same value must apply in the authored order in
 * Tailwind's stylesheet - by their properties when their variants are the
 * same, and else as their utilities convert back to a style.
 *
 * @returns The message of the first mismatch, or `undefined`.
 */
function verifyConditionalCascade(
  declarations: readonly Declaration[],
  emitted: ReadonlyMap<string, Literal[][]>,
  walkContext: WalkContext,
  options: VariantOptions,
  closed: ClosedNames,
): string | undefined {
  const dimensions = new Map<string, string[]>();
  for (const declaration of declarations) {
    for (const { key } of declaration.source.guard === "always"
      ? []
      : declaration.source.guard) {
      const name = comparedName(key);
      const dimension =
        name === undefined ? `condition ${key}` : `name ${name}`;
      const keys = dimensions.get(dimension) ?? [];
      dimensions.set(dimension, keys);
      if (!keys.includes(key)) {
        keys.push(key);
      }
    }
  }
  // A name that always holds one of a known list of values holds exactly
  // one of them in every combination, whether a source names it or not.
  const closedDimensions = new Set<string[]>();
  const closedTexts: Array<[string, string]> = [];
  for (const [name, values] of closed) {
    const literals = values.map((value) => comparisonLiteral(name, value));
    const keys = literals.map((literal) => literal.key);
    dimensions.set(`name ${name}`, keys);
    closedDimensions.add(keys);
    closedTexts.push(
      ...literals.map((literal): [string, string] => [
        literal.key,
        literal.text,
      ]),
    );
  }
  const list = [...dimensions.values()];
  const total = list.reduce(
    (product, keys) =>
      product * (closedDimensions.has(keys) ? keys.length : keys.length + 1),
    1,
  );
  const texts = new Map([
    ...closedTexts,
    ...declarations.flatMap((declaration) =>
      declaration.source.guard === "always"
        ? []
        : declaration.source.guard.map((literal): [string, string] => [
            literal.key,
            literal.negated ? (literal.opposite ?? literal.text) : literal.text,
          ]),
    ),
  ]);
  const forwardOrders = new Map<string, boolean>();

  let mismatch: string | undefined;
  const check = (holding: ReadonlySet<string>): void => {
    if (mismatch !== undefined) {
      return;
    }
    const holds = (literal: Literal): boolean =>
      holding.has(literal.key) !== literal.negated;
    const applies = declarations.filter(
      (declaration) =>
        declaration.source.guard === "always" ||
        declaration.source.guard.some(holds),
    );
    const carried = new Set(
      [...emitted]
        .filter(([, alternatives]) =>
          alternatives.some((conjunction) => conjunction.every(holds)),
        )
        .map(([token]) => token),
    );
    const when =
      holding.size === 0
        ? "while no condition holds"
        : `while ${[...holding].map((key) => `'${texts.get(key) ?? key}'`).join(" and ")} hold${holding.size === 1 ? "s" : ""}`;
    for (const token of carried) {
      if (!applies.some((declaration) => declaration.token === token)) {
        mismatch = `Cannot convert the styles to Tailwind utilities: the utility '${token}' would be on the element ${when}, where no authored declaration it comes from applies`;
        return;
      }
    }
    for (const declaration of applies) {
      if (carried.has(declaration.token)) {
        continue;
      }
      const overriding = applies.find(
        (other) =>
          other !== declaration &&
          authoredWinner(other, declaration)[0] === other &&
          coversProperty(other.property, declaration.property) &&
          other.variants.every((variant) =>
            declaration.variants.includes(variant),
          ),
      );
      if (overriding === undefined) {
        mismatch = `Cannot convert the styles to Tailwind utilities: ${describe(declaration)} applies ${when}, and its utility '${declaration.token}' would not be on the element`;
        return;
      }
    }
    // A utility stands for every declaration that became it; the one the
    // stylesheet ranks highest among those that apply speaks for it.
    const present = applies.filter(
      (declaration) =>
        carried.has(declaration.token) &&
        !applies.some(
          (other) =>
            other !== declaration &&
            other.token === declaration.token &&
            other.property === declaration.property &&
            authoredWinner(other, declaration)[0] === other,
        ),
    );
    for (const [index, first] of present.entries()) {
      for (const second of present.slice(index + 1)) {
        if (
          first.token === second.token ||
          !declarationsOverlap(first, second) ||
          (first.source === second.source && !first.fixed && !second.fixed)
        ) {
          continue;
        }
        const [winner, loser] = authoredWinner(first, second);
        const agrees =
          winner.important !== loser.important ||
          winner.variantKey === loser.variantKey
            ? tailwindAgrees(winner, loser)
            : forwardWins(winner, loser, forwardOrders, walkContext, options);
        if (!agrees) {
          mismatch = `Cannot convert the styles to Tailwind utilities: ${describe(winner)} overrides ${describe(loser)} in a stylesheet, and ${when} the utilities '${winner.token}' and '${loser.token}' would both be on the element without applying in that order`;
          return;
        }
      }
    }
  };

  const choose = (
    index: number,
    holding: Set<string>,
    remaining: number,
  ): void => {
    if (index === list.length) {
      check(holding);
      return;
    }
    if (closedDimensions.has(list[index])) {
      // Its first value counts as no condition holding, any other as one.
      list[index].forEach((key, position) => {
        if (position > 0 && remaining === 0) {
          return;
        }
        holding.add(key);
        choose(index + 1, holding, position === 0 ? remaining : remaining - 1);
        holding.delete(key);
      });
      return;
    }
    choose(index + 1, holding, remaining);
    if (remaining === 0) {
      return;
    }
    for (const key of list[index]) {
      holding.add(key);
      choose(index + 1, holding, remaining - 1);
      holding.delete(key);
    }
  };
  choose(0, new Set(), total <= MAXIMUM_COMBINATIONS ? list.length : 3);
  return mismatch;
}

/**
 * Whether the winner's utility applies over the loser's once both are
 * converted back to a style, for two utilities of different variants: the
 * one whose variants are the more specific, else the one the converted
 * style writes later.
 */
function forwardWins(
  winner: Declaration,
  loser: Declaration,
  known: Map<string, boolean>,
  walkContext: WalkContext,
  options: VariantOptions,
): boolean {
  const difference = utilitySpecificity(winner) - utilitySpecificity(loser);
  if (difference !== 0) {
    return difference > 0;
  }
  const key = `${winner.token}\u0000${winner.property}\u0000${loser.token}\u0000${loser.property}`;
  const cached = known.get(key);
  if (cached !== undefined) {
    return cached;
  }
  let converts = true;
  const written = convertUtilityClasses(
    [winner.token, loser.token],
    () => {
      converts = false;
    },
    { ...options, readBack: true },
  );
  const positions: string[] = [];
  if (converts) {
    try {
      walkBlock(
        written,
        "",
        [],
        { ...walkContext, fail: throwingFail },
        "emitted",
        (walked) => {
          const variants = splitCandidate(`${walked.prefix}flex`).variants;
          positions.push(
            `${[...new Set(variants)].sort().join(":")}|${toKebabCaseProperty(walked.property)}`,
          );
        },
      );
    } catch {
      positions.length = 0;
    }
  }
  const winnerPosition = positions.lastIndexOf(
    `${winner.variantKey}|${winner.property}`,
  );
  const loserPosition = positions.lastIndexOf(
    `${loser.variantKey}|${loser.property}`,
  );
  const wins =
    winnerPosition !== -1 &&
    loserPosition !== -1 &&
    winnerPosition > loserPosition;
  known.set(key, wins);
  return wins;
}

// --- Authored utilities -----------------------------------------------------

/** Two authored utilities Tailwind's stylesheet would not apply as the variants say. */
export interface UtilityDivergence {
  /** The utility the variants make the overriding one. */
  winner: string;
  /** Where the overriding utility is authored. */
  winnerSource: string;
  /** The utility it should override. */
  loser: string;
  /** Where the overridden utility is authored. */
  loserSource: string;
  /** A property both set. */
  property: string;
  /**
   * What Tailwind's stylesheet does with the two: the overridden one
   * applies, by the order of its `'order'` or by its `'variants'`; or the
   * order of the two is `'unknown'`.
   */
  outcome: "order" | "variants" | "unknown";
}

/**
 * Finds the utilities of an element and its variant arms that a class list
 * would not apply as the same utilities built as CSS apply: there a later
 * arm's rule overrides the node's and an earlier arm's, while a class list
 * leaves the order to Tailwind's stylesheet, by variant and by property.
 * Reads utilities through the built-in table and passes over one it does
 * not convert.
 *
 * @param input - The node's utilities, the arms and theirs, and optionally
 *   the place Tailwind gives two classes of the same variants: negative
 *   when it writes the first one first.
 * @returns One entry per pair, in the order found.
 * @example
 * findUtilityDivergences({
 *   node: ['px-4'],
 *   arms: [arm],
 *   arm: () => ['p-2'],
 * }); // [{ winner: 'p-2', loser: 'px-4', outcome: 'order', ... }]
 */
export function findUtilityDivergences(input: {
  node: readonly string[];
  arms: readonly VariantArm[];
  arm(arm: VariantArm): readonly string[];
  order?(first: string, second: string): number | undefined;
  /**
   * Compares the utilities of one source with each other instead: of two
   * with the same variants, the later declared is the one meant to apply.
   */
  withinSource?: boolean;
  options?: VariantOptions;
}): UtilityDivergence[] {
  const options = input.options ?? {};
  const walkContext: WalkContext = {
    fail: throwingFail,
    darkKeys:
      options.darkSelector === undefined
        ? undefined
        : new Set([darkSelectorKey(options.darkSelector)]),
    ...(options.themeUtilities === undefined
      ? {}
      : { themeUtilities: options.themeUtilities }),
  };
  const sources: Array<[Source, readonly string[]]> = [
    [
      {
        label: "the node",
        guard: "always",
        compound: false,
        place: [0, 0],
        style: {},
        classes: [],
      },
      input.node,
    ],
    ...input.arms.map((arm, index): [Source, readonly string[]] => {
      const classless =
        arm.complementOf !== undefined &&
        arm.classes.length === 0 &&
        arm.modifier === undefined &&
        arm.state === undefined;
      return [
        {
          label: `the variant arm for '${arm.condition}'`,
          guard: [literalOf(arm.condition)],
          compound: false,
          place: [classless ? 1 : 2, index],
          arm,
          style: {},
          classes: [],
        },
        input.arm(arm),
      ];
    }),
  ];
  const declarations = sources
    .flatMap(([source, candidates]) =>
      candidates.flatMap((candidate) =>
        utilityDeclarations(candidate, source, walkContext, options),
      ),
    )
    .sort((first, second) => first.order - second.order);
  const found: UtilityDivergence[] = [];
  for (const [index, first] of declarations.entries()) {
    for (const second of declarations.slice(index + 1)) {
      if (
        (first.source === second.source) !== (input.withinSource === true) ||
        first.token === second.token ||
        !declarationsOverlap(first, second) ||
        guardsExclusive(first.source.guard, second.source.guard)
      ) {
        continue;
      }
      if (
        input.withinSource === true &&
        first.variantKey !== second.variantKey
      ) {
        continue;
      }
      const [winner, loser] =
        input.withinSource === true
          ? [second, first]
          : authoredWinner(first, second);
      if (
        winner.important !== loser.important ||
        found.some(
          (entry) =>
            entry.winner === winner.token && entry.loser === loser.token,
        )
      ) {
        continue;
      }
      let outcome: UtilityDivergence["outcome"] | undefined;
      if (winner.variantKey !== loser.variantKey) {
        outcome = tailwindAgrees(winner, loser) ? undefined : "variants";
      } else {
        const order =
          input.order?.(loser.token, winner.token) ??
          (loser.sortIndex !== winner.sortIndex
            ? loser.sortIndex - winner.sortIndex
            : loser.signature === winner.signature &&
                !isArbitraryProperty(loser.token) &&
                !isArbitraryProperty(winner.token)
              ? compareClassNames(loser.token, winner.token)
              : undefined);
        outcome =
          order === undefined ? "unknown" : order < 0 ? undefined : "order";
      }
      if (outcome !== undefined) {
        found.push({
          winner: winner.token,
          winnerSource: winner.source.label,
          loser: loser.token,
          loserSource: loser.source.label,
          property: winner.property,
          outcome,
        });
      }
    }
  }
  return found;
}

function isArbitraryProperty(candidate: string): boolean {
  return splitCandidate(candidate).base.replace(/^!/, "").startsWith("[");
}

/**
 * Compares two class names as Tailwind orders utilities that declare the
 * same properties: character by character, a run of digits as a number.
 */
function compareClassNames(first: string, second: string): number {
  const length = Math.min(first.length, second.length);
  for (let index = 0; index < length; index += 1) {
    const firstDigits = /^\d+/.exec(first.slice(index))?.[0];
    const secondDigits = /^\d+/.exec(second.slice(index))?.[0];
    if (firstDigits !== undefined && secondDigits !== undefined) {
      const difference = Number(firstDigits) - Number(secondDigits);
      if (difference !== 0) {
        return difference;
      }
      if (firstDigits !== secondDigits) {
        return firstDigits < secondDigits ? -1 : 1;
      }
      index += firstDigits.length - 1;
      continue;
    }
    if (first[index] !== second[index]) {
      return first.charCodeAt(index) - second.charCodeAt(index);
    }
  }
  return first.length - second.length;
}
