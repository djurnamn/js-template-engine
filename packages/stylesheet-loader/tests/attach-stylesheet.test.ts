import { bem } from "@js-template-engine/extension-bem";
import type {
  ComponentNode,
  ElementNode,
  Template,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { attachStylesheet, StylesheetError } from "../src";
import { builtCss, ruleOrder } from "./support";

function card(overrides: Partial<ElementNode> = {}): ComponentNode {
  return {
    type: "component",
    name: "Card",
    props: {
      size: { type: "'small' | 'large'" },
      interactive: { type: "boolean" },
      disabled: { type: "boolean" },
      selected: { type: "boolean" },
    },
    children: [
      {
        type: "element",
        tag: "article",
        naming: {},
        children: [
          { type: "element", tag: "h2", naming: { part: "title" } },
          { type: "element", tag: "p", naming: { part: "body" } },
        ],
        ...overrides,
      },
    ],
  };
}

function rootOf(template: Template): ElementNode {
  return (template as ComponentNode).children[0] as ElementNode;
}

function childOf(template: Template, index: number): ElementNode {
  return (rootOf(template).children ?? [])[index] as ElementNode;
}

function attach(template: Template, css: string): Template {
  return attachStylesheet(template, css, { extensions: [bem()] });
}

function errorsOf(run: () => unknown): readonly string[] {
  try {
    run();
  } catch (error) {
    if (error instanceof StylesheetError) {
      return error.errors;
    }
    throw error;
  }
  throw new Error("expected a StylesheetError");
}

describe("attachStylesheet", () => {
  it("returns a new template and leaves the given one alone", () => {
    const template = card();
    const before = JSON.stringify(template);
    const styled = attach(template, ".card { padding: 1rem }");
    expect(styled).not.toBe(template);
    expect(JSON.stringify(template)).toBe(before);
  });

  it("puts a rule on the node its subject's class names", () => {
    const styled = attach(
      card(),
      ".card { padding: 1rem } .card__title { margin: 0 }",
    );
    expect(rootOf(styled).attributes?.style).toEqual({ padding: "1rem" });
    expect(childOf(styled, 0).attributes?.style).toEqual({ margin: "0" });
    expect(childOf(styled, 1).attributes?.style).toBeUndefined();
  });

  it("reads literal classes without any extension", () => {
    const styled = attachStylesheet(
      [{ type: "element", tag: "a", attributes: { class: "link" } }],
      ".link { color: blue } .link:hover { color: navy }",
    );
    expect((styled as ElementNode[])[0].attributes?.style).toEqual({
      color: "blue",
      ":hover": { color: "navy" },
    });
  });

  it("writes pseudo-classes, pseudo-elements, attributes and other classes as nested keys", () => {
    const styled = attach(
      card(),
      `.card:hover { a: 1 }
       .card::before { b: 2 }
       .card:focus-visible::after { c: 3 }
       .card[aria-invalid="true"] { d: 4 }
       .card.is-open { e: 5 }
       .card.is-open:hover { f: 6 }`,
    );
    expect(rootOf(styled).attributes?.style).toEqual({
      ":hover": { a: "1" },
      "::before": { b: "2" },
      ":focus-visible::after": { c: "3" },
      '&[aria-invalid="true"]': { d: "4" },
      "&.is-open": { e: "5" },
      "&.is-open:hover": { f: "6" },
    });
  });

  it("writes what precedes the subject as a parent key", () => {
    const styled = attach(
      card(),
      `.card--large .card__title { a: 1 }
       .group:hover > .card__title:hover { b: 2 }
       .card__title + .card__body { c: 3 }`,
    );
    expect(childOf(styled, 0).attributes?.style).toEqual({
      ".card--large &": { a: "1" },
      ".group:hover > &:hover": { b: "2" },
    });
    expect(childOf(styled, 1).attributes?.style).toEqual({
      ".card__title + &": { c: "3" },
    });
  });

  it("writes a type selector of the subject as :is() after the node", () => {
    const styled = attach(card(), "article.card:hover { a: 1 }");
    expect(rootOf(styled).attributes?.style).toEqual({
      ":is(article):hover": { a: "1" },
    });
    expect(builtCss(styled, [bem()])).toContain(".card:is(article):hover {");
  });

  it("nests at-rules outermost first, with the selector key inside", () => {
    const styled = attach(
      card(),
      `@media (min-width: 40rem) {
         .card { a: 1 }
         .card:hover { b: 2 }
         @container (min-width: 20rem) { .card { c: 3 } }
       }
       @layer base { .card__title { d: 4 } }`,
    );
    expect(rootOf(styled).attributes?.style).toEqual({
      "@media (min-width: 40rem)": {
        a: "1",
        ":hover": { b: "2" },
        "@container (min-width: 20rem)": { c: "3" },
      },
    });
    expect(childOf(styled, 0).attributes?.style).toEqual({
      "@layer base": { d: "4" },
    });
  });

  it("splits a selector list per selector", () => {
    const styled = attach(
      card(),
      ".card__title, .card__body:hover { margin: 0 }",
    );
    expect(childOf(styled, 0).attributes?.style).toEqual({ margin: "0" });
    expect(childOf(styled, 1).attributes?.style).toEqual({
      ":hover": { margin: "0" },
    });
  });

  it("attaches a class two nodes carry to each, and the build writes it once", () => {
    const template: Template = [
      {
        type: "element",
        tag: "tr",
        naming: { component: "table" },
        children: [
          { type: "element", tag: "td", naming: { part: "cell" } },
          { type: "element", tag: "td", naming: { part: "cell" } },
        ],
      },
    ];
    const styled = attach(
      template,
      ".table__cell { padding: 0 }",
    ) as ElementNode[];
    expect(
      styled[0].children?.map(
        (cell) => (cell as ElementNode).attributes?.style,
      ),
    ).toEqual([{ padding: "0" }, { padding: "0" }]);
    expect(builtCss(styled, [bem()]).match(/\.table__cell \{/g)).toHaveLength(
      1,
    );
  });

  describe("variant arms and conditional attributes", () => {
    const variants: ElementNode["variants"] = [
      { prop: "size", values: { small: {}, large: {} } },
      { condition: "interactive", modifier: "interactive", otherwise: {} },
      { condition: "disabled", state: "disabled" },
      { condition: "selected", class: "card-selected" },
    ];

    it("sends a modifier's rule to the arm that adds the modifier", () => {
      const styled = attach(
        card({ variants }),
        `.card--large { a: 1 }
         .card--large:hover { b: 2 }
         .theme-dark .card--large { c: 3 }
         @media print { .card--small { d: 4 } }`,
      );
      expect(rootOf(styled).attributes?.style).toBeUndefined();
      expect(rootOf(styled).variants?.[0]).toEqual({
        prop: "size",
        values: {
          small: { style: { "@media print": { d: "4" } } },
          large: {
            style: {
              a: "1",
              ":hover": { b: "2" },
              ".theme-dark &": { c: "3" },
            },
          },
        },
      });
    });

    it("sends a state's rule to the arm that adds the state, written as a modifier", () => {
      const styled = attach(
        card({ variants }),
        ".card--disabled { a: 1 } .card--disabled:hover { b: 2 }",
      );
      expect(rootOf(styled).variants?.[2]).toEqual({
        condition: "disabled",
        state: "disabled",
        style: { a: "1", ":hover": { b: "2" } },
      });
      expect(builtCss(styled, [bem()])).toContain(".card--disabled:hover {");
    });

    describe("a state written as a class of its own", () => {
      const classStates = [bem({ state: "class" })];

      it("sends the compound weighing one class to the arm that adds the state", () => {
        const styled = attachStylesheet(
          card({ variants }),
          ":where(.card).is-disabled { a: 1 } :where(.card).is-disabled:hover { b: 2 }",
          { extensions: classStates },
        );
        expect(rootOf(styled).attributes?.style).toBeUndefined();
        expect(rootOf(styled).variants?.[2]).toEqual({
          condition: "disabled",
          state: "disabled",
          style: { a: "1", ":hover": { b: "2" } },
        });
        const built = builtCss(styled, classStates);
        expect(built).toContain(":where(.card).is-disabled {");
        expect(built).toContain(":where(.card).is-disabled:hover {");
      });

      it("keeps a compound of two classes on the node, with the weight it is written with", () => {
        const styled = attachStylesheet(
          card({ variants }),
          ".card.is-disabled { a: 1 } .card.is-disabled:hover { b: 2 }",
          { extensions: classStates },
        );
        expect(rootOf(styled).variants?.[2]).toEqual({
          condition: "disabled",
          state: "disabled",
        });
        expect(rootOf(styled).attributes?.style).toEqual({
          "&.is-disabled": { a: "1" },
          "&.is-disabled:hover": { b: "2" },
        });
        const built = builtCss(styled, classStates);
        expect(built).toContain(".card.is-disabled {");
        expect(built).toContain(".card.is-disabled:hover {");
        expect(built).not.toContain(":where(");
      });
    });

    it("sends the 'otherwise' form to the 'otherwise' arm", () => {
      const styled = attach(
        card({ variants }),
        ".card--interactive { a: 1 } .card:where(:not(.card--interactive)) { b: 2 }",
      );
      expect(rootOf(styled).variants?.[1]).toEqual({
        condition: "interactive",
        modifier: "interactive",
        style: { a: "1" },
        otherwise: { style: { b: "2" } },
      });
    });

    it("sends a literal arm class's rule to its arm", () => {
      const styled = attach(card({ variants }), ".card-selected { a: 1 }");
      expect(rootOf(styled).variants?.[3]).toEqual({
        condition: "selected",
        class: "card-selected",
        style: { a: "1" },
      });
    });

    it("sends a conditional class to the entry that adds it", () => {
      const styled = attach(
        card({
          conditionalAttributes: [
            {
              condition: "selected",
              attributes: { class: ["is-on", "extra"] },
            },
          ],
        }),
        ".is-on { a: 1 } .is-on:hover { b: 2 }",
      );
      expect(
        rootOf(styled).conditionalAttributes?.[0].attributes.style,
      ).toEqual({
        a: "1",
        ":hover": { b: "2" },
      });
    });

    it("keeps a compound of the node's class and a modifier on the arm", () => {
      const styled = attach(card({ variants }), ".card.card--large { a: 1 }");
      expect(rootOf(styled).variants?.[0]).toMatchObject({
        values: { large: { style: { "&.card": { a: "1" } } } },
      });
      expect(builtCss(styled, [bem()])).toContain(".card--large.card {");
    });

    it("writes a modifier the node always carries as its collapsed class", () => {
      const styled = attach(
        card({ naming: { modifiers: ["raised"] } }),
        ".card--raised { a: 1 } .card--raised:hover { b: 2 }",
      );
      expect(rootOf(styled).attributes?.style).toEqual({
        "&.card--raised": { a: "1" },
        "&.card--raised:hover": { b: "2" },
      });
      expect(builtCss(styled, [bem()])).toContain(".card--raised {");
    });

    it("keys a rule on a class the node carries beside its selector class, at the same specificity", () => {
      const styled = attachStylesheet(
        [
          {
            type: "element",
            tag: "a",
            attributes: { class: "btn btn--primary" },
          },
        ],
        ".btn--primary { a: 1 }",
      ) as ElementNode[];
      expect(styled[0].attributes?.style).toEqual({
        ":where(&).btn--primary": { a: "1" },
      });
      expect(builtCss(styled, [])).toContain(":where(.btn).btn--primary {");
    });
  });

  describe("component-level rules", () => {
    const css = `@font-face { font-family: X; src: url(x.woff2) }
:root { --gap: 1rem }
.card { a: 1 }
a:hover { b: 2 }
@keyframes spin { to { rotate: 1turn } }
@media print { body { c: 3 } .card { d: 4 } }
.card a { e: 5 }`;

    it("keeps rules without a class in the subject, in order", () => {
      const styled = attach(card(), css) as ComponentNode;
      expect(styled.style).toBe(
        [
          "@font-face { font-family: X; src: url(x.woff2) }",
          ":root {\n  --gap: 1rem;\n}",
          "a:hover {\n  b: 2;\n}",
          "@keyframes spin { to { rotate: 1turn } }",
          "@media print {\n  body {\n    c: 3;\n  }\n}",
        ].join("\n\n"),
      );
      // A rule reaching what a node holds sits on the node.
      expect(rootOf(styled).attributes?.style).toEqual({
        a: "1",
        "@media print": { d: "4" },
        "& a": { e: "5" },
      });
    });

    it("follows the component's own style", () => {
      const styled = attach(
        { ...card(), style: "html { x: 1 }" },
        ":root { y: 2 }",
      );
      expect((styled as ComponentNode).style).toBe(
        "html { x: 1 }\n\n:root {\n  y: 2;\n}",
      );
    });

    it("wraps a node-array template in a component node of the given name", () => {
      const styled = attachStylesheet(
        [{ type: "element", tag: "a", attributes: { class: "link" } }],
        ":root { y: 2 } .link { z: 3 }",
        { componentName: "Link" },
      );
      expect(styled).toMatchObject({ type: "component", name: "Link" });
    });

    it("asks for a name when a node-array template has nowhere to keep them", () => {
      expect(
        errorsOf(() =>
          attachStylesheet(
            [{ type: "element", tag: "a", attributes: { class: "link" } }],
            ":root { y: 2 }",
          ),
        )[0],
      ).toContain("pass a componentName");
    });
  });

  describe("declarations", () => {
    it("keeps authored order and marks important values", () => {
      const styled = attach(
        card(),
        ".card { margin: 0; margin-top: 1rem; COLOR: red !important; --Card-Gap: 2px }",
      );
      expect(Object.entries(rootOf(styled).attributes?.style ?? {})).toEqual([
        ["margin", "0"],
        ["margin-top", "1rem"],
        ["color", "red !important"],
        ["--Card-Gap", "2px"],
      ]);
    });

    it("keeps both values of a repeated property, the later in a nested & block", () => {
      const styled = attach(
        card(),
        ".card { background: red; background: linear-gradient(red, blue); color: white }",
      );
      expect(rootOf(styled).attributes?.style).toEqual({
        background: "red",
        "&": { background: "linear-gradient(red, blue)", color: "white" },
      });
      expect(builtCss(styled, [bem()])).toBe(
        ".card {\n  background: red;\n}\n\n.card {\n  background: linear-gradient(red, blue);\n  color: white;\n}\n",
      );
    });

    it("merges two rules of one selector", () => {
      const styled = attach(
        card(),
        ".card { a: 1 } .card:hover { b: 2 } .card { c: 3 } .card:hover { d: 4 }",
      );
      expect(rootOf(styled).attributes?.style).toEqual({
        a: "1",
        c: "3",
        ":hover": { b: "2", d: "4" },
      });
    });

    it("keeps a rule that follows the same selector under an at-rule after it", () => {
      const css =
        ".card { padding: 1rem } @media print { .card { padding: 0 } } .card { padding: 2rem }";
      const styled = attach(card(), css);
      expect(rootOf(styled).attributes?.style).toEqual({
        padding: "1rem",
        "@media print": { padding: "0" },
        "&": { padding: "2rem" },
      });
      expect(ruleOrder(builtCss(styled, [bem()]))).toEqual([
        ".card",
        "@media print | .card",
        ".card",
      ]);
    });
  });

  describe("native nesting", () => {
    it("flattens nested rules and at-rules", () => {
      const styled = attach(
        card(),
        `.card {
           padding: 1rem;
           &:hover { a: 1 }
           .card__title { b: 2 }
           @media print { padding: 0; &:hover { c: 3 } }
           &.is-open { > .card__body { d: 4 } }
         }`,
      );
      expect(rootOf(styled).attributes?.style).toEqual({
        padding: "1rem",
        ":hover": { a: "1" },
        "@media print": { padding: "0", ":hover": { c: "3" } },
      });
      expect(childOf(styled, 0).attributes?.style).toEqual({
        ".card &": { b: "2" },
      });
      expect(childOf(styled, 1).attributes?.style).toEqual({
        ".card.is-open > &": { d: "4" },
      });
    });

    it("wraps a parent list of unequal specificity in :is()", () => {
      const styled = attach(card(), ".card, #hero { .card__title { a: 1 } }");
      expect(childOf(styled, 0).attributes?.style).toEqual({
        ":is(.card, #hero) &": { a: "1" },
      });
    });
  });

  describe("a top-level &", () => {
    it("is the component's root, as its class would be", () => {
      const styled = attach(
        card(),
        `& { margin-top: 15px }
         &:hover { color: red }
         & > .card__title { margin: 0 }
         @media (min-width: 40rem) { & { padding: 1rem } }`,
      );
      expect(rootOf(styled).attributes?.style).toEqual({
        "margin-top": "15px",
        ":hover": { color: "red" },
        "@media (min-width: 40rem)": { padding: "1rem" },
      });
      expect(childOf(styled, 0).attributes?.style).toEqual({
        ".card > &": { margin: "0" },
      });
      expect((styled as ComponentNode).style).toBeUndefined();
      const css = builtCss(styled, [bem()]);
      expect(css).toContain(".card {\n  margin-top: 15px;");
      expect(css).not.toMatch(/^&/m);
    });

    it("refuses a component with several elements at its top", () => {
      const template: ComponentNode = {
        type: "component",
        name: "Pair",
        children: [
          { type: "element", tag: "dt", naming: { part: "term" } },
          { type: "element", tag: "dd", naming: { part: "detail" } },
        ],
      };
      expect(errorsOf(() => attach(template, "& { color: red }"))).toEqual([
        "The rule '&' (line 1) names the component's root with '&', and the component has 2 elements at its top, so '&' names no one node. Write the rule under a class of the node it styles",
      ]);
    });

    it("refuses a root with no class in the build", () => {
      const template: Template = {
        type: "component",
        name: "Plain",
        children: [{ type: "element", tag: "nav" }],
      };
      expect(
        errorsOf(() =>
          attachStylesheet(
            template,
            "a { color: blue }\n&:hover { color: red }",
            {
              extensions: [],
            },
          ),
        ),
      ).toEqual([
        "The rule '&:hover' (line 2) names the component's root with '&', and the root has no class in this build to write the rule under. Write the rule under a class of the node it styles",
      ]);
    });
  });

  describe("errors", () => {
    it("names a selector no node carries and lists the component's classes", () => {
      const [message] = errorsOf(() =>
        attach(
          card({ variants: [{ prop: "size", values: { large: {} } }] }),
          ".card { a: 1 }\n.card__footer:hover { b: 2 }",
        ),
      );
      expect(message).toContain("'.card__footer:hover' (line 2)");
      expect(message).toContain(
        ".card, .card--large, .card__title, .card__body",
      );
    });

    it("reports every problem at once", () => {
      expect(
        errorsOf(() => attach(card(), ".nope { a: 1 } .neither { b: 2 }")),
      ).toHaveLength(2);
    });

    it("refuses a node the template already styles", () => {
      const [message] = errorsOf(() =>
        attach(
          card({ attributes: { style: { color: "red" } } }),
          ".card__title { a: 1 } .card:hover { b: 2 }",
        ),
      );
      expect(message).toContain(
        "The node at children[0] has styles in the template",
      );
    });

    it("refuses a node whose arm the template already styles", () => {
      expect(
        errorsOf(() =>
          attach(
            card({
              variants: [
                { prop: "size", values: { large: { style: { a: "1" } } } },
              ],
            }),
            ".card { b: 2 }",
          ),
        ),
      ).toHaveLength(1);
    });

    it("accepts inline styles on a node the stylesheet leaves alone", () => {
      const styled = attach(
        card({ attributes: { style: { color: "red" } } }),
        ".card__title { a: 1 }",
      );
      expect(rootOf(styled).attributes?.style).toEqual({ color: "red" });
    });

    it("adds to a style that holds only runtime values", () => {
      const styled = attach(
        card({ attributes: { style: { "--gap": { $expression: "gap" } } } }),
        ".card { a: 1 }",
      );
      expect(rootOf(styled).attributes?.style).toEqual({
        "--gap": { $expression: "gap" },
        a: "1",
      });
    });

    it("refuses two rules the build would write in the other order", () => {
      const [message] = errorsOf(() =>
        attach(
          card({ variants: [{ prop: "size", values: { large: {} } }] }),
          ".card--large { padding: 2rem }\n.card { padding-top: 1rem }",
        ),
      );
      expect(message).toContain(
        "'.card--large' (line 1) before the rule '.card' (line 2)",
      );
      expect(message).toContain("set 'padding' and 'padding-top'");
    });

    it("accepts a swap that changes no cascade", () => {
      const variants: ElementNode["variants"] = [
        { prop: "size", values: { small: {}, large: {} } },
        { condition: "interactive", modifier: "interactive" },
      ];
      // Different properties.
      attach(card({ variants }), ".card--large { a: 1 } .card { b: 2 }");
      // Different specificity.
      attach(card({ variants }), ".card--large { a: 1 } .card:hover { a: 2 }");
      // Two arms of one variant never hold together.
      attach(card({ variants }), ".card--large { a: 1 } .card--small { a: 2 }");
      // Different nodes.
      attach(card({ variants }), ".card__body { a: 1 } .card__title { a: 2 }");
      expect(
        errorsOf(() =>
          attach(
            card({ variants }),
            ".card--interactive { a: 1 } .card--large { a: 2 }",
          ),
        ),
      ).toHaveLength(1);
    });

    it("refuses a rule the build cannot write back as authored", () => {
      const [message] = errorsOf(() =>
        attach(
          card({ naming: { modifiers: ["raised"] } }),
          ".card.card--raised { a: 1 }",
        ),
      );
      expect(message).toContain(
        "The rule '.card.card--raised' (line 1) cannot be kept",
      );
    });

    it("refuses a stylesheet that does not parse", () => {
      expect(errorsOf(() => attach(card(), ".card { a: 1"))[0]).toContain(
        "does not parse",
      );
    });

    it("refuses an at-rule it does not read inside a rule", () => {
      expect(
        errorsOf(() => attach(card(), ".card { @apply x; }"))[0],
      ).toContain("'@apply'");
    });
  });
});
