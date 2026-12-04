import { renderInstance } from "@js-template-engine/core";
import { bem } from "@js-template-engine/extension-bem";
import type { Template } from "@js-template-engine/types";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";

import { attachStylesheet, StylesheetError } from "../src";
import { cascade } from "./cascade";
import { builtCss } from "./support";

const template: Template = {
  type: "component",
  name: "Card",
  props: {
    size: { type: "'small' | 'large'" },
    interactive: { type: "boolean", default: false },
    disabled: { type: "boolean", default: false },
  },
  children: [
    {
      type: "element",
      tag: "article",
      naming: {},
      variants: [
        { prop: "size", values: { small: {}, large: {} } },
        { condition: "interactive", modifier: "interactive", otherwise: {} },
        { condition: "disabled", state: "disabled" },
      ],
      children: [
        {
          type: "element",
          tag: "h2",
          attributes: { class: "heading" },
          naming: { part: "title" },
          children: [{ type: "text", content: "Title" }],
        },
        {
          type: "element",
          tag: "p",
          attributes: { "data-part": "body" },
          naming: { part: "body" },
          children: [{ type: "text", content: "Body" }],
        },
        {
          type: "element",
          tag: "footer",
          naming: { part: "footer" },
          children: [{ type: "text", content: "Footer" }],
        },
      ],
    },
  ],
};

const rules = [
  ".card { color: black; margin: 0; }",
  ".card--small { color: gray; }",
  ".card--large { color: navy; margin-top: 2px; }",
  ".card--interactive { color: blue; }",
  ".card:where(:not(.card--interactive)) { padding-top: 1px; }",
  ".card.is-disabled { color: silver; }",
  ".heading { margin: 0; color: red; }",
  ".card__title { color: maroon; }",
  ".card__body { margin-top: 4px; color: green; }",
  ".card > * { margin-top: 8px; }",
  ".card > * + * { margin-top: 1rem; }",
  ".card--large .card__title { color: purple; }",
  "@media (min-width: 40rem) { .card { margin-top: 3px; } }",
  "@media (min-width: 40rem) { .card__title { color: orange; } }",
  ".card__footer { color: teal; }",
  "[data-part] { padding-top: 5px; }",
];

const states = [
  {},
  { size: "small" },
  { size: "large", interactive: true },
  { interactive: true, disabled: true },
  { size: "large", disabled: true },
];

/** The elements of the component rendered in each state. */
const documents = states.map((props) => {
  const window = new Window();
  window.document.body.innerHTML = renderInstance(template, {
    props,
    extensions: [bem({ state: "class" })],
  }).markup;
  return [...window.document.body.querySelectorAll("*")];
});

/** Every winning value of a stylesheet, in each state, with and without media. */
function everyCascade(css: string): unknown {
  return documents.map((elements) => [
    cascade(css, elements, false),
    cascade(css, elements, true),
  ]);
}

/** A seeded generator, so a failing order can be reproduced. */
function generator(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function shuffled<Item>(items: readonly Item[], random: () => number): Item[] {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

describe("a stylesheet in any rule order", () => {
  it("builds to the same cascade, or is refused", () => {
    const random = generator(20240611);
    let attached = 0;
    let refused = 0;
    for (let run = 0; run < 300; run += 1) {
      // A few rules at a time, so that some orders attach.
      const count = 2 + Math.floor(random() * (run % 3 === 0 ? 14 : 5));
      const css = shuffled(rules, random).slice(0, count).join("\n");
      let styled: Template;
      try {
        styled = attachStylesheet(template, css, {
          extensions: [bem({ state: "class" })],
        });
      } catch (error) {
        expect(error, css).toBeInstanceOf(StylesheetError);
        refused += 1;
        continue;
      }
      attached += 1;
      expect(
        everyCascade(builtCss(styled, [bem({ state: "class" })])),
        css,
      ).toEqual(everyCascade(css));
    }
    expect(attached).toBeGreaterThan(30);
    expect(refused).toBeGreaterThan(30);
  });

  it("keeps the stylesheet in the order the build writes", () => {
    const css = [
      rules[15],
      rules[0],
      rules[9],
      rules[10],
      rules[12],
      rules[5],
      rules[1],
      rules[2],
      rules[3],
      rules[6],
      rules[7],
      rules[13],
      rules[11],
      rules[8],
      rules[14],
    ].join("\n");
    const styled = attachStylesheet(template, css, {
      extensions: [bem({ state: "class" })],
    });
    expect(everyCascade(builtCss(styled, [bem({ state: "class" })]))).toEqual(
      everyCascade(css),
    );
  });
});
