import type {
  ElementNode,
  Extension,
  SelfCompoundClassReader,
} from "@js-template-engine/types";

import { normalizeClassList, type NormalizedComponent } from "./normalize";
import { applyStylingExtensions } from "./styling-extensions";
import { visitElements } from "./traverse";
import type { VariantArm } from "./variants";

/** The selector a build writes a rule under, with what it is made of. */
export interface RuleAddress {
  /** The selector, `':where(.Card).is-open'`. */
  readonly selector: string;
  /**
   * The simple selectors the selector compounds, in order:
   * `[':where(.Card)', '.is-open']`.
   */
  readonly parts: readonly string[];
  /** The classes the selector names: `['Card', 'is-open']`. */
  readonly classes: readonly string[];
}

/** The classes one arm of an element's variants turns on. */
export interface VariantArmClasses {
  /** The arm. */
  readonly arm: VariantArm;
  /**
   * Every class the element carries while the arm's condition holds, in
   * rendered order.
   */
  readonly classes: readonly string[];
  /**
   * Those of them a rule may be written under: the arm's literal classes
   * and the classes that name the element.
   */
  readonly selectorClasses: readonly string[];
  /**
   * Where a style of the arm is written. Absent for an arm with no class to
   * carry a rule, and for one whose class the element always carries.
   */
  readonly rule?: RuleAddress;
}

/** The classes one entry of an element's `conditionalAttributes` turns on. */
export interface ConditionalEntryClasses {
  /** The entry's condition. */
  readonly condition: string;
  /** The entry's classes. */
  readonly classes: readonly string[];
  /** Where a style of the entry is written; absent for one with no class. */
  readonly rule?: RuleAddress;
}

/** The classes a build gives one element of a component. */
export interface ElementClasses {
  /** The element, in the component the classes were asked for. */
  readonly element: ElementNode;
  /** The classes the element always carries, in rendered order. */
  readonly classes: readonly string[];
  /**
   * Those of them the element's rule may be written under, the first being
   * the class it is written under: the element's own classes and the
   * classes that name it, less any a styling extension declares ineligible
   * where another can take its place.
   */
  readonly selectorClasses: readonly string[];
  /** The arms of the element's variants, in order. */
  readonly arms: readonly VariantArmClasses[];
  /** The entries of the element's `conditionalAttributes`, in order. */
  readonly conditional: readonly ConditionalEntryClasses[];
  /**
   * The readers of the build's naming extensions for a class compounded
   * with the element's own selector, when any has names for the element;
   * `answerSelfCompoundClass` settles a class from them.
   */
  readonly selfCompoundClasses?: readonly SelfCompoundClassReader[];
}

/** The address of a rule written under one class. */
export function classRuleAddress(className: string): RuleAddress {
  return {
    selector: `.${className}`,
    parts: [`.${className}`],
    classes: [className],
  };
}

/**
 * Reads the classes a build gives each element of a component: the classes
 * it always carries, those of each arm of its variants and each entry of
 * its `conditionalAttributes`, which of them a rule may be written under,
 * and the selector each rule is written under. The classes are the ones
 * the build's styling extensions contribute, so anything that pairs rules
 * with nodes from outside a build, such as a reader of stylesheets, asks
 * here and never works a name out by itself.
 *
 * @param component - The normalized component; it is not changed.
 * @param extensions - The build's extensions.
 * @returns The elements' classes, in document order.
 * @throws {TemplateError} When the component's styling does not process.
 *
 * @example
 * componentClassesOf(component, [bem()])[0].selectorClasses; // ['card']
 */
export function componentClassesOf(
  component: NormalizedComponent,
  extensions: Extension[],
): ElementClasses[] {
  const elements: ElementNode[] = [];
  visitElements(component.children, (element) => {
    elements.push(element);
  });
  const applied = applyStylingExtensions(component, extensions).elementClasses;
  return elements.map((element, index): ElementClasses => {
    const classes = applied?.[index];
    if (classes !== undefined) {
      return { ...classes, element };
    }
    const own = normalizeClassList(element.attributes?.class);
    return {
      element,
      classes: own,
      selectorClasses: own,
      arms: [],
      conditional: (element.conditionalAttributes ?? []).map((entry) => {
        const entryClasses = normalizeClassList(entry.attributes?.class);
        return {
          condition: entry.condition,
          classes: entryClasses,
          ...(entryClasses.length === 0
            ? {}
            : { rule: classRuleAddress(entryClasses[0]) }),
        };
      }),
    };
  });
}
