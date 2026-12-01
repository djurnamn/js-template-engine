/**
 * What the conversion of styles to utilities knows about CSS properties:
 * which two can set the same value, which one replaces another whole, how a
 * `border` shorthand reads as its longhands, and which of two utilities of
 * the same variants Tailwind's stylesheet places first.
 *
 * A flow-relative pair (`padding-inline`) is read as the left and right
 * edges, and `padding-block` as the top and bottom ones, as in a horizontal
 * writing mode. A single flow-relative edge (`padding-inline-start`) is
 * either edge of its axis.
 */

import { TAILWIND_PROPERTY_ORDER } from "./tailwind-property-order";

const SIDES = ["top", "right", "bottom", "left"];
const LOGICAL_SIDES = [
  "inline-start",
  "inline-end",
  "block-start",
  "block-end",
];
const BORDER_PARTS = ["width", "style", "color"];

/** Each shorthand with the properties it sets, one level down. */
const SHORTHANDS: Record<string, readonly string[]> = {
  margin: SIDES.map((side) => `margin-${side}`),
  "margin-inline": ["margin-left", "margin-right"],
  "margin-block": ["margin-top", "margin-bottom"],
  padding: SIDES.map((side) => `padding-${side}`),
  "padding-inline": ["padding-left", "padding-right"],
  "padding-block": ["padding-top", "padding-bottom"],
  inset: SIDES,
  "inset-inline": ["left", "right"],
  "inset-block": ["top", "bottom"],
  border: [
    ...BORDER_PARTS.map((part) => `border-${part}`),
    "border-image-source",
    "border-image-slice",
    "border-image-width",
    "border-image-outset",
    "border-image-repeat",
  ],
  ...Object.fromEntries(
    BORDER_PARTS.flatMap((part) => [
      [`border-${part}`, SIDES.map((side) => `border-${side}-${part}`)],
      [
        `border-inline-${part}`,
        [`border-left-${part}`, `border-right-${part}`],
      ],
      [`border-block-${part}`, [`border-top-${part}`, `border-bottom-${part}`]],
    ]),
  ),
  ...Object.fromEntries(
    [...SIDES, ...LOGICAL_SIDES].map((side) => [
      `border-${side}`,
      BORDER_PARTS.map((part) => `border-${side}-${part}`),
    ]),
  ),
  "border-inline": BORDER_PARTS.map((part) => `border-inline-${part}`),
  "border-block": BORDER_PARTS.map((part) => `border-block-${part}`),
  "border-radius": [
    "border-top-left-radius",
    "border-top-right-radius",
    "border-bottom-right-radius",
    "border-bottom-left-radius",
  ],
  gap: ["row-gap", "column-gap"],
  overflow: ["overflow-x", "overflow-y"],
  "overscroll-behavior": ["overscroll-behavior-x", "overscroll-behavior-y"],
  background: [
    "background-color",
    "background-image",
    "background-position",
    "background-size",
    "background-repeat",
    "background-attachment",
    "background-origin",
    "background-clip",
  ],
  font: [
    "font-family",
    "font-size",
    "font-style",
    "font-weight",
    "font-stretch",
    "font-variant",
    "line-height",
  ],
  flex: ["flex-grow", "flex-shrink", "flex-basis"],
  "flex-flow": ["flex-direction", "flex-wrap"],
  outline: ["outline-width", "outline-style", "outline-color"],
  transition: [
    "transition-property",
    "transition-duration",
    "transition-timing-function",
    "transition-delay",
    "transition-behavior",
  ],
  animation: [
    "animation-name",
    "animation-duration",
    "animation-timing-function",
    "animation-delay",
    "animation-iteration-count",
    "animation-direction",
    "animation-fill-mode",
    "animation-play-state",
  ],
  "text-decoration": [
    "text-decoration-line",
    "text-decoration-style",
    "text-decoration-color",
    "text-decoration-thickness",
  ],
  "list-style": ["list-style-type", "list-style-position", "list-style-image"],
  "place-content": ["align-content", "justify-content"],
  "place-items": ["align-items", "justify-items"],
  "place-self": ["align-self", "justify-self"],
  "grid-column": ["grid-column-start", "grid-column-end"],
  "grid-row": ["grid-row-start", "grid-row-end"],
  "grid-area": [
    "grid-row-start",
    "grid-column-start",
    "grid-row-end",
    "grid-column-end",
  ],
  columns: ["column-width", "column-count"],
  "white-space": ["white-space-collapse", "text-wrap-mode"],
  "text-wrap": ["text-wrap-mode", "text-wrap-style"],
};

/**
 * Shorthands whose longhands are not listed: a longer property named after
 * one of them is taken to be set by it.
 */
const UNLISTED_SHORTHANDS = [
  "mask",
  "grid",
  "grid-template",
  "font-variant",
  "font-synthesis",
  "column-rule",
  "scroll-margin",
  "scroll-margin-inline",
  "scroll-margin-block",
  "scroll-padding",
  "scroll-padding-inline",
  "scroll-padding-block",
  "text-emphasis",
  "border-image",
  "background-position",
  "container",
  "offset",
  "contain-intrinsic-size",
  "scroll-timeline",
  "view-timeline",
  "animation-range",
];

/** A property under the name its family is listed with. */
const PROPERTY_ALIASES: Record<string, string> = {
  "grid-gap": "gap",
  "grid-row-gap": "row-gap",
  "grid-column-gap": "column-gap",
  "word-wrap": "overflow-wrap",
};

/**
 * Every property the tables above name: each shorthand, each property one
 * sets, and each alias.
 */
export const TABLE_PROPERTIES: readonly string[] = [
  ...new Set([
    ...Object.keys(SHORTHANDS),
    ...Object.values(SHORTHANDS).flat(),
    ...UNLISTED_SHORTHANDS,
    ...Object.keys(PROPERTY_ALIASES),
    ...Object.values(PROPERTY_ALIASES),
  ]),
];

/** The longhand properties a property sets: itself, unless it is a shorthand. */
function longhandsOf(property: string): string[] {
  const name = PROPERTY_ALIASES[property] ?? property;
  const parts = SHORTHANDS[name];
  return parts === undefined ? [name] : parts.flatMap(longhandsOf);
}

/** A box edge, corner or axis a longhand sets. */
interface Edge {
  family: string;
  /** Whether the longhand names the edge by flow (`margin-inline-start`). */
  logical: boolean;
  /** The axis the edge lies on, where it has one. */
  axis?: "inline" | "block";
}

/**
 * The box edge or axis a longhand sets, with whether it names it by flow
 * (`margin-inline-start`, `inline-size`) or physically (`margin-left`,
 * `width`).
 */
function edgeOf(longhand: string): Edge | undefined {
  const size = /^(min-|max-)?(width|height|inline-size|block-size)$/.exec(
    longhand,
  );
  if (size !== null) {
    return {
      family: `${size[1] ?? ""}size`,
      logical: size[2].endsWith("-size"),
      axis:
        size[2] === "width" || size[2] === "inline-size" ? "inline" : "block",
    };
  }
  const physical =
    /^(?:(margin|padding)-(top|right|bottom|left)|(top|right|bottom|left)|border-(top|right|bottom|left)-(width|style|color))$/.exec(
      longhand,
    );
  if (physical !== null) {
    const side = physical[2] ?? physical[3] ?? physical[4];
    return {
      family:
        physical[1] ??
        (physical[3] !== undefined ? "inset" : `border-${physical[5]}`),
      logical: false,
      axis: side === "left" || side === "right" ? "inline" : "block",
    };
  }
  const logical =
    /^(?:(margin|padding|inset)-(inline|block)-(?:start|end)|border-(inline|block)-(?:start|end)-(width|style|color))$/.exec(
      longhand,
    );
  if (logical !== null) {
    return {
      family: logical[1] ?? `border-${logical[4]}`,
      logical: true,
      axis: (logical[2] ?? logical[3]) as "inline" | "block",
    };
  }
  const corner =
    /^border-(?:(top|bottom)-(?:left|right)|(start|end)-(?:start|end))-radius$/.exec(
      longhand,
    );
  return corner === null
    ? undefined
    : { family: "radius", logical: corner[2] !== undefined };
}

/** Whether two longhands can set the same value. */
function longhandsOverlap(one: string, other: string): boolean {
  if (one === other) {
    return true;
  }
  const oneEdge = edgeOf(one);
  const otherEdge = edgeOf(other);
  if (
    oneEdge !== undefined &&
    otherEdge !== undefined &&
    oneEdge.family === otherEdge.family &&
    oneEdge.logical !== otherEdge.logical &&
    (oneEdge.axis === undefined ||
      otherEdge.axis === undefined ||
      oneEdge.axis === otherEdge.axis)
  ) {
    return true;
  }
  return UNLISTED_SHORTHANDS.some(
    (shorthand) =>
      (one === shorthand && other.startsWith(`${shorthand}-`)) ||
      (other === shorthand && one.startsWith(`${shorthand}-`)),
  );
}

/**
 * Whether a declaration of `wide` replaces one of `narrow` whole: the same
 * property, or a shorthand setting everything `narrow` sets.
 *
 * @param wide - A property name, kebab-case.
 * @param narrow - Another property name.
 * @returns Whether nothing `narrow` sets is left once `wide` is declared.
 * @example
 * coversProperty('border', 'border-top-color'); // true
 * coversProperty('border-color', 'border-top'); // false
 */
export function coversProperty(wide: string, narrow: string): boolean {
  if (wide === narrow || wide === "all") {
    return !narrow.startsWith("--") || wide === narrow;
  }
  const wideLonghands = longhandsOf(wide);
  return longhandsOf(narrow).every((longhand) => {
    if (wideLonghands.includes(longhand)) {
      return true;
    }
    // Both physical edges of an axis set either flow-relative edge of it.
    const edge = edgeOf(longhand);
    return (
      edge !== undefined &&
      edge.logical &&
      edge.axis !== undefined &&
      wideLonghands.filter((other) => {
        const otherEdge = edgeOf(other);
        return (
          otherEdge !== undefined &&
          !otherEdge.logical &&
          otherEdge.family === edge.family &&
          otherEdge.axis === edge.axis
        );
      }).length === (edge.family.endsWith("size") ? 1 : 2)
    );
  });
}

/**
 * Whether two declarations can set the same value where both apply: the
 * same property, a shorthand and something it sets, two shorthands sharing a
 * longhand, or a flow-relative and a physical edge of one box on one axis.
 * Different longhands of one shorthand cannot.
 *
 * @param first - A property name, kebab-case.
 * @param second - Another property name.
 * @returns Whether the order of the two declarations can matter.
 * @example
 * propertiesOverlap('border-color', 'border-top'); // true
 * propertiesOverlap('border-color', 'border-width'); // false
 */
export function propertiesOverlap(first: string, second: string): boolean {
  if (first === second) {
    return true;
  }
  if (first.startsWith("--") || second.startsWith("--")) {
    return false;
  }
  if (first === "all" || second === "all") {
    return true;
  }
  const secondLonghands = longhandsOf(second);
  return longhandsOf(first).some((one) =>
    secondLonghands.some((other) => longhandsOverlap(one, other)),
  );
}

/**
 * Where Tailwind's stylesheet places a utility among those of the same
 * variants, given the properties it declares: the index of the earliest one
 * Tailwind lists, or `Infinity` when it lists none.
 *
 * @param properties - The properties the utility declares, kebab-case.
 * @returns The utility's place; a lower one is written first.
 * @example
 * tailwindSortIndex(['padding']) < tailwindSortIndex(['padding-left']); // true
 * tailwindSortIndex(['border']); // Infinity
 */
export function tailwindSortIndex(properties: readonly string[]): number {
  return properties.reduce((lowest, property) => {
    const index = TAILWIND_PROPERTY_ORDER.indexOf(property);
    return index === -1 ? lowest : Math.min(lowest, index);
  }, Infinity);
}

/** The shorthands whose values are dealt out to edges or axes, in value order. */
const BOX_SHORTHANDS: Record<string, readonly string[]> = {
  margin: SIDES.map((side) => `margin-${side}`),
  padding: SIDES.map((side) => `padding-${side}`),
  inset: SIDES,
  ...Object.fromEntries(
    BORDER_PARTS.map((part) => [
      `border-${part}`,
      SIDES.map((side) => `border-${side}-${part}`),
    ]),
  ),
  "margin-inline": ["margin-left", "margin-right"],
  "margin-block": ["margin-top", "margin-bottom"],
  "padding-inline": ["padding-left", "padding-right"],
  "padding-block": ["padding-top", "padding-bottom"],
  "inset-inline": ["left", "right"],
  "inset-block": ["top", "bottom"],
  gap: ["row-gap", "column-gap"],
  overflow: ["overflow-x", "overflow-y"],
};

const BORDER_STYLES = new Set([
  "none",
  "hidden",
  "dotted",
  "dashed",
  "solid",
  "double",
  "groove",
  "ridge",
  "inset",
  "outset",
]);

/**
 * Reads a shorthand as the longhands it sets: a `border`, of the box or of
 * one side, as its width, style and color, a part the value leaves out at
 * its initial value; a box or axis shorthand (`padding`, `margin-inline`,
 * `inset`, `border-width`, `gap`, `overflow`) as its edges. A value whose
 * parts cannot be told apart (a `var()` that may stand for several) has no
 * such reading.
 *
 * @param property - The property, kebab-case.
 * @param value - Its value, with or without `!important`.
 * @returns The longhand declarations, or `undefined` for any other property
 *   and for a value that cannot be read.
 * @example
 * expandShorthand('border', '1px solid red');
 * // [['border-width', '1px'], ['border-style', 'solid'], ['border-color', 'red']]
 */
export function expandShorthand(
  property: string,
  value: string,
): Array<[property: string, value: string]> | undefined {
  const important = /\s*!important\s*$/.test(value);
  const tokens = splitAtSpaces(value.replace(/\s*!important\s*$/, "").trim());
  const side = /^border(-(?:top|right|bottom|left))?$/.exec(property);
  if (side === null) {
    // A box or axis shorthand gives each edge its value. A `var()` may
    // stand for several values, so it is not dealt out.
    const edges = BOX_SHORTHANDS[property];
    if (
      edges === undefined ||
      tokens.length === 0 ||
      tokens.length > edges.length ||
      tokens.some((token) => /var\(/i.test(token))
    ) {
      return undefined;
    }
    return edges.map((edge, index) => [
      edge,
      `${tokens[index] ?? tokens[index - 2] ?? tokens[0]}${important ? " !important" : ""}`,
    ]);
  }
  const parts: Record<string, string | undefined> = {};
  const unknown: string[] = [];
  for (const token of tokens) {
    const part = /^var\(/i.test(token)
      ? undefined
      : /^(0|thin|medium|thick|[-+]?(\d+\.?\d*|\.\d+)[a-z%]*|calc\(.*\))$/i.test(
            token,
          )
        ? "width"
        : BORDER_STYLES.has(token.toLowerCase())
          ? "style"
          : "color";
    if (part === undefined) {
      unknown.push(token);
    } else if (parts[part] !== undefined) {
      return undefined;
    } else {
      parts[part] = token;
    }
  }
  const open = BORDER_PARTS.filter((part) => parts[part] === undefined);
  if (unknown.length > 1 || (unknown.length === 1 && open.length !== 1)) {
    return undefined;
  }
  if (unknown.length === 1) {
    parts[open[0]] = unknown[0];
  }
  const initial: Record<string, string> = {
    width: "medium",
    style: "none",
    color: "currentcolor",
  };
  return BORDER_PARTS.map((part) => [
    `border${side[1] ?? ""}-${part}`,
    `${parts[part] ?? initial[part]}${important ? " !important" : ""}`,
  ]);
}

/** Splits a value at the spaces outside its parentheses. */
function splitAtSpaces(value: string): string[] {
  const tokens: string[] = [];
  let depth = 0;
  let current = "";
  for (const character of value) {
    if (character === "(") {
      depth += 1;
    } else if (character === ")") {
      depth -= 1;
    }
    if (/\s/.test(character) && depth === 0) {
      if (current !== "") {
        tokens.push(current);
      }
      current = "";
    } else {
      current += character;
    }
  }
  if (current !== "") {
    tokens.push(current);
  }
  return tokens;
}
