import {
  applyStylingExtensions,
  collectCss,
  isStylingExtension,
  namingTokensOf,
  normalizeTemplate,
  planTargets,
} from "@js-template-engine/core";
import { propertiesInteract } from "@js-template-engine/core/emitter";
import type { Template } from "@js-template-engine/types";
import postcssScss from "postcss-scss";

import type { AttachStylesheetOptions, PlacedRule } from "./attach-stylesheet";
import type { StyleCarrier } from "./component-classes";
import {
  parseStylesheet,
  writeItem,
  type ParsedStylesheet,
  type StylesheetPassage,
  type StylesheetRule,
} from "./parse-stylesheet";
import { describeRule } from "./respell-stylesheet";
import {
  canonicalSelector,
  holdsNamingToken,
  specificityOf,
} from "./selectors";

/** How many pairs of reordered rules one run names. */
const REPORTED_PAIRS = 10;

function normalized(css: string): string {
  return css.replace(/\s+/g, " ").trim();
}

/**
 * Each parenthesized group at the top level of an at-rule's prelude, the
 * text inside it passed through `rewrite`: `(.a) to (.b)` gives `.a` and
 * `.b`. Parentheses nested inside a group stay part of it.
 */
function rewriteGroups(
  prelude: string,
  rewrite: (inner: string) => string,
): string {
  let result = "";
  let depth = 0;
  let start = 0;
  for (let i = 0; i < prelude.length; i += 1) {
    const character = prelude[i];
    if (character === "(") {
      if (depth === 0) {
        result += prelude.slice(start, i + 1);
        start = i + 1;
      }
      depth += 1;
    } else if (character === ")" && depth > 0) {
      depth -= 1;
      if (depth === 0) {
        result += `${rewrite(prelude.slice(start, i))})`;
        start = i + 1;
      }
    }
  }
  return result + prelude.slice(start);
}

/**
 * A passage with the naming tokens in its selectors and its `@scope`
 * preludes written as the classes the build writes for them; a passage
 * without tokens, or one that does not parse, as it is.
 */
function resolvePassageTokens(
  css: string,
  resolve: (selector: string) => string,
): string {
  if (!holdsNamingToken(css)) {
    return css;
  }
  try {
    const root = postcssScss.parse(css, { from: undefined });
    root.walk((node) => {
      if (node.type === "rule") {
        node.selector = node.selectors.map(resolve).join(", ");
      } else if (
        node.type === "atrule" &&
        node.name.toLowerCase() === "scope"
      ) {
        node.params = rewriteGroups(node.params, resolve);
      }
    });
    return root.toString();
  } catch {
    return css;
  }
}

/** One declaration of the stylesheet as the build is expected to write it. */
interface ExpectedDeclaration {
  /** The rule's at-rules and selector, with the declaration. */
  id: string;
  rule: StylesheetRule;
  placed: PlacedRule;
  property: string;
  /** Where the declaration stands in the stylesheet. */
  authored: number;
  /** Where the build writes it. */
  written: number;
  /** What two declarations must share for their order to matter. */
  rank: string;
}

/**
 * Checks a template that carries a stylesheet's rules, and nothing else,
 * against the stylesheet. The template's styles are written out as the
 * build writes them, component-level style first, and the result is read
 * back and compared with the stylesheet as a whole:
 *
 * - Every declaration of the stylesheet is written under its selector and
 *   at-rules, and nothing else is. A selector is compared with its naming
 *   tokens written as classes, on both sides. A declaration repeated later under the
 *   same selector and at-rules counts once, at its last place, where the
 *   cascade reads it.
 * - Everything that is not a rule is written, in order.
 * - The layers come in the stylesheet's order.
 * - No two declarations change places where that can change the cascade:
 *   they are in the same layer, under selectors of equal specificity, with
 *   equal importance, their properties interact (the same property, a
 *   shorthand and a longhand, a logical and a physical property), and
 *   their rules could match one element. Two rules could match one element
 *   unless that is ruled out: no element of the template carries a class
 *   of both subjects, or the only such elements have the two rules on two
 *   arms of one variant, which never hold together. A rule kept in the
 *   component-level style could match any element.
 *
 * @param template - The template carrying only the stylesheet's rules.
 * @param attachment - Each rule with where it went, and the passages kept.
 * @param stylesheet - The stylesheet as read.
 * @param options - The build's extensions, and the component's name.
 * @param compiled - What the stylesheet the build writes compiles to, when
 *   it is written in a language that compiles (SCSS); the build's CSS is
 *   written from the template otherwise.
 * @returns One message per problem; empty when the build writes a
 *   stylesheet equivalent to the one read.
 */
export function verifyAttachment(
  template: Template,
  attachment: { placed: PlacedRule[]; passages: StylesheetPassage[] },
  stylesheet: ParsedStylesheet,
  options: AttachStylesheetOptions,
  compiled?: string,
): string[] {
  const built = parseStylesheet(
    compiled ?? writtenStylesheet(template, options, "css"),
  );
  const errors: string[] = [];
  // A token the build's own Sass leaves in a selector, as a mixin's body
  // may, is the class the build's convention gives it.
  const resolveTokens = namingTokensOf(
    normalizeTemplate(template, options.componentName ?? "Component"),
    options.extensions ?? [],
  )?.resolverOf();
  const writtenSelector = (selector: string): string => {
    if (resolveTokens === undefined || !holdsNamingToken(selector)) {
      return selector;
    }
    try {
      return resolveTokens(selector);
    } catch {
      return selector;
    }
  };

  const canonical = new Map<string, string>();
  const keyOf = (atRules: readonly string[], selector: string): string => {
    let spelled = canonical.get(selector);
    if (spelled === undefined) {
      spelled = canonicalSelector(selector);
      canonical.set(selector, spelled);
    }
    return `${atRules.join(" ")} ${spelled}`;
  };

  // Where the build writes each declaration, at its last place.
  const writtenAt = new Map<string, number>();
  const writtenUnder = new Map<string, string>();
  let position = 0;
  for (const item of built.items) {
    if (item.kind !== "rule") {
      continue;
    }
    const selector = writtenSelector(item.selector);
    let key: string;
    try {
      key = keyOf(item.atRules, selector);
    } catch {
      errors.push(
        `This build writes the selector '${item.selector}', which is not valid CSS`,
      );
      continue;
    }
    for (const declaration of item.declarations) {
      const id = `${key} { ${declaration.property}: ${declaration.value} }`;
      writtenAt.set(id, position);
      writtenUnder.set(id, selector);
      position += 1;
    }
  }

  // Each declaration of the stylesheet, at its last place.
  const expected = new Map<string, ExpectedDeclaration>();
  const ranks = new Map<string, string>();
  const rankOf = (selector: string, layer: string): string => {
    let specificity = ranks.get(selector);
    if (specificity === undefined) {
      specificity = specificityOf(selector).join(",");
      ranks.set(selector, specificity);
    }
    return `${layer} ${specificity}`;
  };
  position = 0;
  for (const placed of attachment.placed) {
    const { rule } = placed;
    const selectors =
      placed.matches.length === 0
        ? [placed.resolved ?? rule.selector]
        : [...new Set(placed.matches.map((match) => match.selector))];
    for (const declaration of rule.declarations) {
      for (const selector of selectors) {
        const id = `${keyOf(rule.atRules, selector)} { ${declaration.property}: ${declaration.value} }`;
        expected.delete(id);
        expected.set(id, {
          id,
          rule,
          placed,
          property: declaration.property,
          authored: position,
          written: writtenAt.get(id) ?? -1,
          rank: `${rankOf(selector, rule.layer)} ${declaration.important}`,
        });
      }
      position += 1;
    }
  }

  const missing = new Set<StylesheetRule>();
  for (const declaration of expected.values()) {
    if (declaration.written === -1 && !missing.has(declaration.rule)) {
      missing.add(declaration.rule);
      const places = declaration.placed.matches
        .map((match) => match.carrier.path)
        .join(", ");
      errors.push(
        `The rule ${describeRule(declaration.rule)} cannot be kept as the stylesheet has it: ${
          places === ""
            ? "kept with the component-level style"
            : `attached at ${places}`
        }, it does not come back from this build with '${declaration.property}' under the same selector. Write the rule's styles in the template instead`,
      );
    }
  }
  const extra = new Set<string>();
  for (const id of writtenAt.keys()) {
    const selector = writtenUnder.get(id) ?? "";
    if (!expected.has(id) && !extra.has(selector)) {
      extra.add(selector);
      errors.push(
        `This build writes declarations under '${selector}' that the stylesheet does not have there`,
      );
    }
  }

  // Tokens in a passage are compared as the classes the build writes.
  const passages = (items: readonly StylesheetPassage[]): string[] =>
    items.map((item) =>
      normalized(resolvePassageTokens(writeItem(item), writtenSelector)),
    );
  const keptPassages = passages(attachment.passages).sort();
  const builtPassages = passages(
    built.items.filter(
      (item): item is StylesheetPassage => item.kind === "passage",
    ),
  ).sort();
  if (keptPassages.join("\n") !== builtPassages.join("\n")) {
    errors.push(
      `What the stylesheet holds beside its rules (${attachment.passages.map((item) => `@${item.name}`).join(", ")}) does not come back from this build as written`,
    );
  }
  if (
    stylesheet.layers.length > 1 &&
    stylesheet.layers.join(", ") !== built.layers.join(", ")
  ) {
    errors.push(
      `The stylesheet orders its layers ${stylesheet.layers.join(", ")}, and this build orders them ${built.layers.join(", ")}`,
    );
  }
  if (errors.length > 0) {
    return errors;
  }

  // Declarations whose order can matter share a rank and interact. Each
  // rank is indexed by property, so only interacting properties are
  // compared, and a pair is looked at only where the two lists disagree.
  const byRank = new Map<string, Map<string, ExpectedDeclaration[]>>();
  for (const declaration of expected.values()) {
    let byProperty = byRank.get(declaration.rank);
    if (byProperty === undefined) {
      byProperty = new Map();
      byRank.set(declaration.rank, byProperty);
    }
    const list = byProperty.get(declaration.property);
    if (list === undefined) {
      byProperty.set(declaration.property, [declaration]);
    } else {
      list.push(declaration);
    }
  }
  const pairs = new Set<string>();
  let unreported = 0;
  for (const byProperty of byRank.values()) {
    const properties = [...byProperty.keys()];
    properties.forEach((first, index) => {
      for (const second of properties.slice(index)) {
        if (first !== second && !propertiesInteract(first, second)) {
          continue;
        }
        const firsts = byProperty.get(first) ?? [];
        const seconds =
          first === second ? firsts : (byProperty.get(second) ?? []);
        if (inOrder(first === second ? firsts : [...firsts, ...seconds])) {
          continue;
        }
        firsts.forEach((one, oneIndex) => {
          const others =
            first === second ? firsts.slice(oneIndex + 1) : seconds;
          for (const other of others) {
            if (
              one.authored === other.authored ||
              one.authored < other.authored === one.written < other.written ||
              !couldMatchOneElement(one.placed, other.placed)
            ) {
              continue;
            }
            const [earlier, later] =
              one.authored < other.authored ? [one, other] : [other, one];
            const pair = `${earlier.rule.index} ${later.rule.index}`;
            if (pairs.has(pair)) {
              continue;
            }
            pairs.add(pair);
            if (pairs.size > REPORTED_PAIRS) {
              unreported += 1;
              continue;
            }
            errors.push(reorderMessage(earlier, later));
          }
        });
      }
    });
  }
  if (unreported > 0) {
    errors.push(
      `${unreported} more ${unreported === 1 ? "pair" : "pairs"} of rules would change places the same way`,
    );
  }
  return errors;
}

/**
 * The stylesheet the build writes for a template's styles, as a separate
 * stylesheet in one language, component-level style first.
 *
 * @param template - The template.
 * @param options - The build's extensions, and the component's name.
 * @param language - `'css'`, or `'scss'` to write SCSS with its includes and
 *   preamble as they stand.
 * @returns The stylesheet.
 */
export function writtenStylesheet(
  template: Template,
  options: AttachStylesheetOptions,
  language: "css" | "scss",
): string {
  const component = normalizeTemplate(
    template,
    options.componentName ?? "Component",
  );
  // Naming extensions decide the selectors. A utility extension may turn
  // styles into classes, which is another output of the same style objects.
  const applied = applyStylingExtensions(
    component,
    (options.extensions ?? [])
      .filter(isStylingExtension)
      .filter((extension) => extension.classKind === "semantic"),
  ).component;
  return collectCss(
    applied,
    planTargets(
      applied.children,
      "separate-file",
      undefined,
      applied.selectorClasses,
      applied.name,
    ),
    "separate-file",
    language,
  );
}

/** Whether declarations sorted by their place in the stylesheet are written in that order. */
function inOrder(declarations: readonly ExpectedDeclaration[]): boolean {
  const sorted = [...declarations].sort(
    (first, second) => first.authored - second.authored,
  );
  return sorted.every(
    (declaration, index) =>
      index === 0 || sorted[index - 1].written <= declaration.written,
  );
}

function armOn(placed: PlacedRule, element: number): StyleCarrier | undefined {
  return placed.matches.find(
    (match) => match.element.index === element && match.carrier.kind === "arm",
  )?.carrier;
}

/**
 * Whether two rules could match one element. They could, unless it is
 * ruled out: no element carries a class of both subjects, or each element
 * that does has the two rules on two arms of one variant.
 */
function couldMatchOneElement(first: PlacedRule, second: PlacedRule): boolean {
  if (first === second) {
    return true;
  }
  if (first.candidates === undefined || second.candidates === undefined) {
    return true;
  }
  return first.candidates.some((element) => {
    if (!second.candidates?.includes(element)) {
      return false;
    }
    const one = armOn(first, element);
    const other = armOn(second, element);
    return !(
      one !== undefined &&
      other !== undefined &&
      one !== other &&
      one.variant === other.variant
    );
  });
}

function reorderMessage(
  earlier: ExpectedDeclaration,
  later: ExpectedDeclaration,
): string {
  const same = earlier.rule === later.rule;
  const properties =
    earlier.property === later.property
      ? `both set '${earlier.property}'`
      : `set '${earlier.property}' and '${later.property}', which affect one another`;
  if (same) {
    return `The rule ${describeRule(earlier.rule)} sets '${earlier.property}' before '${later.property}', and this build writes them the other way round, so the other one would win`;
  }
  const carriers = [earlier, later].flatMap(({ placed }) =>
    placed.matches.map(({ carrier }) => carrier.kind),
  );
  const elementsOf = ({ placed }: ExpectedDeclaration) =>
    placed.matches.map(({ element }) => element);
  const hoisted =
    later.placed.matches.length === 0
      ? ` A rule whose subject names no class of the component, as ${describeRule(later.rule)} does, is kept with the component-level style, which the build writes ahead of every node's rules.`
      : carriers.some((kind) => kind !== "node")
        ? ` The build writes a node's rules in document order, its own rules before those of its conditional attributes and its variants, in the template's order.`
        : elementsOf(earlier).some((element) =>
              elementsOf(later).includes(element),
            )
          ? ` The build writes a node's own declarations ahead of the rules nested in its style.`
          : ` The build writes each node's rules together, the nodes in document order.`;
  return (
    `The stylesheet has the rule ${describeRule(earlier.rule)} before the rule ${describeRule(later.rule)}, and this build writes them the other way round. ` +
    `They have the same specificity, ${properties}, and could match one element, so the other one would win.` +
    hoisted +
    ` Reorder the rules in the stylesheet to match, or give one of them a selector of another specificity`
  );
}
