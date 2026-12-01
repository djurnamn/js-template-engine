import { bem } from "@js-template-engine/extension-bem";
import type { Extension, Template } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { attachStylesheet, compileStylesheetSource } from "../src";
import { builtCss, canonicalCss, ruleOrder, sourceCompilers } from "./support";

/**
 * The acceptance property: a template styled by a stylesheet builds, with
 * the same extensions, to CSS equivalent to that stylesheet - the same
 * declarations under each selector and at-rule, and the rules that can
 * meet on one element in the stylesheet's order.
 */
interface Case {
  name: string;
  template: Template;
  /** The stylesheet as authored. */
  source: string;
  language?: "css" | "scss" | "less";
  /** The flat CSS the source stands for, when it is not flat CSS itself. */
  flat?: string;
  extensions?: Extension[];
}

const card: Template = {
  type: "component",
  name: "Card",
  props: {
    size: { type: "'small' | 'large'" },
    tone: { type: "'neutral' | 'danger'" },
    interactive: { type: "boolean" },
    disabled: { type: "boolean" },
    busy: { type: "boolean" },
  },
  children: [
    {
      type: "element",
      tag: "article",
      naming: { modifiers: ["raised"], states: ["ready"] },
      variants: [
        { prop: "size", values: { small: {}, large: {} } },
        { prop: "tone", values: { neutral: {}, danger: {} } },
        { condition: "interactive", modifier: "interactive", otherwise: {} },
        { condition: "disabled", state: "disabled" },
      ],
      conditionalAttributes: [
        { condition: "busy", attributes: { class: "card-busy" } },
      ],
      children: [
        {
          type: "element",
          tag: "header",
          naming: { part: "header" },
          children: [{ type: "element", tag: "h2", naming: { part: "title" } }],
        },
        {
          type: "conditional",
          conditions: [
            {
              statement: "if",
              condition: "busy",
              children: [
                { type: "element", tag: "p", naming: { part: "body" } },
              ],
            },
            {
              statement: "else",
              children: [
                { type: "element", tag: "p", naming: { part: "body" } },
              ],
            },
          ],
        },
        {
          type: "element",
          tag: "footer",
          naming: { part: "footer" },
          variants: [{ condition: "disabled", modifier: "muted" }],
        },
      ],
    },
  ],
};

const cardCss = `@font-face {
  font-family: "Card Sans";
  src: url(card-sans.woff2);
}
:root {
  --card-radius: 0.5rem;
}
.card {
  display: grid;
  padding: 1rem;
  border-radius: var(--card-radius);
  background: #eee;
  background: color-mix(in oklab, white 90%, black);
}
.card:hover {
  outline: 1px solid;
}
.card:focus-within::after {
  content: "";
}
.card[aria-busy="true"] {
  cursor: progress;
}
.card.is-ready {
  visibility: visible;
}
.card--raised {
  box-shadow: 0 1px 2px currentcolor;
}
@media (min-width: 40rem) {
  .card {
    padding: 2rem;
  }
  @container card (min-width: 20rem) {
    .card {
      gap: 1rem;
    }
    .card__body {
      columns: 2;
    }
  }
}
@supports (display: grid) {
  @media print {
    .card__header:first-child {
      break-after: avoid;
    }
  }
}
.card:where(:not(.card--interactive)) {
  cursor: default;
}
.card.is-disabled {
  opacity: 0.5;
}
.card.is-disabled:hover {
  outline: none;
}
.card-busy {
  pointer-events: none;
}
.card--small {
  font-size: 0.875rem;
}
.card--large {
  font-size: 1.125rem;
}
.card--large:hover {
  outline-width: 2px;
}
@media (min-width: 40rem) {
  .card--large {
    font-size: 1.25rem;
  }
}
.card--neutral {
  color: black;
}
.card--danger {
  color: crimson !important;
}
.card--interactive {
  cursor: pointer;
}
.theme-dark .card--interactive:hover {
  filter: brightness(1.2);
}
.card__header {
  margin: 0;
}
.card__title {
  margin: 0;
  font-family: "Card Sans", sans-serif;
}
.card__header > .card__title:first-child {
  margin-block-start: 0;
}
.card--large .card__title {
  font-size: 2rem;
}
.group:hover .card__title,
.card__footer:hover {
  text-decoration: underline;
}
.card__body {
  margin: 0;
  margin-block: 1rem;
}
.card__footer {
  margin: 0;
}
.card__footer--muted {
  opacity: 0.7;
}
a:hover {
  text-decoration: none;
}
@keyframes card-pulse {
  to {
    opacity: 0.5;
  }
}
`;

const cardFlat = cardCss.replace(
  `.group:hover .card__title,
.card__footer:hover {
  text-decoration: underline;
}`,
  `.group:hover .card__title { text-decoration: underline; }
.card__footer:hover { text-decoration: underline; }`,
);

const cardNested = `.card {
  display: grid;
  &:hover { outline: 1px solid; }
  &.is-disabled { opacity: 0.5; &:hover { outline: none; } }
  .theme-dark & { color: white; }
  @media (min-width: 40rem) {
    padding: 2rem;
    &:hover { outline-width: 2px; }
  }
  > .card__header { margin: 0; .card__title { margin: 0; } }
  .card__body, .card__footer { margin: 0; }
}
.card--small, .card--large { &:hover { opacity: 0.9; } }
`;

const cardNestedFlat = `.card { display: grid; }
.card:hover { outline: 1px solid; }
.card.is-disabled { opacity: 0.5; }
.card.is-disabled:hover { outline: none; }
.theme-dark .card { color: white; }
@media (min-width: 40rem) {
  .card { padding: 2rem; }
  .card:hover { outline-width: 2px; }
}
.card > .card__header { margin: 0; }
.card > .card__header .card__title { margin: 0; }
.card .card__body { margin: 0; }
.card .card__footer { margin: 0; }
.card--small:hover { opacity: 0.9; }
.card--large:hover { opacity: 0.9; }
`;

const cardScss = `$gap: 1rem;
@mixin wide { @media (min-width: 40rem) { @content; } }
.card {
  padding: $gap;
  &:hover { outline: 1px solid; }
  &--large { padding: $gap * 2; @include wide { padding: $gap * 3; } }
  &__title { margin: 0; .card--large & { font-size: 2rem; } }
  &.is-disabled { opacity: 0.5; }
}
`;

const cardScssFlat = `.card { padding: 1rem; }
.card:hover { outline: 1px solid; }
.card--large { padding: 2rem; }
@media (min-width: 40rem) { .card--large { padding: 3rem; } }
.card__title { margin: 0; }
.card--large .card__title { font-size: 2rem; }
.card.is-disabled { opacity: 0.5; }
`;

const cardLess = `@gap: 1rem;
.card {
  padding: @gap;
  &:hover { outline: 1px solid; }
  @media (min-width: 40rem) { padding: (@gap * 2); }
  &--small { padding: (@gap / 2); }
  &__body { margin: 0; }
}
`;

const cardLessFlat = `.card { padding: 1rem; }
.card:hover { outline: 1px solid; }
@media (min-width: 40rem) { .card { padding: 2rem; } }
.card--small { padding: 0.5rem; }
.card__body { margin: 0; }
`;

const literal: Template = [
  {
    type: "element",
    tag: "nav",
    attributes: { class: "menu" },
    children: [
      {
        type: "iteration",
        items: "items",
        item: "item",
        children: [
          {
            type: "element",
            tag: "a",
            attributes: { class: "menu-item" },
            conditionalAttributes: [
              {
                condition: "item.current",
                attributes: { class: "menu-item-current" },
              },
            ],
          },
        ],
      },
      { type: "element", tag: "a", attributes: { class: "menu-item" } },
    ],
  },
];

const literalCss = `.menu { display: flex; gap: 1rem; }
.menu-item { color: inherit; }
.menu-item:hover { color: blue; }
.menu > .menu-item + .menu-item { margin-inline-start: 1rem; }
.menu-item-current { font-weight: 700; }
@media (max-width: 30rem) { .menu { display: block; } .menu-item-current { font-weight: 400; } }
`;

const cases: Case[] = [
  { name: "a BEM card", template: card, source: cardCss, flat: cardFlat },
  {
    name: "native CSS nesting",
    template: card,
    source: cardNested,
    flat: cardNestedFlat,
  },
  {
    name: "an SCSS source",
    template: card,
    source: cardScss,
    language: "scss",
    flat: cardScssFlat,
  },
  {
    name: "a Less source",
    template: card,
    source: cardLess,
    language: "less",
    flat: cardLessFlat,
  },
  {
    name: "literal classes without an extension",
    template: literal,
    source: literalCss,
    extensions: [],
  },
];

/** The rules of the first sheet that the second holds, in the first's order. */
function sharedOrder(css: string, keys: ReadonlySet<string>): string[] {
  return ruleOrder(css).filter((key) => keys.has(key));
}

describe("a template styled by a stylesheet builds back to that stylesheet", () => {
  it.each(cases)(
    "$name",
    async ({ template, source, language, flat, extensions }) => {
      const css = await compileStylesheetSource(
        { text: source, language: language ?? "css" },
        { compilers: sourceCompilers },
      );
      const build = extensions ?? [bem({ state: "class" })];
      const styled = attachStylesheet(template, css, {
        extensions: build,
        componentName: "Component",
      });
      expect(JSON.stringify(template)).not.toContain('"style"');

      const built = canonicalCss(builtCss(styled, build));
      const authored = canonicalCss(flat ?? source);
      expect(built.rules).toEqual(authored.rules);
      expect(built.passages).toEqual(authored.passages);
    },
  );

  it("keeps the order of the rules of one node that share a specificity", () => {
    const styled = attachStylesheet(card, cardCss, {
      extensions: [bem({ state: "class" })],
    });
    const built = builtCss(styled, [bem({ state: "class" })]);
    const ownRules = new Set([
      ".card",
      ".card--raised",
      "@media (min-width: 40rem) | .card",
      ".card--small",
      ".card--large",
      "@media (min-width: 40rem) | .card--large",
      ".card--neutral",
      ".card--danger",
      ".card--interactive",
    ]);
    const authoredOrder = sharedOrder(cardFlat, ownRules);
    // The fallback pair gives '.card' a second rule right after its first.
    expect(
      sharedOrder(built, ownRules).filter(
        (key, index, keys) => keys.indexOf(key) === index,
      ),
    ).toEqual(authoredOrder);
  });

  it("builds the same stylesheet in every stylesheet language the engine compiles", async () => {
    const styled = attachStylesheet(card, cardCss, {
      extensions: [bem({ state: "class" })],
    });
    const { process: processTemplate } = await import(
      "@js-template-engine/core"
    );
    const authored = canonicalCss(cardFlat);
    for (const language of ["scss", "less"] as const) {
      const { less } = await import("@js-template-engine/extension-less");
      const result = processTemplate(styled, {
        extensions: [
          bem({ state: "class" }),
          ...(language === "less" ? [less()] : []),
        ],
        styling: {
          placement: "separate-file",
          ...(language === "scss" ? { language } : {}),
        },
      });
      const sheet = result.files.find((file) =>
        file.path.endsWith(`.${language}`),
      );
      const compiled = await compileStylesheetSource(
        { text: sheet?.content ?? "", language },
        { compilers: sourceCompilers },
      );
      // Sass writes an attribute value without its quotes.
      const unquoted = (rules: Record<string, string[]>): unknown =>
        Object.fromEntries(
          Object.entries(rules).map(([key, value]) => [
            key.replace(/\[([^\]=]+)="([^"]*)"\]/g, "[$1=$2]"),
            value,
          ]),
        );
      expect(unquoted(canonicalCss(compiled).rules), language).toEqual(
        unquoted(authored.rules),
      );
    }
  });
});
