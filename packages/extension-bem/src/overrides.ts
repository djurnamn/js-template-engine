/**
 * A node's name in BEM's own words, under `extensions.bem` on an element
 * node. The BEM extension writes each value exactly as given: no casing and
 * no namespace is applied. Every other naming convention reads the same
 * values as the node's name, `block` as its component and `element` as its
 * part, and writes them its own way.
 *
 * The contributed base class is `block`, or `block` joined with `element`
 * by the element separator when `element` is present; each entry in
 * `modifiers` appends one modifier class to the base, in declared order.
 *
 * Each key stands for its own part. A node without `block` belongs to the
 * component of the nearest element above it that sets one, through
 * fragments, conditionals, iterations and slot fallbacks, else to the
 * template's declared name. A part this block leaves out is read from the
 * node's `naming`.
 *
 * @example
 * const node: ElementNode = {
 *   type: 'element',
 *   tag: 'span',
 *   extensions: {
 *     bem: { element: 'icon', modifiers: ['large'] },
 *   },
 * };
 * // below an element with { block: 'DjuiButton' }
 * // → contributes 'DjuiButton__icon DjuiButton__icon--large'
 */
export interface BemNodeOverrides {
  /** The BEM block, written as given. It holds for the node's descendants. */
  block?: string;
  /** The BEM element, written as given and joined to the block. */
  element?: string;
  /** BEM modifiers, each written as given and appended to the base class. */
  modifiers?: string[];
}

/**
 * What a variant arm turns on in BEM's own words, under `extensions.bem`
 * on the arm: the modifier, written exactly as given in place of the arm's
 * own `modifier` or `state`.
 *
 * @example
 * const arm: VariantStyling = {
 *   modifier: 'large',
 *   extensions: { bem: { modifier: 'lg' } },
 * };
 * // on the 'button' node → the class 'button--lg' under bem()
 */
export interface BemVariantOverrides {
  /** The BEM modifier, written as given. */
  modifier?: string;
}

declare module "@js-template-engine/types" {
  interface ExtensionOverrides {
    bem?: BemNodeOverrides;
  }
  interface VariantExtensionOverrides {
    bem?: BemVariantOverrides;
  }
}
