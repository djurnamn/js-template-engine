import {
  process as processTemplate,
  TemplateError,
} from "@js-template-engine/core";
import {
  attachStylesheet,
  StylesheetError,
} from "@js-template-engine/stylesheet-loader";
import type {
  ComponentNode,
  ConditionalAttributes,
  ClassEntry,
  ConditionVariant,
  ElementNode,
  Extension,
  NestedSelectorBlock,
  NestedStyleObject,
  TemplateNode,
} from "@js-template-engine/types";
import postcss from "postcss";
import selectorParser from "postcss-selector-parser";

import {
  GENERATED_NODE_ATTRIBUTE,
  generatedNodeTokens,
} from "./engine-annotations";
import { parseHtml, type HtmlNode } from "./html-tree";
import type {
  ConditionalMarkerRead,
  InlineStyle,
  PendingEntry,
} from "./read-nodes";
import {
  compareStylesheets,
  type InlineDeclaration,
  type StylesheetComparison,
} from "./stylesheet-equivalence";
import { staticClassesOf } from "./read-naming";

/** How an import keeps the styles it read. */
export type StylesMode = "sibling" | "inline";

/** What attaching a stylesheet needs. */
export interface AttachStylesOptions {
  /** The stylesheet, as CSS. */
  stylesheet: string;
  /** Where the rules are kept. */
  mode: StylesMode;
  /** The naming extension the template renders its classes with, if any. */
  extension?: Extension;
  /**
   * The stylesheet as the author wrote it, which the result is compared
   * with; the stylesheet itself when left out.
   */
  expected?: string;
  /** The cascade layer the build wraps the component's rules in, if any. */
  layer?: { name: string; order?: string[] };
  /** Each element's own `style` attribute, to place or to leave out. */
  inlineStyles: Map<ElementNode, InlineStyle>;
  /** Each named element's base class. */
  baseClasses: Map<ElementNode, string>;
  /** Each element's class names as the input wrote them. */
  inputClasses: Map<ElementNode, string[]>;
  /**
   * Every class the input gives an element, always or under a condition,
   * before naming took the ones a convention writes.
   */
  carried: ReadonlySet<string>;
  /** Each element the engine marked for a generated selector, with its mark. */
  generatedNodes: Map<ElementNode, string>;
  /** Each conditional entry that sets a marker the engine generated. */
  conditionalMarkers: Map<ConditionalAttributes, ConditionalMarkerRead>;
  /**
   * Whether the importer writes a variant for a modifier or state class
   * that has rules and is on no element.
   */
  variants: boolean;
  entries: PendingEntry[];
}

/** What attaching a stylesheet gives. */
export interface AttachStylesResult {
  /** The template to write. */
  template: ComponentNode;
  /** The stylesheet to keep beside it; absent in `inline` mode. */
  stylesheet?: string;
}

/**
 * A `style` attribute's declarations as a node's style object, in order: a
 * property set again goes into a nested `&` block, which a build writes as
 * a second rule of the same selector, so both values are kept.
 *
 * @param declarations - The declarations, in order.
 * @returns The style object.
 *
 * @example
 * inlineStyleObject([{ property: 'color', value: 'red', important: false }]);
 * // { color: 'red' }
 */
export function inlineStyleObject(
  declarations: readonly InlineDeclaration[],
): NestedStyleObject {
  const style: NestedStyleObject = {};
  let current: Record<string, unknown> = style;
  for (const { property, value, important } of declarations) {
    if (current[property] !== undefined) {
      const nested: Record<string, unknown> = {};
      current["&"] = nested;
      current = nested;
    }
    current[property] = `${value}${important ? " !important" : ""}`;
  }
  return style;
}

/**
 * The style a node takes for a `style` attribute: the style the engine's
 * html output binds in it, and its plain declarations.
 *
 * @param inline - The attribute as read.
 * @returns The node's style.
 *
 * @example
 * inlineNodeStyle({ text: 'color: red', declarations: [{ property: 'color', value: 'red', important: false }] });
 * // { color: 'red' }
 */
export function inlineNodeStyle(inline: InlineStyle): NestedStyleObject {
  return { ...(inline.bound ?? {}), ...inlineStyleObject(inline.declarations) };
}

/**
 * The report entry for an element's `style` attribute: one for the whole
 * attribute, naming every part of it that is left out.
 *
 * @param element - The element.
 * @param inline - The attribute as read.
 * @param placed - Whether its declarations are written as the node's style.
 * @param written - What shows that writing them so is sound, as a sentence.
 * @param reason - Why its declarations are not written, as a phrase.
 * @returns The entry: inferred where all of it is written, left otherwise.
 */
export function inlineStyleEntry(
  element: ElementNode,
  inline: InlineStyle,
  placed: boolean,
  written: string,
  reason?: string,
): PendingEntry {
  const parts = (inline.left ?? [])
    .map(({ declaration, reason: why }) => `'${declaration}' ${why}`)
    .join("; ");
  const writtenAs =
    "is written as the node's style, which a build writes as a rule of the stylesheet";
  if (placed && parts === "") {
    return {
      kind: "inferred",
      topic: "styles",
      node: element,
      message: `The style attribute (style="${inline.text}") ${writtenAs}. ${written}`,
    };
  }
  const sentence = (text: string): string =>
    text.replace(/^./, (letter) => letter.toUpperCase());
  return {
    kind: "left",
    topic: "styles",
    node: element,
    message: placed
      ? `The style attribute is left out in part: style="${inline.text}". ${sentence(parts)}. The rest ${writtenAs}. ${written}`
      : `The style attribute is left out of the template: style="${inline.text}". ${[
          ...(reason === undefined ? [] : [sentence(reason)]),
          ...(parts === "" ? [] : [sentence(parts)]),
        ].join(
          ". ",
        )}. Write its declarations where they keep their effect, such as a rule with more weight`,
  };
}

/**
 * A node's style with more declarations after it: beside its own where no
 * property repeats, else in a nested `&` block, which a build writes as a
 * later rule of the same selector.
 *
 * @param style - The node's style.
 * @param addition - The declarations to come after it.
 * @returns The joined style.
 */
function appendStyle(
  style: NestedStyleObject,
  addition: NestedStyleObject,
): NestedStyleObject {
  const append = (
    into: Record<string, unknown>,
    added: Record<string, unknown>,
  ): Record<string, unknown> => {
    const nested = into["&"];
    if (typeof nested === "object" && nested !== null) {
      return { ...into, "&": append(nested as Record<string, unknown>, added) };
    }
    if (Object.keys(added).some((property) => property in into)) {
      return { ...into, "&": added };
    }
    return { ...into, ...added };
  };
  return append(
    style as Record<string, unknown>,
    addition as Record<string, unknown>,
  ) as NestedStyleObject;
}

const PLACEHOLDER = "__htmlImporterVariant";
const TEMPORARY_CLASS = "html-importer-node-";
const TEMPORARY_ENTRY_CLASS = "html-importer-entry-";

/**
 * Replaces each selector of a stylesheet that names a marked node by its
 * `data-jte-node` value with a class: `[data-jte-node="Badge-0"]` where
 * the value is the node's whole mark, and `[data-jte-node~="Badge-0"]`
 * where it is one of the mark's tokens and no other node's.
 *
 * @param css - The stylesheet.
 * @param mark - The node's `data-jte-node` value.
 * @param shared - The tokens more than one node's mark holds.
 * @param name - The class that takes the selector's place.
 * @returns The stylesheet, and the selectors replaced, as written.
 */
function replaceGeneratedSelectors(
  css: string,
  mark: string,
  shared: ReadonlySet<string>,
  name: string,
): { css: string; replaced: string[] } {
  const tokens = generatedNodeTokens(mark);
  const replaced: string[] = [];
  const text = css.replace(
    new RegExp(`\\[${GENERATED_NODE_ATTRIBUTE}(~?=)"([^"]*)"\\]`, "g"),
    (selector: string, operator: string, value: string) => {
      const names =
        operator === "="
          ? value === mark
          : tokens.includes(value) && !shared.has(value);
      if (!names) {
        return selector;
      }
      replaced.push(selector);
      return `.${name}`;
    },
  );
  return { css: text, replaced };
}

/** A test of `data-jte-node` in a selector, and the rule's selector. */
interface GeneratedTest {
  operator?: string;
  value: string;
  selector: string;
}

/** The tests of `data-jte-node` a stylesheet's selectors hold. */
function leftGeneratedTests(root: postcss.Root): GeneratedTest[] {
  const tests: GeneratedTest[] = [];
  root.walkRules((rule) => {
    try {
      selectorParser((selectors) => {
        selectors.walkAttributes((attribute) => {
          if (attribute.attribute === GENERATED_NODE_ATTRIBUTE) {
            tests.push({
              operator: attribute.operator,
              value: attribute.value ?? "",
              selector: rule.selector,
            });
          }
        });
      }).processSync(rule.selector);
    } catch {
      // A selector that does not parse is the loader's to report.
    }
  });
  return tests;
}

/** Whether a test of `data-jte-node` can match an element with a mark. */
function generatedTestMatches(test: GeneratedTest, mark: string): boolean {
  switch (test.operator) {
    case "=":
      return test.value === mark;
    case "~=":
      return generatedNodeTokens(mark).includes(test.value);
    default:
      // A presence test, or an operator the marks are not written for.
      return true;
  }
}

/** Every attribute a stylesheet's selectors name, by name. */
function attributesNamedBy(root: postcss.Root): Set<string> {
  const named = new Set<string>();
  root.walkRules((rule) => {
    try {
      selectorParser((selectors) => {
        selectors.walkAttributes((attribute) => {
          named.add(attribute.attribute);
        });
      }).processSync(rule.selector);
    } catch {
      // A selector that does not parse is the loader's to report.
    }
  });
  return named;
}

/**
 * Lists each conditional entry that sets a marker the engine generated and
 * keeps it, and takes out the style its comment previews: the marker stays
 * a literal attribute of the entry, so the rule keyed on it still applies
 * under the entry's condition, and that rule is the style's source.
 *
 * @param markers - The entries and their markers.
 * @param styled - The attributes the stylesheet's selectors name, or
 *   `undefined` without a stylesheet.
 * @param entries - The report entries to add to.
 * @param read - The entries whose marker and rule were read back into the
 *   entry's style, which are passed over.
 */
export function readConditionalMarkers(
  markers: ReadonlyMap<ConditionalAttributes, ConditionalMarkerRead>,
  styled: ReadonlySet<string> | undefined,
  entries: PendingEntry[],
  read: ReadonlySet<ConditionalAttributes> = new Set(),
): void {
  for (const [entry, { element, attribute, value }] of markers) {
    const index = element.conditionalAttributes?.indexOf(entry) ?? -1;
    if (index === -1 || read.has(entry)) {
      continue;
    }
    const preview = entry.attributes.style !== undefined;
    if (preview && normalizedClasses(entry).length === 0) {
      delete entry.attributes.style;
    }
    const ruled = styled?.has(attribute) ?? false;
    entries.push({
      kind: "left",
      topic: "styles",
      node: element,
      suffix: `.conditionalAttributes[${index}]`,
      message:
        `The entry for '${entry.condition}' sets ${attribute}="${value}", the marker the engine generates for an entry whose style no class of it carries. ` +
        (ruled
          ? "The marker is kept as a literal attribute of the entry, so the rule keyed on it still applies under the condition"
          : "The stylesheet has no rule keyed on it, so the marker is kept as a literal attribute of the entry and has no effect") +
        (preview
          ? `, and the style the entry's comment shows is ${ruled ? "that rule's" : "left out, since no rule of the stylesheet gives it"}`
          : "") +
        (ruled
          ? ". The rule could not be read back as the entry's style, which the engine would carry on a marker of its own: it tests the marker in another way too, another entry sets the same marker, or a build of the entry's style would not style the markup as the stylesheet does. Give the entry a class and key the rule on it, or write the rule as the entry's style"
          : ". Remove the marker, or write the rule it was set for"),
    });
  }
}

/**
 * Lists each conditional entry whose marker and rule were read back into
 * the entry's style: a build carries the style on a marker it generates
 * again, under the entry's condition.
 *
 * @param markers - The entries and their markers.
 * @param read - The entries read back.
 * @param entries - The report entries to add to.
 */
function noteReadMarkers(
  markers: ReadonlyMap<ConditionalAttributes, ConditionalMarkerRead>,
  read: ReadonlySet<ConditionalAttributes>,
  entries: PendingEntry[],
): void {
  for (const entry of read) {
    const { element, attribute, value } = markers.get(entry)!;
    const index = element.conditionalAttributes?.indexOf(entry) ?? -1;
    entries.push({
      kind: "inferred",
      topic: "styles",
      node: element,
      ...(index === -1 ? {} : { suffix: `.conditionalAttributes[${index}]` }),
      message: `The entry for '${entry.condition}' sets ${attribute}="${value}", the marker the engine generates for an entry whose style no class of it carries, so the rule keyed on it is read back as the entry's style and the marker is left out: a build sets it again under the condition. Built that way and compared with the HTML, the stylesheet styles the markup as before`,
    });
  }
}

/**
 * The tests of one attribute a stylesheet's selectors hold, with the
 * operator and value of each.
 */
function attributeTests(
  root: postcss.Root,
  name: string,
): Array<{ operator?: string; value: string }> {
  const tests: Array<{ operator?: string; value: string }> = [];
  root.walkRules((rule) => {
    try {
      selectorParser((selectors) => {
        selectors.walkAttributes((attribute) => {
          if (attribute.attribute === name) {
            tests.push({
              operator: attribute.operator,
              value: attribute.value ?? "",
            });
          }
        });
      }).processSync(rule.selector);
    } catch {
      // A selector that does not parse is the loader's to report.
    }
  });
  return tests;
}

/** The static classes of a conditional entry. */
function normalizedClasses(entry: ConditionalAttributes): string[] {
  return staticClassesOf({
    type: "element",
    tag: "div",
    attributes: { class: entry.attributes.class },
  });
}

/** Every element of a tree that carries attributes of its own, in order. */
function elementsOf(nodes: TemplateNode[]): ElementNode[] {
  const found: ElementNode[] = [];
  const visit = (children: TemplateNode[]): void => {
    for (const child of children) {
      switch (child.type) {
        case "element":
          found.push(child);
          visit(child.children ?? []);
          for (const projected of Object.values(child.slots ?? {})) {
            visit(Array.isArray(projected) ? projected : projected.content);
          }
          break;
        case "conditional":
          child.conditions.forEach((branch) => visit(branch.children));
          break;
        case "iteration":
        case "fragment":
          visit(child.children);
          break;
        case "slot":
          visit(child.fallback ?? []);
          break;
        default:
          break;
      }
    }
  };
  visit(nodes);
  return found;
}

/** The classes each compound of each selector of a stylesheet names. */
function compoundsOf(root: postcss.Root): string[][] {
  const compounds: string[][] = [];
  root.walkRules((rule) => {
    // A keyframe's selectors (`from`, `50%`) name no element.
    if (
      rule.parent?.type === "atrule" &&
      /keyframes$/.test((rule.parent as postcss.AtRule).name)
    ) {
      return;
    }
    try {
      selectorParser((selectors) => {
        selectors.each((selector) => {
          let current: string[] = [];
          const close = (): void => {
            if (current.length > 0) {
              compounds.push(current);
            }
            current = [];
          };
          selector.each((node) => {
            if (node.type === "combinator") {
              close();
            } else if (node.type === "class") {
              current.push(node.value);
            } else if (
              node.type === "pseudo" &&
              (node.value === ":where" || node.value === ":is")
            ) {
              node.walkClasses((inner) => {
                current.push(inner.value);
              });
            }
          });
          close();
        });
      }).processSync(rule.selector);
    } catch {
      // A selector that does not parse is the loader's to report.
    }
  });
  return compounds;
}

/**
 * Attaches a stylesheet to an imported component through the stylesheet
 * loader, whole or not at all. A modifier or state class with rules and no
 * element becomes a variant with an empty condition. Where the loader
 * refuses any rule, nothing is attached: the stylesheet is kept whole, as
 * written and in its order, in the component-level `style`, and each
 * refusal is listed with the loader's message.
 *
 * The result is checked before it is returned: it is built, and the
 * stylesheet the build writes must style the markup as the input does. A
 * result that fails after attaching falls back to the whole stylesheet.
 *
 * @param component - The imported component, which is changed in place.
 * @param options - The stylesheet, the mode and what the naming read.
 * @returns The template to write and, in `sibling` mode with everything
 *   attached, the stylesheet to keep beside it, as given.
 * @throws When even the whole stylesheet in the component would not style
 *   the markup as the input does.
 */
export function attachStyles(
  component: ComponentNode,
  options: AttachStylesOptions,
): AttachStylesResult {
  const { entries, mode } = options;
  let css = options.stylesheet;
  let root: postcss.Root;
  try {
    root = postcss.parse(css);
  } catch (error) {
    entries.push({
      kind: "left",
      topic: "styles",
      message: `The stylesheet does not parse (${error instanceof Error ? error.message : String(error)}), so none of its rules is read`,
    });
    readConditionalMarkers(options.conditionalMarkers, undefined, entries);
    for (const [element, inline] of options.inlineStyles) {
      entries.push(
        inlineStyleEntry(
          element,
          inline,
          false,
          "",
          inline.declarations.length > 0
            ? "the stylesheet does not parse, so writing it as a node style could not be checked"
            : undefined,
        ),
      );
    }
    return { template: component };
  }
  const elements = elementsOf(component.children);

  // A node the engine marked for a generated selector takes its rules
  // through a class of its own for as long as the loader runs.
  const temporary = new Map<ElementNode, string>();
  // The selector each temporary class stands for, as the stylesheet wrote it.
  const written = new Map<string, string>();
  if (options.generatedNodes.size > 0) {
    if (mode === "inline") {
      let count = 0;
      const seen = new Set<string>();
      const shared = new Set<string>();
      for (const mark of options.generatedNodes.values()) {
        for (const token of new Set(generatedNodeTokens(mark))) {
          (seen.has(token) ? shared : seen).add(token);
        }
      }
      for (const [node, mark] of options.generatedNodes) {
        if (staticClassesOf(node).length > 0) {
          // The node has classes the build did not style it by; its mark
          // stays, and its rules with the component's own.
          continue;
        }
        const name = `${TEMPORARY_CLASS}${count}`;
        count += 1;
        temporary.set(node, name);
        const replacement = replaceGeneratedSelectors(css, mark, shared, name);
        css = replacement.css;
        written.set(
          name,
          replacement.replaced[0] ?? `[${GENERATED_NODE_ATTRIBUTE}="${mark}"]`,
        );
      }
      root = postcss.parse(css);
      // A test of the marks that is left names an element the build marks
      // differently: one of a token two elements share, a test of the
      // attribute's presence, or of one token with `=`. The marks then stay
      // as written, so every such rule still matches what it did.
      const left = leftGeneratedTests(root).find((test) =>
        [...temporary.keys()].some((node) =>
          generatedTestMatches(test, options.generatedNodes.get(node)!),
        ),
      );
      if (left !== undefined) {
        temporary.clear();
        written.clear();
        css = options.stylesheet;
        root = postcss.parse(css);
        entries.push({
          kind: "left",
          topic: "styles",
          message: `The rule '${left.selector}' tests the engine's generated attribute ${GENERATED_NODE_ATTRIBUTE} in a way no one element's mark answers, so every element keeps its mark as a literal attribute and the rules written for the marks still apply. Give the elements classes and write those rules for them`,
        });
      }
    } else {
      for (const [node, mark] of options.generatedNodes) {
        node.attributes = {
          ...(node.attributes ?? {}),
          [GENERATED_NODE_ATTRIBUTE]: mark,
        };
        entries.push({
          kind: "left",
          topic: "styles",
          node,
          message: `The element is styled through the engine's generated attribute ${GENERATED_NODE_ATTRIBUTE}="${mark}", kept as a literal attribute so the stylesheet still applies. Give the element a class and write its rules for that class`,
        });
      }
    }
  }

  // A conditional entry the engine marked takes the rule keyed on its
  // marker through a class of its own for as long as the loader runs, so
  // the rule is read back as the entry's style, which a build carries on a
  // marker it generates again. A marker another entry sets too, or one a
  // selector tests in another way, stays as written with its rule.
  const markedEntries = new Map<ConditionalAttributes, string>();
  if (mode === "inline" && options.conditionalMarkers.size > 0) {
    const setters = new Map<string, number>();
    for (const { attribute } of options.conditionalMarkers.values()) {
      setters.set(attribute, (setters.get(attribute) ?? 0) + 1);
    }
    for (const [entry, { attribute, value }] of options.conditionalMarkers) {
      if (setters.get(attribute) !== 1 || normalizedClasses(entry).length > 0) {
        continue;
      }
      const tests = attributeTests(root, attribute);
      const selector = `[${attribute}="${value}"]`;
      if (
        tests.length === 0 ||
        tests.some((test) => test.operator !== "=" || test.value !== value) ||
        css.split(selector).length - 1 !== tests.length
      ) {
        continue;
      }
      const name = `${TEMPORARY_ENTRY_CLASS}${markedEntries.size}`;
      css = css.split(selector).join(`.${name}`);
      markedEntries.set(entry, name);
      written.set(name, selector);
      const { [attribute]: _marker, ...rest } = entry.attributes;
      entry.attributes = { ...rest, class: name };
    }
    if (markedEntries.size > 0) {
      root = postcss.parse(css);
    }
  }
  // An entry read so whose result is not kept sets its marker again.
  const unreadEntries = (): void => {
    for (const [entry, name] of markedEntries) {
      const { attribute, value } = options.conditionalMarkers.get(entry)!;
      const { class: _class, style: _style, ...rest } = entry.attributes;
      entry.attributes = { ...rest, [attribute]: value };
      previews.delete(entry);
      written.delete(name);
    }
    readConditionalMarkers(
      new Map(
        [...markedEntries.keys()].map((entry) => [
          entry,
          options.conditionalMarkers.get(entry)!,
        ]),
      ),
      attributesNamedBy(postcss.parse(options.stylesheet)),
      entries,
    );
    markedEntries.clear();
  };

  // The style a conditional attribute's comment previews is the rule of
  // its class, which the stylesheet holds: the stylesheet is its source.
  readConditionalMarkers(
    options.conditionalMarkers,
    attributesNamedBy(root),
    entries,
    new Set(markedEntries.keys()),
  );
  const previews = new Map<ConditionalAttributes, NestedStyleObject>();
  const armPreviews = new Map<object, NestedSelectorBlock>();
  for (const element of elements) {
    for (const entry of element.conditionalAttributes ?? []) {
      if (
        entry.attributes.style !== undefined &&
        entry.attributes.class !== undefined
      ) {
        previews.set(entry, entry.attributes.style);
        delete entry.attributes.style;
      }
    }
    for (const variant of element.variants ?? []) {
      if ("condition" in variant && variant.style !== undefined) {
        armPreviews.set(variant, variant.style);
        delete variant.style;
      }
    }
  }

  // Variants: a modifier or state class with rules and no element.
  const { carried } = options;
  const compounds = compoundsOf(root);
  const styled = [...new Set(compounds.flat())].filter(
    (name) => !carried.has(name) && !name.startsWith(TEMPORARY_ENTRY_CLASS),
  );
  const placeholders: Array<{
    element: ElementNode;
    variant: ConditionVariant;
  }> = [];
  if (options.variants) {
    for (const name of styled) {
      for (const element of elements) {
        const classes =
          options.inputClasses.get(element) ?? staticClassesOf(element);
        const named = options.baseClasses.get(element);
        const base = [...(named === undefined ? classes : [named])].find(
          (own) => name.startsWith(`${own}--`) && name.length > own.length + 2,
        );
        const state =
          named !== undefined &&
          name.startsWith("is-") &&
          compounds.some(
            (compound) => compound.includes(name) && compound.includes(named),
          );
        if (base === undefined && !state) {
          continue;
        }
        const written = state ? name.slice(3) : name.slice(base!.length + 2);
        const abstract = written.replace(/[-_]+([a-zA-Z0-9])/g, (_, letter) =>
          String(letter).toUpperCase(),
        );
        const candidates: ConditionVariant[] = [
          ...(named === undefined
            ? []
            : [
                state
                  ? { condition: "", state: abstract }
                  : { condition: "", modifier: abstract },
              ]),
          ...(state ? [] : [{ condition: "", class: name }]),
        ];
        for (const variant of candidates) {
          (element.variants ??= []).push(variant);
          const index = placeholders.length;
          variant.condition = `${PLACEHOLDER}${index}`;
          let accepted = true;
          try {
            attachStylesheet(component, `.${name} { color: red }`, {
              extensions: options.extension ? [options.extension] : [],
            });
          } catch {
            accepted = false;
          }
          if (accepted) {
            placeholders.push({ element, variant });
            entries.push({
              kind: "left",
              topic: "variant",
              node: element,
              suffix: `.variants[${element.variants.length - 1}]`,
              required: true,
              todo: `set the condition that turns on '.${name}', and declare the prop it reads`,
              message: `The stylesheet styles '.${name}', a ${state ? "state" : "modifier"} no element carries, so it is written as a variant with an empty condition. Set 'condition' to the test that turns it on, such as "${abstract}" for a boolean prop or "variant === '${written}'", and declare the prop it reads`,
            });
            break;
          }
          element.variants.pop();
          if (element.variants.length === 0) {
            delete element.variants;
          }
        }
      }
    }
  }

  const extensions = options.extension ? [options.extension] : [];
  for (const [node, name] of temporary) {
    const existing = node.attributes?.class;
    node.attributes = {
      ...(node.attributes ?? {}),
      class:
        existing === undefined
          ? name
          : [...(Array.isArray(existing) ? existing : [existing]), name],
    } as ElementNode["attributes"];
  }
  const attach = (text: string): ComponentNode =>
    attachStylesheet(component, text, {
      extensions,
      componentName: component.name,
      layered: options.layer !== undefined,
    }) as ComponentNode;

  let attached: ComponentNode | undefined;
  let refusals: string[] = [];
  try {
    attached = attach(css);
  } catch (error) {
    if (error instanceof TemplateError) {
      refusals = [
        `the template does not validate yet (${error.message.split("\n")[0]})`,
      ];
    } else if (error instanceof StylesheetError) {
      refusals = [...error.errors];
    } else {
      throw error;
    }
  }

  const restore = (template: ComponentNode, condition = ""): ComponentNode => {
    let text = JSON.stringify(template);
    for (const name of [...temporary.values(), ...markedEntries.values()]) {
      text = text
        .split(`.${name}`)
        .join(JSON.stringify(written.get(name)!).slice(1, -1));
    }
    text = text.replace(new RegExp(`${PLACEHOLDER}\\d+`, "g"), condition);
    const restored = JSON.parse(text) as ComponentNode;
    const entryNames = new Set(markedEntries.values());
    if (entryNames.size > 0) {
      for (const element of elementsOf(restored.children)) {
        for (const entry of element.conditionalAttributes ?? []) {
          const kept = normalizedClasses(entry).filter(
            (name) => !entryNames.has(name),
          );
          if (kept.length === normalizedClasses(entry).length) {
            continue;
          }
          if (kept.length === 0) {
            delete entry.attributes.class;
          } else {
            entry.attributes.class = kept.length === 1 ? kept[0] : kept;
          }
        }
      }
    }
    if (temporary.size > 0) {
      const names = new Set(temporary.values());
      for (const element of elementsOf(restored.children)) {
        const value = element.attributes?.class;
        if (element.attributes === undefined || value === undefined) {
          continue;
        }
        const kept = (Array.isArray(value) ? value : [value]).filter(
          (entry) => typeof entry !== "string" || !names.has(entry),
        );
        if (kept.length === 0) {
          delete element.attributes.class;
        } else {
          element.attributes.class =
            kept.length === 1 && typeof kept[0] === "string" ? kept[0] : kept;
        }
        if (Object.keys(element.attributes).length === 0) {
          delete element.attributes;
        }
      }
    }
    return restored;
  };

  // A preview the stylesheet gave no rule for is the entry's own style.
  const named = new Set(compounds.flat());
  const letters = (name: string): string =>
    name.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
  const restorePreviews = (against: ComponentNode | undefined): void => {
    const counterparts =
      against === undefined ? [] : elementsOf(against.children);
    elements.forEach((element, elementIndex) => {
      (element.conditionalAttributes ?? []).forEach((entry, entryIndex) => {
        const preview = previews.get(entry);
        if (preview === undefined) {
          return;
        }
        const counterpart =
          counterparts[elementIndex]?.conditionalAttributes?.[entryIndex];
        const styled =
          against === undefined
            ? staticClassesOf({
                type: "element",
                tag: "div",
                attributes: { class: entry.attributes.class },
              }).some((name) => named.has(name))
            : counterpart?.attributes.style !== undefined;
        if (!styled) {
          entry.attributes.style = preview;
          if (counterpart !== undefined) {
            counterpart.attributes.style = preview;
          }
        } else {
          delete entry.attributes.style;
        }
      });
      (element.variants ?? []).forEach((variant, variantIndex) => {
        const preview = armPreviews.get(variant);
        if (preview === undefined || !("condition" in variant)) {
          return;
        }
        const counterpart = counterparts[elementIndex]?.variants?.[
          variantIndex
        ] as ConditionVariant | undefined;
        const name = letters(variant.modifier ?? variant.state ?? "");
        const styled =
          against === undefined
            ? [...named].some((written) => letters(written).endsWith(name))
            : counterpart?.style !== undefined;
        if (!styled) {
          variant.style = preview;
          if (counterpart !== undefined) {
            counterpart.style = preview;
          }
        } else {
          delete variant.style;
        }
      });
    });
  };

  /**
   * The markers of the entries read back that a build's markup does not
   * set exactly once, in a conditional comment, as the input did.
   */
  const unsetMarkers = (markup: HtmlNode[]): string[] => {
    const comments: string[] = [];
    const visit = (nodes: HtmlNode[]): void => {
      for (const node of nodes) {
        if (node.kind === "comment") {
          comments.push(node.value);
        } else if (node.kind === "element") {
          visit(node.children);
        }
      }
    };
    visit(markup);
    return [...markedEntries.keys()].flatMap((entry) => {
      const { attribute, value } = options.conditionalMarkers.get(entry)!;
      const marker = `${attribute}="${value}"`;
      const pattern = new RegExp(`(?<![\\w-])${attribute}="${value}"`, "g");
      const count = comments
        .filter((comment) => /^\s*if /.test(comment))
        .reduce(
          (total, comment) => total + (comment.match(pattern)?.length ?? 0),
          0,
        );
      return count === 1 ? [] : [marker];
    });
  };

  /** The stylesheet a build writes for a template, and its markup. */
  const build = (
    template: ComponentNode,
  ): { css: string; markup: HtmlNode[] } => {
    const { files } = processTemplate(template, {
      extensions,
      styling: {
        placement: "separate-file",
        ...(options.layer === undefined ? {} : { layer: options.layer }),
      },
    });
    return {
      css: files.find((file) => file.path.endsWith(".css"))?.content ?? "",
      markup: parseHtml(
        files.find((file) => file.path.endsWith(".html"))?.content ?? "",
      ).nodes,
    };
  };

  const withoutTemporary = (): void => {
    for (const [node, name] of temporary) {
      const value = node.attributes?.class;
      const kept = (Array.isArray(value) ? value : [value]).filter(
        (entry) => entry !== name && entry !== undefined,
      );
      if (node.attributes !== undefined) {
        if (kept.length === 0) {
          delete node.attributes.class;
        } else {
          node.attributes.class =
            kept.length === 1 && typeof kept[0] === "string"
              ? kept[0]
              : (kept as ClassEntry[]);
        }
        if (Object.keys(node.attributes).length === 0) {
          delete node.attributes;
        }
      }
    }
  };

  const expected = options.expected ?? options.stylesheet;
  // The authored stylesheet is matched against the marks the input wrote,
  // not the ones the build writes again, so a rule a mark carried that the
  // build no longer matches is a difference.
  const authoredMarks =
    options.generatedNodes.size === 0
      ? undefined
      : new Map(
          elements.map((element, index) => [
            index,
            new Map([
              [
                GENERATED_NODE_ATTRIBUTE,
                options.generatedNodes.get(element) as string | undefined,
              ],
            ]),
          ]),
        );
  const position = new Map(elements.map((element, index) => [element, index]));
  const inlineElements = [...options.inlineStyles.keys()].filter((element) =>
    position.has(element),
  );
  const paths = new Map<string, ElementNode>();
  const walk = (nodes: TemplateNode[], prefix: string): void => {
    nodes.forEach((node, index) => {
      if (node.type === "element") {
        paths.set(`${prefix}[${index}]`, node);
        walk(node.children ?? [], `${prefix}[${index}].children`);
      }
    });
  };
  walk(component.children, "children");
  /** Why each style attribute that is left out is. */
  const leftOut = new Map<ElementNode, string>();
  const writeInline = (set: ReadonlySet<ElementNode>): void => {
    for (const element of inlineElements) {
      const { style: _style, ...rest } = element.attributes ?? {};
      const inline = options.inlineStyles.get(element)!;
      const style = set.has(element) ? inlineNodeStyle(inline) : inline.bound;
      const attributes = style === undefined ? rest : { ...rest, style };
      if (Object.keys(attributes).length === 0) {
        delete element.attributes;
      } else {
        element.attributes = attributes;
      }
    }
  };

  /**
   * Finds the style attributes that can be the node's own style: builds
   * the result with each of them written so, and takes back every one the
   * comparison with the input shows rendering differently.
   */
  const settle = (
    make: (set: ReadonlySet<ElementNode>) => {
      buildable: ComponentNode;
      attached?: ComponentNode;
    },
  ): {
    comparison?: StylesheetComparison;
    refused?: string[];
    set: Set<ElementNode>;
    attached?: ComponentNode;
  } => {
    const set = new Set(
      inlineElements.filter(
        (element) => options.inlineStyles.get(element)!.declarations.length > 0,
      ),
    );
    for (;;) {
      writeInline(set);
      let made: ReturnType<typeof make>;
      try {
        made = make(set);
      } catch (error) {
        if (!(error instanceof StylesheetError)) {
          throw error;
        }
        const blamed = error.errors.flatMap((message) => {
          const element = paths.get(
            /^The node at (\S+) has styles in the template/.exec(
              message,
            )?.[1] ?? "",
          );
          return element !== undefined && set.has(element) ? [element] : [];
        });
        if (blamed.length === 0) {
          return { refused: [...error.errors], set };
        }
        for (const element of blamed) {
          set.delete(element);
          leftOut.set(
            element,
            "the stylesheet styles the element too, and a node takes its styles from one source, the stylesheet or the template",
          );
        }
        continue;
      }
      const built = build(made.buildable);
      // An entry read back must set its marker again, once, as the input
      // did: a rule the loader put elsewhere would leave the entry no style
      // and the marker unset, and the authored rule would match nothing in
      // the built markup as it does in the built stylesheet.
      const unset = unsetMarkers(built.markup);
      if (unset.length > 0) {
        return {
          refused: unset.map(
            (marker) =>
              `a build of the attached template does not set ${marker} once under its entry's condition, as the HTML does, so the rule keyed on it would not apply as written`,
          ),
          set,
        };
      }
      const comparison = compareStylesheets(
        expected,
        built.css,
        built.markup,
        new Map(
          [...set].map((element) => [
            position.get(element)!,
            options.inlineStyles.get(element)!.declarations,
          ]),
        ),
        authoredMarks,
      );
      const blamed = comparison.differences.filter(
        (difference) =>
          difference.element !== undefined &&
          set.has(elements[difference.element]),
      );
      if (blamed.length > 0) {
        for (const difference of blamed) {
          const element = elements[difference.element!];
          set.delete(element);
          leftOut.set(
            element,
            `as a rule of the stylesheet it would no longer win over ${difference.winner === undefined ? "the stylesheet" : `the rule '${difference.winner}'`}: ${difference.message}`,
          );
        }
        continue;
      }
      if (
        set.size > 0 &&
        (comparison.unchecked > 0 || comparison.differences.length > 0)
      ) {
        for (const element of set) {
          leftOut.set(
            element,
            "writing it as a node style could not be shown to render the same",
          );
        }
        set.clear();
        continue;
      }
      return { comparison, set, attached: made.attached };
    }
  };
  const noteInline = (set: ReadonlySet<ElementNode>): void => {
    for (const element of inlineElements) {
      const inline = options.inlineStyles.get(element)!;
      entries.push(
        inlineStyleEntry(
          element,
          inline,
          set.has(element) && inline.declarations.length > 0,
          "Built that way and compared with the HTML, the element takes the same value for every property, so no rule was relying on losing to it",
          leftOut.get(element),
        ),
      );
    }
  };

  // What the loader attached is checked once more, by building it: the
  // stylesheet the build writes must style the markup as the input does.
  if (attached !== undefined) {
    restorePreviews(attached);
    let settled: ReturnType<typeof settle>;
    try {
      settled = settle((set) => {
        if (inlineElements.length === 0) {
          return { buildable: restore(attached!, "true"), attached: attached! };
        }
        if (mode === "sibling") {
          const again = attach(css);
          return { buildable: restore(again, "true"), attached: again };
        }
        // In the template, a style attribute's declarations join what the
        // stylesheet attaches to the node, after it, as an inline style
        // comes after every rule; the comparison shows whether they still
        // win where they did.
        writeInline(new Set());
        const again = attach(css);
        writeInline(set);
        const counterparts = elementsOf(again.children);
        for (const element of set) {
          const counterpart = counterparts[position.get(element)!];
          const style = counterpart.attributes?.style;
          counterpart.attributes = {
            ...(counterpart.attributes ?? {}),
            style: appendStyle(
              typeof style === "object" && style !== null
                ? (style as NestedStyleObject)
                : {},
              inlineStyleObject(
                options.inlineStyles.get(element)!.declarations,
              ),
            ),
          };
        }
        return { buildable: restore(again, "true"), attached: again };
      });
    } catch (error) {
      settled = {
        refused: [
          `the build of the attached template fails (${error instanceof Error ? error.message.split("\n")[0] : String(error)})`,
        ],
        set: new Set(),
      };
    }
    const { comparison } = settled;
    if (
      comparison !== undefined &&
      comparison.differences.length === 0 &&
      comparison.unchecked === 0
    ) {
      noteInline(settled.set);
      noteReadMarkers(
        options.conditionalMarkers,
        new Set(markedEntries.keys()),
        entries,
      );
      for (const { variant } of placeholders) {
        variant.condition = "";
      }
      withoutTemporary();
      if (mode === "sibling") {
        return { template: component, stylesheet: options.stylesheet };
      }
      const template = restore(settled.attached ?? attached);
      // A marked node the stylesheet gave no rule keeps its mark as written.
      const restored = elementsOf(template.children);
      elements.forEach((element, index) => {
        const mark = options.generatedNodes.get(element);
        const counterpart = restored[index];
        if (
          mark !== undefined &&
          (!temporary.has(element) ||
            counterpart.attributes?.style === undefined)
        ) {
          counterpart.attributes = {
            ...(counterpart.attributes ?? {}),
            [GENERATED_NODE_ATTRIBUTE]: mark,
          };
          entries.push({
            kind: "left",
            topic: "styles",
            node: element,
            message: `The element carries the engine's generated attribute ${GENERATED_NODE_ATTRIBUTE}="${mark}", kept as a literal attribute so the rules written for it still apply. Write those rules for a class of the element`,
          });
        }
      });
      return { template };
    }
    refusals =
      settled.refused ??
      (comparison !== undefined && comparison.differences.length > 0
        ? comparison.differences.map(
            (difference) =>
              `attached to the nodes, the stylesheet would not come back from a build as written: ${difference.message}`,
          )
        : [
            `the check of the attached result looked at ${comparison?.checked ?? 0} states of the component and could not look at ${comparison?.unchecked ?? 0} more, a component this large having too many, so the attachment is not trusted`,
          ]);
    leftOut.clear();
  }

  // The safe thing: the author's stylesheet whole, as written and in its
  // order, as the component's own CSS, with nothing attached to a node.
  unreadEntries();
  restorePreviews(undefined);
  withoutTemporary();
  if (mode === "inline") {
    for (const [node, mark] of options.generatedNodes) {
      node.attributes = {
        ...(node.attributes ?? {}),
        [GENERATED_NODE_ATTRIBUTE]: mark,
      };
    }
  }
  component.style = options.stylesheet.trim();
  entries.push({
    kind: "left",
    topic: "styles",
    message: `No rule of the stylesheet is attached to a node. The stylesheet is kept whole, as written and in its order, in the component's 'style', which every build writes as the component's own CSS, so it styles the markup as before; it does not take part in what a build does with node styles, such as utility classes. ${refusals.length === 1 ? "The reason follows" : `The ${refusals.length} reasons follow`}`,
  });
  for (const refusal of refusals) {
    entries.push({
      kind: "left",
      topic: "styles",
      message: `Not attached: ${refusal}`,
    });
  }
  let settled: ReturnType<typeof settle> | undefined;
  try {
    settled = settle(() => ({
      buildable: JSON.parse(
        JSON.stringify(component).replace(
          new RegExp(`"condition":"${PLACEHOLDER}\\d+"`, "g"),
          '"condition":"true"',
        ),
      ) as ComponentNode,
    }));
  } catch (error) {
    if (!(error instanceof TemplateError)) {
      throw error;
    }
    writeInline(new Set());
    for (const element of inlineElements) {
      leftOut.set(
        element,
        "the template does not validate yet, so writing it as a node style could not be checked",
      );
    }
    entries.push({
      kind: "left",
      topic: "styles",
      message:
        "The styles could not be checked by building the template, which does not validate yet; the stylesheet is in the component as written",
    });
  }
  for (const { variant } of placeholders) {
    variant.condition = "";
  }
  const failed = [
    ...(settled?.refused ?? []),
    ...(settled?.comparison?.differences.map(
      (difference) => difference.message,
    ) ?? []),
    ...((settled?.comparison?.unchecked ?? 0) > 0
      ? [
          `${settled?.comparison?.unchecked} states of the component could not be looked at`,
        ]
      : []),
  ];
  if (failed.length > 0) {
    throw new Error(
      `The import would change what the stylesheet does, so nothing is written: ${failed.join("; ")}`,
    );
  }
  noteInline(settled?.set ?? new Set());
  return { template: component };
}
