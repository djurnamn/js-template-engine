import type {
  ElementNode,
  NestedStyleObject,
  TemplateNode,
  VariantExtensionOverrides,
  VariantStyling,
} from "@js-template-engine/types";

import { normalizeClassList } from "./normalize";
import { unionMembersOf } from "./passthrough";
import { visitElements, visitNodes } from "./traverse";

/**
 * One arm of an element's variants: what applies under one condition. A
 * condition variant gives its own arm and, with `otherwise`, a second arm on
 * the negated condition; a prop variant gives one arm per value.
 */
export interface VariantArm {
  /** The JavaScript condition the arm holds under. */
  readonly condition: string;
  /** For a prop variant's arm: the prop it compares. */
  readonly prop?: string;
  /** For a prop variant's arm: the value the prop is compared with. */
  readonly value?: string;
  /** For an `otherwise` arm: the arm it is the complement of. */
  readonly complementOf?: VariantArm;
  /**
   * The modifier the arm turns on: the one it names, or a prop variant
   * arm's value where it names neither a modifier nor a state.
   */
  readonly modifier?: string;
  /** The state the arm turns on. */
  readonly state?: string;
  /** The arm's literal classes. */
  readonly classes: readonly string[];
  /** The arm's authored style. */
  readonly style?: NestedStyleObject;
  /** The arm's `extensions` block. */
  readonly extensions?: VariantExtensionOverrides;
}

/**
 * How a prop variant's arms compare their prop, read from the prop's
 * declared type:
 *
 * - `string`: with a string literal, `size === 'large'`. `literals` holds the
 *   values of a union of string literals.
 * - `number`: with a number literal, `level === 2`. `literals` holds the
 *   values of a union of number literals, each as `String(Number(value))`.
 * - `boolean`: the type holds only `boolean`, `true` or `false`, which no
 *   value key equals.
 * - `unknown`: any other type, or a name with no type to read, compared with
 *   a string literal.
 *
 * `undefined` and `null` members are set aside. `type` is the declared type,
 * for a message naming it.
 */
export type VariantPropKind =
  | { kind: "string" | "number"; literals?: ReadonlySet<string>; type: string }
  | { kind: "boolean"; type: string }
  | { kind: "unknown" };

/** What a component declares, as far as a prop variant reads it. */
export interface VariantPropSource {
  props?: unknown;
  derived?: unknown;
  extensions?: unknown;
  children?: unknown;
}

/** A value key a number prop can equal: a decimal number literal. */
const NUMBER_KEY = /^-?\d+(\.\d+)?$/;

/**
 * Reads how a component declares the name a prop variant compares.
 *
 * @param component - The component: its props, derived values, extension
 *   overrides and children (a root conditional's branches declare props).
 * @param name - The variant's `prop`.
 * @returns The kind of comparison, or `undefined` when no prop (shared, a
 *   branch's or an extension override's), two-way value or derived value has
 *   the name. A derived value, a two-way value's `current` name and a prop an
 *   extension override declares have no type to read and are `unknown`.
 *
 * @example
 * variantPropKindOf({ props: { level: { type: '1 | 2 | 3' } } }, 'level');
 * // { kind: 'number', literals: Set { '1', '2', '3' }, type: '1 | 2 | 3' }
 */
export function variantPropKindOf(
  component: VariantPropSource,
  name: string,
): VariantPropKind | undefined {
  const types: string[] = [];
  let declared = false;
  let untyped = false;
  const readProps = (props: unknown): void => {
    if (!isRecord(props)) return;
    for (const [propName, definition] of Object.entries(props)) {
      if (!isRecord(definition)) continue;
      if (propName === name) {
        declared = true;
        if (typeof definition.type === "string") {
          types.push(definition.type);
        } else {
          untyped = true;
        }
      }
      const bindable = definition.bindable;
      if (isRecord(bindable) && bindable.current === name) {
        declared = true;
        untyped = true;
      }
    }
  };
  readProps(component.props);
  if (isRecord(component.extensions)) {
    for (const override of Object.values(component.extensions)) {
      if (
        isRecord(override) &&
        isRecord(override.props) &&
        name in override.props
      ) {
        declared = true;
        untyped = true;
      }
    }
  }
  if (Array.isArray(component.children)) {
    visitNodes(component.children as TemplateNode[], "children", (node) => {
      if (node.type !== "conditional" || !Array.isArray(node.conditions)) {
        return;
      }
      for (const branch of node.conditions) {
        if (isRecord(branch)) readProps(branch.props);
      }
    });
  }
  if (isRecord(component.derived) && name in component.derived) {
    declared = true;
    untyped = true;
  }
  if (!declared) {
    return undefined;
  }
  if (untyped || types.length === 0) {
    return { kind: "unknown" };
  }
  const members = types
    .flatMap((type) => unionMembersOf(type))
    .filter((member) => member !== "undefined" && member !== "null");
  const type = types.join(" and ");
  if (members.length === 0) {
    return { kind: "unknown" };
  }
  if (members.every((member) => /^(boolean|true|false)$/.test(member))) {
    return { kind: "boolean", type };
  }
  if (members.every((member) => member === "string")) {
    return { kind: "string", type };
  }
  if (
    members.every((member) => member === "number" || NUMBER_KEY.test(member))
  ) {
    return members.includes("number")
      ? { kind: "number", type }
      : {
          kind: "number",
          literals: new Set(members.map((member) => String(Number(member)))),
          type,
        };
  }
  const literals = new Set<string>();
  for (const member of members) {
    const literal = /^'([^'\\]*)'$|^"([^"\\]*)"$/.exec(member);
    if (literal === null) {
      return { kind: "unknown" };
    }
    literals.add(literal[1] ?? literal[2]);
  }
  return { kind: "string", literals, type };
}

/**
 * The values a prop always holds one of: those of its type, when the type
 * is a union of string literals and the prop is required or has a default,
 * so a component that type-checks never renders with another value or
 * with none. A prop typed any other way, one whose type admits `undefined`
 * or `null`, an optional prop without a default, and a name that is not a
 * prop of the component alone (a derived value, a two-way value, a prop a
 * branch or an extension override declares) have no such set.
 *
 * @param component - The component, as {@link variantPropKindOf} reads it.
 * @param name - The prop's name.
 * @returns The values in declared order, or `undefined`.
 *
 * @example
 * closedPropValuesOf(
 *   { props: { tone: { type: "'plain' | 'loud'", default: 'plain' } } },
 *   'tone'
 * ); // ['plain', 'loud']
 */
export function closedPropValuesOf(
  component: VariantPropSource,
  name: string,
): readonly string[] | undefined {
  const definition = isRecord(component.props)
    ? component.props[name]
    : undefined;
  if (
    !isRecord(definition) ||
    typeof definition.type !== "string" ||
    (definition.default === undefined && definition.required !== true)
  ) {
    return undefined;
  }
  const kind = variantPropKindOf(component, name);
  const members = unionMembersOf(definition.type);
  const values = members.map(
    (member) =>
      /^'([^'\\]*)'$/.exec(member)?.[1] ?? /^"([^"\\]*)"$/.exec(member)?.[1],
  );
  if (
    kind?.kind !== "string" ||
    kind.literals === undefined ||
    values.length === 0 ||
    !values.every((value): value is string => value !== undefined) ||
    kind.literals.size !== new Set(values).size
  ) {
    return undefined;
  }
  return [...new Set(values)];
}

/**
 * Whether a value key is one a number prop can equal: a decimal number
 * literal, and one of the prop's number literals when it is typed as a union
 * of them.
 *
 * @param kind - The prop's kind, `number`.
 * @param value - The value key.
 * @returns Whether an arm keyed by the value can hold.
 */
export function isNumberVariantValue(
  kind: Extract<VariantPropKind, { kind: "string" | "number" }>,
  value: string,
): boolean {
  return (
    NUMBER_KEY.test(value) &&
    (kind.literals === undefined || kind.literals.has(String(Number(value))))
  );
}

/** One variant arm's styling as authored, with its path below the element. */
export interface AuthoredVariantStyling {
  /** The arm's styling object: a condition variant, its `otherwise`, or a value's arm. */
  readonly styling: VariantStyling;
  /** Its path below the element, such as `variants[0].values.large`. */
  readonly path: string;
}

/**
 * Lists the styling of each arm an element's variants author, in arm order,
 * with its path below the element. An entry or arm that is not an object is
 * skipped.
 *
 * @param element - The element node.
 * @returns Each arm's styling and path.
 *
 * @example
 * variantStylings({
 *   type: 'element',
 *   tag: 'a',
 *   variants: [{ condition: 'active', class: 'on', otherwise: { class: 'off' } }],
 * }).map(({ path }) => path);
 * // ['variants[0]', 'variants[0].otherwise']
 */
export function variantStylings(
  element: ElementNode,
): AuthoredVariantStyling[] {
  const stylings: AuthoredVariantStyling[] = [];
  const variants: unknown = element.variants;
  if (!Array.isArray(variants)) {
    return stylings;
  }
  variants.forEach((variant: unknown, index) => {
    const path = `variants[${index}]`;
    if (!isRecord(variant)) {
      return;
    }
    if (typeof variant.prop === "string") {
      if (!isRecord(variant.values)) {
        return;
      }
      for (const [value, arm] of Object.entries(variant.values)) {
        if (isRecord(arm)) {
          stylings.push({ styling: arm, path: `${path}.values.${value}` });
        }
      }
      return;
    }
    stylings.push({ styling: variant, path });
    if (isRecord(variant.otherwise)) {
      stylings.push({
        styling: variant.otherwise,
        path: `${path}.otherwise`,
      });
    }
  });
  return stylings;
}

/** One expanded arm with the path of its styling below the element. */
export interface ExpandedVariantArm {
  readonly arm: VariantArm;
  readonly path: string;
}

/**
 * Expands an element's variants into arms, in order: a prop variant gives
 * one arm per value in key order, each holding under `<prop> === '<value>'`,
 * or under `<prop> === <value>` for a prop typed as numbers; a condition
 * variant gives its own arm and, with `otherwise`, an arm holding under
 * `!(<condition>)`.
 *
 * @param element - The element node.
 * @param component - The component the element belongs to, whose prop types
 *   decide how a prop variant compares; without it every value is compared
 *   as a string.
 * @returns The arms, each with the path of its styling below the element.
 *
 * @example
 * expandVariants({
 *   type: 'element',
 *   tag: 'button',
 *   variants: [{ prop: 'size', values: { small: {}, large: {} } }],
 * }).map(({ arm }) => [arm.condition, arm.modifier]);
 * // [["size === 'small'", 'small'], ["size === 'large'", 'large']]
 */
export function expandVariants(
  element: ElementNode,
  component?: VariantPropSource,
): ExpandedVariantArm[] {
  const arms: ExpandedVariantArm[] = [];
  const variants: unknown = element.variants;
  if (!Array.isArray(variants)) {
    return arms;
  }
  variants.forEach((variant: unknown, index) => {
    const path = `variants[${index}]`;
    if (!isRecord(variant)) {
      return;
    }
    if (typeof variant.prop === "string") {
      const prop = variant.prop.trim();
      if (!isRecord(variant.values)) {
        return;
      }
      const kind =
        component === undefined
          ? undefined
          : variantPropKindOf(component, prop);
      for (const [value, styling] of Object.entries(variant.values)) {
        if (!isRecord(styling)) {
          continue;
        }
        const state = nonEmpty(styling.state);
        const modifier =
          nonEmpty(styling.modifier) ??
          (state === undefined ? nonEmpty(value) : undefined);
        arms.push({
          arm: {
            condition: `${prop} === ${
              kind?.kind === "number" && isNumberVariantValue(kind, value)
                ? value
                : quoted(value)
            }`,
            prop,
            value,
            ...armParts(styling, modifier, state),
          },
          path: `${path}.values.${value}`,
        });
      }
      return;
    }
    if (typeof variant.condition !== "string") {
      return;
    }
    const condition = variant.condition.trim();
    const arm: VariantArm = {
      condition,
      ...armParts(variant, nonEmpty(variant.modifier), nonEmpty(variant.state)),
    };
    arms.push({ arm, path });
    if (isRecord(variant.otherwise)) {
      const otherwise = variant.otherwise;
      arms.push({
        arm: {
          condition: `!(${condition})`,
          complementOf: arm,
          ...armParts(
            otherwise,
            nonEmpty(otherwise.modifier),
            nonEmpty(otherwise.state),
          ),
        },
        path: `${path}.otherwise`,
      });
    }
  });
  return arms;
}

/**
 * The arms of an element's variants, in order; see {@link expandVariants}.
 *
 * @param element - The element node.
 * @param component - The component the element belongs to; see
 *   {@link expandVariants}.
 * @returns The arms, empty for an element without variants.
 *
 * @example
 * expandVariantArms({
 *   type: 'element',
 *   tag: 'span',
 *   variants: [{ condition: 'open', state: 'open', otherwise: { class: 'closed' } }],
 * }).map((arm) => arm.condition);
 * // ['open', '!(open)']
 */
export function expandVariantArms(
  element: ElementNode,
  component?: VariantPropSource,
): VariantArm[] {
  return expandVariants(element, component).map(({ arm }) => arm);
}

/**
 * Whether any element of a node list carries variants.
 *
 * @param nodes - The nodes to look through, at any depth.
 * @returns Whether one of their elements has a non-empty `variants`.
 */
export function hasVariants(nodes: TemplateNode[]): boolean {
  let found = false;
  visitElements(nodes, (element) => {
    if (Array.isArray(element.variants) && element.variants.length > 0) {
      found = true;
    }
  });
  return found;
}

/** The parts of an arm read from its styling. */
function armParts(
  styling: Record<string, unknown>,
  modifier: string | undefined,
  state: string | undefined,
): Pick<VariantArm, "modifier" | "state" | "classes" | "style" | "extensions"> {
  const style = styling.style;
  return {
    ...(modifier === undefined ? {} : { modifier }),
    ...(state === undefined ? {} : { state }),
    classes: normalizeClassList(
      typeof styling.class === "string" || Array.isArray(styling.class)
        ? (styling.class as string | string[])
        : undefined,
    ),
    ...(isRecord(style) && Object.keys(style).length > 0
      ? { style: style as NestedStyleObject }
      : {}),
    ...(isRecord(styling.extensions)
      ? { extensions: styling.extensions as VariantExtensionOverrides }
      : {}),
  };
}

/** A value as a single-quoted JavaScript string literal. */
function quoted(value: string): string {
  return `'${value
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")}'`;
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
