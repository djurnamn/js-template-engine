import { Window } from "happy-dom";
import postcss, { type AtRule, type Container, type Rule } from "postcss";

/*
 * A cascade evaluator for the tests, written without the writer: which
 * declaration each property takes on each element of a document built from
 * the stylesheet's own classes, under each combination of its at-rule
 * conditions. Two stylesheets with the same answer style every such element
 * alike. It knows nothing of how the writer orders rules: `@media all` is a
 * condition that holds, a layer ranks by where it is first named, and a
 * shorthand sets its longhands.
 */

/** The longhands a shorthand sets, for the shorthands the tests use. */
const SIDES = ["top", "right", "bottom", "left"];
const LONGHANDS: Record<string, string[]> = {
  margin: SIDES.map((side) => `margin-${side}`),
  padding: SIDES.map((side) => `padding-${side}`),
  inset: SIDES,
  border: SIDES.flatMap((side) =>
    ["width", "style", "color"].map((part) => `border-${side}-${part}`),
  ),
  "border-width": SIDES.map((side) => `border-${side}-width`),
  "border-color": SIDES.map((side) => `border-${side}-color`),
  "border-style": SIDES.map((side) => `border-${side}-style`),
  "border-radius": [
    "border-top-left-radius",
    "border-top-right-radius",
    "border-bottom-right-radius",
    "border-bottom-left-radius",
  ],
  font: [
    "font-style",
    "font-weight",
    "font-size",
    "line-height",
    "font-family",
  ],
  columns: ["column-width", "column-count"],
  "word-wrap": ["overflow-wrap"],
  "-webkit-text-stroke": [
    "-webkit-text-stroke-width",
    "-webkit-text-stroke-color",
  ],
  "mask-border": ["mask-border-source", "mask-border-width"],
  background: ["background-color", "background-image"],
  gap: ["row-gap", "column-gap"],
  overflow: ["overflow-x", "overflow-y"],
  flex: ["flex-grow", "flex-shrink", "flex-basis"],
  outline: ["outline-width", "outline-style", "outline-color"],
  "text-decoration": [
    "text-decoration-line",
    "text-decoration-style",
    "text-decoration-color",
  ],
  "place-items": ["align-items", "justify-items"],
  transition: ["transition-property", "transition-duration"],
  animation: ["animation-name", "animation-duration"],
};

/** The pseudo-classes that depend on what the user does, or on a form's state. */
const STATE_PSEUDO =
  /:(?:hover|focus-visible|focus-within|focus|active|disabled|enabled|checked|visited|link|target|placeholder-shown|invalid|valid|required|optional|read-only|read-write|indeterminate|default|fullscreen|any-link)(?![\w-])/g;

/** One style rule with what surrounds it. */
interface CascadeRule {
  selector: string;
  /** The conditions that must hold, each an at-rule's name and prelude. */
  conditions: { name: string; prelude: string }[];
  layer: string | undefined;
  declarations: { property: string; value: string; important: boolean }[];
  order: number;
}

/** A selector's specificity: ids, then classes, then types. */
function specificity(selector: string): number {
  // `:where()` adds nothing; `:is()`, `:not()` and `:has()` add what they hold.
  let counted = selector;
  for (let previous = ""; previous !== counted; ) {
    previous = counted;
    counted = counted.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, "");
  }
  counted = counted.replace(/:(?:is|not|has)\(/g, "(");
  const ids = (counted.match(/#[\w-]+/g) ?? []).length;
  const attributes = (counted.match(/\[[^\]]*\]/g) ?? []).length;
  const withoutAttributes = counted.replace(/\[[^\]]*\]/g, " ");
  const classes = (withoutAttributes.match(/\.(?:\\.|[\w-])+/g) ?? []).length;
  const pseudoElements = (withoutAttributes.match(/::[\w-]+/g) ?? []).length;
  const pseudoClasses = (
    withoutAttributes.replace(/::[\w-]+/g, " ").match(/:[\w-]+/g) ?? []
  ).length;
  const types = (
    withoutAttributes
      .replace(/[#.](?:\\.|[\w-])+|::?[\w-]+|[()>+~*,]/g, " ")
      .match(/[a-zA-Z][\w-]*/g) ?? []
  ).length;
  return (
    ids * 1_000_000 +
    (classes + attributes + pseudoClasses) * 1_000 +
    types +
    pseudoElements
  );
}

/** A stylesheet's style rules, in order, and its layers as first named. */
function readRules(css: string): { rules: CascadeRule[]; layers: string[] } {
  const rules: CascadeRule[] = [];
  const layers: string[] = [];
  const name = (layer: string): void => {
    if (!layers.includes(layer)) layers.push(layer);
  };
  const walk = (
    container: Container,
    conditions: CascadeRule["conditions"],
    layer: string | undefined,
  ): void => {
    container.each((node) => {
      if (node.type === "atrule") {
        const atRule = node as AtRule;
        if (atRule.name === "layer") {
          const names = atRule.params.split(",").map((part) => part.trim());
          if (atRule.nodes === undefined) {
            names.forEach(name);
            return;
          }
          const inner = layer === undefined ? names[0] : `${layer}.${names[0]}`;
          name(inner);
          walk(atRule, conditions, inner);
        } else if (
          [
            "media",
            "supports",
            "container",
            "scope",
            "starting-style",
          ].includes(atRule.name)
        ) {
          walk(
            atRule,
            [
              ...conditions,
              {
                name: atRule.name,
                prelude: atRule.params.replace(/\s+/g, " "),
              },
            ],
            layer,
          );
        }
        return;
      }
      if (node.type !== "rule") return;
      const declarations: CascadeRule["declarations"] = [];
      (node as Rule).each((declaration) => {
        if (declaration.type === "decl") {
          declarations.push({
            property: declaration.prop,
            value: declaration.value,
            important: declaration.important === true,
          });
        }
      });
      for (const selector of (node as Rule).selectors) {
        rules.push({
          selector,
          conditions,
          layer,
          declarations,
          order: rules.length,
        });
      }
    });
  };
  walk(postcss.parse(css), [], undefined);
  return { rules, layers };
}

/**
 * The conditions a stylesheet's at-rules hold apart, each one a truth value
 * of its own: the `and` parts of a media query and of a `@supports`
 * condition, a media query list's queries, and every other at-rule's whole
 * prelude. `all` and `(min-width: 0)` always
 * hold.
 */
function atomsOf(condition: { name: string; prelude: string }): string[][] {
  if (condition.name === "supports") {
    return [
      condition.prelude
        .split(/\s+and\s+/)
        .map((part) => `@supports ${part.trim()}`),
    ];
  }
  if (condition.name !== "media") {
    return [[`@${condition.name} ${condition.prelude}`]];
  }
  return condition.prelude
    .split(/\s*,\s*/)
    .map((query) => query.split(/\s+and\s+/).map((part) => part.trim()));
}

const ALWAYS = new Set(["all", "(min-width: 0)"]);

/**
 * Computes the winning declaration of each property for each element of a
 * document built from the classes, attributes and element types the
 * stylesheets name, under each combination of their at-rule conditions and
 * with the user-action pseudo-classes holding and not holding.
 *
 * @param css - The stylesheet to evaluate.
 * @param reference - The stylesheet the document and the conditions are
 *   taken from as well, so two stylesheets are evaluated over one document.
 * @param carriedTogether - Whether one element of the component can carry
 *   two classes; an element is given a set of classes only where every two
 *   of them can meet. Every set is tried when omitted.
 * @returns The winning values, keyed by conditions, element, pseudo-element
 *   and property.
 */
export function cascadeWinners(
  css: string,
  reference: string = css,
  carriedTogether?: (first: string, second: string) => boolean,
): Record<string, string> {
  const { rules, layers } = readRules(css);
  const both = [...readRules(reference).rules, ...rules];

  // The document: every set of the stylesheets' classes on an element (the
  // single classes, the pairs, all and none where there are many), with and
  // without the attributes they select on, inside an ancestor with every
  // class and one with none, holding one child of each type they name.
  const text = both.map((rule) => rule.selector).join(" ");
  const classes = [
    ...new Set(
      [...text.replace(/\[[^\]]*\]/g, " ").matchAll(/\.((?:\\.|[\w-])+)/g)].map(
        (match) => match[1].replace(/\\(.)/g, "$1"),
      ),
    ),
  ];
  const attributes = [
    ...new Map(
      [
        ...text.matchAll(/\[([\w-]+)(?:[~|^$*]?=\s*["']?([^"'\]]*)["']?)?\]/g),
      ].map((match) => [match[1], match[2] ?? ""] as const),
    ),
  ];
  const types = [
    ...new Set(
      (
        text
          .replace(
            /\[[^\]]*\]|[#.](?:\\.|[\w-])+|::?[\w-]+(?:\([^)]*\))?/g,
            " ",
          )
          .match(/[a-zA-Z][\w-]*/g) ?? []
      ).filter((type) => !["to"].includes(type)),
    ),
    "span",
  ];
  const subsets: string[][] =
    classes.length <= 5
      ? classes.reduce<string[][]>(
          (sets, className) => [
            ...sets,
            ...sets.map((set) => [...set, className]),
          ],
          [[]],
        )
      : [
          [],
          classes,
          ...classes.map((className) => [className]),
          ...classes.flatMap((first, index) =>
            classes.slice(index + 1).map((second) => [first, second]),
          ),
        ];
  const window = new Window();
  const document = window.document;
  const elements: {
    id: string;
    node: { matches(selector: string): boolean };
  }[] = [];
  for (const ancestor of [[], classes]) {
    for (const withAttributes of [false, true]) {
      for (const subset of subsets) {
        if (
          carriedTogether !== undefined &&
          subset.some((first, index) =>
            subset
              .slice(index + 1)
              .some((second) => !carriedTogether(first, second)),
          )
        ) {
          continue;
        }
        const outer = document.createElement("div");
        outer.setAttribute("class", ancestor.join(" "));
        const element = document.createElement("section");
        element.setAttribute("class", subset.join(" "));
        if (withAttributes) {
          for (const [attribute, value] of attributes) {
            element.setAttribute(attribute, value);
          }
        }
        outer.appendChild(element);
        document.body.appendChild(outer);
        const id = `${ancestor.length > 0 ? "in " : ""}[${subset.join(" ")}]${withAttributes ? "@" : ""}`;
        elements.push({ id, node: element });
        for (const type of types) {
          const child = document.createElement(type);
          element.appendChild(child);
          elements.push({ id: `${id} > ${type}`, node: child });
        }
      }
    }
  }

  const atoms = [
    ...new Set(
      both.flatMap((rule) =>
        rule.conditions.flatMap((condition) => atomsOf(condition).flat()),
      ),
    ),
  ].filter((atom) => !ALWAYS.has(atom));
  const environments: Set<string>[] =
    atoms.length <= 4
      ? atoms.reduce<Set<string>[]>(
          (sets, atom) => [
            ...sets,
            ...sets.map((set) => new Set([...set, atom])),
          ],
          [new Set()],
        )
      : [
          new Set(),
          new Set(atoms),
          ...atoms.map((atom) => new Set([atom])),
          ...atoms.map(
            (atom) => new Set(atoms.filter((other) => other !== atom)),
          ),
        ];

  const matchCache = new Map<string, boolean>();
  const matches = (
    selector: string,
    element: (typeof elements)[number],
  ): boolean => {
    const key = `${selector}\u0000${element.id}`;
    let result = matchCache.get(key);
    if (result === undefined) {
      try {
        result = element.node.matches(selector);
      } catch {
        result = false;
      }
      matchCache.set(key, result);
    }
    return result;
  };
  const rank = (rule: CascadeRule, important: boolean): number => {
    // Unlayered declarations beat layered ones, a later layer an earlier
    // one; among important declarations the order of layers is reversed.
    const layer =
      rule.layer === undefined ? layers.length : layers.indexOf(rule.layer);
    return important ? layers.length - layer + layers.length + 1 : layer;
  };

  const winners: Record<string, string> = {};
  for (const environment of environments) {
    const holds = (rule: CascadeRule): boolean =>
      rule.conditions.every((condition) =>
        atomsOf(condition).some((query) =>
          query.every((atom) => ALWAYS.has(atom) || environment.has(atom)),
        ),
      );
    for (const state of [false, true]) {
      const best = new Map<
        string,
        { value: string; rank: number; specificity: number; order: number }
      >();
      for (const rule of rules) {
        if (!holds(rule)) continue;
        const pseudoElement = /::[\w-]+(?:\([^)]*\))?/.exec(rule.selector)?.[0];
        const selector = rule.selector
          .replace(/::[\w-]+(?:\([^)]*\))?/g, "")
          .replace(STATE_PSEUDO, state ? ":is(*)" : ":not(*)");
        const weight = specificity(rule.selector);
        for (const element of elements) {
          if (!matches(selector === "" ? "*" : selector, element)) continue;
          for (const declaration of rule.declarations) {
            for (const property of [
              declaration.property,
              ...(LONGHANDS[declaration.property] ?? []),
            ]) {
              const key = `${[...environment].join(" & ")}|${state ? "state" : ""}|${element.id}|${pseudoElement ?? ""}|${property}`;
              const candidate = {
                value:
                  property === declaration.property
                    ? declaration.value
                    : `${declaration.property}: ${declaration.value}`,
                rank: rank(rule, declaration.important),
                specificity: weight,
                order: rule.order,
              };
              const current = best.get(key);
              if (
                current === undefined ||
                candidate.rank > current.rank ||
                (candidate.rank === current.rank &&
                  (candidate.specificity > current.specificity ||
                    (candidate.specificity === current.specificity &&
                      candidate.order > current.order)))
              ) {
                best.set(key, candidate);
              }
            }
          }
        }
      }
      for (const [key, candidate] of best) {
        winners[key] = candidate.value;
      }
    }
  }
  return winners;
}
