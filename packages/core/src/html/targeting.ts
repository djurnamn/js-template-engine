import type {
  ElementNode,
  NestedStyleObject,
  TemplateNode,
} from "@js-template-engine/types";

import { isExpressionBinding } from "../expression-binding";
import { normalizeClassList } from "../normalize";
import { visitElements } from "../traverse";
import {
  deprecatedStatementAtRule,
  transitionResolvedAtRules,
} from "../sass-transition";
import { isAtRuleKeyOf, isStatementKey } from "./writers/style-keys";

export { hasIncludes } from "../sass-transition";

/** The attribute marking elements that need a selector but have no static class. */
export const GENERATED_NODE_ATTRIBUTE = "data-jte-node";

/** How stylesheet rules address one element. */
export interface ElementTarget {
  /**
   * The selector used in generated CSS: `'.button'`, or
   * `'[data-jte-node~="Button-0"]'` for marked elements, matching the value
   * as one token of the attribute's list: a passthrough root writes its own
   * value after the one a composing component marks its reference with.
   */
  selector: string;
  /**
   * Set when the engine marked the element because it needed a selector but
   * had no static class: a zero-based counter over the component's marked
   * elements in document order.
   */
  generatedNodeIndex?: number;
  /**
   * The marker attribute's value, set together with `generatedNodeIndex`:
   * the component's name and the counter, `'Button-0'`. The markup renderer
   * emits it verbatim and the selector matches it, so components sharing a
   * page never match each other's elements.
   */
  generatedNodeValue?: string;
}

/**
 * Returns the `data-jte-node` value for a component's marked element: the
 * component's name, a hyphen and the element's zero-based counter. Any
 * character in the name other than an ASCII letter, digit, `_` or `-` is
 * written as its code point in hexadecimal between underscores (a space
 * reads `_20_`), so the value is safe both as an attribute value and inside
 * a quoted attribute selector, and distinct names stay distinct; an empty
 * name reads `Component`.
 *
 * @param componentName - The component's name: `'StatGrid'`.
 * @param index - The zero-based counter over the component's marked elements.
 * @returns The marker value: `'StatGrid-0'`.
 *
 * @example
 * generatedNodeValue('StatGrid', 0); // 'StatGrid-0'
 */
export function generatedNodeValue(
  componentName: string,
  index: number,
): string {
  return `${markerName(componentName)}-${index}`;
}

/** The component's name as a marker writes it: any character other than an
 *  ASCII letter, digit, `_` or `-` as its code point in hexadecimal between
 *  underscores, and an empty name as `Component`. */
function markerName(componentName: string): string {
  const name = componentName.replace(
    /[^A-Za-z0-9_-]/gu,
    (character) => `_${(character.codePointAt(0) ?? 0).toString(16)}_`,
  );
  return name === "" ? "Component" : name;
}

/** A generated marker carrying the rule of one conditional entry. */
export interface ConditionalMarker {
  /** The attribute's name: `'data-jte-card-item-0'`. */
  attribute: string;
  /** The attribute's value, the component's name: `'CardItem'`. */
  value: string;
  /** The attribute selector of the entry's rule. */
  selector: string;
}

/**
 * Returns the component's name in the form an attribute name takes:
 * lowercase, a hyphen before an uppercase letter that follows a lowercase
 * letter or a digit (`CardItem` reads `card-item`), and any character other
 * than an ASCII letter or digit as its code point in hexadecimal between
 * underscores (`Card-Item` reads `card_2d_item`). Two names give one form
 * only when they differ in case alone, as two component files of one kit
 * cannot on a case-insensitive file system; the form never holds a hyphen
 * before a digit, so a counter after it is read back unambiguously. An empty
 * name reads `component`.
 *
 * @param componentName - The component's name: `'CardItem'`.
 * @returns The name's attribute form: `'card-item'`.
 */
function attributeNameForm(componentName: string): string {
  let form = "";
  let previous = "";
  for (const character of componentName) {
    if (/^[A-Z]$/u.test(character)) {
      form += `${/^[a-z0-9]$/u.test(previous) ? "-" : ""}${character.toLowerCase()}`;
    } else if (/^[a-z0-9]$/u.test(character)) {
      form += character;
    } else {
      form += `_${(character.codePointAt(0) ?? 0).toString(16)}_`;
    }
    previous = character;
  }
  return form === "" ? "component" : form;
}

/**
 * Returns the marker of a component's conditional entry whose rule no class
 * of the entry can carry: an attribute named for the component and the
 * entry's zero-based counter, `data-jte-<component>-<n>` (see
 * {@link attributeNameForm}), holding the component's name as
 * {@link generatedNodeValue} writes it. The entry sets it under its
 * condition, so the rule's attribute selector matches while the condition
 * holds. The component is in the attribute's name, so the markers of two
 * components on one element - a composing component's entry on a reference
 * to a component whose root has entries of its own - are two attributes,
 * and neither replaces the other; each entry of a component has an
 * attribute of its own, so one element carries several at once beside its
 * own `data-jte-node`.
 *
 * @param componentName - The component's name: `'CardItem'`.
 * @param index - The zero-based counter over the component's marked entries.
 * @returns The marker's attribute, value and selector.
 *
 * @example
 * conditionalMarker('CardItem', 0);
 * // { attribute: 'data-jte-card-item-0', value: 'CardItem',
 * //   selector: '[data-jte-card-item-0="CardItem"]' }
 */
export function conditionalMarker(
  componentName: string,
  index: number,
): ConditionalMarker {
  const attribute = `data-jte-${attributeNameForm(componentName)}-${index}`;
  const value = markerName(componentName);
  return { attribute, value, selector: `[${attribute}="${value}"]` };
}

/** Selector targets per element, keyed by node identity. */
export type TargetPlan = Map<ElementNode, ElementTarget>;

/**
 * Returns true when a style object contains nested selector blocks.
 * Expression-valued properties are runtime values, not selector blocks.
 */
export function hasNestedSelectors(style: NestedStyleObject): boolean {
  return Object.values(style).some(
    (value) =>
      typeof value === "object" &&
      value !== null &&
      !isExpressionBinding(value),
  );
}

/**
 * Returns true when a style object contains at least one static plain
 * property. Expression-valued properties render through the target's
 * dynamic style mechanism and never enter generated CSS or static
 * `style` attributes.
 */
export function hasPlainProperties(style: NestedStyleObject): boolean {
  return Object.entries(style).some(
    ([key, value]) =>
      key !== "$expression" &&
      (typeof value === "string" || typeof value === "number"),
  );
}

/**
 * Returns true when a style object carries a top-level key an extension
 * owns: an at-rule key under a name an extension resolves, or a deprecated
 * statement key. Like a nested selector it must reach a stylesheet - it has
 * no form in an inline `style` attribute - so its presence binds the node
 * to a stylesheet even under the `inline` placement.
 *
 * @param style - The node's style object.
 * @param resolved - The at-rule names an extension of the build resolves.
 * @returns Whether the style holds such a key.
 *
 * @example
 * hasClaimedKeys({ '@mixin-call ring': true }, ['mixin-call']); // true
 * hasClaimedKeys({ color: 'red' }, ['mixin-call']); // false
 */
export function hasClaimedKeys(
  style: NestedStyleObject,
  resolved: readonly string[] = transitionResolvedAtRules(),
): boolean {
  return Object.keys(style).some(
    (key) =>
      deprecatedStatementAtRule(key) !== undefined ||
      isAtRuleKeyOf(key, resolved),
  );
}

/**
 * Returns true when a style object carries a top-level statement at-rule
 * (`'@apply px-4': true`). A statement is written in a stylesheet rule and
 * has no form in an inline `style` attribute, so, like a nested selector, it binds
 * the node to a stylesheet under every placement.
 *
 * @param style - The node's style object.
 * @returns Whether the style holds a statement at-rule.
 */
export function hasStatements(style: NestedStyleObject): boolean {
  return Object.entries(style).some(([key, value]) =>
    isStatementKey(key, value),
  );
}

/**
 * Returns true when a style object carries `$expression` values on
 * top-level properties.
 */
export function hasExpressionProperties(style: NestedStyleObject): boolean {
  return Object.values(style).some(
    (value) => value !== undefined && isExpressionBinding(value),
  );
}

/**
 * Assigns a selector class to every element that needs one.
 *
 * An element needs a selector when its styles go to a stylesheet (always
 * under the `in-file` and `separate-file` stylesheet placements; only styles
 * with nested selectors, keys an extension owns or statement at-rules under `inline`). The selector prefers the element's first selector-eligible
 * class - its first static class, or with styling extensions applied the
 * first entry in `selectorClasses` (static classes followed by
 * semantic-extension classes; utility classes are never selectors). Only
 * elements without one are marked with a `data-jte-node="<Name>-<n>"`
 * attribute (see {@link generatedNodeValue}) and addressed through an
 * attribute selector that matches the value as one token of a
 * space-separated list (`[data-jte-node~="<Name>-<n>"]`), since a
 * passthrough root joins its own value to the one a composing component
 * marks its reference with - the authored class list is never extended. The
 * component's name in the value keeps markers unique across components
 * whose stylesheets share a page, so a caller rendering more than one
 * component onto a page must pass each one's `componentName`; left out, every
 * component marks as `Component` and their selectors collide.
 *
 * `scriptingStrategy` is deprecated and ignored - no output wires events
 * through selectors - and is removed in 3.0.0.
 *
 * @param children - The component's nodes.
 * @param placement - The stylesheet placement.
 * @param scriptingStrategy - Deprecated and ignored.
 * @param selectorClasses - Per-element selector-eligible classes, once
 * styling extensions have been applied.
 * @param componentName - The component's name, which namespaces its
 * markers. Defaults to `'Component'`.
 * @returns The selector target of every element that needs one.
 */
export function planTargets(
  children: TemplateNode[],
  placement: string,
  scriptingStrategy?: string,
  selectorClasses?: ReadonlyMap<ElementNode, readonly string[]>,
  componentName = "Component",
): TargetPlan {
  const plan: TargetPlan = new Map();
  let markedCount = 0;

  visitElements(children, (element) => {
    if (!needsSelector(element, placement)) {
      return;
    }
    const eligibleClasses =
      selectorClasses?.get(element) ??
      normalizeClassList(element.attributes?.class);
    if (eligibleClasses.length > 0) {
      plan.set(element, { selector: `.${eligibleClasses[0]}` });
    } else {
      const generatedNodeIndex = markedCount;
      markedCount += 1;
      const value = generatedNodeValue(componentName, generatedNodeIndex);
      plan.set(element, {
        selector: `[${GENERATED_NODE_ATTRIBUTE}~="${value}"]`,
        generatedNodeIndex,
        generatedNodeValue: value,
      });
    }
  });

  return plan;
}

function needsSelector(element: ElementNode, placement: string): boolean {
  const style = element.attributes?.style;
  // A whole-object `$expression` does not preclude static / nested / owned
  // keys on the same node; the predicates below ignore the `$expression` key,
  // so a mixed node is bound by its stylesheet-bound siblings and a pure
  // whole-object expression (no such siblings) is not.
  if (style === undefined) {
    return false;
  }
  return placement === "inline"
    ? hasNestedSelectors(style) || hasClaimedKeys(style) || hasStatements(style)
    : hasNestedSelectors(style) ||
        hasPlainProperties(style) ||
        hasClaimedKeys(style) ||
        hasStatements(style);
}
