import type { StylingExtension } from "@js-template-engine/core";
import { bem } from "@js-template-engine/extension-bem";
import { suit } from "@js-template-engine/extension-suit";
import type { ComponentNode, ElementNode } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { attachStylesheet, StylesheetError } from "../src";
import { builtCss, canonicalCss } from "./support";

/**
 * A card with a root that always carries the modifier `raised`, a `size`
 * variant whose `large` arm adds a modifier, a `disabled` state, and two
 * parts.
 */
const card: ComponentNode = {
  type: "component",
  name: "Card",
  props: {
    size: { type: "'small' | 'large'" },
    disabled: { type: "boolean", default: false },
  },
  children: [
    {
      type: "element",
      tag: "article",
      naming: { modifiers: ["raised"] },
      variants: [
        { prop: "size", values: { small: {}, large: { modifier: "large" } } },
        { condition: "disabled", state: "disabled" },
      ],
      children: [
        {
          type: "element",
          tag: "h2",
          naming: { part: "title" },
          children: [{ type: "slot" }],
        },
        { type: "element", tag: "p", naming: { part: "body" } },
      ],
    },
  ],
};

/** The card's stylesheet written for BEM: every kind of rule. */
const bemCss = `.card > * + * { margin-top: 1rem; }
.card { padding: 1rem; }
.card:hover { outline: 1px solid; }
.card--raised { box-shadow: 0 1px 2px black; }
.card--large { padding: 2rem; }
.card--disabled { opacity: 0.5; }
.card__title { margin: 0; }
.card--large .card__title { font-size: 2rem; }
.card--disabled .card__body { color: gray; }
.card:hover .card__body { color: red; }
.card.is-open { border: 1px solid; }
.card :is(.icon) { width: 1rem; }
@media (min-width: 40rem) {
  @supports (display: grid) {
    .card__body { padding: 1rem; }
  }
}
`;

/** The same stylesheet written for SUIT CSS. */
const suitCss = `.Card > * + * { margin-top: 1rem; }
.Card { padding: 1rem; }
.Card:hover { outline: 1px solid; }
.Card--raised { box-shadow: 0 1px 2px black; }
.Card--large { padding: 2rem; }
:where(.Card).is-disabled { opacity: 0.5; }
.Card-title { margin: 0; }
.Card--large .Card-title { font-size: 2rem; }
:where(.Card).is-disabled .Card-body { color: gray; }
.Card:hover .Card-body { color: red; }
.Card.is-open { border: 1px solid; }
.Card :is(.icon) { width: 1rem; }
@media (min-width: 40rem) {
  @supports (display: grid) {
    .Card-body { padding: 1rem; }
  }
}
`;

/** A styling that names no node: utility classes alone. */
const utilities: StylingExtension = {
  key: "utilities",
  kind: "styling",
  classKind: "utility",
  contributeClasses: () => [],
};

function errorsOf(attach: () => unknown): readonly string[] {
  try {
    attach();
  } catch (error) {
    if (error instanceof StylesheetError) {
      return error.errors;
    }
    throw error;
  }
  throw new Error("expected a StylesheetError");
}

describe("attachStylesheet with writtenFor", () => {
  it("reads a BEM stylesheet into a SUIT CSS build", () => {
    const styled = attachStylesheet(card, bemCss, {
      extensions: [suit()],
      writtenFor: [bem()],
    });
    expect(canonicalCss(builtCss(styled, [suit()]))).toEqual(
      canonicalCss(suitCss),
    );
  });

  it("reads a SUIT CSS stylesheet into a BEM build, the state's compound first", () => {
    const styled = attachStylesheet(card, suitCss, {
      extensions: [bem()],
      writtenFor: [suit()],
    });
    expect(canonicalCss(builtCss(styled, [bem()]))).toEqual(
      canonicalCss(bemCss),
    );
  });

  it("pairs the classes of a namespace and of another casing", () => {
    const styled = attachStylesheet(
      card,
      ".mk-card--large .mk-card__title { font-size: 2rem }",
      {
        extensions: [suit({ namespace: "ui" })],
        writtenFor: [bem({ namespace: "mk" })],
      },
    );
    expect(builtCss(styled, [suit({ namespace: "ui" })])).toContain(
      ".ui-Card--large .ui-Card-title {",
    );
  });

  it("re-spells the four kinds a stylesheet is not neutral in", () => {
    const literal: ComponentNode = {
      ...card,
      children: [
        {
          ...(card.children[0] as ElementNode),
          attributes: { class: ["surface"] },
        },
      ],
    };
    const styled = attachStylesheet(
      literal,
      `.card > * { margin: 0 }
.card { padding: 1rem }
.card--raised { color: red }
.card--large .card__title { font-size: 2rem }`,
      { extensions: [suit()], writtenFor: [bem()] },
    );
    expect(Object.keys(canonicalCss(builtCss(styled, [suit()])).rules)).toEqual(
      [
        ".Card > *",
        ":where(.surface).Card",
        ":where(.surface).Card--raised",
        ".Card--large .Card-title",
      ],
    );
  });

  it("attaches the stylesheet as it is when both stylings spell it alike", () => {
    expect(
      attachStylesheet(card, bemCss, {
        extensions: [bem()],
        writtenFor: [bem()],
      }),
    ).toEqual(attachStylesheet(card, bemCss, { extensions: [bem()] }));
  });

  it("re-spells a class of another component through that component's classes", () => {
    const button: ComponentNode = {
      type: "component",
      name: "Button",
      children: [
        { type: "element", tag: "button", naming: { modifiers: ["small"] } },
      ],
    };
    const styled = attachStylesheet(
      card,
      ".card__title :is(.button--small, .icon) { margin-inline: 0 }",
      {
        extensions: [suit()],
        writtenFor: [bem()],
        otherComponents: { Card: card, Button: button },
      },
    );
    expect(builtCss(styled, [suit()])).toContain(
      ".Card-title :is(.Button--small, .icon) {",
    );
    // Without the other component, its class stays as written.
    const unpaired = attachStylesheet(
      card,
      ".card__title :is(.button--small) { margin-inline: 0 }",
      { extensions: [suit()], writtenFor: [bem()] },
    );
    expect(builtCss(unpaired, [suit()])).toContain(
      ".Card-title :is(.button--small) {",
    );
  });

  it("refuses a class the build gives no class for, naming the rule, line, class and both stylings", () => {
    const errors = errorsOf(() =>
      attachStylesheet(
        card,
        ".card { padding: 1rem }\n.card--large { padding: 2rem }",
        {
          extensions: [utilities],
          writtenFor: [bem()],
        },
      ),
    );
    expect(errors).toEqual([
      "The rule '.card--large' (line 2) names '.card--large', which the stylesheet's styling (bem) gives Card and this build's styling (utilities) gives no class for, so the rule cannot be written for it. Write the rule for a class this build gives too, or as a rule of the node itself",
    ]);
  });

  it("refuses a class the build names apart at the places it stands", () => {
    const shared: ComponentNode = {
      ...card,
      children: [
        {
          type: "element",
          tag: "article",
          variants: [{ condition: "disabled", state: "disabled" }],
          children: [
            {
              type: "element",
              tag: "h2",
              naming: { part: "title" },
              variants: [{ condition: "disabled", state: "disabled" }],
            },
          ],
        },
      ],
    };
    const errors = errorsOf(() =>
      attachStylesheet(
        shared,
        ".Card { color: red }\n.is-disabled { opacity: 0.5 }",
        {
          extensions: [bem()],
          writtenFor: [suit()],
        },
      ),
    );
    expect(errors).toEqual([
      "The rule '.is-disabled' (line 2) names '.is-disabled', which the stylesheet's styling (suit) gives Card at places this build's styling (bem) names apart, '.card--disabled' and '.card__title--disabled', so the rule cannot say which it means. Write it with the class of one place, or with each",
    ]);
  });

  it("leaves a state class every component may carry as written, whatever the other components", () => {
    const plain: ComponentNode = {
      type: "component",
      name: "Card",
      children: [
        {
          type: "element",
          tag: "article",
          naming: {},
          children: [{ type: "element", tag: "h2", naming: { part: "title" } }],
        },
      ],
    };
    const opening = (name: string): ComponentNode => ({
      type: "component",
      name,
      props: { open: { type: "boolean", default: false } },
      children: [
        {
          type: "element",
          tag: "div",
          naming: {},
          variants: [{ condition: "open", state: "open" }],
        },
      ],
    });
    const kits: Record<string, ComponentNode>[] = [
      { Menu: opening("Menu") },
      { Menu: opening("Menu"), Dialog: opening("Dialog") },
    ];
    for (const otherComponents of kits) {
      const styled = attachStylesheet(
        plain,
        ".Card { margin: 0 }\n.Card-title.is-open { color: red }",
        { extensions: [bem()], writtenFor: [suit()], otherComponents },
      );
      expect(builtCss(styled, [bem()])).toContain(".card__title.is-open {");
    }
  });

  it("pairs modifiers by their names where a convention lists its own", () => {
    const overridden: ComponentNode = {
      type: "component",
      name: "Card",
      children: [
        {
          type: "element",
          tag: "article",
          naming: { modifiers: ["raised"] },
          extensions: { suit: { modifiers: ["flat", "raised"] } },
          children: [{ type: "element", tag: "h2", naming: { part: "title" } }],
        },
      ],
    };
    const styled = attachStylesheet(
      overridden,
      ".card { margin: 0 }\n.card--raised .card__title { color: red }",
      { extensions: [suit()], writtenFor: [bem()] },
    );
    expect(builtCss(styled, [suit()])).toContain(".Card--raised .Card-title {");
    expect(
      errorsOf(() =>
        attachStylesheet(overridden, ".Card--flat { margin: 0 }", {
          extensions: [bem()],
          writtenFor: [suit()],
        }),
      ),
    ).toEqual([
      "The rule '.Card--flat' (line 1) names '.Card--flat', which the stylesheet's styling (suit) gives Card and this build's styling (bem) gives no class for, so the rule cannot be written for it. Write the rule for a class this build gives too, or as a rule of the node itself",
    ]);
  });

  it("gives a class that needs escaping the error it has in the build's own stylesheet", () => {
    const escaped: ComponentNode = {
      type: "component",
      name: "Card",
      props: { size: { type: "'a' | 'b'" } },
      children: [
        {
          type: "element",
          tag: "article",
          naming: {},
          variants: [
            { prop: "size", values: { a: { modifier: "1.5" }, b: {} } },
          ],
        },
      ],
    };
    const errors = errorsOf(() =>
      attachStylesheet(escaped, ".card--1\\.5 { margin: 0 }", {
        extensions: [suit()],
        writtenFor: [bem()],
      }),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(
      "belongs to the class 'Card--1.5', which the build cannot write into a selector",
    );
  });

  describe("into a styling that names no node", () => {
    it("attaches each rule on a node's own class to that node, by position", () => {
      const styled = attachStylesheet(
        card,
        `.card { padding: 1rem }
.card:hover { color: red }
.card__title { margin: 0 }
@media (min-width: 40rem) { .card__body { padding: 2rem } }`,
        { extensions: [utilities], writtenFor: [bem()] },
      ) as ComponentNode;
      const root = styled.children[0] as ElementNode;
      expect(root.attributes?.style).toEqual({
        padding: "1rem",
        ":hover": { color: "red" },
      });
      expect((root.children?.[0] as ElementNode).attributes?.style).toEqual({
        margin: "0",
      });
      expect((root.children?.[1] as ElementNode).attributes?.style).toEqual({
        "@media (min-width: 40rem)": { padding: "2rem" },
      });
    });

    it("writes a node's own rules under its first literal class there", () => {
      const literal: ComponentNode = {
        ...card,
        children: [
          {
            ...(card.children[0] as ElementNode),
            attributes: { class: ["surface"] },
          },
        ],
      };
      const styled = attachStylesheet(
        literal,
        ".card { padding: 1rem }\n.card:hover { color: red }",
        { extensions: [utilities], writtenFor: [bem()] },
      ) as ComponentNode;
      expect((styled.children[0] as ElementNode).attributes?.style).toEqual({
        padding: "1rem",
        ":hover": { color: "red" },
      });
    });

    it("refuses only the rules needing a class the styling does not give", () => {
      const errors = errorsOf(() =>
        attachStylesheet(card, bemCss, {
          extensions: [utilities],
          writtenFor: [bem()],
        }),
      );
      expect(errors.map((error) => error.split(" names ")[0])).toEqual([
        "The rule '.card > * + *' (line 1)",
        "The rule '.card--raised' (line 4)",
        "The rule '.card--large' (line 5)",
        "The rule '.card--disabled' (line 6)",
        "The rule '.card--large .card__title' (line 8)",
        "The rule '.card--disabled .card__body' (line 9)",
        "The rule '.card:hover .card__body' (line 10)",
        "The rule '.card :is(.icon)' (line 12)",
      ]);
      expect(errors[0]).toContain(
        "this build's styling (utilities) gives no class for",
      );
    });
  });
});
