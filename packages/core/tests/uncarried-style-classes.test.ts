import type { Template } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { createNamingExtension } from "../src/naming-extension";
import { normalizeTemplate } from "../src/normalize";
import { namedClassesOf } from "../src/named-classes";
import { uncarriedStyleClassesOf } from "../src/uncarried-style-classes";

/** BEM-like: card, card__title, card--raised. */
const lower = createNamingExtension(
  {
    key: "lower",
    component: "component",
    part: "part",
    modifiers: "modifiers",
  },
  {
    separators: { part: "__", modifier: "--" },
    component: (name) => name.toLowerCase(),
    part: (component, part) => `${component}__${part}`,
    modifier: (base, modifier) => `${base}--${modifier}`,
    state: (base, state) => `${base}--${state}`,
  },
);

/** SUIT-like: Card, Card-title, Card--raised. */
const pascal = createNamingExtension(
  {
    key: "pascal",
    component: "component",
    part: "part",
    modifiers: "modifiers",
  },
  {
    separators: { part: "-", modifier: "--" },
    component: (name) => name,
    part: (component, part) => `${component}-${part}`,
    modifier: (base, modifier) => `${base}--${modifier}`,
    state: (_base, state) => `is-${state}`,
  },
);

function cardWith(style: Record<string, unknown>, css?: string): Template {
  return {
    type: "component",
    name: "Card",
    props: { size: { type: "'small' | 'large'" } },
    ...(css === undefined ? {} : { style: css }),
    children: [
      {
        type: "element",
        tag: "article",
        naming: { modifiers: ["raised"] },
        variants: [
          { prop: "size", values: { small: {}, large: { modifier: "large" } } },
        ],
        children: [
          {
            type: "element",
            tag: "h2",
            naming: { part: "title" },
            attributes: { style: style as never },
          },
        ],
      },
    ],
  };
}

describe("uncarriedStyleClassesOf", () => {
  it("names a class the styles' own build gives a node and this build gives none", () => {
    const component = normalizeTemplate(
      cardWith({
        margin: "0",
        ".card--large &": { fontSize: "2rem" },
        "&:hover": { "& .card__title": { color: "red" } },
      }),
      "Card",
    );
    expect(uncarriedStyleClassesOf(component, [pascal], [lower])).toEqual([
      {
        path: "children[0].children[0]",
        key: ".card--large &",
        className: "card--large",
      },
      {
        path: "children[0].children[0]",
        key: "& .card__title",
        className: "card__title",
      },
    ]);
  });

  it("reads the selectors of the component's own style", () => {
    const component = normalizeTemplate(
      cardWith(
        {},
        ".card > * + * { margin-top: 1rem }\n@media (min-width: 40rem) { .card--raised { padding: 2rem } }",
      ),
      "Card",
    );
    expect(
      uncarriedStyleClassesOf(component, [pascal], [lower]).map(
        ({ path, key, className }) => [path, key, className],
      ),
    ).toEqual([
      ["", ".card > * + *", "card"],
      ["", ".card--raised", "card--raised"],
    ]);
  });

  it("leaves a class neither build gives, and every class of the same build", () => {
    const component = normalizeTemplate(
      cardWith({
        "&.is-open": { color: "red" },
        ".dark &": { color: "white" },
      }),
      "Card",
    );
    expect(uncarriedStyleClassesOf(component, [pascal], [lower])).toEqual([]);
    const own = normalizeTemplate(
      cardWith({ ".card--large &": { fontSize: "2rem" } }),
      "Card",
    );
    expect(uncarriedStyleClassesOf(own, [lower], [lower])).toEqual([]);
  });

  it("names a class of another component the styles are written for, and no state every component may carry", () => {
    const button = normalizeTemplate(
      {
        type: "component",
        name: "Button",
        props: { open: { type: "boolean", default: false } },
        children: [
          {
            type: "element",
            tag: "button",
            naming: { modifiers: ["small"] },
            variants: [{ condition: "open", state: "open" }],
          },
        ],
      },
      "Button",
    );
    const component = normalizeTemplate(
      cardWith({
        "& .button--small": { margin: "0" },
        "& .Button": { margin: "0" },
        "&.is-open": { color: "red" },
        "& .buton": { color: "red" },
      }),
      "Card",
    );
    expect(
      uncarriedStyleClassesOf(component, [pascal], [lower], [button]).map(
        ({ className }) => className,
      ),
    ).toEqual(["button--small"]);
    // Written for the SUIT-like styling, the state's class names no
    // component, and is no dead class in the BEM-like build.
    expect(
      uncarriedStyleClassesOf(
        normalizeTemplate(cardWith({ "&.is-open": { color: "red" } }), "Card"),
        [lower],
        [pascal],
        [button],
      ),
    ).toEqual([]);
  });
});

describe("namedClassesOf", () => {
  it("reads each class of a node's name with what it names", () => {
    const component = normalizeTemplate(cardWith({}), "Card");
    expect(namedClassesOf(component, [lower])).toEqual([
      {
        component: "Card",
        classes: [
          { role: "base", className: "card" },
          { role: "modifier", name: "raised", className: "card--raised" },
        ],
      },
      {
        component: "Card",
        classes: [{ role: "base", className: "card__title" }],
      },
    ]);
    expect(namedClassesOf(component, [])).toEqual([undefined, undefined]);
    expect(namedClassesOf(component, [lower, pascal])).toEqual([null, null]);
  });
});
