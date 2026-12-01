import {
  componentClassesOf,
  isExpressionBinding,
  normalizeTemplate,
  variantStylings,
  visitElements,
  visitNodes,
} from "@js-template-engine/core";
import type {
  Extension,
  ElementNode,
  NestedSelectorBlock,
  NestedStyleObject,
  SelfCompoundClassReader,
  Template,
} from "@js-template-engine/types";

/** A style object, or a nested block of one. */
export type StyleBlock = NestedSelectorBlock;

/**
 * A place of the template whose `style` is one stylesheet rule: a node, an
 * arm of its variants, or an entry of its `conditionalAttributes`.
 */
export interface StyleCarrier {
  kind: "node" | "arm" | "entry";
  /**
   * The simple selectors a rule's subject must hold for the rule to be this
   * carrier's: `['.card']`, `['.card--large']`, `[':where(.Card)', '.is-open']`.
   */
  anchor: string[];
  /** The selector the build writes the carrier's style under. */
  selector: string;
  /** The classes that selector names, as the build writes them into it. */
  classes: string[];
  /** Where the carrier is in the template: `children[0].variants[0].values.large`. */
  path: string;
  /**
   * For an arm: the variant it belongs to. Two arms of one variant never
   * hold together.
   */
  variant?: string;
  /** Reads the carrier's style, when it has one. */
  read(): StyleBlock | undefined;
  /** Sets the carrier's style. */
  write(style: StyleBlock): void;
}

/** One element of the component with the classes a build gives it. */
export interface ComponentElement {
  /** The element's place among the component's elements, in document order. */
  index: number;
  /** The element's path: `children[0].children[1]`. */
  path: string;
  element: ElementNode;
  /** The class the build writes the element's rules under, when it has one. */
  selectorClass?: string;
  /** Every class the element can carry: always, by an arm or by an entry. */
  carried: Set<string>;
  /** The element's own carrier first, then its arms', then its entries'. */
  carriers: StyleCarrier[];
  /**
   * The readers of the build's naming extensions for a class compounded
   * with the element's own selector, when any has names for the element.
   */
  selfCompoundClasses?: readonly SelfCompoundClassReader[];
  /**
   * Whether the template already writes stylesheet styles on the element,
   * one of its arms or one of its entries.
   */
  styledInline: boolean;
}

/**
 * Whether a style holds anything a stylesheet would hold: a static
 * declaration, a nested block or an include. Expression values render
 * through the target's dynamic style mechanism and are no stylesheet source.
 */
function holdsStylesheetStyles(style: unknown): boolean {
  if (typeof style !== "object" || style === null) {
    return false;
  }
  return Object.entries(style).some(
    ([key, value]) =>
      key !== "$expression" &&
      value !== undefined &&
      !isExpressionBinding(value),
  );
}

/**
 * Reads a component's elements with the classes the build gives each one:
 * the classes it always carries, and the class of each arm of its variants
 * and each entry of its `conditionalAttributes`. The classes and the
 * selector each rule is written under are the engine's own answer for the
 * build's extensions, so a naming extension's convention is read, never
 * guessed.
 *
 * @param template - The template; carriers write their styles into it.
 * @param extensions - The build's extensions.
 * @param componentName - The name of a template without a component node.
 * @returns The elements in document order.
 *
 * @example
 * readComponentElements(template, [bem()], 'Card')[0].selectorClass; // 'card'
 */
export function readComponentElements(
  template: Template,
  extensions: Extension[],
  componentName: string,
): ComponentElement[] {
  const component = normalizeTemplate(template, componentName);
  const componentClasses = componentClassesOf(component, extensions);

  const elements: ComponentElement[] = [];
  let elementIndex = 0;
  visitNodes(
    component.children,
    Array.isArray(template) ? "" : "children",
    (node, path) => {
      if (node.type !== "element") {
        return;
      }
      const built = componentClasses[elementIndex];
      elementIndex += 1;

      const selectorClass: string | undefined = built.selectorClasses[0];
      const carried = new Set(built.selectorClasses);
      const carriers: StyleCarrier[] = [];
      let styledInline = holdsStylesheetStyles(node.attributes?.style);

      if (selectorClass !== undefined) {
        carriers.push({
          kind: "node",
          anchor: [`.${selectorClass}`],
          selector: `.${selectorClass}`,
          classes: [selectorClass],
          path,
          read: () => node.attributes?.style as StyleBlock | undefined,
          write: (style) => {
            node.attributes = {
              ...node.attributes,
              style: style as NestedStyleObject,
            };
          },
        });
      }

      // The arms the build expands stand in the order the template writes
      // them, so each takes the place its style is written at.
      const stylings = variantStylings(node);
      built.arms.forEach((arm, armIndex) => {
        const authored =
          stylings.length === built.arms.length
            ? stylings[armIndex]
            : undefined;
        for (const className of arm.selectorClasses) {
          carried.add(className);
        }
        if (authored === undefined) {
          return;
        }
        if (holdsStylesheetStyles(authored.styling.style)) {
          styledInline = true;
        }
        if (arm.rule === undefined) {
          return;
        }
        const styling = authored.styling;
        carriers.push({
          kind: "arm",
          anchor: [...arm.rule.parts],
          selector: arm.rule.selector,
          classes: [...arm.rule.classes],
          path: `${path}.${authored.path}`,
          variant: `${path}.${/^variants\[\d+\]/.exec(authored.path)?.[0] ?? authored.path}`,
          read: () => styling.style,
          write: (style) => {
            styling.style = style;
          },
        });
      });

      (node.conditionalAttributes ?? []).forEach((entry, entryIndex) => {
        const { classes, rule } = built.conditional[entryIndex];
        for (const className of classes) {
          carried.add(className);
        }
        if (holdsStylesheetStyles(entry.attributes?.style)) {
          styledInline = true;
        }
        if (rule === undefined) {
          return;
        }
        carriers.push({
          kind: "entry",
          anchor: [...rule.parts],
          selector: rule.selector,
          classes: [...rule.classes],
          path: `${path}.conditionalAttributes[${entryIndex}]`,
          read: () => entry.attributes.style as StyleBlock | undefined,
          write: (style) => {
            entry.attributes = {
              ...entry.attributes,
              style: style as NestedStyleObject,
            };
          },
        });
      });

      elements.push({
        index: elements.length,
        path,
        element: node,
        ...(selectorClass === undefined ? {} : { selectorClass }),
        carried,
        carriers,
        ...(built.selfCompoundClasses === undefined
          ? {}
          : { selfCompoundClasses: built.selfCompoundClasses }),
        styledInline,
      });
    },
  );
  return elements;
}

/**
 * Returns a copy of a template without any style: no `style` on a node, an
 * arm of its variants or an entry of its `conditionalAttributes`, and no
 * component-level `style`.
 *
 * @param template - The template.
 * @returns The copy.
 */
export function withoutStyles(template: Template): Template {
  const copy = structuredClone(template);
  if (!Array.isArray(copy)) {
    delete copy.style;
  }
  visitElements(Array.isArray(copy) ? copy : copy.children, (element) => {
    if (element.attributes?.style !== undefined) {
      const { style: _style, ...attributes } = element.attributes;
      element.attributes = attributes;
    }
    for (const { styling } of variantStylings(element)) {
      delete styling.style;
    }
    for (const entry of element.conditionalAttributes ?? []) {
      if (entry.attributes?.style !== undefined) {
        const { style: _style, ...attributes } = entry.attributes;
        entry.attributes = attributes;
      }
    }
  });
  return copy;
}
