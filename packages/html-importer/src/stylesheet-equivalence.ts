import { propertiesInteract } from "@js-template-engine/core/emitter";
import postcss from "postcss";
import selectorParser from "postcss-selector-parser";

import type { HtmlElement, HtmlNode } from "./html-tree";

/**
 * An independent check that two stylesheets style a piece of markup alike:
 * a cascade evaluation over the markup's elements, written without the
 * stylesheet loader, so it can check what the loader attached.
 */

/** An element of the markup with what selector matching reads. */
interface Subject {
  tag: string;
  classes: Set<string>;
  /**
   * The classes the element takes under a condition, as the html output
   * names them in the comments before it.
   */
  conditional: Set<string>;
  attributes: Map<string, string>;
  parent?: Subject;
  previous?: Subject;
  children: Subject[];
  index: number;
}

/** A state the markup can be in beyond the one it is written in. */
interface Scenario {
  /** Conditions that hold: a pseudo-class, an attribute test, an at-rule. */
  flags: ReadonlySet<string>;
  /** Classes added to elements, by element index. */
  added: ReadonlyMap<number, ReadonlySet<string>>;
  /** What the scenario is, for a message. */
  label: string;
}

type SelectorNode = selectorParser.Node;

/** One selector of a rule, ready to match. */
interface CompiledSelector {
  compounds: SelectorNode[][];
  combinators: string[];
  specificity: [number, number, number];
  pseudoElement: string;
}

/** One declaration with everything that decides whether it wins. */
interface Declaration {
  selector: CompiledSelector;
  /** The selector as written, for a message. */
  source: string;
  /** The classes and conditions the selector names. */
  names: ReadonlySet<string>;
  conditions: string[];
  layer: string | undefined;
  property: string;
  value: string;
  important: boolean;
  order: number;
}

/** A stylesheet as the cascade reads it. */
interface Sheet {
  declarations: Declaration[];
  layers: string[];
  passages: string[];
  flags: Set<string>;
  classes: Set<string>;
  properties: Set<string>;
}

const squeeze = (text: string): string =>
  text
    .replace(/\s+/g, " ")
    .replace(/\s*([{}:;,>+~()])\s*/g, "$1")
    .trim();

const GROUPING = new Set(["media", "supports", "container", "starting-style"]);
const FUNCTIONAL = new Set([":is", ":where", ":not", ":matches"]);

function subjectsOf(nodes: HtmlNode[]): Subject[] {
  const all: Subject[] = [];
  const visit = (children: HtmlNode[], parent?: Subject): Subject[] => {
    const siblings: Subject[] = [];
    let conditional = new Set<string>();
    for (const child of children) {
      if (child.kind === "comment") {
        const written = /^ if .*: .*\bclass="([^"]*)"/s.exec(child.value);
        for (const name of written?.[1].split(/\s+/) ?? []) {
          conditional.add(name);
        }
        continue;
      }
      if (
        child.kind !== "element" ||
        child.tag === "style" ||
        child.tag === "link"
      ) {
        continue;
      }
      const subject: Subject = {
        tag: child.tag.toLowerCase(),
        classes: new Set(
          (
            child.attributes.find((attribute) => attribute.name === "class")
              ?.value ?? ""
          )
            .split(/\s+/)
            .filter((name) => name !== "" && !name.includes("{")),
        ),
        attributes: new Map(
          child.attributes.map((attribute) => [
            attribute.name,
            attribute.value,
          ]),
        ),
        conditional,
        parent,
        previous: siblings[siblings.length - 1],
        children: [],
        index: all.length,
      };
      conditional = new Set();
      all.push(subject);
      siblings.push(subject);
      subject.children = visit((child as HtmlElement).children, subject);
    }
    return siblings;
  };
  visit(nodes);
  return all;
}

function maxSpecificity(
  selectors: selectorParser.Selector[],
): [number, number, number] {
  let best: [number, number, number] = [0, 0, 0];
  for (const selector of selectors) {
    const candidate = specificityOf(selector);
    if (compare(candidate, best) > 0) {
      best = candidate;
    }
  }
  return best;
}

function compare(left: number[], right: number[]): number {
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      return left[index] - right[index];
    }
  }
  return 0;
}

function specificityOf(
  selector: selectorParser.Selector,
): [number, number, number] {
  const total: [number, number, number] = [0, 0, 0];
  for (const node of selector.nodes) {
    if (node.type === "id") {
      total[0] += 1;
    } else if (node.type === "class" || node.type === "attribute") {
      total[1] += 1;
    } else if (node.type === "tag") {
      total[2] += 1;
    } else if (node.type === "pseudo") {
      if (node.value === ":where") {
        continue;
      }
      if (FUNCTIONAL.has(node.value) || node.value === ":has") {
        const inner = maxSpecificity(node.nodes);
        total[0] += inner[0];
        total[1] += inner[1];
        total[2] += inner[2];
      } else if (isPseudoElement(node)) {
        total[2] += 1;
      } else {
        total[1] += 1;
      }
    }
  }
  return total;
}

const LEGACY_PSEUDO_ELEMENTS = new Set([
  ":before",
  ":after",
  ":first-line",
  ":first-letter",
]);

function isPseudoElement(node: selectorParser.Pseudo): boolean {
  return node.value.startsWith("::") || LEGACY_PSEUDO_ELEMENTS.has(node.value);
}

function compile(selector: selectorParser.Selector): CompiledSelector {
  const compounds: SelectorNode[][] = [[]];
  const combinators: string[] = [];
  let pseudoElement = "";
  for (const node of selector.nodes) {
    if (node.type === "combinator") {
      combinators.push(node.value.trim() === "" ? " " : node.value.trim());
      compounds.push([]);
    } else if (node.type === "pseudo" && isPseudoElement(node)) {
      pseudoElement += squeeze(String(node)).replace(/^:(?!:)/, "::");
    } else if (node.type !== "comment") {
      compounds[compounds.length - 1].push(node);
    }
  }
  return {
    compounds,
    combinators,
    specificity: specificityOf(selector),
    pseudoElement,
  };
}

function attributeMatches(
  node: selectorParser.Attribute,
  subject: Subject,
): boolean {
  const found = subject.attributes.get(node.attribute);
  if (found === undefined) {
    return false;
  }
  const value = node.value ?? "";
  switch (node.operator) {
    case undefined:
      return true;
    case "=":
      return found === value;
    case "~=":
      return found.split(/\s+/).includes(value);
    case "|=":
      return found === value || found.startsWith(`${value}-`);
    case "^=":
      return value !== "" && found.startsWith(value);
    case "$=":
      return value !== "" && found.endsWith(value);
    case "*=":
      return value !== "" && found.includes(value);
    default:
      return false;
  }
}

function simpleMatches(
  node: SelectorNode,
  subject: Subject,
  scenario: Scenario,
): boolean {
  switch (node.type) {
    case "universal":
    case "nesting":
      return true;
    case "tag":
      return subject.tag === node.value.toLowerCase();
    case "id":
      return subject.attributes.get("id") === node.value;
    case "class":
      return (
        subject.classes.has(node.value) ||
        (scenario.added.get(subject.index)?.has(node.value) ?? false)
      );
    case "attribute":
      // The attribute a build marks one node with is that node's alone.
      return (
        attributeMatches(node, subject) ||
        (node.attribute !== "data-jte-node" &&
          scenario.flags.has(squeeze(String(node))))
      );
    case "pseudo": {
      if (FUNCTIONAL.has(node.value)) {
        const any = node.nodes.some((inner) =>
          selectorMatches(compile(inner), subject, scenario),
        );
        return node.value === ":not" ? !any : any;
      }
      return scenario.flags.has(squeeze(String(node)));
    }
    default:
      return false;
  }
}

function selectorMatches(
  selector: CompiledSelector,
  subject: Subject,
  scenario: Scenario,
  position = selector.compounds.length - 1,
): boolean {
  if (
    !selector.compounds[position].every((node) =>
      simpleMatches(node, subject, scenario),
    )
  ) {
    return false;
  }
  if (position === 0) {
    return true;
  }
  const next = (candidate: Subject | undefined): boolean =>
    candidate !== undefined &&
    selectorMatches(selector, candidate, scenario, position - 1);
  switch (selector.combinators[position - 1]) {
    case ">":
      return next(subject.parent);
    case "+":
      return next(subject.previous);
    case "~": {
      let sibling = subject.previous;
      while (sibling !== undefined) {
        if (next(sibling)) {
          return true;
        }
        sibling = sibling.previous;
      }
      return false;
    }
    default: {
      let ancestor = subject.parent;
      while (ancestor !== undefined) {
        if (next(ancestor)) {
          return true;
        }
        ancestor = ancestor.parent;
      }
      return false;
    }
  }
}

function readSheet(css: string): Sheet {
  const sheet: Sheet = {
    declarations: [],
    layers: [],
    passages: [],
    flags: new Set(),
    classes: new Set(),
    properties: new Set(),
  };
  let order = 0;
  let anonymous = 0;
  const declareLayer = (name: string): void => {
    if (!sheet.layers.includes(name)) {
      sheet.layers.push(name);
    }
  };
  const walk = (
    container: postcss.Container,
    conditions: string[],
    layer: string | undefined,
    parents: string[],
  ): void => {
    container.each((node) => {
      if (node.type === "atrule") {
        if (node.name === "layer") {
          const names =
            node.params.trim() === ""
              ? [`(anonymous ${(anonymous += 1)})`]
              : node.params.split(",").map((name) => name.trim());
          const full = names.map((name) =>
            layer === undefined ? name : `${layer}.${name}`,
          );
          full.forEach(declareLayer);
          if (node.nodes !== undefined) {
            walk(node, conditions, full[0], parents);
          }
        } else if (GROUPING.has(node.name) && node.nodes !== undefined) {
          const condition = squeeze(`@${node.name} ${node.params}`);
          sheet.flags.add(condition);
          walk(node, [...conditions, condition], layer, parents);
        } else {
          sheet.passages.push(squeeze(node.toString()));
        }
        return;
      }
      if (node.type !== "rule") {
        return;
      }
      // A nested rule's selector is read against its parent's.
      const selectors = node.selectors.flatMap((selector) =>
        parents.length === 0
          ? [selector]
          : [
              selector.includes("&")
                ? selector.replace(/&/g, `:is(${parents.join(",")})`)
                : `:is(${parents.join(",")}) ${selector}`,
            ],
      );
      const compiled: Array<{
        selector: CompiledSelector;
        source: string;
        names: Set<string>;
      }> = [];
      for (const selector of selectors) {
        try {
          const root = selectorParser().astSync(selector);
          for (const one of root.nodes) {
            const names = new Set<string>(conditions);
            one.walk((inner) => {
              if (inner.type === "class") {
                sheet.classes.add(inner.value);
                names.add(`.${inner.value}`);
              } else if (inner.type === "attribute") {
                sheet.flags.add(squeeze(String(inner)));
                names.add(squeeze(String(inner)));
              } else if (
                inner.type === "pseudo" &&
                !FUNCTIONAL.has(inner.value) &&
                !isPseudoElement(inner)
              ) {
                sheet.flags.add(squeeze(String(inner)));
                names.add(squeeze(String(inner)));
              }
            });
            compiled.push({
              selector: compile(one),
              source: squeeze(String(one)),
              names,
            });
          }
        } catch {
          sheet.passages.push(squeeze(node.toString()));
        }
      }
      for (const { selector, source, names } of compiled) {
        order += 1;
        node.each((child) => {
          if (child.type !== "decl") {
            return;
          }
          sheet.properties.add(child.prop);
          sheet.declarations.push({
            selector,
            source: [
              ...(layer === undefined
                ? []
                : [
                    layer.startsWith("(anonymous")
                      ? "@layer"
                      : `@layer ${layer}`,
                  ]),
              ...conditions,
              source,
            ].join(" "),
            names,
            conditions,
            layer,
            property: child.prop,
            value: squeeze(child.value),
            important: child.important === true,
            order: (order += 1),
          });
        });
      }
      if (
        node.some((child) => child.type === "rule" || child.type === "atrule")
      ) {
        walk(node, conditions, layer, selectors);
      }
    });
  };
  walk(postcss.parse(css), [], undefined, []);
  return sheet;
}

/** A declaration an element's own `style` attribute makes. */
export interface InlineDeclaration {
  property: string;
  value: string;
  important: boolean;
}

/** The winner of one property on one element, in one scenario. */
interface Winner {
  value: string;
  /** Where the winning declaration is written. */
  source: string;
}

/** The properties each property of the stylesheets can decide. */
function interactions(properties: ReadonlySet<string>): Map<string, string[]> {
  const list = [...properties];
  return new Map(
    list.map((property) => [
      property,
      list.filter(
        (other) =>
          other === property ||
          (!property.startsWith("--") &&
            !other.startsWith("--") &&
            propertiesInteract(property, other)),
      ),
    ]),
  );
}

/** A declaration that reaches a property of an element. */
interface Reaching {
  priority: number[];
  value: string;
  source: string;
  /** Whether it sets the property itself, not one that interacts with it. */
  own: boolean;
}

/**
 * What decides each property on each element, in one scenario: the
 * declaration of the property that wins, followed by every declaration of
 * an interacting property that outranks it, in order, since a shorthand
 * written after a longhand overrides it.
 */
function evaluate(
  sheet: Sheet,
  subjects: readonly Subject[],
  scenario: Scenario,
  covered: ReadonlyMap<string, string[]>,
  inline?: ReadonlyMap<number, readonly InlineDeclaration[]>,
): Map<string, Winner> {
  const reaching = new Map<string, Reaching[]>();
  const offer = (key: string, entry: Reaching): void => {
    const list = reaching.get(key);
    if (list === undefined) {
      reaching.set(key, [entry]);
    } else {
      list.push(entry);
    }
  };
  for (const declaration of sheet.declarations) {
    if (!declaration.conditions.every((flag) => scenario.flags.has(flag))) {
      continue;
    }
    const layerRank =
      declaration.layer === undefined
        ? sheet.layers.length
        : sheet.layers.indexOf(declaration.layer);
    const priority = [
      declaration.important ? 1 : 0,
      0,
      declaration.important ? -layerRank : layerRank,
      ...declaration.selector.specificity,
      declaration.order,
    ];
    const value = `${declaration.property}: ${declaration.value}${declaration.important ? " !important" : ""}`;
    for (const subject of subjects) {
      if (!selectorMatches(declaration.selector, subject, scenario)) {
        continue;
      }
      for (const property of covered.get(declaration.property) ?? []) {
        offer(
          `${subject.index}|${declaration.selector.pseudoElement}|${property}`,
          {
            priority,
            value,
            source: declaration.source,
            own: property === declaration.property,
          },
        );
      }
    }
  }
  // An element's own style attribute outranks every rule of its importance.
  for (const subject of subjects) {
    (inline?.get(subject.index) ?? []).forEach((declaration, order) => {
      const priority = [declaration.important ? 1 : 0, 1, 0, 0, 0, 0, order];
      const value = `${declaration.property}: ${squeeze(declaration.value)}${declaration.important ? " !important" : ""}`;
      for (const property of covered.get(declaration.property) ?? [
        declaration.property,
      ]) {
        offer(`${subject.index}||${property}`, {
          priority,
          value,
          source: "the style attribute",
          own: property === declaration.property,
        });
      }
    });
  }
  const winners = new Map<string, Winner>();
  for (const [key, list] of reaching) {
    list.sort((left, right) => compare(left.priority, right.priority));
    let from = 0;
    list.forEach((entry, index) => {
      if (entry.own) {
        from = index;
      }
    });
    const deciding = list.slice(from);
    winners.set(key, {
      value: [...new Set(deciding.map((entry) => entry.value))].join(", then "),
      source: deciding[deciding.length - 1].source,
    });
  }
  return winners;
}

const describe = (subject: Subject): string =>
  `<${subject.tag}${[...subject.classes].map((name) => `.${name}`).join("")}>`;

/** How many selector matches a comparison may spend. */
const MATCH_BUDGET = 40_000_000;

/** One thing two stylesheets do differently. */
export interface StylesheetDifference {
  /** The difference, as a sentence. */
  message: string;
  /**
   * The element it shows on, by its position among the markup's elements
   * in document order; absent for a difference of the stylesheets as text.
   */
  element?: number;
  /** Where the declaration that wins in the build is written. */
  winner?: string;
}

/** What {@link compareStylesheets} found. */
export interface StylesheetComparison {
  /** What differs, at most ten; none when the two are equivalent. */
  differences: StylesheetDifference[];
  /**
   * How many of the states the comparison would look at it did not, since
   * the component is too large to look at all of them. Above zero, the two
   * stylesheets are not known to be equivalent.
   */
  unchecked: number;
  /** How many states it looked at. */
  checked: number;
}

/**
 * Compares two stylesheets by what they do to a piece of markup: the value
 * each property takes on each element, at rest and in the states the
 * stylesheets name. A state is a pseudo-class, an attribute test or an
 * at-rule's condition holding, alone, in pairs and all together, or a
 * class added to an element, alone and in pairs on one element, each under
 * no condition, under each condition its rules name, and under all: a
 * class the markup gives an element under a condition on that element, and
 * a class the markup places nowhere on any element. What is not a rule
 * (`@font-face`, `@keyframes`) is compared as text, and every declaration
 * of one stylesheet must be in the other.
 *
 * Which properties decide one another (a shorthand and its longhands,
 * `border-top` and `border-color`) is the engine's own answer. Values are
 * compared as written.
 *
 * @param expected - The stylesheet as authored.
 * @param actual - The stylesheet a build writes.
 * @param markup - The markup both style.
 * @param inline - The declarations of each element's own `style`
 *   attribute in the authored markup, by the element's position: they take
 *   part on the authored side, with the priority an inline style has.
 * @param authoredAttributes - Attributes the authored markup gives an
 *   element in place of the built markup's, by the element's position, a
 *   value of `undefined` for one it does not have: the authored stylesheet
 *   is matched against them, so a rule keyed on an attribute the build
 *   writes differently is matched where the input had it.
 * @returns What differs, and how much was not looked at.
 *
 * @example
 * compareStylesheets('.a { color: red } .b { color: blue }', '.b { color: blue } .a { color: red }', parseHtml('<p class="a b"></p>').nodes).differences[0].message;
 * // "<p.a.b> takes 'color: blue' from the stylesheet and 'color: red' from the build, as written"
 */
export function compareStylesheets(
  expected: string,
  actual: string,
  markup: HtmlNode[],
  inline?: ReadonlyMap<number, readonly InlineDeclaration[]>,
  authoredAttributes?: ReadonlyMap<
    number,
    ReadonlyMap<string, string | undefined>
  >,
): StylesheetComparison {
  if (
    squeeze(expected) === squeeze(actual) &&
    (inline?.size ?? 0) === 0 &&
    (authoredAttributes?.size ?? 0) === 0
  ) {
    return { differences: [], checked: 0, unchecked: 0 };
  }
  const differences: StylesheetDifference[] = [];
  const first = readSheet(expected);
  const second = readSheet(actual);
  const subjects = subjectsOf(markup);
  // The same elements as the authored markup gives their attributes.
  const authoredSubjects =
    (authoredAttributes?.size ?? 0) === 0 ? subjects : subjectsOf(markup);
  for (const [index, attributes] of authoredAttributes ?? []) {
    const subject = authoredSubjects[index];
    for (const [name, value] of subject === undefined ? [] : attributes) {
      if (value === undefined) {
        subject.attributes.delete(name);
      } else {
        subject.attributes.set(name, value);
      }
    }
  }

  const passages = (sheet: Sheet): string[] =>
    [...new Set(sheet.passages)].sort();
  const firstPassages = passages(first);
  const secondPassages = passages(second);
  for (const passage of firstPassages) {
    if (!secondPassages.includes(passage)) {
      differences.push({
        message: `'${passage.slice(0, 80)}' is in the stylesheet and not in the build`,
      });
    }
  }
  for (const passage of secondPassages) {
    if (!firstPassages.includes(passage)) {
      differences.push({
        message: `'${passage.slice(0, 80)}' is in the build and not in the stylesheet`,
      });
    }
  }
  const written = (sheet: Sheet): Set<string> =>
    new Set(
      sheet.declarations.map((declaration) =>
        `${[...declaration.conditions].join(" ")} ${declaration.property}: ${declaration.value}${declaration.important ? " !important" : ""}`.trim(),
      ),
    );
  const firstWritten = written(first);
  for (const subject of subjects) {
    for (const declaration of inline?.get(subject.index) ?? []) {
      firstWritten.add(
        `${declaration.property}: ${squeeze(declaration.value)}${declaration.important ? " !important" : ""}`.trim(),
      );
    }
  }
  const secondWritten = written(second);
  for (const declaration of firstWritten) {
    if (!secondWritten.has(declaration)) {
      differences.push({
        message: `'${declaration}' is in the stylesheet and not in the build`,
      });
    }
  }
  for (const declaration of secondWritten) {
    if (!firstWritten.has(declaration)) {
      differences.push({
        message: `'${declaration}' is in the build and not in the stylesheet`,
      });
    }
  }

  const flags = [...new Set([...first.flags, ...second.flags])];
  const classes = [...new Set([...first.classes, ...second.classes])];
  const properties = new Set([...first.properties, ...second.properties]);
  for (const declarations of inline?.values() ?? []) {
    for (const declaration of declarations) {
      properties.add(declaration.property);
    }
  }
  const covered = interactions(properties);
  const declarations = [...first.declarations, ...second.declarations];
  const none: Scenario["added"] = new Map();
  const everything = new Set(flags);

  /** The elements a class added to one element can restyle. */
  const reach = (subject: Subject): Subject[] => {
    const reached: Subject[] = [];
    const visit = (one: Subject): void => {
      reached.push(one);
      one.children.forEach(visit);
    };
    visit(subject);
    const siblings = subject.parent?.children ?? [];
    siblings.slice(siblings.indexOf(subject) + 1).forEach(visit);
    return reached.length === 0 ? [subject] : reached;
  };
  /** The conditions the rules of some classes name beside them. */
  const conditionsOf = (names: string[]): string[] => [
    ...new Set(
      declarations
        .filter((declaration) =>
          names.some((name) => declaration.names.has(`.${name}`)),
        )
        .flatMap((declaration) =>
          [...declaration.names].filter((name) => !name.startsWith(".")),
        ),
    ),
  ];

  interface Planned extends Scenario {
    subjects: readonly Subject[];
  }
  const scenarios: Planned[] = [
    { flags: new Set(), added: none, label: "as written", subjects },
    ...flags.map((flag) => ({
      flags: new Set([flag]),
      added: none,
      label: `with ${flag}`,
      subjects,
    })),
    ...flags.flatMap((flag, index) =>
      flags.slice(index + 1).map((other) => ({
        flags: new Set([flag, other]),
        added: none,
        label: `with ${flag} and ${other}`,
        subjects,
      })),
    ),
    { flags: everything, added: none, label: "with every state", subjects },
  ];
  // A class the markup gives an element, always or under a condition, is
  // that element's; any other class of the stylesheets could be added to
  // any element.
  const placed = new Set(
    subjects.flatMap((subject) => [...subject.classes, ...subject.conditional]),
  );
  const states = (names: string[]): Array<[ReadonlySet<string>, string]> => [
    [new Set<string>(), ""],
    ...conditionsOf(names).map(
      (flag) => [new Set([flag]), ` and ${flag}`] as [Set<string>, string],
    ),
    [everything, " and every state"],
  ];
  const pairs: Planned[] = [];
  for (const subject of subjects) {
    const absent = classes.filter(
      (name) =>
        !subject.classes.has(name) &&
        (subject.conditional.has(name) || !placed.has(name)),
    );
    const reached = reach(subject);
    for (const name of absent) {
      for (const [state, label] of states([name])) {
        scenarios.push({
          flags: state,
          added: new Map([[subject.index, new Set([name])]]),
          label: `with .${name} on ${describe(subject)}${label}`,
          subjects: reached,
        });
      }
    }
    absent.forEach((name, index) => {
      for (const other of absent.slice(index + 1)) {
        for (const [state, label] of states([name, other])) {
          pairs.push({
            flags: state,
            added: new Map([[subject.index, new Set([name, other])]]),
            label: `with .${name} and .${other} on ${describe(subject)}${label}`,
            subjects: reached,
          });
        }
      }
    });
  }
  scenarios.push(...pairs);

  // One difference is reported for each property of each element, in the
  // first state that shows it.
  const reported = new Set<string>();
  let spent = 0;
  let checked = 0;
  for (const scenario of scenarios) {
    if (differences.length >= 10) {
      break;
    }
    spent += scenario.subjects.length * declarations.length;
    if (spent > MATCH_BUDGET) {
      break;
    }
    checked += 1;
    const one = evaluate(
      first,
      scenario.subjects.map((subject) => authoredSubjects[subject.index]),
      scenario,
      covered,
      inline,
    );
    const other = evaluate(second, scenario.subjects, scenario, covered);
    for (const key of new Set([...one.keys(), ...other.keys()])) {
      if (one.get(key)?.value === other.get(key)?.value || reported.has(key)) {
        continue;
      }
      reported.add(key);
      const [index, pseudoElement] = key.split("|");
      const winner = other.get(key);
      differences.push({
        message: `${describe(subjects[Number(index)])}${pseudoElement} takes '${one.get(key)?.value ?? "nothing"}' from ${one.get(key)?.source === "the style attribute" ? "its style attribute" : "the stylesheet"} and '${winner?.value ?? "nothing"}' from the build, ${scenario.label}`,
        element: Number(index),
        ...(winner === undefined ? {} : { winner: winner.source }),
      });
      break;
    }
  }
  return {
    differences: differences.slice(0, 10),
    checked,
    unchecked: differences.length >= 10 ? 0 : scenarios.length - checked,
  };
}
