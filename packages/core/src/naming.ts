import type {
  ElementNode,
  Extension,
  TemplateNode,
} from "@js-template-engine/types";

import { visitElements } from "./traverse";
import { variantStylings, type VariantArm } from "./variants";

/**
 * A naming convention's key map: the key its block sits under in a node's
 * `extensions`, and which key of that block spells which part of the node's
 * name. A value under one of these keys is written exactly as given by its
 * own convention, and read as the part's name by every convention that is
 * given the map as a source.
 *
 * @example
 * const keys: NamingKeys = {
 *   key: 'dashed',
 *   component: 'component',
 *   part: 'part',
 *   modifiers: 'modifiers',
 * };
 */
export interface NamingKeys {
  /** The key the convention's block sits under in `extensions`. */
  readonly key: string;
  /** The key holding the component. */
  readonly component: string;
  /** The key holding the part. */
  readonly part: string;
  /** The key holding the list of modifiers. */
  readonly modifiers: string;
  /** The key holding the list of states, for a convention that has states. */
  readonly states?: string;
}

/** The parts of a name a key map spells. */
type NamePart = "component" | "part" | "modifiers" | "states";

/**
 * Where one part of a resolved name was written:
 *
 * - `'own-key'`: under the convention's own key, to be written exactly as
 *   given, with no casing and no namespace;
 * - `'naming'`: under the node's `naming`, or taken from the template's
 *   declared name, to be written in the convention's casing, with its
 *   namespace;
 * - `'other-key'`: under another convention's key, to be written in the
 *   convention's casing with no namespace added, since the name may carry
 *   one already.
 */
export type NameSource = "own-key" | "naming" | "other-key";

/** When a naming convention names a component's root by itself. */
export type NamingRoot = "named-components" | "always";

/** What a naming extension declares about itself; see `StylingExtension.naming`. */
export interface NamingDescription {
  /** The key map of the convention's own `extensions` block. */
  readonly keys: NamingKeys;
  /**
   * The key maps of other conventions whose blocks the build reads as a
   * source of a node's name, beside those of the naming extensions passed
   * with it.
   */
  readonly sources?: readonly NamingKeys[];
  /**
   * When an element with no element above it is named as the component
   * without a name of its own: in a component that names at least one node
   * (`'named-components'`, the default), or in every component
   * (`'always'`).
   */
  readonly root?: NamingRoot;
}

/** What a component gives every name resolved in it. */
export interface NamingScope {
  /**
   * The template's declared name, the component of every named node no
   * scope redeclares. Absent for nodes that belong to no named component.
   */
  readonly componentName?: string;
  /**
   * Whether the component names at least one node abstractly: some element
   * of it has a `naming` object. Then an element with no element above it
   * is named as the component by itself, and the template's declared name
   * is the component of a node named by a convention's own keys. A
   * component written with convention keys alone reads under that
   * convention exactly as its keys say.
   */
  readonly namesNodes: boolean;
  /**
   * Whether some element of the component, or one of its variant arms, is
   * written in a convention block the build reads. A root whose arms carry
   * only styles is then left as its keys say; one whose arms carry an
   * abstract `modifier` or `state` is named all the same. Absent reads as
   * `false`.
   */
  readonly namesNodesByConventionKeys?: boolean;
  /**
   * The key map of each convention block read in the component, by
   * extension key.
   */
  readonly keyMaps: Readonly<Record<string, NamingKeys>>;
}

/** A node's name as one naming convention reads it. */
export interface ResolvedNaming {
  /** The component the node belongs to. */
  readonly component: string;
  /**
   * Where the component comes from: `'node'` when the node sets it,
   * `'ancestor'` when an element above it does, `'template'` when it is the
   * template's declared name.
   */
  readonly scope: "node" | "ancestor" | "template";
  /** The part of the component the node is; absent for the component itself. */
  readonly part?: string;
  /** The modifiers the node always carries, in declared order. */
  readonly modifiers: readonly string[];
  /** The states the node always carries, in declared order. */
  readonly states: readonly string[];
  /** Where each part was written, which decides how it is cased. */
  readonly sources: {
    readonly component: NameSource;
    readonly part: NameSource;
    readonly modifiers: NameSource;
    readonly states: NameSource;
  };
}

/** The convention a name is resolved for. */
export interface NamingReader {
  /** The convention's extension key, such as `'bem'`. */
  readonly key: string;
  /** When the convention names a root by itself. */
  readonly root?: NamingRoot;
  /**
   * Called with a message when one part of a name is written under the
   * keys of two other conventions and not under `naming`, so the
   * convention cannot tell which to read.
   */
  readonly onConflict?: (message: string) => void;
}

/**
 * The key map of every convention block a build reads: that of each naming
 * extension in the build, and each key map one of them is given as a
 * source. The block of a convention that is neither is not read.
 *
 * @param extensions - The extensions of the build.
 * @returns The key maps, by the key of their block.
 *
 * @example
 * Object.keys(namingKeyMapsOf([suit({ sources: [bemNamingKeys] })])); // ['bem', 'suit']
 */
export function namingKeyMapsOf(
  extensions: readonly Extension[] = [],
): Record<string, NamingKeys> {
  const keyMaps: Record<string, NamingKeys> = {};
  const descriptions = extensions
    .map((extension) => (extension as { naming?: NamingDescription }).naming)
    .filter(
      (description): description is NamingDescription =>
        description?.keys !== undefined,
    );
  for (const description of descriptions) {
    for (const source of description.sources ?? []) {
      keyMaps[source.key] = source;
    }
  }
  // A convention in the build speaks for its own block.
  for (const description of descriptions) {
    keyMaps[description.keys.key] = description.keys;
  }
  return keyMaps;
}

/**
 * Whether an element names itself: it has a `naming` object, or a
 * convention block the build reads holding one of that convention's
 * naming keys.
 *
 * @param element - The element node.
 * @param keyMaps - The key maps of the convention blocks read.
 * @returns Whether the node carries a name of its own.
 *
 * @example
 * namesItself({ type: 'element', tag: 'i', naming: { part: 'icon' } }, {}); // true
 * namesItself({ type: 'element', tag: 'i', naming: false }, {}); // false
 */
export function namesItself(
  element: ElementNode,
  keyMaps: Readonly<Record<string, NamingKeys>>,
): boolean {
  if (isRecord(element.naming)) {
    return true;
  }
  const overrides = element.extensions as Record<string, unknown> | undefined;
  return Object.entries(keyMaps).some(([key, keyMap]) => {
    const block = overrides?.[key];
    return (
      isRecord(block) &&
      partKeysOf(keyMap).some((name) => block[name] !== undefined)
    );
  });
}

/** The keys of a convention's block that spell a part of a name. */
function partKeysOf(keyMap: NamingKeys): string[] {
  return [
    keyMap.component,
    keyMap.part,
    keyMap.modifiers,
    ...(keyMap.states === undefined ? [] : [keyMap.states]),
  ];
}

/**
 * Whether a component names at least one node abstractly: some element of
 * it, at any depth, has a `naming` object. A convention block names its own
 * node and switches nothing on for the others.
 *
 * @param nodes - The component's children.
 * @returns Whether any element has a `naming` object.
 *
 * @example
 * namesAnyNode([{ type: 'element', tag: 'i', naming: { part: 'icon' } }]); // true
 * namesAnyNode([{ type: 'element', tag: 'i', extensions: { bem: { block: 'x' } } }]); // false
 */
export function namesAnyNode(nodes: TemplateNode[]): boolean {
  let found = false;
  visitElements(nodes, (element) => {
    found = found || isRecord(element.naming);
  });
  return found;
}

/**
 * Whether an element's tag refers to another component: a capitalized tag,
 * or a dynamic tag whose default is one. A class given to such an element
 * is passed into that component.
 */
function isComponentReference(element: ElementNode): boolean {
  const tag: unknown = element.tag;
  const name = isRecord(tag) ? tag.default : tag;
  return typeof name === "string" && /^[A-Z]/.test(name);
}

/**
 * Whether a convention reads an element's name from its own block alone, in
 * a component with no `naming` object: such a node belongs to the component
 * its own keys set, on it or above it, and to no other.
 */
function readsOwnKeysAlone(
  element: ElementNode,
  scope: NamingScope,
  reader: NamingReader,
): boolean {
  const keyMap = scope.keyMaps[reader.key];
  const block = (element.extensions as Record<string, unknown> | undefined)?.[
    reader.key
  ];
  return (
    !scope.namesNodes &&
    reader.root !== "always" &&
    keyMap !== undefined &&
    isRecord(block) &&
    partKeysOf(keyMap).some((name) => block[name] !== undefined)
  );
}

/**
 * Builds the naming scope of a component: its declared name, whether it
 * names any node, and the key maps of the convention blocks its build
 * reads.
 *
 * @param component - The component's name and children.
 * @param extensions - The extensions of the build.
 * @returns The scope.
 *
 * @example
 * namingScopeOf({ name: 'Button', children }, [bem()]).componentName; // 'Button'
 */
export function namingScopeOf(
  component: { name?: string; children: TemplateNode[] },
  extensions: readonly Extension[] = [],
): NamingScope {
  const keyMaps = namingKeyMapsOf(extensions);
  let namesNodesByConventionKeys = false;
  visitElements(component.children, (element) => {
    namesNodesByConventionKeys =
      namesNodesByConventionKeys || writtenInKeys(element, keyMaps);
  });
  return {
    ...(nonEmpty(component.name) === undefined
      ? {}
      : { componentName: component.name }),
    namesNodes: namesAnyNode(component.children),
    namesNodesByConventionKeys,
    keyMaps,
  };
}

/**
 * Whether an element, or one of its variant arms, is written in a
 * convention block the build reads: the element names itself by one, or an
 * arm's block holds a non-empty `modifier`, or a `state` where the key map
 * has states - what a convention reads from an arm.
 *
 * @param element - The element node.
 * @param keyMaps - The key maps of the convention blocks read.
 * @returns Whether the element or an arm of it is written in convention keys.
 *
 * @example
 * writtenInKeys(
 *   { type: 'element', tag: 'div', variants: [{ condition: 'a', extensions: { bem: { modifier: 'a' } } }] },
 *   { bem: bemNamingKeys }
 * ); // true
 */
export function writtenInKeys(
  element: ElementNode,
  keyMaps: Readonly<Record<string, NamingKeys>>,
): boolean {
  if (!isRecord(element.naming) && namesItself(element, keyMaps)) {
    return true;
  }
  return variantStylings(element).some(({ styling }) =>
    Object.entries(keyMaps).some(([key, keyMap]) => {
      const block = (
        styling.extensions as Record<string, unknown> | undefined
      )?.[key];
      return (
        isRecord(block) &&
        (nonEmpty(block.modifier) !== undefined ||
          (keyMap.states !== undefined && nonEmpty(block.state) !== undefined))
      );
    }),
  );
}

/**
 * Whether an element's variants need it to carry a class of its own, in a
 * component with no `naming` object. An arm with an abstract `modifier` or
 * `state` needs one, unless the element or one of its arms is written in a
 * convention block the build reads. An arm with a `style` and neither
 * needs one only where nothing in the component is written in such a
 * block, so a template written in a convention's keys alone reads exactly
 * as its keys say. An arm with only classes or utilities needs none.
 *
 * @param element - The element node.
 * @param scope - The component's naming scope.
 * @returns Whether the element's variants call for its name.
 *
 * @example
 * variantsNeedName(
 *   { type: 'element', tag: 'button', variants: [{ condition: 'disabled', state: 'disabled' }] },
 *   { namesNodes: false, keyMaps: {} }
 * ); // true
 */
export function variantsNeedName(
  element: ElementNode,
  scope: NamingScope,
): boolean {
  if (writtenInKeys(element, scope.keyMaps)) {
    return false;
  }
  const stylings = variantStylings(element).map(({ styling }) => styling);
  const abstract = stylings.some(
    (styling) =>
      nonEmpty(styling.modifier) !== undefined ||
      nonEmpty(styling.state) !== undefined,
  );
  if (abstract) {
    return true;
  }
  return (
    scope.namesNodesByConventionKeys !== true &&
    stylings.some(
      (styling) =>
        isRecord(styling.style) && Object.keys(styling.style).length > 0,
    )
  );
}

/**
 * Whether an element is named in a build: it names itself, or it has no
 * element above it, does not opt out with `naming: false`, is no reference
 * to another component, and its component has a `naming` object on some
 * element, the convention names every root, or one of its variant arms
 * needs a class to carry its rule (see {@link variantsNeedName}).
 *
 * @param element - The element node.
 * @param hasElementAbove - Whether an element is above it in the component,
 *   through fragments, conditionals, iterations and slot fallbacks.
 * @param scope - The component's naming scope.
 * @param root - When the convention names a root by itself.
 * @returns Whether the node has a name.
 */
export function isNamed(
  element: ElementNode,
  hasElementAbove: boolean,
  scope: NamingScope,
  root: NamingRoot = "named-components",
): boolean {
  if (namesItself(element, scope.keyMaps)) {
    return true;
  }
  return (
    !hasElementAbove &&
    element.naming !== false &&
    !isComponentReference(element) &&
    (scope.namesNodes || root === "always" || variantsNeedName(element, scope))
  );
}

/**
 * Resolves an element's name as one naming convention reads it.
 *
 * Each part is taken from the first place that gives it: the convention's
 * own key, the node's `naming`, then another convention's key. The
 * component is the node's own, else that of the nearest element above it
 * that sets one, else the template's declared name. In a component with no
 * `naming` object, a node the convention reads from its own block has no
 * such default: it belongs to the component its own keys set, or to none.
 * A node that does not name itself is named as the component when no
 * element is above it, it does not set `naming: false`, it is no reference
 * to another component, and its component has a `naming` object on some
 * element, the convention names every root, or one of its variant arms
 * needs a class to carry its rule (see {@link variantsNeedName}).
 *
 * @param element - The element node.
 * @param ancestorElements - The elements above it, outermost first.
 * @param scope - The component's naming scope.
 * @param reader - The convention the name is resolved for.
 * @returns The resolved name, or `undefined` for a node without a name or
 *   without a component to belong to.
 *
 * @example
 * resolveNaming(
 *   { type: 'element', tag: 'i', naming: { part: 'icon' } },
 *   [button],
 *   { componentName: 'Button', namesNodes: true, keyMaps: {} },
 *   { key: 'bem' }
 * );
 * // { component: 'Button', scope: 'template', part: 'icon', modifiers: [], states: [], sources: { ... } }
 */
export function resolveNaming(
  element: ElementNode,
  ancestorElements: readonly ElementNode[],
  scope: NamingScope,
  reader: NamingReader,
): ResolvedNaming | undefined {
  if (!isNamed(element, ancestorElements.length > 0, scope, reader.root)) {
    return undefined;
  }
  const read = <Value>(
    node: ElementNode,
    part: NamePart,
    valueOf: (value: unknown) => Value | undefined,
  ): { value: Value; source: NameSource } | undefined =>
    readPart(node, part, valueOf, scope, reader);

  let component = read(element, "component", nonEmpty);
  let componentScope: ResolvedNaming["scope"] = "node";
  for (
    let index = ancestorElements.length - 1;
    component === undefined && index >= 0;
    index -= 1
  ) {
    // The element above reports its own conflicts where it is resolved.
    component = readPart(
      ancestorElements[index],
      "component",
      nonEmpty,
      scope,
      {
        key: reader.key,
      },
    );
    componentScope = "ancestor";
  }
  if (component === undefined) {
    if (
      scope.componentName === undefined ||
      readsOwnKeysAlone(element, scope, reader)
    ) {
      return undefined;
    }
    component = { value: scope.componentName, source: "naming" };
    componentScope = "template";
  }
  const part = read(element, "part", nonEmpty);
  const modifiers = read(element, "modifiers", nameList);
  const states = read(element, "states", nameList);
  return {
    component: component.value,
    scope: componentScope,
    ...(part === undefined ? {} : { part: part.value }),
    modifiers: modifiers?.value ?? [],
    states: states?.value ?? [],
    sources: {
      component: component.source,
      part: part?.source ?? "naming",
      modifiers: modifiers?.source ?? "naming",
      states: states?.source ?? "naming",
    },
  };
}

/** What a variant arm turns on, as one naming convention reads it. */
export interface ResolvedArmNaming {
  /** Whether the arm turns on a modifier or a state. */
  readonly kind: "modifier" | "state";
  /** The modifier's or state's name. */
  readonly name: string;
  /** Where the name was written, which decides how it is cased. */
  readonly source: NameSource;
}

/**
 * Resolves what a variant arm turns on as one naming convention reads it:
 * the `modifier` or `state` of the convention's own block in the arm's
 * `extensions`, else the arm's own `modifier` or `state`, else those of
 * another convention's block. A convention whose key map has no `states`
 * key takes no `state` in its block.
 *
 * @param arm - The variant arm.
 * @param scope - The component's naming scope.
 * @param reader - The convention the arm is resolved for.
 * @returns The modifier or state, or `undefined` for an arm with neither.
 *
 * @example
 * resolveArmNaming(
 *   { condition: 'large', modifier: 'large', classes: [], extensions: { bem: { modifier: 'lg' } } },
 *   scope,
 *   { key: 'bem' }
 * ); // { kind: 'modifier', name: 'lg', source: 'own-key' }
 */
export function resolveArmNaming(
  arm: VariantArm,
  scope: Pick<NamingScope, "keyMaps">,
  reader: NamingReader,
): ResolvedArmNaming | undefined {
  const blockOf = (
    key: string,
  ): Pick<ResolvedArmNaming, "kind" | "name"> | undefined => {
    const block = (arm.extensions as Record<string, unknown> | undefined)?.[
      key
    ];
    if (!isRecord(block)) {
      return undefined;
    }
    const modifier = nonEmpty(block.modifier);
    if (modifier !== undefined) {
      return { kind: "modifier", name: modifier };
    }
    const state =
      scope.keyMaps[key]?.states === undefined
        ? undefined
        : nonEmpty(block.state);
    return state === undefined ? undefined : { kind: "state", name: state };
  };
  const own = blockOf(reader.key);
  if (own !== undefined) {
    return { ...own, source: "own-key" };
  }
  if (arm.modifier !== undefined) {
    return { kind: "modifier", name: arm.modifier, source: "naming" };
  }
  if (arm.state !== undefined) {
    return { kind: "state", name: arm.state, source: "naming" };
  }
  const others = Object.keys(scope.keyMaps)
    .filter((key) => key !== reader.key)
    .map((key) => ({ key, read: blockOf(key) }))
    .filter(
      (
        other,
      ): other is {
        key: string;
        read: Pick<ResolvedArmNaming, "kind" | "name">;
      } => other.read !== undefined,
    );
  if (others.length === 0) {
    return undefined;
  }
  if (others.length > 1) {
    reader.onConflict?.(
      `The variant arm's modifier or state is written under ${others.map((other) => `'extensions.${other.key}'`).join(" and ")} and not as the arm's own 'modifier' or 'state', so the ${reader.key} extension cannot tell which to read; give the arm a 'modifier' or a 'state'`,
    );
  }
  return { ...others[0].read, source: "other-key" };
}

/**
 * Reads one part of a node's name for a convention: its own key, the
 * node's `naming`, then another convention's key.
 */
function readPart<Value>(
  element: ElementNode,
  part: NamePart,
  valueOf: (value: unknown) => Value | undefined,
  scope: NamingScope,
  reader: NamingReader,
): { value: Value; source: NameSource } | undefined {
  const overrides = element.extensions as Record<string, unknown> | undefined;
  const keyed = (key: string): Value | undefined => {
    const block = overrides?.[key];
    const name = scope.keyMaps[key]?.[part];
    return isRecord(block) && name !== undefined
      ? valueOf(block[name])
      : undefined;
  };
  const own = keyed(reader.key);
  if (own !== undefined) {
    return { value: own, source: "own-key" };
  }
  const abstract = isRecord(element.naming)
    ? valueOf(element.naming[part])
    : undefined;
  if (abstract !== undefined) {
    return { value: abstract, source: "naming" };
  }
  const others = Object.keys(scope.keyMaps)
    .filter((key) => key !== reader.key)
    .map((key) => ({ key, value: keyed(key) }))
    .filter(
      (other): other is { key: string; value: Value } =>
        other.value !== undefined,
    );
  if (others.length === 0) {
    return undefined;
  }
  if (others.length > 1) {
    const written = others
      .map(
        (other) =>
          `'extensions.${other.key}.${scope.keyMaps[other.key][part]}'`,
      )
      .join(" and ");
    reader.onConflict?.(
      `The node's ${part} is written under ${written} and not under 'naming', so the ${reader.key} extension cannot tell which to read; give the node's 'naming' ${part === "component" || part === "part" ? `a '${part}'` : `its '${part}'`}`,
    );
  }
  return { value: others[0].value, source: "other-key" };
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/** A list's non-empty names; `undefined` for a value that is no list. */
function nameList(value: unknown): string[] | undefined {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => nonEmpty(entry) !== undefined)
    : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
