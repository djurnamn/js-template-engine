/**
 * A node's name in SUIT CSS's own words, under `extensions.suit` on an
 * element node. The SUIT extension writes each value exactly as given: no
 * casing and no namespace is applied. Every other naming convention reads
 * the same values as the node's name, `componentName` as its component and
 * `descendantName` as its part, and writes them its own way.
 *
 * Each key stands for its own part. A node without `componentName` belongs
 * to the component of the nearest element above it that sets one, through
 * fragments, conditionals, iterations and slot fallbacks, else to the
 * template's declared name. A part this block leaves out is read from the
 * node's `naming`.
 *
 * @example
 * const node: ElementNode = {
 *   type: 'element',
 *   tag: 'span',
 *   extensions: {
 *     suit: { descendantName: 'icon', states: ['hidden'] },
 *   },
 * };
 * // below an element with { componentName: 'Btn' }
 * // → contributes 'Btn-icon is-hidden'
 */
export interface SuitNodeOverrides {
  /** The component name, written as given. It holds for the node's descendants. */
  componentName?: string;
  /** The descendant name, written as given and joined to the component name. */
  descendantName?: string;
  /** Modifier names, each written as given and appended to the base class. */
  modifiers?: string[];
  /** State names, each written as given after `is-`. */
  states?: string[];
}

/**
 * What a variant arm turns on in SUIT CSS's own words, under
 * `extensions.suit` on the arm: a modifier or a state, written exactly as
 * given in place of the arm's own `modifier` or `state`.
 *
 * @example
 * const arm: VariantStyling = {
 *   state: 'disabled',
 *   extensions: { suit: { state: 'off' } },
 * };
 * // → the class 'is-off' under suit()
 */
export interface SuitVariantOverrides {
  /** The modifier name, written as given. */
  modifier?: string;
  /** The state name, written as given after `is-`. */
  state?: string;
}

declare module "@js-template-engine/types" {
  interface ExtensionOverrides {
    suit?: SuitNodeOverrides;
  }
  interface VariantExtensionOverrides {
    suit?: SuitVariantOverrides;
  }
}
