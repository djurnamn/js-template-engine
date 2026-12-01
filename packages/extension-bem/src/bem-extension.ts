import {
  applyCasing,
  createNamingExtension,
  namingOf,
  normalizeClassList,
  resolveCasings,
  writeNaming,
  type ClassRuntimeCall,
  type ConditionalModifier,
  type NameCasing,
  type NameSource,
  type NamingConvention,
  type NamingExtension,
  type NamingKeys,
  type NamingRoot,
  type ResolvedCasing,
  type StylingContext,
  type StylingRuntime,
} from "@js-template-engine/core";
import { joinConditions } from "@js-template-engine/core/emitter";
import type { ElementNode } from "@js-template-engine/types";

/**
 * BEM's key map: its block sits under `extensions.bem`, with `block` the
 * component, `element` the part and `modifiers` the modifiers. Another
 * naming convention given it as a source reads names written for BEM:
 * `suit({ sources: [bemNamingKeys] })`.
 */
export const bemNamingKeys = Object.freeze({
  key: "bem",
  component: "block",
  part: "element",
  modifiers: "modifiers",
} as const) satisfies NamingKeys;

/** How the BEM extension cases each part of a name. */
export interface BemCasing {
  /** The block's casing. Defaults to `'kebab'`. */
  block?: NameCasing;
  /** An element's casing. Defaults to `'kebab'`. */
  element?: NameCasing;
  /** A modifier's casing. Defaults to `'kebab'`. */
  modifier?: NameCasing;
  /** A state's casing. Defaults to `'kebab'`. */
  state?: NameCasing;
}

/** Options for the BEM extension. */
export interface BemOptions {
  /** Separator between block and element. Defaults to `'__'`. */
  elementSeparator?: string;
  /** Separator between base class and modifier. Defaults to `'--'`. */
  modifierSeparator?: string;
  /**
   * How a state is written. `'modifier'` (the default) writes it as a
   * modifier of its node, `button--disabled`; `'class'` writes a class of
   * its own, {@link statePrefix} and the state, `is-disabled`.
   */
  state?: "modifier" | "class";
  /**
   * What a state's class starts with under `state: 'class'`: the state
   * `open` is the class `is-open`. Defaults to `'is-'`. Under
   * `state: 'modifier'` it is not read.
   */
  statePrefix?: string;
  /**
   * The casing of each part of a name, each a case by name (`'kebab'`,
   * `'snake'`, `'camel'`, `'pascal'`, `'verbatim'`) or an object naming the
   * case with `acronyms` (for `'camel'` and `'pascal'`) or `letters` (for
   * `'kebab'` and `'snake'`). Every part defaults to `'kebab'`. A name
   * written under `extensions.bem` is never recased.
   */
  casing?: BemCasing;
  /**
   * A word put in front of every block before casing: `'djui'` makes the
   * component `Button` the block `djui-button`, or `DjuiButton` with
   * `casing: { block: 'pascal' }`. A block written under `extensions.bem`,
   * or read from another convention's key, takes none.
   */
  namespace?: string;
  /**
   * When a component's root element is named as the block without a name
   * of its own: `'named-components'` (the default) in a component that
   * names at least one node, `'always'` in every component.
   */
  root?: NamingRoot;
  /**
   * The key maps of other conventions whose blocks are read as a source of
   * a node's name and written as BEM: with `[suitNamingKeys]`, a template
   * written with `extensions.suit` renders as BEM classes. The blocks of
   * other naming extensions in the same build are read without being
   * listed; any other convention's block is not read.
   */
  sources?: readonly NamingKeys[];
  /**
   * How BEM classes are rendered. `'literal'` (default) emits class name
   * strings. `'runtime'` emits `bem(...)` calls - `createBem`/`useBem` from
   * {@link importSource} - for scripted targets, while HTML mode and the
   * stylesheet keep the identical literal classes.
   */
  mode?: "literal" | "runtime";
  /**
   * The package the runtime helper is imported from in `'runtime'` mode.
   * Defaults to `'use-bem'`. Ignored in `'literal'` mode.
   */
  importSource?: string;
}

/** The BEM convention with what the runtime mode reads beside it. */
interface BemConvention extends NamingConvention {
  readonly separators: { part: string; modifier: string };
  /** An element's name as it is written in a class. */
  writtenElement(element: string, source: NameSource): string;
  /** A modifier's name as it is written in a class. */
  writtenModifier(modifier: string, source: NameSource): string;
  /** A state's name as it is written in a class. */
  writtenState(state: string, source: NameSource): string;
}

/**
 * Builds the BEM convention from the extension's options: `block`,
 * `block__element`, `base--modifier`, and a state as a modifier or as a
 * prefixed class of its own.
 */
function bemConvention(options: BemOptions): BemConvention {
  const elementSeparator = options.elementSeparator ?? "__";
  const modifierSeparator = options.modifierSeparator ?? "--";
  const stateForm = options.state ?? "modifier";
  if (stateForm !== "modifier" && stateForm !== "class") {
    throw new Error(
      `bem(): 'state' must be 'modifier' or 'class'; got ${JSON.stringify(stateForm)}`,
    );
  }
  const statePrefix = options.statePrefix ?? "is-";
  const { namespace } = options;
  if (
    namespace !== undefined &&
    (typeof namespace !== "string" || !/^[A-Za-z0-9_-]+$/.test(namespace))
  ) {
    throw new Error(
      `bem(): 'namespace' must be a word of letters, digits, hyphens and underscores, such as 'djui'; got ${JSON.stringify(namespace)}`,
    );
  }
  const { root } = options;
  if (root !== undefined && root !== "named-components" && root !== "always") {
    throw new Error(
      `bem(): 'root' must be 'named-components' or 'always'; got ${JSON.stringify(root)}`,
    );
  }
  let casing: Record<keyof BemCasing, ResolvedCasing>;
  try {
    casing = resolveCasings<keyof BemCasing>(options.casing, {
      block: "kebab",
      element: "kebab",
      modifier: "kebab",
      state: "kebab",
    });
  } catch (error) {
    // eslint-disable-next-line preserve-caught-error -- the message carries the original's; attaching a cause would change the thrown error
    throw new Error(`bem(): ${(error as Error).message}`);
  }
  const written = (
    name: string,
    source: NameSource,
    part: keyof BemCasing,
  ): string => (source === "own-key" ? name : applyCasing(name, casing[part]));

  return {
    component(name, source) {
      if (source !== "naming" || namespace === undefined) {
        return written(name, source, "block");
      }
      return casing.block.case === "verbatim"
        ? `${namespace}${name}`
        : applyCasing(`${namespace} ${name}`, casing.block);
    },
    part: (blockClass, element, source) =>
      `${blockClass}${elementSeparator}${written(element, source, "element")}`,
    modifier: (baseClass, modifier, source) =>
      `${baseClass}${modifierSeparator}${written(modifier, source, "modifier")}`,
    state: (baseClass, state, source) =>
      stateForm === "modifier"
        ? `${baseClass}${modifierSeparator}${written(state, source, "state")}`
        : `${statePrefix}${written(state, source, "state")}`,
    stateIncludesBase: stateForm === "modifier",
    separators: { part: elementSeparator, modifier: modifierSeparator },
    writtenElement: (element, source) => written(element, source, "element"),
    writtenModifier: (modifier, source) =>
      written(modifier, source, "modifier"),
    writtenState: (state, source) => written(state, source, "state"),
  };
}

/** The BEM styling extension. */
export interface BemExtension extends NamingExtension<"bem"> {
  readonly key: "bem";
}

/**
 * Creates the BEM styling extension.
 *
 * Writes each named element's name as BEM classes: the base class (the
 * block, or `block__element`) followed by one class per modifier
 * (`base--modifier`) and one per state, appended after the node's static
 * classes. BEM classes are semantic - generated CSS may use them as
 * selectors.
 *
 * A node's name comes from its `naming`: the component is the block, a
 * part an element of it. The block is the template's declared name unless
 * a node sets `naming.component`. Each name is written in the casing of
 * its part, kebab case by default, the block behind the `namespace`. In a
 * component that names at least one node the root element is the block
 * without a `naming` of its own; `root: 'always'` names every component's
 * root.
 *
 * A name written under a node's `extensions.bem` block (`block`, `element`,
 * `modifiers`) is written exactly as given, with no casing and no
 * namespace, and takes the place of the same part of `naming`. A name
 * written under another convention's block is read as the node's name and
 * cased as BEM cases it, where that convention's extension is in the build
 * or its key map is given in `sources`. In a component with no `naming`
 * object, a node written with `extensions.bem` alone belongs to the block
 * its own keys set, on it or above it; without one it gets no class and a
 * warning.
 *
 * BEM has no state of its own, so a state is written as a modifier
 * (`button--disabled`) unless `state: 'class'` asks for a class of its own
 * (`is-disabled`).
 *
 * @param options - The separators, how a state is written, the casing of
 *   each part, the namespace, when a root is named, and the runtime mode.
 * @returns The extension.
 * @throws When `casing`, `namespace`, `root` or `state` holds a value it
 *   does not take: an unknown casing part, a case that is none of the five,
 *   `acronyms` on a case other than `'camel'` and `'pascal'`, `letters` on
 *   a case other than `'kebab'` and `'snake'`, a `namespace` that is not a
 *   word of letters, digits, hyphens and underscores, or a `root` or
 *   `state` outside its values. An option the extension does not have is
 *   not read.
 *
 * @example
 * const result = process(template, { extensions: [bem()] });
 *
 * @example
 * bem({ namespace: 'djui', casing: { block: 'pascal' } });
 * // the root of a component named Button → 'DjuiButton'
 */
export function bem(options: BemOptions = {}): BemExtension {
  const convention = bemConvention(options);
  const mode = options.mode ?? "literal";
  const importSource = options.importSource ?? "use-bem";
  const modifierSeparator = convention.separators.modifier;
  const reader = { key: "bem", root: options.root } as const;

  /**
   * Runtime-mode binding: per-element `bem(...)` calls plus the constants the
   * scripted targets need to emit the helper import and setup line. The
   * literal classes are unaffected (`contributeClasses` still runs), so HTML
   * mode and stylesheet targeting see the same output as literal mode. A
   * state written as a class of its own is no part of the call: its class
   * is a literal joined after it.
   */
  const runtime: StylingRuntime = {
    importSource,
    elementSeparator: convention.separators.part,
    modifierSeparator,
    helper: { hook: "useBem", factory: "createBem", local: "bem" },
    call(
      element: ElementNode,
      context: StylingContext,
    ): ClassRuntimeCall | undefined {
      const naming = namingOf(element, context, reader, {
        keys: bemNamingKeys,
        root: options.root,
        sources: options.sources,
      });
      if (naming === undefined) {
        return undefined;
      }
      const written = writeNaming(naming, convention);
      const base = written.baseClass;
      const statesAreModifiers = convention.stateIncludesBase === true;
      const staticModifiers = [
        ...naming.modifiers.map((modifier) =>
          convention.writtenModifier(modifier, naming.sources.modifiers),
        ),
        ...(statesAreModifiers
          ? naming.states.map((state) =>
              convention.writtenState(state, naming.sources.states),
            )
          : []),
      ];

      // Fold a conditional class that parses as `{base}{separator}{modifier}`
      // into the call's record argument; out-of-vocabulary conditional classes
      // are left for ordinary conditional rendering. A modifier already
      // static needs no condition, and one repeated across conditional
      // entries is one record key whose conditions are joined, so it applies
      // whenever any of them holds.
      const prefix = `${base}${modifierSeparator}`;
      const conditionsByModifier = new Map<string, string[]>();
      const foldedConditionalClasses: string[] = [];
      for (const conditional of element.conditionalAttributes ?? []) {
        for (const className of normalizeClassList(
          conditional.attributes.class,
        )) {
          if (
            !className.startsWith(prefix) ||
            className.length <= prefix.length
          ) {
            continue;
          }
          const modifier = className.slice(prefix.length);
          if (!foldedConditionalClasses.includes(className)) {
            foldedConditionalClasses.push(className);
          }
          if (staticModifiers.includes(modifier)) {
            continue;
          }
          const conditions = conditionsByModifier.get(modifier);
          if (conditions === undefined) {
            conditionsByModifier.set(modifier, [conditional.condition]);
          } else if (!conditions.includes(conditional.condition)) {
            conditions.push(conditional.condition);
          }
        }
      }
      const foldedModifiers: ConditionalModifier[] = [
        ...conditionsByModifier,
      ].map(([modifier, conditions]) => ({
        modifier,
        condition: joinConditions(conditions),
      }));

      return {
        block: written.componentClass,
        // The template's declared name is the component's one block, as a
        // block the node sets is.
        declaresBlock: naming.scope !== "ancestor",
        elementName:
          naming.part === undefined
            ? undefined
            : convention.writtenElement(naming.part, naming.sources.part),
        staticModifiers,
        conditionalModifiers: foldedModifiers,
        contributedClasses: [
          base,
          ...written.modifierClasses,
          ...(statesAreModifiers ? written.stateClasses : []),
        ],
        foldedConditionalClasses,
        trailingClasses: statesAreModifiers ? [] : written.stateClasses,
      };
    },
  };

  return {
    ...createNamingExtension(bemNamingKeys, convention, {
      root: options.root,
      sources: options.sources,
    }),
    ...(mode === "runtime" ? { runtime } : {}),
  };
}
