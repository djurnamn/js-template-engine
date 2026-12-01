import { TemplateError, validateTemplate } from "@js-template-engine/core";
import type { Extension, Template } from "@js-template-engine/types";

import {
  readComponentElements,
  withoutStyles,
  type ComponentElement,
  type StyleBlock,
} from "./component-classes";
import { matchRule, type RuleMatch } from "./match-rule";
import {
  addSpelling,
  classesOfSelector,
  describeRule,
  emptySpelling,
  keepsItsName,
  respellSelector,
  spellingError,
  spellingKind,
  spellingOf,
  type Spelling,
} from "./respell-stylesheet";
import {
  parseStylesheet,
  writeItem,
  type ParsedStylesheet,
  type StylesheetDeclaration,
  type StylesheetPassage,
  type StylesheetRule,
} from "./parse-stylesheet";
import {
  sameSpecificity,
  specificityOf,
  splitSubject,
  type Specificity,
  type SubjectSelector,
} from "./selectors";
import { StylesheetError } from "./stylesheet-error";
import { verifyAttachment } from "./verify-attachment";

/** What {@link attachStylesheet} reads beside the template and stylesheet. */
export interface AttachStylesheetOptions {
  /**
   * The extensions of the build the template is processed with. The
   * styling extensions among them say which class each node, modifier,
   * state and variant arm gets; a template with literal classes needs none.
   */
  extensions?: Extension[];
  /**
   * The component's name, for a template without a component node. Such a
   * template needs it when the stylesheet holds rules that belong to the
   * component as a whole, which the returned template keeps in a component
   * node of that name.
   */
  componentName?: string;
  /**
   * Whether the build wraps the component's rules in a cascade layer
   * (`styling.layer`). A stylesheet that orders layers of its own cannot
   * be kept inside one, and is refused.
   */
  layered?: boolean;
  /**
   * The extensions whose classes the stylesheet names: the styling it is
   * written for, when that is not the build's. The loader pairs each class
   * those extensions give the component with the class the build's give
   * the same place, re-spells every selector, and attaches the result as a
   * stylesheet written for the build. Left out, the stylesheet names the
   * build's own classes.
   */
  writtenFor?: Extension[];
  /**
   * The other components whose classes the stylesheet may name, by name:
   * a rule for what a slot receives, such as `.card :is(.button)`, is
   * re-spelled through that component's classes. Read with `writtenFor`.
   */
  otherComponents?: Readonly<Record<string, Template>>;
}

/** One rule of the stylesheet with where it went. */
export interface PlacedRule {
  rule: StylesheetRule;
  /**
   * Where the rule is attached, once per element; empty for a rule kept in
   * the component-level style.
   */
  matches: RuleMatch[];
  /**
   * The elements carrying a class of the rule's subject, by index: the
   * elements the rule could match. Absent for a component-level rule, which
   * could match any.
   */
  candidates?: number[];
}

function childBlock(block: StyleBlock, key: string): StyleBlock {
  const existing = block[key];
  if (isBlock(existing)) {
    return existing;
  }
  const created: StyleBlock = {};
  block[key] = created;
  return created;
}

function isBlock(value: unknown): value is StyleBlock {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The innermost `&` block of a block, or the block itself. */
function lastLayer(block: StyleBlock): StyleBlock {
  let current = block;
  let nested = current["&"];
  while (isBlock(nested)) {
    current = nested;
    nested = current["&"];
  }
  return current;
}

/**
 * Adds a rule's declarations to a style block, keeping the stylesheet's
 * order where it decides the cascade. The build writes a block's own
 * declarations ahead of its nested blocks, so declarations arriving after
 * the block has gained an at-rule block (the same selector under `@media`,
 * of the same specificity) go into a nested `&` block: a second rule of
 * the same selector, written after the at-rule. A property the block
 * already sets does the same, so both values reach the stylesheet in their
 * order and a fallback pair (`background: red; background:
 * linear-gradient(...)`) survives.
 */
function addDeclarations(
  block: StyleBlock,
  declarations: readonly StylesheetDeclaration[],
): void {
  let current = lastLayer(block);
  if (
    Object.entries(current).some(
      ([key, value]) => key.startsWith("@") && isBlock(value),
    )
  ) {
    current = childBlock(current, "&");
  }
  for (const { property, value } of declarations) {
    if (current[property] !== undefined) {
      current = childBlock(current, "&");
    }
    current[property] = value;
  }
}

function classesOf(elements: readonly ComponentElement[]): string[] {
  return [...new Set(elements.flatMap((element) => [...element.carried]))];
}

/**
 * Whether the build cannot write a class into a selector: it writes a class
 * name as it stands, and this one is no CSS identifier (`md:flex`, `w-1/2`,
 * `1abc`), so the selector would be invalid or name something else.
 */
function needsEscaping(className: string): boolean {
  return !/^-?[_a-zA-Z\u00a0-\uffff][-\w\u00a0-\uffff]*$/.test(className);
}

/** What attaching a stylesheet to a copy of a template gives. */
interface Attachment {
  template: Template;
  placed: PlacedRule[];
  passages: StylesheetPassage[];
  errors: string[];
}

/**
 * Attaches a stylesheet to a copy of the template. A rule that cannot be
 * attached is reported in `errors` and left out, so the rest can still be
 * checked.
 */
function attach(
  template: Template,
  stylesheet: ParsedStylesheet,
  options: AttachStylesheetOptions,
  refuseInlineStyles: boolean,
): Attachment {
  let copy = structuredClone(template);
  const elements = readComponentElements(
    copy,
    options.extensions ?? [],
    options.componentName ?? "Component",
  );
  const errors: string[] = [];
  const placed: PlacedRule[] = [];
  const passages: StylesheetPassage[] = [];
  const componentRules = new Set<StylesheetRule>();
  const refused = new Set<ComponentElement>();
  const specificities = new Map<string, Specificity>();
  const specificity = (selector: string): Specificity => {
    let found = specificities.get(selector);
    if (found === undefined) {
      found = specificityOf(selector);
      specificities.set(selector, found);
    }
    return found;
  };

  for (const item of stylesheet.items) {
    if (item.kind === "passage") {
      passages.push(item);
      continue;
    }
    let selector: SubjectSelector;
    try {
      selector = splitSubject(item.selector);
    } catch (error) {
      errors.push(
        `The selector of the rule ${describeRule(item)} does not parse: ${error instanceof Error ? error.message : String(error)}`,
      );
      continue;
    }
    const matches = matchRule(selector, elements);
    if (matches === "component") {
      componentRules.add(item);
      placed.push({ rule: item, matches: [] });
      continue;
    }
    if (matches.length === 0) {
      const classes = classesOf(elements);
      errors.push(
        `No node of the component carries a class of the rule ${describeRule(item)}. ` +
          (classes.length === 0
            ? "The component has no classes in this build. "
            : `The component's classes in this build are ${classes.map((name) => `.${name}`).join(", ")}. `) +
          `A rule for content the component does not render itself, such as what a slot receives, is written with that class inside :is(), '.card :is(.icon)', which keeps it with the component's own CSS`,
      );
      continue;
    }
    const unwritable = matches
      .flatMap((match) => match.carrier.classes)
      .find(needsEscaping);
    if (unwritable !== undefined) {
      errors.push(
        `The rule ${describeRule(item)} belongs to the class '${unwritable}', which the build cannot write into a selector: it writes a class name as it stands, and this one needs escaping there. A class with such a name, as utility classes have, cannot carry stylesheet rules; give the node a class that is a plain identifier`,
      );
      continue;
    }
    const subjectClasses = selector.subject.flatMap((part) =>
      part.kind === "class" ? [part.name ?? ""] : [],
    );
    const candidates = elements
      .filter((element) =>
        subjectClasses.some((name) => element.carried.has(name)),
      )
      .map((element) => element.index);
    const kept: RuleMatch[] = [];
    for (const match of matches) {
      if (refuseInlineStyles && match.element.styledInline) {
        if (!refused.has(match.element)) {
          refused.add(match.element);
          errors.push(
            `The node at ${match.element.path} has styles in the template, and the stylesheet styles it too with the rule ${describeRule(item)}. A node takes its styles from one source: move the node's styles into the stylesheet, or its rules into the template`,
          );
        }
        continue;
      }
      const style: StyleBlock = match.carrier.read() ?? {};
      match.carrier.write(style);
      // The build writes a carrier's `&` blocks in place, among its other
      // nested blocks. A rule whose selector has the carrier's specificity
      // can be overridden by one, so it goes into the last `&` block, after
      // everything written there; any other rule wins or loses by its
      // specificity wherever it stands, and stays outside.
      const level = sameSpecificity(
        specificity(match.selector),
        specificity(match.carrier.selector),
      );
      let block = level ? lastLayer(style) : style;
      for (const atRule of item.atRules) {
        block = childBlock(block, atRule);
        block = level ? lastLayer(block) : block;
      }
      if (match.key !== undefined) {
        block = childBlock(block, match.key);
      }
      addDeclarations(block, item.declarations);
      kept.push(match);
    }
    if (kept.length > 0) {
      placed.push({ rule: item, matches: kept, candidates });
    }
  }

  // A stylesheet naming several layers, or stating their order, has that
  // order stated first, since the build writes the rules in its own order.
  const { layers } = stylesheet;
  const layerOrder =
    layers.length > 1 || (stylesheet.statesLayerOrder && layers.length > 0)
      ? `@layer ${layers.join(", ")};`
      : undefined;
  if (layerOrder !== undefined && options.layered === true) {
    errors.push(
      `The stylesheet orders cascade layers (${layers.join(", ")}), and the build wraps the component's rules in a layer of its own, inside which that order would name other layers. Keep the stylesheet's rules in one layer or none, or build without a styling layer`,
    );
  }
  // `@import` and `@namespace` come first in a stylesheet, then the layer
  // order; rules and the other passages keep their order among themselves.
  const leads = (item: StylesheetPassage): boolean =>
    item.atRules.length === 0 &&
    (item.name === "import" || item.name === "namespace");
  const written = [
    ...passages.filter((item) => item.name === "import" && leads(item)),
    ...passages.filter((item) => item.name === "namespace" && leads(item)),
  ].map(writeItem);
  if (layerOrder !== undefined) {
    written.push(layerOrder);
  }
  const ordered = stylesheet.items
    .filter((item) =>
      item.kind === "passage" ? !leads(item) : componentRules.has(item),
    )
    .map(writeItem);
  if (written.length > 0 || ordered.length > 0) {
    if (Array.isArray(copy)) {
      if (options.componentName === undefined && refuseInlineStyles) {
        errors.push(
          "The stylesheet holds rules that belong to the component as a whole, and the template has no component node to keep them; pass a componentName, or wrap the template in a component node",
        );
      }
      copy = {
        type: "component",
        name: options.componentName ?? "Component",
        children: copy,
      };
    }
    copy.style = [...written, copy.style?.trim() ?? "", ...ordered]
      .filter((style) => style !== "")
      .join("\n\n");
  }
  return { template: copy, placed, passages, errors };
}

/**
 * Reads a stylesheet into a template's styles. Each rule is attached to
 * the node its selector names, by a class the build gives that node, and
 * the returned template processes, with the same extensions, to a
 * stylesheet equivalent to the one given: the same declarations for each
 * selector inside the same at-rules, in an order that gives the same
 * cascade.
 *
 * A rule's subject, its rightmost compound, picks the node. The rule
 * becomes the node's `attributes.style`, the `style` of the variant arm
 * that adds the subject's modifier or state class, or the `style` of the
 * `conditionalAttributes` entry that adds it. What the subject holds beyond
 * that class becomes a nested key (`:hover`, `&[aria-invalid="true"]`,
 * `&.is-open`), what precedes the subject a parent key (`.card--large &`),
 * and the at-rules around the rule nested at-rule keys, outermost first. A
 * rule whose subject holds no class (`a`, `:root`), and anything that is
 * not a rule (`@font-face`, `@keyframes`), joins the component-level
 * `style`.
 *
 * The template is not changed; a copy is returned.
 *
 * @param template - The template to style.
 * @param stylesheet - The stylesheet, as CSS. Native CSS nesting is read;
 *   compile SCSS or Less first, with `compileStylesheetSource`.
 * A stylesheet written for another styling than the build's, named with
 * `writtenFor`, is read in that styling's classes: each class is paired
 * with the class the build gives the same place, the selectors are
 * re-spelled, and the result is attached as above. For a build whose
 * styling names no node (utility classes alone), each rule goes to the
 * place the stylesheet's styling gives it, by position.
 *
 * @param options - The build's extensions, the component's name, and the
 *   styling the stylesheet is written for.
 * @returns A copy of the template carrying the stylesheet's rules.
 * @throws {TemplateError} When the template itself is not valid.
 * @throws {StylesheetError} With every problem found: a rule naming a class
 *   no node carries, or a node class the build cannot write into a
 *   selector; a node the stylesheet styles that has styles in the template
 *   already; a rule the build does not write back as authored; two rules
 *   the build would write in an order that could change which one wins;
 *   layers the build cannot keep in the stylesheet's order; with
 *   `writtenFor`, a class of the stylesheet's styling the build gives no
 *   class for, or names apart at the places it stands.
 *
 * @example
 * const styled = attachStylesheet(
 *   { type: 'element', tag: 'article', naming: { component: 'Card' } },
 *   '.card { padding: 1rem } .card:hover { outline: 1px solid }',
 *   { extensions: [bem()] }
 * );
 * // attributes.style: { padding: '1rem', ':hover': { outline: '1px solid' } }
 */
export function attachStylesheet(
  template: Template,
  stylesheet: string,
  options: AttachStylesheetOptions = {},
): Template {
  validateTemplate(template, { extensions: options.extensions ?? [] });
  try {
    const parsed = parseStylesheet(stylesheet);
    return options.writtenFor === undefined
      ? attachVerified(template, parsed, options).template
      : attachWrittenFor(template, parsed, options, options.writtenFor);
  } catch (error) {
    if (error instanceof StylesheetError || error instanceof TemplateError) {
      throw error;
    }
    throw new StylesheetError([
      `The stylesheet cannot be attached: ${error instanceof Error ? error.message : String(error)}`,
    ]);
  }
}

/**
 * Attaches a stylesheet and checks the result against it.
 *
 * @throws {StylesheetError} With every problem found.
 */
function attachVerified(
  template: Template,
  parsed: ParsedStylesheet,
  options: AttachStylesheetOptions,
): Attachment {
  const result = attach(template, parsed, options, true);
  // The check runs on the stylesheet's rules alone, so a style the template
  // has on a node the stylesheet leaves alone takes no part in it.
  const alone = attach(withoutStyles(template), parsed, options, false);
  const errors = [
    ...result.errors,
    ...verifyAttachment(alone.template, alone, parsed, options),
  ];
  if (errors.length > 0) {
    throw new StylesheetError(errors);
  }
  return result;
}

/**
 * Attaches a stylesheet written for another styling than the build's: its
 * selectors re-spelled into the build's classes, or, for a build that gives
 * the component no class names of its own, its rules attached to the nodes
 * the stylesheet's styling names, by position.
 */
function attachWrittenFor(
  template: Template,
  parsed: ParsedStylesheet,
  options: AttachStylesheetOptions,
  writtenFor: Extension[],
): Template {
  const extensions = options.extensions ?? [];
  const own = emptySpelling();
  addSpelling(
    own,
    template,
    options.componentName ?? "Component",
    writtenFor,
    extensions,
  );
  const ownName = Array.isArray(template)
    ? (options.componentName ?? "Component")
    : template.name;
  // The other components' classes are read only for a stylesheet naming a
  // class this one does not carry.
  let others: Spelling | undefined;
  const lookup = (className: string) => {
    const found = own.classes.get(className);
    if (found !== undefined || options.otherComponents === undefined) {
      return found;
    }
    if (others === undefined) {
      others = emptySpelling();
      for (const [name, other] of Object.entries(options.otherComponents)) {
        if (name !== ownName) {
          addSpelling(others, other, name, writtenFor, extensions, true);
        }
      }
    }
    return others.classes.get(className);
  };
  const rules = parsed.items.filter(
    (item): item is StylesheetRule => item.kind === "rule",
  );
  const errors: string[] = [];

  // Each selector re-spelled with the pairs a lookup gives; the stylesheet
  // as it is when nothing changes.
  const respell = (
    find: Parameters<typeof respellSelector>[1],
    compounds: Parameters<typeof respellSelector>[2],
  ): ParsedStylesheet => {
    const respelledRules = new Map<StylesheetRule, StylesheetRule>();
    for (const rule of rules) {
      const { selector, problems } = respellSelector(
        rule.selector,
        find,
        compounds,
      );
      for (const problem of problems) {
        errors.push(spellingError(rule, problem, writtenFor, extensions));
      }
      if (selector !== rule.selector) {
        respelledRules.set(rule, { ...rule, selector });
      }
    }
    if (errors.length > 0) {
      throw new StylesheetError(errors);
    }
    return respelledRules.size === 0
      ? parsed
      : {
          ...parsed,
          items: parsed.items.map((item) =>
            item.kind === "rule" ? (respelledRules.get(item) ?? item) : item,
          ),
        };
  };

  if (spellingKind(own) === "unnamed") {
    // The build names nothing the stylesheet's styling names, so each rule
    // takes the place it has there: a node's own class is the node, written
    // under its first literal class where it has one. A rule needing any
    // other class of that styling cannot be written.
    const positioned = respell((className) => {
      const target = own.positional.get(className);
      return target === undefined
        ? undefined
        : { component: ownName, targets: [target] };
    }, []);
    const attached = attachVerified(template, positioned, {
      ...options,
      extensions: writtenFor,
    });
    for (const { rule, matches } of attached.placed) {
      const placed = new Set(
        matches
          .filter(({ carrier }) => carrier.kind === "node")
          .flatMap(({ carrier }) => carrier.classes),
      );
      for (const className of new Set(classesOfSelector(rule.selector))) {
        const spelled = placed.has(className) ? undefined : lookup(className);
        if (spelled === undefined || keepsItsName(spelled, className)) {
          continue;
        }
        const result = spellingOf(className, spelled);
        errors.push(
          spellingError(
            rule,
            typeof result === "string"
              ? {
                  written: `.${className}`,
                  component: spelled.component,
                  targets: [],
                  missing: true,
                }
              : result,
            writtenFor,
            extensions,
          ),
        );
      }
    }
    if (errors.length > 0) {
      throw new StylesheetError(errors);
    }
    return attached.template;
  }

  // Each selector re-spelled into the build's classes; a stylesheet whose
  // classes are the build's own is attached as it is.
  for (const rule of rules) {
    classesOfSelector(rule.selector).forEach(lookup);
  }
  const respelled = respell(lookup, [
    ...own.compounds,
    ...(others?.compounds ?? []),
  ]);
  return attachVerified(template, respelled, options).template;
}
