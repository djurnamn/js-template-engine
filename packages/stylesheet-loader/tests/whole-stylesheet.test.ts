import { bem } from "@js-template-engine/extension-bem";
import type {
  ComponentNode,
  ElementNode,
  Template,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { attachStylesheet, StylesheetError } from "../src";
import { builtCss, ruleOrder } from "./support";

const card: ComponentNode = {
  type: "component",
  name: "Card",
  props: { size: { type: "'small' | 'large'" } },
  children: [
    {
      type: "element",
      tag: "article",
      naming: {},
      variants: [{ prop: "size", values: { small: {}, large: {} } }],
      children: [
        { type: "element", tag: "h2", naming: { part: "title" } },
        { type: "slot" },
      ],
    },
  ],
};

function attach(css: string, template: Template = card): Template {
  return attachStylesheet(template, css, { extensions: [bem()] });
}

function errorsOf(run: () => unknown): readonly string[] {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(StylesheetError);
    return (error as StylesheetError).errors;
  }
  throw new Error("expected a StylesheetError");
}

function styleOf(template: Template): string {
  return (template as ComponentNode).style ?? "";
}

describe("the order the build writes against the stylesheet as a whole", () => {
  it("refuses a rule reaching a node's children that a child's rule would now follow", () => {
    const [message, ...rest] = errorsOf(() =>
      attach(
        ".card__title { margin-top: 0 }\n.card > * + * { margin-top: 1rem }",
      ),
    );
    expect(rest).toEqual([]);
    expect(message).toContain(
      "the rule '.card__title' (line 1) before the rule '.card > * + *' (line 2)",
    );
    expect(message).toContain("in document order");
    // In the build's order it attaches.
    attach(
      ".card > * + * { margin-top: 1rem }\n.card__title { margin-top: 0 }",
    );
  });

  it.each([
    ["[data-x]", ".card { color: blue }\n[data-x] { color: red }"],
    [":is(.card)", ".card { color: blue }\n:is(.card) { color: red }"],
  ])("refuses %s hoisted over a node rule", (_name, css) => {
    expect(errorsOf(() => attach(css))).toHaveLength(1);
  });

  it("keeps two classes of one element in either order", () => {
    const both: Template = [
      { type: "element", tag: "h2", attributes: { class: "title heading" } },
    ];
    // The node's own rule after the other class's goes into an '&' block
    // written after it.
    const reversed = attach(
      ".heading { color: blue }\n.title { color: red }",
      both,
    );
    expect(ruleOrder(builtCss(reversed, []))).toEqual([
      ":where(.title).heading",
      ".title",
    ]);
    attach(".title { color: red }\n.heading { color: blue }", both);
  });

  it("refuses a rule that also matches a node it is not attached to", () => {
    const two: Template = [
      { type: "element", tag: "h1", attributes: { class: "heading" } },
      { type: "element", tag: "h2", attributes: { class: "title heading" } },
    ];
    expect(
      errorsOf(() =>
        attach(".title { color: red }\n.heading { color: blue }", two),
      ),
    ).toHaveLength(1);
  });

  it.each([
    ["border-color", "border-top-color"],
    ["border-radius", "border-top-left-radius"],
    ["inset", "top"],
    ["gap", "row-gap"],
    ["padding", "padding-inline-start"],
  ])("sees that %s and %s affect one another", (shorthand, longhand) => {
    expect(
      errorsOf(() =>
        attach(`.card--large { ${shorthand}: 0 }\n.card { ${longhand}: 1px }`),
      ),
    ).toHaveLength(1);
  });

  it("attaches a rule repeated after the same selector under an at-rule", () => {
    const css =
      ".card { color: red } @media (min-width: 1px) { .card { color: blue } } .card { color: red }";
    // The engine writes two identical rules once, at the last one's place.
    expect(ruleOrder(builtCss(attach(css), [bem()]))).toEqual([
      "@media (min-width: 1px) | .card",
      ".card",
    ]);
    expect(
      ruleOrder(
        builtCss(
          attach(
            ".card { color: red } @media (min-width: 1px) { .card { color: blue } } .card { color: green }",
          ),
          [bem()],
        ),
      ),
    ).toEqual([".card", "@media (min-width: 1px) | .card", ".card"]);
  });

  it("reports a missing class and a changed order in one round", () => {
    const errors = errorsOf(() =>
      attach(
        ".nope { a: 1 }\n.card--large { padding: 2rem }\n.card { padding-top: 1rem }",
      ),
    );
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain("the rule '.nope' (line 1)");
    expect(errors[1]).toContain("the rule '.card--large' (line 2) before");
  });
});

describe("statements", () => {
  it("keeps each statement with its semicolon, and the rules after it", () => {
    const styled = attach(
      '@import url("x.css");\n@namespace svg url(http://www.w3.org/2000/svg);\n.card { color: red }',
    );
    expect(styleOf(styled)).toBe(
      '@import url("x.css");\n\n@namespace svg url(http://www.w3.org/2000/svg);',
    );
    expect(builtCss(styled, [bem()])).toContain(".card {\n  color: red;\n}");
  });

  it("leaves @charset out", () => {
    const styled = attach('@charset "UTF-8";\n.card::before { content: "é" }');
    expect(styleOf(styled)).toBe("");
    expect(builtCss(styled, [bem()])).toBe(
      '.card::before {\n  content: "é";\n}\n',
    );
  });

  it("puts @import ahead of the component's own style and everything else", () => {
    const styled = attach(':root { --a: 1 }\n@import "x.css";', {
      ...card,
      style: "html { color: red }",
    });
    expect(styleOf(styled)).toBe(
      '@import "x.css";\n\nhtml { color: red }\n\n:root {\n  --a: 1;\n}',
    );
  });
});

describe("cascade layers", () => {
  const css =
    "@layer a { .card { color: red } }\n@layer b { .card { color: blue } }\n@layer a { .card__title { color: green } }";

  it("states the stylesheet's layer order ahead of the rules", () => {
    const styled = attach(css);
    expect(styleOf(styled)).toBe("@layer a, b;");
    expect(builtCss(styled, [bem()]).startsWith("@layer a, b;\n")).toBe(true);
  });

  it("keeps an order the stylesheet states itself, layers without rules included", () => {
    expect(
      styleOf(attach("@layer reset, base;\n@layer base { .card { a: 1 } }")),
    ).toBe("@layer reset, base;");
  });

  it("refuses layers of its own inside a styling layer of the build", () => {
    const [message] = errorsOf(() =>
      attachStylesheet(card, css, { extensions: [bem()], layered: true }),
    );
    expect(message).toContain("orders cascade layers (a, b)");
  });

  it("keeps one layer inside a styling layer of the build", () => {
    const styled = attachStylesheet(card, "@layer a { .card { a: 1 } }", {
      extensions: [bem()],
      layered: true,
    });
    expect(styleOf(styled)).toBe("");
  });

  it("refuses a layer without a name", () => {
    expect(errorsOf(() => attach("@layer { .card { a: 1 } }"))[0]).toContain(
      "has no name",
    );
  });
});

describe("class names that need escaping", () => {
  const utility = (name: string): Template => [
    { type: "element", tag: "div", attributes: { class: name } },
  ];

  it.each([
    ["md:flex", ".md\\:flex { display: flex }"],
    ["1abc", ".\\31 abc { display: flex }"],
    ["w-1/2", ".w-1\\/2 { width: 50% }"],
  ])("refuses a rule for the node class %s", (name, css) => {
    const [message] = errorsOf(() => attach(css, utility(name)));
    expect(message).toContain(`the class '${name}'`);
    expect(message).toContain("cannot carry stylesheet rules");
  });

  it("keeps an escaped class beside a class the build can write", () => {
    const styled = attach(
      ".box.md\\:flex { display: flex }",
      utility("box md:flex"),
    ) as ElementNode[];
    expect(styled[0].attributes?.style).toEqual({
      "&.md\\:flex": { display: "flex" },
    });
    expect(builtCss(styled, [bem()])).toContain(".box.md\\:flex {");
  });
});

describe("content the component does not render", () => {
  it("says how to style it where a class no node carries is refused", () => {
    const [message] = errorsOf(() => attach(".card .icon { width: 1em }"));
    expect(message).toContain("'.card .icon' (line 1)");
    expect(message).toContain("'.card :is(.icon)'");
  });

  it("keeps a rule whose subject is inside :is() on the node it reaches from", () => {
    const styled = attach(".card :is(.icon) { width: 1em }") as ComponentNode;
    expect(styleOf(styled)).toBe("");
    expect((styled.children[0] as ElementNode).attributes?.style).toEqual({
      "& :is(.icon)": { width: "1em" },
    });
  });
});

describe("a large stylesheet", () => {
  // Measures growth, not wall-clock time: an absolute bound fails on a loaded
  // machine (a full verify), while quadratic matching would make four times
  // the rules cost about sixteen times as much. Runs of a few milliseconds
  // still swing under load, so each size keeps its fastest of five runs and
  // the test retries before it fails.
  it(
    "attaches 1500 rules without the cost growing with their square",
    { retry: 2 },
    () => {
      const nodes: Template = Array.from({ length: 30 }, (_unused, index) => ({
        type: "element" as const,
        tag: "div",
        attributes: { class: `node-${index}` },
      }));
      const rulesOf = (count: number): string =>
        Array.from({ length: count }, (_unused, index) =>
          index < count / 5
            ? `.node-0[data-state="${index}"] { color: red; padding: ${index}px }`
            : `.node-${index % 30}.is-${index} { color: blue; margin: ${index}px }`,
        ).join("\n");
      const timeOf = (count: number): number => {
        const stylesheet = rulesOf(count);
        let fastest = Infinity;
        for (let run = 0; run < 5; run += 1) {
          const started = performance.now();
          attachStylesheet(nodes, stylesheet);
          fastest = Math.min(fastest, performance.now() - started);
        }
        return fastest;
      };
      timeOf(100);
      const quarter = timeOf(375);
      const whole = timeOf(1500);
      expect(whole / quarter).toBeLessThan(10);
    },
  );

  it("refuses a large stylesheet out of order without naming every pair", () => {
    const nodes: Template = [
      { type: "element", tag: "div", attributes: { class: "a" } },
      { type: "element", tag: "div", attributes: { class: "b a" } },
    ];
    const rules = Array.from({ length: 400 }, (_unused, index) =>
      index % 2 === 0
        ? `.b[data-i="${index}"] { color: red }`
        : `.a[data-i="${index}"] { color: blue }`,
    );
    const errors = errorsOf(() => attachStylesheet(nodes, rules.join("\n")));
    expect(errors).toHaveLength(11);
    expect(errors[10]).toMatch(/^\d+ more pairs of rules/);
  });
});
