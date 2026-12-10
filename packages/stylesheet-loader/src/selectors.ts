import selectorParser from "postcss-selector-parser";

/** What a simple selector of a compound is. */
export type SimpleSelectorKind =
  | "class"
  | "type"
  | "id"
  | "attribute"
  | "pseudo-class"
  | "pseudo-element"
  | "nesting";

/** One simple selector of a compound, such as `.card`, `:hover` or `[open]`. */
export interface SimpleSelector {
  kind: SimpleSelectorKind;
  /** The selector as written, with its whitespace normalized. */
  text: string;
  /** For a class: its name, without the dot. */
  name?: string;
}

/** One complex selector split at its subject. */
export interface SubjectSelector {
  /**
   * Everything before the subject compound, its trailing combinator
   * included: `'.card--large '`, `'.group:hover > '`, or `''`.
   */
  context: string;
  /** The simple selectors of the subject, the rightmost compound, in order. */
  subject: SimpleSelector[];
}

/** A selector's specificity: ids, then classes, then types. */
export type Specificity = readonly [number, number, number];

/** The pseudo-elements CSS also accepts with one colon. */
const SINGLE_COLON_PSEUDO_ELEMENTS = new Set([
  ":before",
  ":after",
  ":first-line",
  ":first-letter",
]);

/** The pseudo-classes that take the specificity of their heaviest argument. */
const ARGUMENT_SPECIFICITY = new Set([
  ":is",
  ":not",
  ":has",
  ":matches",
  ":-webkit-any",
  ":-moz-any",
]);

/**
 * Normalizes a simple selector's whitespace: runs collapse to one space and
 * the spaces just inside parentheses go.
 */
function normalizeText(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")");
}

function kindOf(node: selectorParser.Node): SimpleSelectorKind {
  switch (node.type) {
    case "class":
      return "class";
    case "id":
      return "id";
    case "attribute":
      return "attribute";
    case "nesting":
      return "nesting";
    case "pseudo":
      return node.value.startsWith("::") ||
        SINGLE_COLON_PSEUDO_ELEMENTS.has(node.value.toLowerCase())
        ? "pseudo-element"
        : "pseudo-class";
    default:
      return "type";
  }
}

function simpleSelectorOf(node: selectorParser.Node): SimpleSelector {
  const kind = kindOf(node);
  return {
    kind,
    text: normalizeText(String(node)),
    ...(kind === "class" ? { name: node.value } : {}),
  };
}

function combinatorText(node: selectorParser.Node): string {
  const value = String(node).trim();
  return value === "" ? " " : ` ${value} `;
}

/** The one complex selector a string holds, as the parser reads it. */
function parseComplex(selector: string): selectorParser.Selector {
  const root = selectorParser().astSync(selector);
  const first = root.first;
  if (root.length !== 1 || first === undefined) {
    throw new Error(`'${selector}' is not one selector`);
  }
  return first;
}

/** A complex selector's compounds, each with the combinator that follows it. */
function compoundsOf(
  selector: selectorParser.Selector,
): { nodes: selectorParser.Node[]; combinator: string }[] {
  const compounds: { nodes: selectorParser.Node[]; combinator: string }[] = [
    { nodes: [], combinator: "" },
  ];
  selector.each((node) => {
    if (node.type === "comment") {
      return;
    }
    if (node.type === "combinator") {
      compounds[compounds.length - 1].combinator = combinatorText(node);
      compounds.push({ nodes: [], combinator: "" });
    } else {
      compounds[compounds.length - 1].nodes.push(node);
    }
  });
  return compounds;
}

/**
 * Splits one complex selector at its subject, the rightmost compound.
 *
 * @param selector - One complex selector, without a top-level comma.
 * @returns The context before the subject and the subject's simple selectors.
 *
 * @example
 * splitSubject('.card--large > .card__title:hover');
 * // { context: '.card--large > ', subject: [.card__title, :hover] }
 */
export function splitSubject(selector: string): SubjectSelector {
  const compounds = compoundsOf(parseComplex(selector));
  const subject = compounds[compounds.length - 1];
  return {
    context: compounds
      .slice(0, -1)
      .map(
        (compound) =>
          compound.nodes.map((node) => normalizeText(String(node))).join("") +
          compound.combinator,
      )
      .join(""),
    subject: subject.nodes.map(simpleSelectorOf),
  };
}

/** A complex selector split at the rightmost compound that holds a class. */
export interface ReachingSelector extends SubjectSelector {
  /**
   * What follows that compound, from the combinator after it on:
   * `' > :first-child'`, `' > * + *'`.
   */
  reach: string;
  /** How many compounds follow that compound. */
  following: number;
}

/**
 * Whether a selector holds a naming token: `:--part(`, `:--modifier(` or
 * `:--state(`.
 *
 * @param selector - A selector.
 * @returns Whether a token stands in it.
 *
 * @example
 * holdsNamingToken('.card:--modifier(dense)'); // true
 */
export function holdsNamingToken(selector: string): boolean {
  return /:--(?:part|modifier|state)\(/.test(selector);
}

/**
 * Whether a selector holds the nesting selector `&`. In a rule at the top
 * of a stylesheet, `&` stands for the component's root.
 *
 * @param selector - A selector.
 * @returns Whether `&` stands in it; `false` for a selector that does not
 *   parse.
 *
 * @example
 * holdsNestingSelector('&:hover'); // true
 * holdsNestingSelector('[title="&"]'); // false
 */
export function holdsNestingSelector(selector: string): boolean {
  if (!selector.includes("&")) {
    return false;
  }
  let found = false;
  try {
    selectorParser()
      .astSync(selector)
      .walkNesting(() => {
        found = true;
      });
  } catch {
    return false;
  }
  return found;
}

/**
 * Splits a complex selector at one of its compounds, counted from the end.
 *
 * @param selector - One complex selector, without a top-level comma.
 * @param following - How many compounds follow the compound to split at.
 * @returns The context before that compound, its simple selectors and what
 *   follows it; `undefined` for a selector with fewer compounds.
 *
 * @example
 * splitAtCompound('.card:--part(list) > :first-child', 1);
 * // { context: '', subject: [.card, :--part(list)], reach: ' > :first-child' }
 */
export function splitAtCompound(
  selector: string,
  following: number,
): ReachingSelector | undefined {
  const compounds = compoundsOf(parseComplex(selector));
  const index = compounds.length - 1 - following;
  return index < 0 ? undefined : reachingAt(compounds, index);
}

function reachingAt(
  compounds: ReturnType<typeof compoundsOf>,
  index: number,
): ReachingSelector {
  const text = (compound: (typeof compounds)[number]): string =>
    compound.nodes.map((node) => normalizeText(String(node))).join("");
  const last = index === compounds.length - 1;
  return {
    context: compounds
      .slice(0, index)
      .map((compound) => text(compound) + compound.combinator)
      .join(""),
    subject: compounds[index].nodes.map(simpleSelectorOf),
    reach: last
      ? ""
      : compounds[index].combinator +
        compounds
          .slice(index + 1)
          .map((compound) => text(compound) + compound.combinator)
          .join(""),
    following: compounds.length - 1 - index,
  };
}

/**
 * Splits a complex selector whose subject holds no class at the rightmost
 * compound before it that does, the compound the rule reaches from:
 * `.list > :first-child` reaches the first child from `.list`.
 *
 * @param selector - One complex selector, without a top-level comma.
 * @returns The context before that compound, its simple selectors and what
 *   follows it; `undefined` when no compound before the subject holds a
 *   class.
 *
 * @example
 * splitAtReach('.card--large .card__list > :first-child');
 * // { context: '.card--large ', subject: [.card__list], reach: ' > :first-child' }
 */
export function splitAtReach(selector: string): ReachingSelector | undefined {
  const compounds = compoundsOf(parseComplex(selector));
  for (let index = compounds.length - 2; index >= 0; index -= 1) {
    if (compounds[index].nodes.some((node) => node.type === "class")) {
      return reachingAt(compounds, index);
    }
  }
  return undefined;
}

/**
 * Writes a complex selector in one canonical form, so two spellings of one
 * selector compare equal: whitespace is normalized, and inside each compound
 * the simple selectors before the first pseudo-element are sorted, the type
 * selector first. Sorting them changes neither what the compound matches nor
 * its specificity.
 *
 * @param selector - One complex selector.
 * @returns Its canonical spelling.
 *
 * @example
 * canonicalSelector('.card--large.card:hover'); // '.card.card--large:hover'
 */
export function canonicalSelector(selector: string): string {
  return compoundsOf(parseComplex(selector))
    .map((compound) => {
      const simple = compound.nodes.map(simpleSelectorOf);
      const pseudoElementIndex = simple.findIndex(
        (part) => part.kind === "pseudo-element",
      );
      const sortable =
        pseudoElementIndex === -1
          ? simple
          : simple.slice(0, pseudoElementIndex);
      const fixed =
        pseudoElementIndex === -1 ? [] : simple.slice(pseudoElementIndex);
      const types = sortable.filter((part) => part.kind === "type");
      const others = sortable
        .filter((part) => part.kind !== "type")
        .map((part) => part.text)
        .sort();
      return (
        [
          ...types.map((part) => part.text),
          ...others,
          ...fixed.map((part) => part.text),
        ].join("") + compound.combinator
      );
    })
    .join("");
}

function addSpecificity(
  first: Specificity,
  second: Specificity,
): [number, number, number] {
  return [first[0] + second[0], first[1] + second[1], first[2] + second[2]];
}

function compareSpecificity(first: Specificity, second: Specificity): number {
  return (
    first[0] - second[0] || first[1] - second[1] || first[2] - second[2] || 0
  );
}

function specificityOfNodes(
  container: selectorParser.Container<string | undefined>,
): Specificity {
  let total: [number, number, number] = [0, 0, 0];
  container.each((node) => {
    switch (node.type) {
      case "id":
        total = addSpecificity(total, [1, 0, 0]);
        break;
      case "class":
      case "attribute":
        total = addSpecificity(total, [0, 1, 0]);
        break;
      case "tag":
        total = addSpecificity(total, [0, 0, 1]);
        break;
      case "pseudo": {
        const name = node.value.toLowerCase();
        if (kindOf(node) === "pseudo-element") {
          total = addSpecificity(total, [0, 0, 1]);
        } else if (name === ":where") {
          break;
        } else if (ARGUMENT_SPECIFICITY.has(name)) {
          let heaviest: Specificity = [0, 0, 0];
          node.each((argument) => {
            const own = specificityOfNodes(argument);
            if (compareSpecificity(own, heaviest) > 0) {
              heaviest = own;
            }
          });
          total = addSpecificity(total, heaviest);
        } else {
          total = addSpecificity(total, [0, 1, 0]);
        }
        break;
      }
      default:
        break;
    }
  });
  return total;
}

/**
 * Computes a complex selector's specificity. `:where()` adds nothing;
 * `:is()`, `:not()` and `:has()` add their heaviest argument's; any other
 * pseudo-class counts as a class.
 *
 * @param selector - One complex selector.
 * @returns Its specificity as ids, classes and types.
 *
 * @example
 * specificityOf('a.card:hover'); // [0, 2, 1]
 */
export function specificityOf(selector: string): Specificity {
  return specificityOfNodes(parseComplex(selector));
}

/**
 * Whether two specificities are the same.
 *
 * @param first - One specificity.
 * @param second - The other.
 * @returns Whether every part is equal.
 */
export function sameSpecificity(
  first: Specificity,
  second: Specificity,
): boolean {
  return compareSpecificity(first, second) === 0;
}

/** Whether a complex selector holds a combinator. */
function hasCombinator(selector: selectorParser.Selector): boolean {
  return selector.some((node) => node.type === "combinator");
}

/** Whether a complex selector's first simple selector is a type selector. */
function startsWithType(selector: selectorParser.Selector): boolean {
  const first = selector.nodes.find((node) => node.type !== "comment");
  return first?.type === "tag" || first?.type === "universal";
}

/**
 * Resolves one nested selector against its parent rule's selectors, by the
 * CSS Nesting rules. A selector without `&` is relative to the parent
 * (`.title` reads `& .title`, `> .title` reads `& > .title`). `&` stands for
 * `:is(<parent list>)`; it is written without the wrapper where that changes
 * neither what matches nor the specificity: the parent selectors all have
 * one specificity, and each either is one compound or stands at the very
 * start of the nested selector. A parent list then gives one selector per
 * parent.
 *
 * @param parents - The parent rule's selectors, already resolved.
 * @param nested - One selector of the nested rule.
 * @returns The resolved selectors.
 *
 * @example
 * resolveNestedSelector(['.card'], '&:hover'); // ['.card:hover']
 * resolveNestedSelector(['.card', '#hero'], '& .title');
 * // [':is(.card, #hero) .title']
 */
export function resolveNestedSelector(
  parents: readonly string[],
  nested: string,
): string[] {
  let selector = nested.trim();
  let parsed = parseComplex(selector);
  let references: selectorParser.Node[] = [];
  parsed.walkNesting((node) => {
    references.push(node);
  });
  if (references.length === 0) {
    selector = `& ${selector}`;
    parsed = parseComplex(selector);
    references = [];
    parsed.walkNesting((node) => {
      references.push(node);
    });
  }
  const topLevel = parsed.nodes.filter((node) => node.type !== "comment");
  const leadsSelector =
    references.length === 1 && topLevel[0] === references[0];
  const startsCompound = references.every((reference) => {
    if (reference.parent !== parsed) {
      return false;
    }
    const previous = reference.prev();
    return previous === undefined || previous.type === "combinator";
  });
  const parentSelectors = parents.map((parent) => parseComplex(parent));
  const substitutes = (parent: selectorParser.Selector): boolean =>
    hasCombinator(parent)
      ? leadsSelector
      : startsCompound || !startsWithType(parent);
  const specificities = parents.map(specificityOf);
  const plain =
    parentSelectors.every(substitutes) &&
    specificities.every((specificity) =>
      sameSpecificity(specificity, specificities[0]),
    );
  const replace = (replacement: string): string => {
    let resolved = selector;
    for (const reference of [...references].sort(
      (first, second) => second.sourceIndex - first.sourceIndex,
    )) {
      resolved =
        resolved.slice(0, reference.sourceIndex) +
        replacement +
        resolved.slice(reference.sourceIndex + 1);
    }
    return resolved;
  };
  return plain
    ? parents.map((parent) => replace(parent.trim()))
    : [replace(`:is(${parents.map((parent) => parent.trim()).join(", ")})`)];
}

/** The places of `&` in a selector, outside strings and attribute selectors. */
function referencesIn(selector: string): number[] {
  const places: number[] = [];
  let quote: string | undefined;
  let brackets = 0;
  for (let index = 0; index < selector.length; index += 1) {
    const character = selector[index];
    if (quote !== undefined) {
      if (character === "\\") {
        index += 1;
      } else if (character === quote) {
        quote = undefined;
      }
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "[") {
      brackets += 1;
    } else if (character === "]") {
      brackets -= 1;
    } else if (character === "&" && brackets === 0) {
      places.push(index);
    }
  }
  return places;
}

/**
 * Resolves one nested selector against its parent rule's selectors, as Sass
 * does: each `&` is the parent selector as written, a suffix joined to it
 * (`&__title`) included, and a selector without `&` is a descendant of the
 * parent (`.title` reads `& .title`, `> .title` reads `& > .title`). A
 * parent list gives one selector per parent.
 *
 * @param parents - The parent rule's selectors, already resolved.
 * @param nested - One selector of the nested rule.
 * @returns The resolved selectors.
 *
 * @example
 * resolveSassSelector(['.card'], '&__title:hover'); // ['.card__title:hover']
 * resolveSassSelector(['.a', '.b'], '> li'); // ['.a > li', '.b > li']
 */
export function resolveSassSelector(
  parents: readonly string[],
  nested: string,
): string[] {
  const selector = nested.trim();
  const places = referencesIn(selector);
  return parents.map((parent) => {
    const written = parent.trim();
    if (places.length === 0) {
      return `${written} ${selector}`;
    }
    let resolved = selector;
    for (const place of [...places].reverse()) {
      resolved = resolved.slice(0, place) + written + resolved.slice(place + 1);
    }
    return resolved;
  });
}
