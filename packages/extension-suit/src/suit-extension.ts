import {
  applyCasing,
  createNamingExtension,
  resolveCasing,
  resolveCasings,
  type NameCasing,
  type NameSource,
  type NamingConvention,
  type NamingExtension,
  type NamingKeys,
  type NamingRoot,
  type ResolvedCasing,
} from "@js-template-engine/core";

/**
 * SUIT CSS's key map: its block sits under `extensions.suit`, with
 * `componentName` the component, `descendantName` the part, `modifiers` the
 * modifiers and `states` the states. Another naming convention given it as
 * a source reads names written for SUIT CSS:
 * `bem({ sources: [suitNamingKeys] })`.
 */
export const suitNamingKeys = Object.freeze({
  key: "suit",
  component: "componentName",
  part: "descendantName",
  modifiers: "modifiers",
  states: "states",
} as const) satisfies NamingKeys;

/** How the SUIT CSS extension cases each part of a name. */
export interface SuitCasing {
  /** The component name's casing. Defaults to `'pascal'`. */
  componentName?: NameCasing;
  /** A descendant name's casing. Defaults to `'camel'`. */
  descendantName?: NameCasing;
  /** A modifier name's casing. Defaults to `'camel'`. */
  modifier?: NameCasing;
  /** A state name's casing. Defaults to `'camel'`. */
  state?: NameCasing;
}

/** Options for the SUIT CSS extension. */
export interface SuitOptions {
  /**
   * The casing of each part of a name, each a case by name (`'kebab'`,
   * `'snake'`, `'camel'`, `'pascal'`, `'verbatim'`) or an object naming the
   * case with `acronyms` (for `'camel'` and `'pascal'`) or `letters` (for
   * `'kebab'` and `'snake'`). The component name defaults to `'pascal'` and
   * every other part to `'camel'`, as SUIT CSS writes them. A name written
   * under `extensions.suit` is never recased.
   */
  casing?: SuitCasing;
  /**
   * A word put in front of every component name, in camel case and joined
   * with a hyphen as SUIT CSS writes a namespace: `'djui'` makes the
   * component `Button` the class `djui-Button`. A component name written
   * under `extensions.suit`, or read from another convention's key, takes
   * none.
   */
  namespace?: string;
  /**
   * When a component's root element is named as the component without a
   * name of its own: `'named-components'` (the default) in a component that
   * names at least one node, `'always'` in every component.
   */
  root?: NamingRoot;
  /**
   * The key maps of other conventions whose blocks are read as a source of
   * a node's name and written as SUIT CSS: with `[bemNamingKeys]`, a
   * template written with `extensions.bem` renders as SUIT CSS classes. The
   * blocks of other naming extensions in the same build are read without
   * being listed; any other convention's block is not read.
   */
  sources?: readonly NamingKeys[];
}

/**
 * Builds the SUIT CSS convention from the extension's options: the
 * component `ComponentName`, a descendant `ComponentName-descendantName`, a
 * modifier `ComponentName--modifierName` (on a descendant,
 * `ComponentName-descendantName--modifierName`) and a state `is-stateName`.
 */
function suitConvention(options: SuitOptions): NamingConvention {
  const { namespace } = options;
  if (
    namespace !== undefined &&
    (typeof namespace !== "string" || !/^[A-Za-z0-9_-]+$/.test(namespace))
  ) {
    throw new Error(
      `suit(): 'namespace' must be a word of letters, digits, hyphens and underscores, such as 'djui'; got ${JSON.stringify(namespace)}`,
    );
  }
  const { root } = options;
  if (root !== undefined && root !== "named-components" && root !== "always") {
    throw new Error(
      `suit(): 'root' must be 'named-components' or 'always'; got ${JSON.stringify(root)}`,
    );
  }
  let casing: Record<keyof SuitCasing, ResolvedCasing>;
  try {
    casing = resolveCasings<keyof SuitCasing>(options.casing, {
      componentName: "pascal",
      descendantName: "camel",
      modifier: "camel",
      state: "camel",
    });
  } catch (error) {
    // eslint-disable-next-line preserve-caught-error -- the message carries the original's; attaching a cause would change the thrown error
    throw new Error(`suit(): ${(error as Error).message}`);
  }
  const namespacePrefix =
    namespace === undefined
      ? ""
      : `${applyCasing(namespace, resolveCasing("camel", "namespace"))}-`;
  const written = (
    name: string,
    source: NameSource,
    part: keyof SuitCasing,
  ): string => (source === "own-key" ? name : applyCasing(name, casing[part]));

  return {
    component: (name, source) =>
      `${source === "naming" ? namespacePrefix : ""}${written(name, source, "componentName")}`,
    part: (componentClass, descendant, source) =>
      `${componentClass}-${written(descendant, source, "descendantName")}`,
    modifier: (baseClass, modifier, source) =>
      `${baseClass}--${written(modifier, source, "modifier")}`,
    state: (_baseClass, state, source) =>
      `is-${written(state, source, "state")}`,
    separators: { part: "-", modifier: "--" },
  };
}

/** The SUIT CSS styling extension. */
export interface SuitExtension extends NamingExtension<"suit"> {
  readonly key: "suit";
}

/**
 * Creates the SUIT CSS styling extension.
 *
 * Writes each named element's name as SUIT CSS classes: the base class
 * (`ComponentName`, or `ComponentName-descendantName`) followed by one
 * class per modifier (`base--modifierName`) and one per state
 * (`is-stateName`), appended after the node's static classes. The classes
 * are semantic - generated CSS may use them as selectors.
 *
 * A node's name comes from its `naming`: the component is the component
 * name, a part a descendant of it. The component is the template's
 * declared name unless a node sets `naming.component`. Each name is written
 * in the casing of its part: the component name in pascal case, every
 * other part in camel case, the component name behind the `namespace`. In
 * a component that names at least one node the root element is the
 * component without a `naming` of its own; `root: 'always'` names every
 * component's root.
 *
 * A name written under a node's `extensions.suit` block (`componentName`,
 * `descendantName`, `modifiers`, `states`) is written exactly as given,
 * with no casing and no namespace, and takes the place of the same part of
 * `naming`. A name written under another convention's block is read as
 * the node's name and cased as SUIT CSS cases it, where that convention's
 * extension is in the build or its key map is given in `sources`:
 * `suit({ sources: [bemNamingKeys] })` renders a template written with
 * `extensions.bem`.
 *
 * A state's class is shared between components, so the rule of a variant's
 * state is the compound of the node's class and the state's, written with
 * the weight of one class: `:where(.Button).is-disabled`.
 *
 * @param options - The casing of each part, the namespace, and when a root
 *   is named.
 * @returns The extension.
 * @throws When `casing`, `namespace` or `root` holds a value it does not
 *   take: an unknown casing part, a case that is none of the five,
 *   `acronyms` on a case other than `'camel'` and `'pascal'`, `letters` on
 *   a case other than `'kebab'` and `'snake'`, a `namespace` that is not a
 *   word of letters, digits, hyphens and underscores, or a `root` outside
 *   its values. An option the extension does not have is not read.
 *
 * @example
 * const result = process(template, { extensions: [suit()] });
 * // the root of a component named Button, naming: { modifiers: ['raised'], states: ['disabled'] }
 * // → class="Button Button--raised is-disabled"
 */
export function suit(options: SuitOptions = {}): SuitExtension {
  return createNamingExtension(suitNamingKeys, suitConvention(options), {
    root: options.root,
    sources: options.sources,
  });
}
