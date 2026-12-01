/**
 * Reads a JavaScript condition as far as deciding whether two conditions
 * can hold together needs: what it tests, whether it is the negation of
 * that, and, where it is one name compared with one literal, the name and
 * the literal. Any two conditions not proven to exclude each other are
 * taken to be able to hold together.
 */

/** A condition as {@link readCondition} reads it. */
export interface ConditionReading {
  /**
   * What the condition tests, in one spelling: enclosing parentheses and
   * leading negations removed, and a comparison of a name with a literal
   * written `name === literal` with the literal normalized.
   */
  readonly subject: string;
  /** Whether the condition is the negation of what `subject` tests. */
  readonly negated: boolean;
  /**
   * The name and the normalized literal, when the subject is exactly one
   * name (`size`, `props.size`) compared with one literal by `===` or
   * `!==`: a string without an escape, a number, `true`, `false`, `null`
   * or `undefined`.
   */
  readonly comparison?: { readonly name: string; readonly literal: string };
}

const NAME = String.raw`[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*`;
const VALUE = String.raw`'[^'\\]*'|"[^"\\]*"|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|true|false|null|undefined`;
const NAME_FIRST = new RegExp(`^(${NAME})\\s*([!=]==)\\s*(${VALUE})$`);
const VALUE_FIRST = new RegExp(`^(${VALUE})\\s*([!=]==)\\s*(${NAME})$`);

function isKeyword(text: string): boolean {
  return /^(true|false|null|undefined)$/.test(text);
}

/** A literal in one spelling: a string double-quoted, a number as JavaScript prints it. */
function normalizedLiteral(value: string): string {
  if (value.startsWith("'") || value.startsWith('"')) {
    return JSON.stringify(value.slice(1, -1));
  }
  return isKeyword(value) ? value : String(Number(value));
}

/**
 * The body of a group that spans the whole of a condition's text: of
 * `(...)`, or of `!(...)` when `opening` is `'!('`. Parentheses inside
 * string literals are not counted.
 *
 * @param text - The condition's text, trimmed.
 * @param opening - What the group opens with.
 * @returns The group's body, or `undefined` when the text is no such group.
 * @example
 * enclosedConditionGroup('(a) && (b)', '('); // undefined
 * enclosedConditionGroup('!(a && b)', '!('); // 'a && b'
 */
export function enclosedConditionGroup(
  text: string,
  opening: "(" | "!(",
): string | undefined {
  if (!text.startsWith(opening) || !text.endsWith(")")) {
    return undefined;
  }
  let depth = 0;
  let quote: string | undefined;
  for (let index = opening.length - 1; index < text.length; index += 1) {
    const character = text[index];
    if (quote !== undefined) {
      if (character === "\\") {
        index += 1;
      } else if (character === quote) {
        quote = undefined;
      }
      continue;
    }
    if (character === "'" || character === '"' || character === "`") {
      quote = character;
    } else if (character === "(") {
      depth += 1;
    } else if (character === ")") {
      depth -= 1;
      if (depth === 0) {
        return index === text.length - 1
          ? text.slice(opening.length, -1)
          : undefined;
      }
    }
  }
  return undefined;
}

/**
 * Reads a condition. `!(open)`, `!open` and `(!(open))` are the negation of
 * `open`; `size === 'sm'`, `size === "sm"`, `'sm' === size` and
 * `(size === 'sm')` are one comparison, and `size !== 'sm'` its negation;
 * `count === 1` and `count === 1.0` are one comparison. Anything else (a
 * call, `||`, `&&`, a ternary, `==`) is read as its text, which only equals
 * itself.
 *
 * @param condition - The condition's text.
 * @returns The reading.
 * @example
 * readCondition('"sm" !== size');
 * // { subject: 'size === "sm"', negated: true, comparison: { name: 'size', literal: '"sm"' } }
 */
export function readCondition(condition: string): ConditionReading {
  let body = condition.trim();
  let negated = false;
  for (;;) {
    const grouped = enclosedConditionGroup(body, "(");
    if (grouped !== undefined) {
      body = grouped.trim();
      continue;
    }
    const inner =
      enclosedConditionGroup(body, "!(") ??
      /^!([A-Za-z_$][\w$.]*)$/.exec(body)?.[1];
    if (inner === undefined) {
      break;
    }
    body = inner.trim();
    negated = !negated;
  }
  const nameFirst = NAME_FIRST.exec(body);
  const valueFirst = nameFirst === null ? VALUE_FIRST.exec(body) : null;
  const compared =
    nameFirst !== null
      ? { name: nameFirst[1], operator: nameFirst[2], value: nameFirst[3] }
      : valueFirst !== null
        ? { name: valueFirst[3], operator: valueFirst[2], value: valueFirst[1] }
        : undefined;
  // `undefined`, `true` and the like on both sides compare no name.
  if (compared === undefined || isKeyword(compared.name)) {
    return { subject: body, negated };
  }
  const literal = normalizedLiteral(compared.value);
  return {
    subject: `${compared.name} === ${literal}`,
    negated: negated !== (compared.operator === "!=="),
    comparison: { name: compared.name, literal },
  };
}

/**
 * Whether two readings can never hold together: one is the negation of the
 * other, or both compare one name, unnegated, with two different literals.
 *
 * @param first - A reading.
 * @param second - Another.
 * @returns `true` only where the two are proved exclusive.
 */
export function conditionReadingsExclusive(
  first: ConditionReading,
  second: ConditionReading,
): boolean {
  const comparesOneName =
    first.comparison !== undefined &&
    second.comparison !== undefined &&
    first.comparison.name === second.comparison.name;
  if (
    comparesOneName &&
    first.comparison!.literal === second.comparison!.literal
  ) {
    return first.negated !== second.negated;
  }
  if (comparesOneName) {
    return !first.negated && !second.negated;
  }
  return (
    first.comparison === undefined &&
    second.comparison === undefined &&
    first.subject === second.subject &&
    first.negated !== second.negated
  );
}

/**
 * Whether two conditions provably cannot hold together: one is the negation
 * of the other (`open` and `!(open)`, `size === 'small'` and
 * `size !== 'small'`), or each compares the same name with a different
 * literal and nothing else (`size === 'small'` and `size === 'large'`, the
 * arms of one prop variant). Quotes, the order of the operands, enclosing
 * parentheses and the spelling of a number do not matter: `1` and `1.0`
 * are one value. Every other pair counts as able to hold together, whatever
 * its text suggests: `force || tone === 'a'` and `force || tone === 'b'`
 * both hold under `force`.
 *
 * @param first - A JavaScript condition.
 * @param second - Another.
 * @returns `true` only where the two are proved exclusive.
 *
 * @example
 * conditionsAreExclusive("size === 'small'", "'large' === size"); // true
 * conditionsAreExclusive('open', '!open'); // true
 * conditionsAreExclusive("size === 'small'", 'disabled'); // false
 * conditionsAreExclusive("a || size === 'small'", "a || size === 'large'"); // false
 */
export function conditionsAreExclusive(first: string, second: string): boolean {
  return conditionReadingsExclusive(
    readCondition(first),
    readCondition(second),
  );
}
