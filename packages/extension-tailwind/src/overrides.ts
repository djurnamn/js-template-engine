/**
 * Node-level overrides for the Tailwind extension, carried under
 * `extensions.tailwind` on element nodes.
 *
 * `classes` accepts an array (canonical) or a space-separated string, and
 * passes through verbatim: responsive and pseudo-class variants are spelled
 * inline (`md:px-6`, `hover:bg-blue-700`).
 *
 * @example
 * const node: ElementNode = {
 *   type: 'element',
 *   tag: 'button',
 *   extensions: {
 *     tailwind: { classes: ['px-4', 'py-2', 'hover:bg-blue-700'] },
 *   },
 * };
 */
export interface TailwindNodeOverrides {
  /** Tailwind utility classes, contributed in declared order. */
  classes?: string | string[];
}

/**
 * Overrides for the Tailwind extension on one arm of an element's
 * `variants`, carried under the arm's `extensions.tailwind`: the utilities
 * the arm turns on while its condition holds.
 *
 * @example
 * const node: ElementNode = {
 *   type: 'element',
 *   tag: 'button',
 *   naming: {},
 *   variants: [
 *     {
 *       prop: 'size',
 *       values: {
 *         small: { extensions: { tailwind: { classes: 'px-3 py-1' } } },
 *         large: { extensions: { tailwind: { classes: 'px-6 py-3' } } },
 *       },
 *     },
 *   ],
 * };
 */
export interface TailwindVariantOverrides {
  /** Tailwind utility classes, contributed in declared order. */
  classes?: string | string[];
}

declare module "@js-template-engine/types" {
  interface ExtensionOverrides {
    tailwind?: TailwindNodeOverrides;
  }
  interface VariantExtensionOverrides {
    tailwind?: TailwindVariantOverrides;
  }
}
