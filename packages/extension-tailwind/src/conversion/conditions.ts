/**
 * Reads the JavaScript conditions classes are carried under, as far as
 * deciding whether two of them can hold together needs: a condition and its
 * negation cannot, and neither can two comparisons of one name with
 * different literals. Any two conditions not proven to exclude each other
 * are taken to be able to hold together.
 */

import {
  conditionReadingsExclusive,
  enclosedConditionGroup as enclosedGroup,
  readCondition,
  type ConditionReading,
} from "@js-template-engine/core/emitter";

/** A condition or its negation. */
export interface Literal {
  /**
   * What the condition tests, in one spelling: a comparison of a name with
   * a literal by its name and normalized literal, anything else as its text
   * without enclosing parentheses or a leading negation.
   */
  key: string;
  /** Whether the literal is the negation of what `key` tests. */
  negated: boolean;
  /** The literal as a condition, as authored where it was. */
  text: string;
  /** Its negation as a condition, where the authored text gives one. */
  opposite?: string;
}

/** When a class is on the element: always, or under any of these. */
export type Guard = "always" | readonly Literal[];

const NAME = String.raw`[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*`;
const VALUE = String.raw`'[^'\\]*'|"[^"\\]*"|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|true|false|null|undefined`;
/** Marks the key of a comparison, which no condition's own text starts with. */
const COMPARISON = "\u0001";
const NAME_FIRST = new RegExp(`^(${NAME})\\s*([!=]==)\\s*(${VALUE})$`);
const VALUE_FIRST = new RegExp(`^(${VALUE})\\s*([!=]==)\\s*(${NAME})$`);

/**
 * Reads a condition as a literal. `!(open)`, `!open` and `(!(open))` are the
 * negation of `open`; `size === 'sm'`, `size === "sm"`, `'sm' === size` and
 * `(size === 'sm')` are one comparison, and `size !== 'sm'` its negation;
 * `count === 1` and `count === 1.0` are one comparison.
 *
 * @param condition - The condition's text.
 * @returns The literal.
 * @example
 * literalOf('"sm" !== size').negated; // true, of the comparison size === 'sm'
 */
export function literalOf(condition: string): Literal {
  const text = condition.trim();
  const reading = readCondition(text);
  // The authored text under a negation that spans the whole condition.
  const opposite = (
    enclosedGroup(text, "!(") ?? /^!([A-Za-z_$][\w$.]*)$/.exec(text)?.[1]
  )?.trim();
  return {
    key:
      reading.comparison === undefined
        ? reading.subject
        : `${COMPARISON}${reading.subject}`,
    negated: reading.negated,
    text,
    ...(opposite === undefined ? {} : { opposite }),
  };
}

/** A literal as the reading core's exclusivity takes. */
function readingOf(literal: Literal): ConditionReading {
  const name = comparedName(literal.key);
  if (name === undefined) {
    return { subject: literal.key, negated: literal.negated };
  }
  const subject = literal.key.slice(COMPARISON.length);
  return {
    subject,
    negated: literal.negated,
    comparison: { name, literal: subject.slice(`${name} === `.length) },
  };
}

function isValue(text: string): boolean {
  return /^(true|false|null|undefined)$/.test(text);
}

/**
 * A comparison of a name with a literal, its operator turned around:
 * `size === 'sm'` gives `size !== 'sm'`, operands and quotes as authored.
 * `undefined` for any other condition.
 */
function oppositeComparison(text: string): string | undefined {
  let body = text.trim();
  for (;;) {
    const grouped = enclosedGroup(body, "(");
    if (grouped === undefined) {
      break;
    }
    body = grouped.trim();
  }
  const match = NAME_FIRST.exec(body) ?? VALUE_FIRST.exec(body);
  if (match === null || isValue(NAME_FIRST.test(body) ? match[1] : match[3])) {
    return undefined;
  }
  return `${match[1]} ${match[2] === "===" ? "!==" : "==="} ${match[3]}`;
}

/** Whether a condition is one comparison of a name with a literal, bare. */
function isComparison(text: string): boolean {
  return NAME_FIRST.test(text) || VALUE_FIRST.test(text);
}

/**
 * The negation of a literal: the authored text where it gives one
 * (`!(open)` back to `open`), a comparison with its operator turned around
 * (`size === 'sm'` to `size !== 'sm'`), anything else wrapped in `!( )`.
 *
 * @param literal - The literal to negate.
 * @returns Its negation.
 * @example
 * negationOf(literalOf("size === 'sm'")).text; // "size !== 'sm'"
 */
export function negationOf(literal: Literal): Literal {
  return {
    key: literal.key,
    negated: !literal.negated,
    text:
      literal.opposite ??
      oppositeComparison(literal.text) ??
      (enclosedGroup(literal.text, "(") !== undefined
        ? `!${literal.text}`
        : `!(${literal.text})`),
    opposite: literal.text,
  };
}

/**
 * The literal for a name holding a string value, as a comparison written
 * the way a prop variant's arm writes it.
 *
 * @param name - The compared name.
 * @param value - The string value.
 * @returns The literal `name === 'value'`.
 */
export function comparisonLiteral(name: string, value: string): Literal {
  return literalOf(`${name} === '${value}'`);
}

/**
 * The string value a literal's key compares its name with, when the key is
 * a comparison with a string.
 */
export function comparedString(key: string): string | undefined {
  if (!key.startsWith(COMPARISON)) {
    return undefined;
  }
  const value = key.slice(key.indexOf(" === ") + " === ".length);
  return value.startsWith('"') ? (JSON.parse(value) as string) : undefined;
}

/** The name a literal's key compares with a value, when it is a comparison. */
export function comparedName(key: string): string | undefined {
  return key.startsWith(COMPARISON)
    ? new RegExp(`^(${NAME}) === `).exec(key.slice(COMPARISON.length))?.[1]
    : undefined;
}

/**
 * Whether two literals can never hold together: a condition and its
 * negation, or one name compared with two different literals.
 */
export function literalsExclusive(first: Literal, second: Literal): boolean {
  return conditionReadingsExclusive(readingOf(first), readingOf(second));
}

/** Whether no condition of one guard can hold with one of the other. */
export function guardsExclusive(first: Guard, second: Guard): boolean {
  return (
    first !== "always" &&
    second !== "always" &&
    first.every((one) => second.every((other) => literalsExclusive(one, other)))
  );
}

/**
 * A conjunction without repeated literals and without a negation another
 * literal already implies (`size === 'md'` implies `!(size === 'sm')`), or
 * `undefined` when it can never hold.
 */
export function simplify(
  conjunction: readonly Literal[],
): Literal[] | undefined {
  const distinct = conjunction.filter(
    (literal, index) =>
      conjunction.findIndex(
        (other) =>
          other.key === literal.key && other.negated === literal.negated,
      ) === index,
  );
  for (const literal of distinct) {
    if (distinct.some((other) => literalsExclusive(literal, other))) {
      return undefined;
    }
  }
  return distinct.filter(
    (literal) =>
      !literal.negated ||
      !distinct.some(
        (other) =>
          !other.negated &&
          literalsExclusive(other, { ...literal, negated: false }),
      ),
  );
}

/**
 * Writes a conjunction as a JavaScript condition: one literal as it is
 * (`open`, `!(open)`), several joined with `&&`, a comparison of a name
 * with a literal bare and anything else in parentheses.
 *
 * @param conjunction - The literals that must all hold.
 * @returns The condition's text.
 * @example
 * renderCondition([literalOf('open'), negationOf(literalOf('busy'))]);
 * // '(open) && !(busy)'
 * renderCondition([
 *   negationOf(literalOf("tone === 'a'")),
 *   negationOf(literalOf("tone === 'b'")),
 * ]);
 * // "tone !== 'a' && tone !== 'b'"
 */
export function renderCondition(conjunction: readonly Literal[]): string {
  if (conjunction.length === 1) {
    return conjunction[0].text;
  }
  return conjunction
    .map((literal) =>
      enclosedGroup(literal.text, "!(") !== undefined ||
      isComparison(literal.text)
        ? literal.text
        : `(${literal.text})`,
    )
    .join(" && ");
}
