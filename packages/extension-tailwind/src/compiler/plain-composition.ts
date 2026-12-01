import type { NestedStyleObject } from "@js-template-engine/types";

/** The style one source of an element compiled to, with its rules. */
export interface CompositionSource {
  /** The source's style object, `&` standing for the element. */
  style: NestedStyleObject;
  /** The `@property` and `@keyframes` rules the source brings, as CSS text. */
  rules: readonly string[];
  /**
   * What each utility of the source compiles to by itself. Given these, a
   * utility that still names a custom property after the resolution keeps
   * every `@property` rule it brings, so a composition left whole is
   * written exactly as without the resolution.
   */
  parts?: readonly { style: NestedStyleObject; rules: readonly string[] }[];
}

/** A custom property a `@property` rule registers. */
interface RegisteredProperty {
  /** Its initial value, absent for a property registered without one. */
  initialValue?: string;
  inherits: boolean;
}

/** One block of declarations of one source: a rule, or a nested one. */
interface Block {
  source: number;
  /** The nested keys leading to the block, outermost first. */
  path: string[];
  /** The block itself, inside its source's style. */
  declarations: Record<string, unknown>;
}

type Style = Record<string, unknown>;

/**
 * Writes composed utilities as plain declarations where that changes
 * nothing: Tailwind composes `box-shadow`, `transform`, `filter` and the
 * like through registered custom properties (`--tw-shadow`,
 * `--tw-ring-shadow`), so that utilities written in different rules of one
 * element combine. Where every declaration that sets or reads the
 * properties of one composition sits in a single block of a single source,
 * nothing else can take part in it: each `var()` is replaced by what it
 * resolves to (the value the block sets, else the property's registered
 * initial value, else the `var()`'s own fallback) and the custom properties
 * and their `@property` rules are left out. A composition touched in more
 * than one block (a shadow on the node and a ring under `focus-visible:`,
 * a ring on a variant arm) is left whole, since the properties are what
 * combine the blocks; no composition is resolved in part.
 *
 * A nested at-rule block of the same rule that only sets properties of the
 * composition (the `@supports` block of a gradient or of a shadow color)
 * belongs to its rule: it gets the declarations as they resolve with its
 * values.
 *
 * @param sources - The sources of one element: its own utilities and those
 *   of each condition it carries utilities under.
 * @param isHeldElsewhere - Whether something outside the element's own
 *   sources sets or reads a custom property, so that its composition has
 *   to stay: asked with the property and whether the block that would be
 *   resolved styles the element itself.
 * @returns The sources, in order, with the resolved compositions; a source
 *   nothing was resolved in is returned as it was given.
 * @example
 * resolveComposition([{ style: shadowAndRing, rules }], () => false)[0].style;
 * // { boxShadow: '0 0 #0000, 0 0 #0000, 0 0 #0000, 0 0 0 calc(2px + 0px) currentcolor, 0 1px 2px 0 #0000000d' }
 */
export function resolveComposition(
  sources: readonly CompositionSource[],
  isHeldElsewhere: (property: string, stylesElement: boolean) => boolean,
): CompositionSource[] {
  const registered = new Map<string, RegisteredProperty>();
  for (const { rules } of sources) {
    for (const rule of rules) {
      const name = /^@property\s+(--[\w-]+)/.exec(rule)?.[1];
      if (name !== undefined) {
        const initialValue = /initial-value:\s*([^;]*);/.exec(rule)?.[1];
        registered.set(name, {
          ...(initialValue === undefined
            ? {}
            : { initialValue: initialValue.trim() }),
          inherits: !/inherits:\s*false/.test(rule),
        });
      }
    }
  }
  if (registered.size === 0) {
    return [...sources];
  }
  const styles = sources.map(({ style }) => structuredClone(style) as Style);
  const blocks: Block[] = [];
  styles.forEach((style, source) => collectBlocks(style, source, [], blocks));

  // The properties one declaration sets and reads belong to one composition.
  const parent = new Map<string, string>();
  const find = (name: string): string => {
    let root = name;
    while (parent.get(root) !== undefined && parent.get(root) !== root) {
      root = parent.get(root)!;
    }
    parent.set(name, root);
    return root;
  };
  const touchedBy = (key: string, value: unknown): string[] =>
    [
      ...(registered.has(key) ? [key] : []),
      ...(typeof value === "string" ? customPropertiesIn(value) : []),
    ].filter((name) => registered.has(name));
  for (const block of blocks) {
    for (const [key, value] of Object.entries(block.declarations)) {
      const names = touchedBy(key, value);
      names.forEach((name) => parent.set(find(name), find(names[0])));
    }
  }
  const groups = new Map<string, Set<string>>();
  for (const name of parent.keys()) {
    const root = find(name);
    groups.set(root, (groups.get(root) ?? new Set()).add(name));
  }

  const resolved = new Set<string>();
  for (const group of groups.values()) {
    if (resolveGroup(group, blocks, styles, registered, isHeldElsewhere)) {
      group.forEach((name) => resolved.add(name));
    }
  }
  if (resolved.size === 0) {
    return [...sources];
  }
  // A registration stays while a declaration of the element names its
  // property, and while a utility that brings it still names one, unless
  // the property is one of a composition that was resolved, which nothing
  // reads any more.
  const remaining = new Set(
    styles
      .flatMap((style) => customPropertiesIn(JSON.stringify(style)))
      .filter((name) => registered.has(name)),
  );
  const kept = new Set(
    sources
      .flatMap(({ parts }) => parts ?? [])
      .filter((part) =>
        customPropertiesIn(JSON.stringify(part.style)).some((name) =>
          remaining.has(name),
        ),
      )
      .flatMap((part) => part.rules),
  );
  return sources.map(({ rules }, index) => ({
    style: styles[index] as NestedStyleObject,
    rules: rules.filter((rule) => {
      const name = /^@property\s+(--[\w-]+)/.exec(rule)?.[1];
      return (
        name === undefined ||
        remaining.has(name) ||
        (kept.has(rule) && !resolved.has(name))
      );
    }),
  }));
}

/**
 * Whether a nested key keeps the element as the subject of its rule, where
 * a key ending in another compound (`& > :not(:last-child)`, inside
 * `:where()` or `:is()` too) styles another element.
 *
 * @param key - The nested key.
 * @example
 * keyStylesElement(':is(:where(.group):hover &)'); // true
 * keyStylesElement(':where(& > :not(:last-child))'); // false
 */
export function keyStylesElement(key: string): boolean {
  if (key.startsWith("@")) {
    return true;
  }
  return splitOutside(key, ",").some((member) => {
    let selector = member.trim();
    // A selector that is one `:where()` or `:is()` is read by its argument.
    for (;;) {
      const wrapped = /^:(?:where|is)\(([\s\S]*)\)$/.exec(selector);
      if (wrapped === null || !isBalanced(wrapped[1])) {
        break;
      }
      const members = splitOutside(wrapped[1], ",");
      if (members.length !== 1) {
        return members.some((inner) => keyStylesElement(inner));
      }
      selector = wrapped[1].trim();
    }
    if (!selector.includes("&")) {
      return /^[:[]/.test(selector);
    }
    const compounds = splitOutside(selector, " ", ">", "+", "~").filter(
      (compound) => compound.trim() !== "",
    );
    return (compounds.at(-1) ?? "").includes("&");
  });
}

/** Every custom property a text names. */
export function customPropertiesIn(text: string): string[] {
  return [...text.matchAll(/--[a-zA-Z_][\w-]*/g)].map((match) => match[0]);
}

function isBalanced(text: string): boolean {
  let depth = 0;
  for (const character of text) {
    if (character === "(") {
      depth += 1;
    } else if (character === ")") {
      depth -= 1;
      if (depth < 0) {
        return false;
      }
    }
  }
  return depth === 0;
}

/** Splits a text at separators outside parentheses and brackets. */
function splitOutside(text: string, ...separators: string[]): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === "(" || character === "[") {
      depth += 1;
    } else if (character === ")" || character === "]") {
      depth -= 1;
    } else if (depth === 0 && separators.includes(character)) {
      parts.push(text.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function collectBlocks(
  declarations: Style,
  source: number,
  path: string[],
  blocks: Block[],
): void {
  blocks.push({ source, path, declarations });
  for (const [key, value] of Object.entries(declarations)) {
    if (typeof value === "object" && value !== null) {
      collectBlocks(value as Style, source, [...path, key], blocks);
    }
  }
}

/** Whether `inner` is `outer` or a block nested in it through at-rules only. */
function isConditionOf(outer: Block, inner: Block): boolean {
  return (
    inner.source === outer.source &&
    inner.path.length > outer.path.length &&
    outer.path.every((key, index) => inner.path[index] === key) &&
    inner.path.slice(outer.path.length).every((key) => key.startsWith("@"))
  );
}

/**
 * Resolves one composition where it sits in one block, in place.
 *
 * @returns Whether it was resolved.
 */
function resolveGroup(
  group: ReadonlySet<string>,
  blocks: readonly Block[],
  styles: readonly Style[],
  registered: ReadonlyMap<string, RegisteredProperty>,
  isHeldElsewhere: (property: string, stylesElement: boolean) => boolean,
): boolean {
  const touches = (key: string, value: unknown): boolean =>
    group.has(key) ||
    (typeof value === "string" &&
      customPropertiesIn(value).some((name) => group.has(name)));
  const touching = blocks.filter((block) =>
    Object.entries(block.declarations).some(
      ([key, value]) => typeof value !== "object" && touches(key, value),
    ),
  );
  // The one block every other touching block is an at-rule condition of.
  const main = touching.find((candidate) =>
    touching.every(
      (other) => other === candidate || isConditionOf(candidate, other),
    ),
  );
  if (main === undefined) {
    return false;
  }
  const conditions = touching.filter((block) => block !== main);
  const setsOnly = (block: Block): boolean =>
    Object.entries(block.declarations).every(
      ([key, value]) =>
        typeof value === "object" || !touches(key, value) || group.has(key),
    );
  if (!conditions.every(setsOnly)) {
    return false;
  }
  const stylesElement = main.path.every(keyStylesElement);
  for (const name of group) {
    if (
      registered.get(name)?.inherits !== false ||
      isHeldElsewhere(name, stylesElement)
    ) {
      return false;
    }
  }

  const setsOf = (block: Block): Map<string, string> =>
    new Map(
      Object.entries(block.declarations).filter(
        (entry): entry is [string, string] =>
          group.has(entry[0]) && typeof entry[1] === "string",
      ),
    );
  const reading = Object.entries(main.declarations).filter(
    (entry): entry is [string, string] =>
      !group.has(entry[0]) &&
      typeof entry[1] === "string" &&
      touches(entry[0], entry[1]),
  );
  const resolveWith = (
    sets: ReadonlyMap<string, string>,
  ): Map<string, string> | undefined => {
    const values = new Map<string, string>();
    for (const [key, value] of reading) {
      const resolved = substitute(value, sets, group, registered, 0);
      if (resolved === undefined || resolved === "") {
        return undefined;
      }
      values.set(key, asWritten(key, resolved));
    }
    return values;
  };
  const baseSets = setsOf(main);
  const base = resolveWith(baseSets);
  if (base === undefined) {
    return false;
  }
  // Each condition block: the declarations as its values resolve them,
  // with the values of the at-rule blocks around it.
  const conditional: Array<{ block: Block; values: Map<string, string> }> = [];
  for (const block of conditions) {
    const sets = new Map(baseSets);
    for (const outer of [...conditions, block]) {
      if (outer === block || isConditionOf(outer, block)) {
        setsOf(outer).forEach((value, key) => sets.set(key, value));
      }
    }
    const values = resolveWith(sets);
    if (values === undefined) {
      return false;
    }
    conditional.push({ block, values });
  }

  for (const key of baseSets.keys()) {
    delete main.declarations[key];
  }
  base.forEach((value, key) => {
    main.declarations[key] = value;
  });
  for (const { block, values } of conditional) {
    for (const key of setsOf(block).keys()) {
      delete block.declarations[key];
    }
    // The declarations of the block around it, which this one overrides.
    const around = conditional
      .filter((other) => isConditionOf(other.block, block))
      .sort(
        (first, second) => second.block.path.length - first.block.path.length,
      )
      .at(0);
    values.forEach((value, key) => {
      if (value !== (around?.values ?? base).get(key)) {
        block.declarations[key] = value;
      }
    });
  }
  // A condition block left empty is taken out, innermost first.
  for (const { block } of [...conditional].sort(
    (first, second) => second.block.path.length - first.block.path.length,
  )) {
    if (Object.keys(block.declarations).length === 0) {
      let holder = styles[block.source];
      for (const key of block.path.slice(0, -1)) {
        holder = holder[key] as Style;
      }
      delete holder[block.path.at(-1)!];
    }
  }
  return true;
}

/**
 * Replaces each `var()` of a composition's property in a value by what it
 * resolves to. Returns `undefined` when a property with neither a value,
 * an initial value nor a fallback is read, which a browser treats as an
 * invalid declaration.
 */
function substitute(
  value: string,
  sets: ReadonlyMap<string, string>,
  group: ReadonlySet<string>,
  registered: ReadonlyMap<string, RegisteredProperty>,
  depth: number,
): string | undefined {
  if (depth > 32) {
    return undefined;
  }
  let result = "";
  let index = 0;
  let changed = false;
  while (index < value.length) {
    const start = value.indexOf("var(", index);
    if (start === -1 || (start > 0 && /[\w-]/.test(value[start - 1]))) {
      const end = start === -1 ? value.length : start + 4;
      result += value.slice(index, end);
      index = end;
      continue;
    }
    let level = 1;
    let end = start + 4;
    let comma = -1;
    while (end < value.length && level > 0) {
      const character = value[end];
      if (character === "(") {
        level += 1;
      } else if (character === ")") {
        level -= 1;
      } else if (character === "," && level === 1 && comma === -1) {
        comma = end;
      }
      end += 1;
    }
    const name = value.slice(start + 4, comma === -1 ? end - 1 : comma).trim();
    const fallback = comma === -1 ? undefined : value.slice(comma + 1, end - 1);
    result += value.slice(index, start);
    index = end;
    const resolvedFallback =
      fallback === undefined
        ? undefined
        : substitute(fallback, sets, group, registered, depth + 1);
    if (!group.has(name)) {
      if (fallback !== undefined && resolvedFallback === undefined) {
        return undefined;
      }
      result +=
        fallback === undefined
          ? `var(${name})`
          : `var(${name},${resolvedFallback!.startsWith(" ") ? "" : " "}${resolvedFallback})`;
      continue;
    }
    changed = true;
    // Whether a declaration is important is not part of its value.
    const set = sets.get(name)?.replace(/\s*!important\s*$/, "");
    const replacement =
      set !== undefined
        ? substitute(set, sets, group, registered, depth + 1)
        : (registered.get(name)?.initialValue ?? resolvedFallback);
    if (replacement === undefined) {
      return undefined;
    }
    result += replacement;
  }
  return changed ? tidy(result) : result;
}

/** One space where substitution left several, outside quoted strings. */
function tidy(value: string): string {
  let result = "";
  let quote: string | undefined;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (quote !== undefined) {
      result += character;
      if (character === "\\") {
        index += 1;
        result += value[index] ?? "";
      } else if (character === quote) {
        quote = undefined;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      result += character;
    } else if (/\s/.test(character)) {
      if (!result.endsWith(" ") && !result.endsWith("(")) {
        result += " ";
      }
    } else {
      if ((character === "," || character === ")") && result.endsWith(" ")) {
        result = result.slice(0, -1);
      }
      result += character;
    }
  }
  return result.trim();
}

/**
 * A resolved value as a person would write it, drawing the same: constant
 * arithmetic is folded (`calc(2px + 0px)` is `2px`), a `box-shadow` loses
 * the layers that draw nothing (Tailwind's `0 0 #0000` placeholders for a
 * ring or a shadow the rule does not set), and a `transform` the members
 * that turn or skew by nothing. The composition is alone in its rule, so
 * nothing else reads what is left out.
 *
 * @param key - The declaration's style key.
 * @param value - Its resolved value.
 * @returns The value to write.
 * @example
 * asWritten('boxShadow', '0 0 #0000, 0 0 0 calc(2px + 0px) currentcolor');
 * // '0 0 0 2px currentcolor'
 */
export function asWritten(key: string, value: string): string {
  const important = /\s*!important\s*$/.exec(value)?.[0] ?? "";
  const body = foldConstantCalculations(
    important === "" ? value : value.slice(0, -important.length),
  );
  const written =
    key === "boxShadow" || key === "box-shadow"
      ? withoutEmptyLayers(body)
      : key === "transform"
        ? withoutNeutralMembers(body)
        : body;
  return `${written}${important === "" ? "" : " !important"}`;
}

/** A shadow list without the layers whose color is fully transparent. */
function withoutEmptyLayers(value: string): string {
  const layers = splitOutside(value, ",").map((layer) => layer.trim());
  if (layers.some((layer) => layer === "")) {
    return value;
  }
  const drawn = layers.filter(
    (layer) => !/(^|\s)(#0000|#00000000|transparent)$/.test(layer),
  );
  return drawn.length === 0 ? "none" : drawn.join(", ");
}

/** A transform list without the members that rotate or skew by nothing. */
function withoutNeutralMembers(value: string): string {
  const members = splitOutside(value, " ").filter((member) => member !== "");
  const kept = members.filter(
    (member) =>
      !/^(rotate[XYZ]?|skew[XY]?)\(0(deg|rad|turn|grad)?\)$/.test(member),
  );
  return kept.length === 0 || kept.length === members.length
    ? value
    : kept.join(" ");
}

/**
 * Replaces each `calc()` whose operands are all numbers by its result,
 * where the result has one unit and is exact: `calc(0.25rem * 4)` is
 * `1rem`, `calc(calc(1 / 2 * 100%) * -1)` is `-50%`. A `calc()` holding
 * anything else (a `var()`, two units) or dividing without end
 * (`calc(1.25 / 0.875)`) is left as written.
 */
function foldConstantCalculations(value: string): string {
  let result = "";
  let index = 0;
  while (index < value.length) {
    const start = value.indexOf("calc(", index);
    if (start === -1 || (start > 0 && /[\w-]/.test(value[start - 1]))) {
      const end = start === -1 ? value.length : start + 5;
      result += value.slice(index, end);
      index = end;
      continue;
    }
    let depth = 1;
    let end = start + 5;
    while (end < value.length && depth > 0) {
      depth += value[end] === "(" ? 1 : value[end] === ")" ? -1 : 0;
      end += 1;
    }
    const folded = evaluate(value.slice(start + 5, end - 1));
    // A result that six decimals do not hold exactly stays a calculation,
    // which a browser computes without rounding.
    const rounded =
      folded === undefined ? undefined : Number(folded.number.toFixed(6));
    result +=
      value.slice(index, start) +
      (folded === undefined ||
      rounded === undefined ||
      Math.abs(rounded - folded.number) > 1e-12
        ? value.slice(start, end)
        : `${rounded}${folded.unit}`);
    index = end;
  }
  return result;
}

/** A number with its unit; `''` for a plain number. */
interface Quantity {
  number: number;
  unit: string;
}

/** The result of a calculation over numbers alone, or `undefined`. */
function evaluate(expression: string): Quantity | undefined {
  const tokens = expression.match(
    /calc\(|\(|\)|\d*\.?\d+(?:[a-zA-Z]+|%)?|[-+*/]|\S/g,
  );
  if (tokens === null) {
    return undefined;
  }
  let position = 0;
  const primary = (): Quantity | undefined => {
    const token = tokens[position];
    if (token === "-" || token === "+") {
      position += 1;
      const operand = primary();
      return operand === undefined
        ? undefined
        : {
            number: token === "-" ? -operand.number : operand.number,
            unit: operand.unit,
          };
    }
    if (token === "(" || token === "calc(") {
      position += 1;
      const inner = sum();
      if (inner === undefined || tokens[position] !== ")") {
        return undefined;
      }
      position += 1;
      return inner;
    }
    const quantity = /^(\d*\.?\d+)([a-zA-Z]+|%)?$/.exec(token ?? "");
    if (quantity === null) {
      return undefined;
    }
    position += 1;
    return { number: Number(quantity[1]), unit: quantity[2] ?? "" };
  };
  const product = (): Quantity | undefined => {
    let left = primary();
    while (
      left !== undefined &&
      (tokens[position] === "*" || tokens[position] === "/")
    ) {
      const operator = tokens[position];
      position += 1;
      const right = primary();
      if (right === undefined) {
        return undefined;
      }
      if (operator === "*") {
        if (left.unit !== "" && right.unit !== "") {
          return undefined;
        }
        left = {
          number: left.number * right.number,
          unit: left.unit === "" ? right.unit : left.unit,
        };
      } else {
        if (right.unit !== "" || right.number === 0) {
          return undefined;
        }
        left = { number: left.number / right.number, unit: left.unit };
      }
    }
    return left;
  };
  function sum(): Quantity | undefined {
    let left = product();
    while (
      left !== undefined &&
      (tokens![position] === "+" || tokens![position] === "-")
    ) {
      const operator = tokens![position];
      position += 1;
      const right = product();
      if (right === undefined || right.unit !== left.unit) {
        return undefined;
      }
      left = {
        number:
          operator === "+"
            ? left.number + right.number
            : left.number - right.number,
        unit: left.unit,
      };
    }
    return left;
  }
  const result = sum();
  return result === undefined || position !== tokens.length
    ? undefined
    : result;
}
