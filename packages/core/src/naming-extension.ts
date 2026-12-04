import type {
  ElementNode,
  Extension,
  SelfCompoundClassReader,
} from "@js-template-engine/types";
import type { WrittenClass } from "use-naming";

import {
  namesItself,
  namingKeyMapsOf,
  writtenInKeys,
  resolveArmNaming,
  resolveNaming,
  type NameSource,
  type NamingDescription,
  type NamingKeys,
  type NamingReader,
  type NamingRoot,
  type NamingScope,
  type ResolvedNaming,
} from "./naming";
import { normalizeClassList } from "./normalize";
import {
  separatorJoinedReader,
  type CollapseVocabulary,
} from "./self-compound-class";
import type { StylingContext, StylingExtension } from "./styling-extensions";
import type { VariantArm } from "./variants";

/**
 * How one naming convention writes the parts of a node's name as classes.
 * The parts come resolved: which component a node belongs to and where each
 * name was written are decided before the convention is asked. A convention
 * only spells them.
 *
 * Each function is told where the name it writes comes from
 * ({@link NameSource}): a convention writes a name from its own key exactly
 * as given, and applies its casing to any other. A convention with one
 * spelling for every source ignores the argument.
 *
 * @example
 * const convention: NamingConvention = {
 *   component: (name) => name,
 *   part: (componentClass, part) => `${componentClass}__${part}`,
 *   modifier: (baseClass, modifier) => `${baseClass}--${modifier}`,
 *   state: (baseClass, state) => `is-${state}`,
 *   separators: { part: '__', modifier: '--' },
 * };
 */
export interface NamingConvention {
  /** The class of a component, given its name. */
  component(name: string, source: NameSource): string;
  /** The class of a part of a component, given the component's class. */
  part(componentClass: string, part: string, source: NameSource): string;
  /**
   * The class of a modifier of a node, given the node's base class: its
   * component's class, or its part's.
   */
  modifier(baseClass: string, modifier: string, source: NameSource): string;
  /**
   * The class of a state of a node, given the node's base class. A
   * convention that writes a state as a class of its own (`is-open`) leaves
   * the base class out.
   */
  state(baseClass: string, state: string, source: NameSource): string;
  /**
   * Whether a state's class holds the node's base class, as a modifier's
   * does (`button--disabled`). Such a class names its node by itself, so a
   * state's rule is that class alone. Without it a state's class is shared
   * by every node in that state, and its rule is the compound with the
   * node's selector, written so it weighs one class
   * (`:where(.Button).is-disabled`).
   */
  readonly stateIncludesBase?: boolean;
  /**
   * Given when a part's class is always the component's class, the part
   * separator and the part, and a modifier's class the base class, the
   * modifier separator and the modifier. A hand-written modifier class can
   * then be told by its prefix, so a nested style key such as
   * `&.card--wide` on the `card` node is written as the single class
   * `.card--wide`.
   */
  readonly separators?: { part: string; modifier: string };
  /**
   * Tells what a class written by hand is - a component's, a part's, a
   * modifier's with its base, or a state's class of its own - for a
   * convention that can tell more than its separators do (`is-open`, a part
   * joined with a single hyphen). Naming tokens written after such a class
   * are read with it; without it the class is read by its separators.
   */
  read?(className: string): WrittenClass;
}

/** The options every naming extension takes. */
export interface NamingExtensionOptions {
  /**
   * When an element with no element above it is named as the component
   * without a name of its own: `'named-components'` (the default) in a
   * component that names at least one node, `'always'` in every component.
   */
  root?: NamingRoot;
  /**
   * The key maps of other conventions whose blocks the extension reads as
   * a source of a node's name: a template written with another
   * convention's keys then renders under this one. The blocks of the other
   * naming extensions in the same build are read without being listed. A
   * block of a convention that is neither is not read.
   *
   * @example
   * sources: [bemNamingKeys]
   */
  sources?: readonly NamingKeys[];
}

/** The styling extension of a naming convention. */
export interface NamingExtension<Key extends string = string>
  extends StylingExtension {
  readonly key: Key;
  readonly naming: NamingDescription;
  /**
   * How the convention writes each part of a name as a class. The naming
   * tokens of a style key (`:--part()`, `:--modifier()`, `:--state()`) are
   * written through it; an extension without it writes none.
   */
  readonly convention?: NamingConvention;
}

/**
 * Whether an extension is a naming extension: a styling extension that
 * declares the keys of a naming convention.
 *
 * @param extension - An extension of a build.
 * @returns Whether it names nodes.
 *
 * @example
 * extensions.filter(isNamingExtension).length; // 1
 */
export function isNamingExtension(
  extension: Extension,
): extension is NamingExtension {
  return (
    (extension as { kind?: string }).kind === "styling" &&
    typeof (extension as { naming?: unknown }).naming === "object" &&
    (extension as { naming?: unknown }).naming !== null
  );
}

/** A node's name written as the classes of one convention. */
export interface WrittenNaming {
  /** The component's class. */
  readonly componentClass: string;
  /** The node's base class: the component's, or its part's. */
  readonly baseClass: string;
  /** The class of each modifier the node always carries. */
  readonly modifierClasses: readonly string[];
  /** The class of each state the node always carries. */
  readonly stateClasses: readonly string[];
}

/**
 * Writes a resolved name as the classes of a convention.
 *
 * @param naming - The node's resolved name.
 * @param convention - The naming convention.
 * @returns The component's class, the node's base class, and the classes of
 *   its modifiers and states.
 *
 * @example
 * writeNaming(naming, convention).baseClass; // 'button__icon'
 */
export function writeNaming(
  naming: ResolvedNaming,
  convention: NamingConvention,
): WrittenNaming {
  const { sources } = naming;
  const componentClass = convention.component(
    naming.component,
    sources.component,
  );
  const baseClass =
    naming.part === undefined
      ? componentClass
      : convention.part(componentClass, naming.part, sources.part);
  return {
    componentClass,
    baseClass,
    modifierClasses: naming.modifiers.map((modifier) =>
      convention.modifier(baseClass, modifier, sources.modifiers),
    ),
    stateClasses: naming.states.map((state) =>
      convention.state(baseClass, state, sources.states),
    ),
  };
}

/**
 * Resolves an element's name for a naming extension from the styling
 * context it was called with. A part written under the keys of two other
 * conventions and not under `naming` is recorded as a processing error.
 *
 * @param element - The element node.
 * @param context - The styling context the extension was called with.
 * @param reader - The convention's extension key and its `root` option.
 * @param description - The convention's key map and sources, read for a
 *   context that carries no naming scope, such as one built by hand.
 * @returns The resolved name, or `undefined` for a node without one.
 *
 * @example
 * const naming = namingOf(element, context, { key: 'bem' });
 */
export function namingOf(
  element: ElementNode,
  context: StylingContext,
  reader: Pick<NamingReader, "key" | "root">,
  description?: NamingDescription,
): ResolvedNaming | undefined {
  return resolveNaming(
    element,
    context.ancestorElements,
    scopeOf(element, context, description),
    { ...reader, onConflict: conflictReporter(context) },
  );
}

/**
 * Builds the styling extension of a naming convention.
 *
 * The extension contributes classes to each named element: its base class
 * (the component's, or its part's) followed by one class per modifier and
 * one per state, appended after the node's static classes. The classes are
 * semantic - generated CSS may use them as selectors.
 *
 * Each part of a node's name is taken from the first place that gives it:
 * the convention's own block under `extensions.<key>`, read with its key
 * map and written exactly as given; the node's `naming`; then the block of
 * another convention the build reads: one whose extension is in the build,
 * or whose key map is given in `sources`. The component is the node's own,
 * else that of the nearest element above it that sets one, else the
 * template's declared name. An element with no element above it is named
 * as the component without a name of its own, in a component where some
 * element has a `naming` object or, with `root: 'always'`, in every
 * component, unless it sets `naming: false` or refers to another
 * component; in a component with none, it is also named when one of its
 * variant arms needs a class to carry its rule (see `variantsNeedName`).
 * There, a node written in the convention's own keys belongs to the
 * component those keys set, or to none.
 *
 * For each arm of a node's variants the extension contributes the class of
 * the arm's modifier or state, carried while the arm's condition holds. An
 * arm's `extensions.<key>` block takes a `modifier`, and a `state` where
 * the key map has a `states` key, in the convention's own spelling.
 *
 * @param keys - The convention's key map: the extension's name, as it
 *   appears in a build's styling list and under `extensions` in a
 *   template, and which key of that block spells which part.
 * @param convention - How the convention writes each part as a class.
 * @param options - When the convention names a root by itself, and the
 *   key maps of other conventions it reads as a source.
 * @returns The styling extension.
 * @throws When `root` is neither `'named-components'` nor `'always'`.
 *
 * @example
 * const dashed = createNamingExtension(
 *   { key: 'dashed', component: 'component', part: 'part', modifiers: 'modifiers' },
 *   {
 *     component: (name) => name.toLowerCase(),
 *     part: (componentClass, part) => `${componentClass}-${part}`,
 *     modifier: (baseClass, modifier) => `${baseClass}-${modifier}`,
 *     state: (baseClass, state) => `${baseClass}-${state}`,
 *     stateIncludesBase: true,
 *   }
 * );
 * const result = process(template, { extensions: [dashed] });
 */
export function createNamingExtension<Key extends string>(
  keys: NamingKeys & { readonly key: Key },
  convention: NamingConvention,
  options: NamingExtensionOptions = {},
): NamingExtension<Key> {
  const { key } = keys;
  const overrideKeys = keys;
  const sources = options.sources ?? [];
  const description: NamingDescription = { keys, root: options.root, sources };
  const root = options.root ?? "named-components";
  if (root !== "named-components" && root !== "always") {
    throw new Error(
      `'root' must be 'named-components' or 'always'; got ${typeof root === "string" ? `'${String(root)}'` : String(root)}`,
    );
  }
  const reader = { key, root };
  // The name without the conflicts `contributeClasses` already reports.
  const quietNamingOf = (
    element: ElementNode,
    context: StylingContext,
  ): ResolvedNaming | undefined =>
    resolveNaming(
      element,
      context.ancestorElements,
      scopeOf(element, context, description),
      reader,
    );
  return {
    key,
    kind: "styling",
    classKind: "semantic",
    naming: { keys, root, sources },
    convention,
    overrideKeys: {
      node: [
        overrideKeys.component,
        overrideKeys.part,
        overrideKeys.modifiers,
        ...(overrideKeys.states === undefined ? [] : [overrideKeys.states]),
      ],
      variant: [
        "modifier",
        ...(overrideKeys.states === undefined ? [] : ["state"]),
      ],
    },
    contributeClasses(
      element: ElementNode,
      context: StylingContext,
    ): readonly string[] {
      const naming = namingOf(element, context, reader, description);
      if (naming === undefined) {
        const scope = scopeOf(element, context, description);
        const own = (
          element.extensions as Record<string, unknown> | undefined
        )?.[key] as Record<string, unknown> | undefined;
        const named = (value: unknown): boolean =>
          Array.isArray(value)
            ? value.some(named)
            : typeof value === "string" && value.trim() !== "";
        if (
          !isRecord(element.naming) &&
          typeof own === "object" &&
          own !== null &&
          [
            overrideKeys.part,
            overrideKeys.modifiers,
            ...(overrideKeys.states === undefined ? [] : [overrideKeys.states]),
          ].some((name) => named(own[name]))
        ) {
          // A node written in the convention's own keys alone.
          context.warn(
            `The '${key}' override has no effective ${overrideKeys.component}: none is declared on the node or inherited from an ancestor element`,
          );
        } else if (
          scope.componentName === undefined &&
          (isRecord(element.naming) || namesItself(element, scope.keyMaps))
        ) {
          context.warn(
            `The node is named and belongs to no component: none is set on it or on an element above it, and the template declares no name, so the ${key} extension gives it no class`,
          );
        }
        return [];
      }
      const written = writeNaming(naming, convention);
      return [
        written.baseClass,
        ...written.modifierClasses,
        ...written.stateClasses,
      ];
    },
    contributeVariantClasses(
      element: ElementNode,
      arm: VariantArm,
      context: StylingContext,
    ): readonly string[] {
      const naming = quietNamingOf(element, context);
      if (naming === undefined) {
        const scope = scopeOf(element, context, description);
        const dropped = resolveArmNaming(arm, scope, reader);
        if (dropped !== undefined && scope.componentName !== undefined) {
          // Without a name there is no class to write the arm's own from.
          context.warn(
            `The variant arm's ${dropped.kind} '${dropped.name}' gives no class: the element has no name, so the ${key} extension has no class to write it from. Name the element (naming: { part: '...' }, or naming: {} for the component itself), or move the arm to a named element`,
          );
        }
        return [];
      }
      const turnedOn = resolveArmNaming(
        arm,
        scopeOf(element, context, description),
        {
          ...reader,
          onConflict: conflictReporter(context),
        },
      );
      if (turnedOn === undefined) {
        return [];
      }
      const { baseClass } = writeNaming(naming, convention);
      return [
        turnedOn.kind === "modifier"
          ? convention.modifier(baseClass, turnedOn.name, turnedOn.source)
          : convention.state(baseClass, turnedOn.name, turnedOn.source),
      ];
    },
    sharesVariantClass(
      element: ElementNode,
      arm: VariantArm,
      context: StylingContext,
    ): boolean {
      return (
        convention.stateIncludesBase !== true &&
        resolveArmNaming(arm, scopeOf(element, context, description), reader)
          ?.kind === "state"
      );
    },
    selfCompoundClassReader(
      element: ElementNode,
      context: StylingContext,
    ): SelfCompoundClassReader | undefined {
      const vocabulary = vocabularyOf(element, context);
      return vocabulary === undefined
        ? undefined
        : separatorJoinedReader(vocabulary);
    },
    // The same answer in the separator form, for a convention that joins
    // its names with separators; one that does not answers nothing here.
    collapseVocabulary: vocabularyOf,
  };

  /**
   * The element's names as a base class and separators, for a convention
   * that joins a modifier to its base with one: the component's class is
   * given too where the element can carry no class of another part.
   */
  function vocabularyOf(
    element: ElementNode,
    context: StylingContext,
  ): CollapseVocabulary | undefined {
    const naming = quietNamingOf(element, context);
    const separators = convention.separators;
    if (naming === undefined || separators === undefined) {
      return undefined;
    }
    const { componentClass, baseClass } = writeNaming(naming, convention);
    return carriesOnlyOwnPart(
      element,
      context.variantArms ?? [],
      `${componentClass}${separators.part}`,
      baseClass,
      separators.modifier,
    )
      ? {
          baseClass,
          modifierSeparator: separators.modifier,
          block: componentClass,
          elementSeparator: separators.part,
        }
      : { baseClass, modifierSeparator: separators.modifier };
  }
}

/**
 * The naming scope of the element's component: the one the styling context
 * carries, else one built from the element and the elements above it, for
 * a context that carries none.
 */
function scopeOf(
  element: ElementNode,
  context: StylingContext,
  description?: NamingDescription,
): NamingScope {
  if (context.namingScope !== undefined) {
    return context.namingScope;
  }
  const keyMaps =
    description === undefined
      ? {}
      : namingKeyMapsOf([
          { key: description.keys.key, naming: description } as Extension,
        ]);
  const elements = [element, ...context.ancestorElements];
  return {
    namesNodes: elements.some((node) => isRecord(node.naming)),
    // Only the element and those above it are known here.
    namesNodesByConventionKeys: elements.some((node) =>
      writtenInKeys(node, keyMaps),
    ),
    keyMaps,
  };
}

/** Records a conflict between two conventions' keys as a processing error. */
function conflictReporter(context: StylingContext): (message: string) => void {
  return (message) => {
    if (context.error !== undefined) {
      context.error(message);
    } else {
      context.fail(message);
    }
  };
}

/**
 * Whether a node surely carries no class of another part of its component:
 * its literal classes, unconditional, conditional and those of its variant
 * arms, name no part of the component but its own base, no class of it is
 * an expression, and no per-target `attributes` override sets its `class`
 * or `className`, whose values nothing here reads.
 */
function carriesOnlyOwnPart(
  element: ElementNode,
  variantArms: readonly VariantArm[],
  partPrefix: string,
  base: string,
  modifierSeparator: string,
): boolean {
  const overrides = Object.values(element.extensions ?? {}) as unknown[];
  const overridesClass = overrides.some((override) => {
    const attributes = (override as { attributes?: unknown } | null)
      ?.attributes;
    return (
      typeof attributes === "object" &&
      attributes !== null &&
      ("class" in attributes || "className" in attributes)
    );
  });
  const classValue = element.attributes?.class;
  const hasExpression = (
    Array.isArray(classValue) ? classValue : [classValue]
  ).some((entry) => typeof entry === "object" && entry !== null);
  if (overridesClass || hasExpression) {
    return false;
  }
  const classValues = [
    element.attributes?.class,
    ...(element.conditionalAttributes ?? []).map(
      (conditional) => conditional.attributes.class,
    ),
  ];
  return [
    ...classValues.flatMap((value) => normalizeClassList(value)),
    ...variantArms.flatMap((arm) => arm.classes),
  ].every(
    (className) =>
      !className.startsWith(partPrefix) ||
      className === base ||
      className.startsWith(`${base}${modifierSeparator}`),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
