import {
  process,
  TemplateError,
  validateTemplate,
} from "@js-template-engine/core";
import { attachStylesheet } from "@js-template-engine/stylesheet-loader";
import type { ElementNode } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { parseHtml } from "../src/html-tree";
import { importHtml } from "../src/import-html";
import { summarizeReport } from "../src/report";
import { compareStylesheets } from "../src/stylesheet-equivalence";

const html = `<article class="card">
  <h2 class="card__title">Title</h2>
</article>`;

const css = `.card { padding: 1rem; }
.card:hover { outline: 1px solid; }
.card__title { margin: 0; }
@media (min-width: 40rem) { .card__title { font-size: 2rem; } }`;

describe("a stylesheet beside the template", () => {
  const result = importHtml(html, { stylesheet: css });

  it("is the default: the template carries names alone", () => {
    expect(result.stylesheet).toBe(css);
    expect(JSON.stringify(result.template)).not.toContain("style");
    expect((result.template.children[0] as ElementNode).children?.[0]).toEqual({
      type: "element",
      tag: "h2",
      naming: { part: "title" },
      children: [{ type: "text", content: "Title" }],
    });
  });

  it("attaches to the template as the kit build attaches it", () => {
    const styled = attachStylesheet(result.template, result.stylesheet ?? "", {
      extensions: result.extensions,
    });
    const built = process(styled, { extensions: result.extensions }).files[0]
      .content;
    expect(built).toContain(".card__title {\n  margin: 0;\n}");
    expect(built).toContain('<article class="card"');
  });
});

describe("styles in the template", () => {
  it("writes each rule onto its node", () => {
    const result = importHtml(html, { stylesheet: css, styles: "inline" });
    expect(result.stylesheet).toBeUndefined();
    const root = result.template.children[0] as ElementNode;
    expect(root.attributes?.style).toEqual({
      padding: "1rem",
      ":hover": { outline: "1px solid" },
    });
    expect((root.children?.[0] as ElementNode).attributes?.style).toEqual({
      margin: "0",
      "@media (min-width: 40rem)": { "font-size": "2rem" },
    });
  });
});

describe("the style elements of the HTML", () => {
  it("are read as the stylesheet when none is given, and the report says so", () => {
    const result = importHtml(
      `<style>.card { padding: 1rem; }</style>\n${html}`,
    );
    expect(result.stylesheet).toBe(".card { padding: 1rem; }");
    expect(result.template.children).toHaveLength(1);
    expect(result.report.entries).toContainEqual(
      expect.objectContaining({
        kind: "inferred",
        topic: "styles",
        message: expect.stringContaining(
          "the <style> element of the HTML is read as the stylesheet",
        ),
      }),
    );
  });

  it("are dropped when a stylesheet is given, and the report says so", () => {
    const result = importHtml(`<style>.card { color: red; }</style>${html}`, {
      stylesheet: css,
    });
    expect(result.stylesheet).toBe(css);
    expect(result.report.entries).toContainEqual(
      expect.objectContaining({
        kind: "left",
        message: expect.stringContaining(
          "are dropped, since a stylesheet was given",
        ),
      }),
    );
  });
});

/** What two stylesheets do differently to some markup, as messages. */
const differencesOf = (
  ...parameters: Parameters<typeof compareStylesheets>
): string[] =>
  compareStylesheets(...parameters).differences.map(
    (difference) => difference.message,
  );

/** The CSS a build writes for an import's result, as a kit builds it. */
function builtCss(result: ReturnType<typeof importHtml>): string {
  const template =
    result.stylesheet === undefined
      ? result.template
      : attachStylesheet(result.template, result.stylesheet, {
          extensions: result.extensions,
        });
  return (
    process(template, {
      extensions: result.extensions,
      styling: { placement: "separate-file" },
    }).files.find((file) => file.path.endsWith(".css"))?.content ?? ""
  );
}

describe("what the loader refuses", () => {
  const refusing = `${css}
.card__footer { color: gray; }
.elsewhere .thing { color: red; }
a { color: inherit; }`;
  const result = importHtml(html, { stylesheet: refusing });

  it("does not fail the import", () => {
    expect(result.template.name).toBe("Card");
  });

  it("keeps the author's stylesheet whole and as written in the component-level style", () => {
    expect(result.template.style).toBe(refusing);
    expect(result.stylesheet).toBeUndefined();
  });

  it("attaches nothing: the template carries names alone", () => {
    const { style: _style, ...rest } = result.template;
    expect(JSON.stringify(rest)).not.toContain("style");
    expect(
      (result.template.children[0] as ElementNode).children?.[0],
    ).toMatchObject({ naming: { part: "title" } });
  });

  it("builds to the stylesheet's own text", () => {
    expect(builtCss(result).trim()).toBe(refusing);
  });

  it("says so, and lists each refusal with the loader's message", () => {
    const listed = result.report.entries.filter(
      (entry) => entry.topic === "styles" && entry.kind === "left",
    );
    expect(listed).toHaveLength(3);
    expect(listed[0].message).toMatch(
      /^No rule of the stylesheet is attached to a node\. The stylesheet is kept whole, as written and in its order, in the component's 'style'/,
    );
    expect(listed[1].message).toMatch(
      /^Not attached: No node of the component carries a class of the rule '\.card__footer' \(line 5\)\./,
    );
    expect(listed[2].message).toContain("'.elsewhere .thing'");
  });

  it("keeps an at-rule without a body whole, with the rule after it", () => {
    const sheet =
      '@import url("x.css");\n.card{padding:1px}\n.nothing{color:red}\n@layer a, b;';
    const imported = importHtml(html, { stylesheet: sheet });
    expect(imported.template.style).toBe(sheet);
    expect(builtCss(imported)).toContain(
      '@import url("x.css");\n.card{padding:1px}',
    );
    expect(builtCss(imported)).toContain("@layer a, b;");
  });

  it("keeps the order of a stylesheet it cannot attach, so no override dies", () => {
    const sheet =
      ".card{padding:1px}\n@media (min-width:600px){.card{padding:2px} .nothing{color:red}}\n.card{margin:0}";
    const imported = importHtml(html, { stylesheet: sheet });
    expect(builtCss(imported).trim()).toBe(sheet);
    expect(imported.stylesheet).toBeUndefined();

    const twoClasses = importHtml(
      '<div class="card"><h2 class="card__title extra">T</h2></div>',
      {
        stylesheet:
          ".card__title{color:red}\n.nothing{top:0}\n.extra{color:blue}",
      },
    );
    expect(builtCss(twoClasses).trim()).toBe(
      ".card__title{color:red}\n.nothing{top:0}\n.extra{color:blue}",
    );
  });

  it("is the same in inline mode: nothing is attached", () => {
    const inline = importHtml(html, { stylesheet: refusing, styles: "inline" });
    expect(inline.template.style).toBe(refusing);
    expect(
      (inline.template.children[0] as ElementNode).attributes,
    ).toBeUndefined();
  });

  it("reports a stylesheet that does not parse and reads none of it", () => {
    const broken = importHtml(html, { stylesheet: ".card { padding: 1rem" });
    expect(broken.stylesheet).toBeUndefined();
    expect(broken.report.entries).toContainEqual(
      expect.objectContaining({
        kind: "left",
        message: expect.stringContaining("The stylesheet does not parse"),
      }),
    );
  });
});

describe("what an import writes is checked against the stylesheet", () => {
  it.each([
    ["sibling", css],
    ["inline", css],
    [
      "sibling",
      ".card { padding: 1rem }\n.card--large { padding: 3rem }\n.card--large .card__title { margin: 0 }",
    ],
    [
      "inline",
      ".card, .card__title { margin: 0 }\n@media print { .card { display: none } }\n.card:hover > .card__title { color: red }",
    ],
  ] as Array<["sibling" | "inline", string]>)(
    "in %s mode the build styles the markup as the input does",
    (styles, sheet) => {
      const imported = importHtml(html, { stylesheet: sheet, styles });
      const edited = JSON.parse(
        JSON.stringify(imported).replace(/"condition":""/g, '"condition":"on"'),
      ) as typeof imported;
      edited.extensions = imported.extensions;
      const page = process(edited.template, {
        extensions: imported.extensions,
      }).files[0].content;
      expect(
        differencesOf(sheet, builtCss(edited), parseHtml(page).nodes),
      ).toEqual([]);
    },
  );
});

describe("the equivalence check", () => {
  const markup = parseHtml(
    '<div class="card"><p class="card__text extra">x</p></div>',
  ).nodes;

  it("matches the authored stylesheet against the attributes the input wrote", () => {
    // The build marks the span again as Card-0; the input marked it
    // Card-0 Button-0, which the authored rule for Button-0 matched.
    const built = parseHtml('<span data-jte-node="Card-0">a</span>').nodes;
    const authored = '[data-jte-node~="Button-0"] { color: red; }';
    expect(differencesOf(authored, authored, built)).toEqual([]);
    expect(
      differencesOf(
        authored,
        authored,
        built,
        undefined,
        new Map([[0, new Map([["data-jte-node", "Card-0 Button-0"]])]]),
      ),
    ).toEqual([
      "<span> takes 'color: red' from the stylesheet and 'nothing' from the build, as written",
    ]);
  });

  it("passes a reordering that changes nothing", () => {
    expect(
      differencesOf(
        ".card{color:red} .card__text{margin:0}",
        ".card__text { margin: 0 }\n.card { color: red }",
        markup,
      ),
    ).toEqual([]);
  });

  it("finds two rules of one element that changed places", () => {
    expect(
      differencesOf(
        ".card__text{color:red} .extra{color:blue}",
        ".extra{color:blue} .card__text{color:red}",
        markup,
      )[0],
    ).toBe(
      "<p.card__text.extra> takes 'color: blue' from the stylesheet and 'color: red' from the build, as written",
    );
  });

  it("finds a media override moved ahead of the rule it overrides", () => {
    const differences = differencesOf(
      ".card{padding:1px} @media (min-width:600px){.card{padding:2px}} .card{margin:0}",
      "@media (min-width:600px){.card{padding:2px}} .card{padding:1px} .card{margin:0}",
      markup,
    );
    expect(differences[0]).toContain("with @media(min-width:600px)");
  });

  it("finds a flip between classes no element carries yet", () => {
    const differences = differencesOf(
      ".card--a{color:red} .card--b{color:blue}",
      ".card--b{color:blue} .card--a{color:red}",
      markup,
    );
    expect(differences[0]).toContain(
      "with .card--a and .card--b on <div.card>",
    );
  });

  it("finds a missing declaration, a lost at-rule and a changed specificity", () => {
    expect(
      differencesOf("a{color:red} .x{margin:0}", "a{color:red}", markup)[0],
    ).toBe("'margin: 0' is in the stylesheet and not in the build");
    expect(
      differencesOf(
        "@font-face{font-family:x} .card{margin:0}",
        ".card{margin:0}",
        markup,
      )[0],
    ).toContain("is in the stylesheet and not in the build");
    expect(
      differencesOf(
        ".card .card__text{color:red} .extra{color:blue}",
        ":where(.card) .card__text{color:red} .extra{color:blue}",
        markup,
      ),
    ).toHaveLength(1);
  });

  it("reads a shorthand as deciding its longhands, and layers by their order", () => {
    expect(
      differencesOf(
        ".card{margin:0} .card{margin-top:1px}",
        ".card{margin-top:1px} .card{margin:0}",
        markup,
      )[0],
    ).toContain("<div.card> takes");
    expect(
      differencesOf(
        "@layer a, b; @layer b{.card{color:red}} @layer a{.card{color:blue}}",
        "@layer a{.card{color:blue}} @layer b{.card{color:red}}",
        markup,
      ),
    ).toEqual([]);
  });
});

describe("a style attribute", () => {
  const textOf = (result: ReturnType<typeof importHtml>): ElementNode =>
    (result.template.children[0] as ElementNode).children?.[0] as ElementNode;

  it("becomes the node style, in plain values, where nothing was relying on it", () => {
    const imported = importHtml(
      '<div class="card"><p class="card__text" style="COLOR: Red; --Gap: 4px">x</p></div>',
      { stylesheet: ".card { margin: 0 }" },
    );
    expect(textOf(imported).attributes?.style).toEqual({
      color: "Red",
      "--Gap": "4px",
    });
    expect(builtCss(imported)).toContain(".card__text {\n  color: Red;");
    expect(imported.report.styleAttributes).toEqual({ written: 1, left: 0 });
    expect(imported.report.entries).toContainEqual(
      expect.objectContaining({
        kind: "inferred",
        topic: "styles",
        path: "children[0].children[0]",
        message: expect.stringContaining(
          'The style attribute (style="COLOR: Red; --Gap: 4px") is written as the node\'s style',
        ),
      }),
    );
  });

  it("is left out, with its text and the rule it was overriding, where a rule would win", () => {
    const imported = importHtml(
      '<div class="card"><p class="card__text" style="color:red">x</p></div>',
      { stylesheet: ".card p { color: blue }" },
    );
    expect(textOf(imported).attributes).toBeUndefined();
    expect(builtCss(imported)).not.toContain("red");
    expect(imported.stylesheet).toBe(".card p { color: blue }");
    expect(imported.report.styleAttributes).toEqual({ written: 0, left: 1 });
    const [left] = imported.report.entries.filter((entry) =>
      entry.message.startsWith("The style attribute is left out"),
    );
    expect(left).toMatchObject({
      kind: "left",
      path: "children[0].children[0]",
    });
    expect(left.message).toContain('style="color:red"');
    expect(left.message).toContain("the rule '.card p'");
  });

  it("is left out where the stylesheet styles the same node", () => {
    const imported = importHtml(
      '<div class="card"><p class="card__text" style="color:red">x</p></div>',
      { stylesheet: ".card__text { margin: 0 }" },
    );
    expect(textOf(imported).attributes).toBeUndefined();
    expect(imported.stylesheet).toBe(".card__text { margin: 0 }");
    expect(imported.report.entries).toContainEqual(
      expect.objectContaining({
        kind: "left",
        message: expect.stringContaining(
          "a node takes its styles from one source",
        ),
      }),
    );
  });

  describe("on a node the stylesheet styles too", () => {
    const html = '<div class="box" style="color: red"></div>';
    const stylesheet = ".box { padding: 1px }";
    const rootOf = (result: ReturnType<typeof importHtml>): ElementNode =>
      result.template.children[0] as ElementNode;

    it.each([false, true])(
      "joins the node's rules after them in inline mode, engineAnnotations %s",
      (engineAnnotations) => {
        const imported = importHtml(html, {
          stylesheet,
          styles: "inline",
          engineAnnotations,
        });
        expect(rootOf(imported).attributes?.style).toEqual({
          padding: "1px",
          color: "red",
        });
        expect(builtCss(imported)).toBe(
          ".box {\n  padding: 1px;\n  color: red;\n}\n",
        );
        expect(imported.report.styleAttributes).toEqual({
          written: 1,
          left: 0,
        });
      },
    );

    it.each([false, true])(
      "is left out and listed beside a sibling stylesheet, engineAnnotations %s",
      (engineAnnotations) => {
        const imported = importHtml(html, { stylesheet, engineAnnotations });
        expect(rootOf(imported).attributes).toBeUndefined();
        expect(imported.stylesheet).toBe(stylesheet);
        expect(imported.report.styleAttributes).toEqual({
          written: 0,
          left: 1,
        });
      },
    );

    it.each([false, true])(
      "still wins over a declaration of the same property, engineAnnotations %s",
      (engineAnnotations) => {
        const imported = importHtml(html, {
          stylesheet: ".box { color: blue; padding: 1px }",
          styles: "inline",
          engineAnnotations,
        });
        expect(rootOf(imported).attributes?.style).toEqual({
          color: "blue",
          padding: "1px",
          "&": { color: "red" },
        });
        expect(builtCss(imported)).toMatch(
          /\.box \{\n {2}color: blue;\n {2}padding: 1px;\n\}\n\n\.box \{\n {2}color: red;\n\}/,
        );
        const important = importHtml(
          '<div class="box" style="color: red !important"></div>',
          {
            stylesheet: ".box { color: blue !important }",
            styles: "inline",
            engineAnnotations,
          },
        );
        expect(rootOf(important).attributes?.style).toEqual({
          color: "blue !important",
          "&": { color: "red !important" },
        });
      },
    );

    it.each([
      [
        '<div class="wrap"><div class="box" style="color: red"></div></div>',
        ".wrap .box { color: blue } .box { padding: 1px }",
        "the rule '.wrap .box'",
      ],
      [
        html,
        ".box { padding: 1px } .box:hover { color: blue }",
        "the rule '.box:hover'",
      ],
    ])(
      "is left out and listed where a rule of the node would win over it: %s",
      (input, rules, rule) => {
        for (const engineAnnotations of [false, true]) {
          const imported = importHtml(input, {
            stylesheet: rules,
            styles: "inline",
            engineAnnotations,
          });
          expect(JSON.stringify(imported.template)).not.toContain("red");
          expect(imported.report.styleAttributes).toEqual({
            written: 0,
            left: 1,
          });
          expect(
            imported.report.entries.find((entry) =>
              entry.message.startsWith("The style attribute is left out"),
            )?.message,
          ).toContain(rule);
        }
      },
    );

    it("is placed for each of several elements on its own", () => {
      const imported = importHtml(
        '<ul class="list" style="margin: 0"><li class="list__item" style="color: red">a</li><li class="list__last" style="color: green">b</li></ul>',
        {
          stylesheet:
            ".list { padding: 0 } .list__item { color: blue } .list__last { color: blue } .list .list__last { font-weight: bold }",
          styles: "inline",
          engineAnnotations: true,
          convention: "none",
        },
      );
      const list = imported.template.children[0] as ElementNode;
      const [item, last] = list.children as ElementNode[];
      expect(list.attributes?.style).toEqual({ padding: "0", margin: "0" });
      expect(item.attributes?.style).toEqual({
        color: "blue",
        "&": { color: "red" },
      });
      expect(last.attributes?.style).toEqual({
        color: "blue",
        ".list &": { "font-weight": "bold" },
        "&": { color: "green" },
      });
      expect(imported.report.styleAttributes).toEqual({ written: 3, left: 0 });
    });

    it("leaves out each element's attribute where elements share a rule, and says so", () => {
      const imported = importHtml(
        '<ul class="list"><li class="list__item" style="color: red">a</li><li class="list__item" style="color: green">b</li></ul>',
        {
          stylesheet: ".list__item { color: blue }",
          styles: "inline",
          engineAnnotations: true,
        },
      );
      expect(JSON.stringify(imported.template)).not.toMatch(/red|green/);
      expect(imported.report.styleAttributes).toEqual({ written: 0, left: 2 });
    });

    it("joins the rules of an engine's generated marker", () => {
      const imported = importHtml(
        '<div data-jte-node="Box-0" style="color: red"></div>',
        {
          stylesheet: '[data-jte-node="Box-0"] { padding: 1px; color: blue }',
          styles: "inline",
          engineAnnotations: true,
          name: "Box",
        },
      );
      expect(rootOf(imported).attributes).toEqual({
        style: { padding: "1px", color: "blue", "&": { color: "red" } },
      });
      expect(imported.report.styleAttributes).toEqual({ written: 1, left: 0 });
      const sibling = importHtml(
        '<div data-jte-node="Box-0" style="color: red"></div>',
        {
          stylesheet: '[data-jte-node="Box-0"] { padding: 1px; color: blue }',
          engineAnnotations: true,
        },
      );
      expect(rootOf(sibling).attributes).toEqual({
        "data-jte-node": "Box-0",
      });
      expect(sibling.report.styleAttributes).toEqual({ written: 0, left: 1 });
    });

    it("keeps a style the engine's html output binds in the same attribute", () => {
      const imported = importHtml(
        '<div class="box" style="color: red; width: {{ size }}"></div>',
        { stylesheet, styles: "inline", engineAnnotations: true },
      );
      expect(rootOf(imported).attributes?.style).toEqual({
        width: { $expression: "size" },
        padding: "1px",
        color: "red",
      });
      const sibling = importHtml(
        '<div class="box" style="color: red; width: {{ size }}"></div>',
        { stylesheet, engineAnnotations: true },
      );
      expect(rootOf(sibling).attributes?.style).toEqual({
        width: { $expression: "size" },
      });
      expect(sibling.report.entries).toContainEqual(
        expect.objectContaining({
          message: expect.stringContaining(
            'The style attribute is left out of the template: style="color: red; width: {{ size }}"',
          ),
        }),
      );
    });

    it("drops a declaration that is no CSS, and says so, instead of failing the build", () => {
      const imported = importHtml(
        '<div class="box" style="color: red; width: {{ size }}"></div>',
        { stylesheet, styles: "inline" },
      );
      expect(rootOf(imported).attributes?.style).toEqual({
        padding: "1px",
        color: "red",
      });
      const entries = imported.report.entries.filter((entry) =>
        entry.message.startsWith("The style attribute"),
      );
      expect(entries).toEqual([
        expect.objectContaining({
          kind: "left",
          message: expect.stringContaining(
            "The style attribute is left out in part: style=\"color: red; width: {{ size }}\". 'width: {{ size }}' is not a declaration. The rest is written as the node's style",
          ),
        }),
      ]);
      expect(imported.report.styleAttributes).toEqual({ written: 0, left: 1 });
    });

    it("lists every part left out in one entry for the attribute, and counts it", () => {
      const imported = importHtml(
        '<div class="box" style="{{ s }}; color: red; nonsense"></div>',
        { stylesheet, styles: "inline", engineAnnotations: true },
      );
      expect(rootOf(imported).attributes?.style).toEqual({
        $expression: "s",
        padding: "1px",
      });
      const entries = imported.report.entries.filter((entry) =>
        entry.message.startsWith("The style attribute"),
      );
      expect(entries).toHaveLength(1);
      expect(entries[0].kind).toBe("left");
      expect(entries[0].message).toContain(
        "'color: red' comes after a bound declaration it could override",
      );
      expect(entries[0].message).toContain("'nonsense' is not a declaration");
      expect(imported.report.styleAttributes).toEqual({ written: 0, left: 1 });
      const alone = importHtml(
        '<div class="box" style="{{ s }}; color: red"></div>',
        { engineAnnotations: true },
      );
      expect(alone.report.styleAttributes).toEqual({ written: 0, left: 1 });
    });

    it("keeps an empty custom property, which is valid CSS", () => {
      const imported = importHtml(
        '<div class="box" style="--y: ; color: red"></div>',
        { stylesheet, styles: "inline" },
      );
      expect(rootOf(imported).attributes?.style).toEqual({
        padding: "1px",
        "--y": "",
        color: "red",
      });
      expect(imported.report.styleAttributes).toEqual({ written: 1, left: 0 });
    });

    it("names a layered rule that would win with its layer", () => {
      const imported = importHtml(
        '<div class="box" style="color: red !important"></div>',
        {
          stylesheet:
            "@layer a { .box { color: blue !important } } .box { padding: 1px }",
          styles: "inline",
        },
      );
      expect(
        imported.report.entries.find((entry) =>
          entry.message.startsWith("The style attribute is left out"),
        )?.message,
      ).toContain("the rule '@layer a .box'");
    });

    it("lists the attribute where the stylesheet does not parse", () => {
      const imported = importHtml(html, {
        stylesheet: ".box {",
        styles: "inline",
      });
      expect(imported.report.styleAttributes).toEqual({ written: 0, left: 1 });
      expect(imported.report.entries).toContainEqual(
        expect.objectContaining({
          message: expect.stringContaining(
            "The stylesheet does not parse, so writing it as a node style could not be checked",
          ),
        }),
      );
    });
  });

  it("keeps !important and a property set twice where that is equivalent", () => {
    const imported = importHtml(
      '<p class="note" style="color:red !important; color:green; margin: 0">x</p>',
    );
    expect(
      (imported.template.children[0] as ElementNode).attributes?.style,
    ).toEqual({
      color: "red !important",
      "&": { color: "green", margin: "0" },
    });
    expect(
      process(imported.template, { extensions: imported.extensions }).files[0]
        .content,
    ).toContain("color: red !important;");
  });

  it("prints its count in the summary", () => {
    const imported = importHtml(
      '<div class="card"><p class="card__text" style="color:red">x</p><b style="top:0">y</b></div>',
      { stylesheet: ".card p { color: blue }" },
    );
    expect(summarizeReport(imported.report)).toContain(
      "  style attributes: 1 written as node styles, 1 left out",
    );
  });

  it("takes part in the comparison with the priority an inline style has", () => {
    const markup = parseHtml('<p class="a">x</p>').nodes;
    const inline = new Map([
      [0, [{ property: "color", value: "red", important: false }]],
    ]);
    expect(
      differencesOf(
        ".a.a { color: blue }",
        ".a.a { color: blue }\n.a { color: red }",
        markup,
        inline,
      )[0],
    ).toBe(
      "<p.a> takes 'color: red' from its style attribute and 'color: blue' from the build, as written",
    );
    expect(
      differencesOf(
        ".a { color: blue }",
        ".a { color: blue }\n.a { color: red }",
        markup,
        inline,
      ),
    ).toEqual([]);
    expect(
      differencesOf(
        ".a { color: blue !important }",
        ".a { color: blue !important }\n.a { color: red }",
        markup,
        inline,
      ),
    ).toEqual([]);
  });
});

describe("a build that wraps the component in a cascade layer", () => {
  const layer = { name: "mk.components", order: ["mk.theme", "mk.components"] };
  const layered = `@layer mk.theme, mk.components;

@layer mk.components {
  .card {
    padding: 1rem;
  }

  .card__title {
    margin: 0;
  }
}
`;

  it("reads a stylesheet inside that layer without the block, and says so", () => {
    const imported = importHtml(html, { stylesheet: layered, layer });
    expect(imported.stylesheet).toBe(
      ".card {\n  padding: 1rem;\n}\n\n.card__title {\n  margin: 0;\n}",
    );
    expect(imported.report.entries).toContainEqual(
      expect.objectContaining({
        kind: "inferred",
        message: expect.stringContaining("sit inside '@layer mk.components'"),
      }),
    );
    const built = process(
      attachStylesheet(imported.template, imported.stylesheet ?? "", {
        extensions: imported.extensions,
        layered: true,
      }),
      {
        extensions: imported.extensions,
        styling: { placement: "separate-file", layer },
      },
    ).files.find((file) => file.path.endsWith(".css"))?.content;
    expect(built).not.toMatch(/@layer mk\.components \{\s*@layer/);
    expect(built).toContain("@layer mk.components {\n  .card {");
  });

  it("refuses a stylesheet with other layers of its own, naming both", () => {
    for (const sheet of [
      "@layer other { .card { padding: 1rem } }",
      "@layer a, b;\n@layer a { .card { padding: 1rem } }",
      "@layer mk.components { .card { padding: 1rem } }\n.card__title { margin: 0 }",
    ]) {
      expect(() => importHtml(html, { stylesheet: sheet, layer })).toThrow(
        /The stylesheet has cascade layers of its own \(.*\), and the build wraps the component's rules in the layer 'mk\.components'/,
      );
    }
  });

  it("builds its check in the layer, and attaches a stylesheet with no layer", () => {
    const imported = importHtml(html, { stylesheet: css, layer });
    expect(imported.stylesheet).toBe(css);
  });

  it("leaves a layered stylesheet alone when the build has no layer", () => {
    const imported = importHtml(html, { stylesheet: layered });
    expect(imported.stylesheet).toBe(layered);
  });
});

describe("the equivalence check, tightened", () => {
  it("finds a flip another state masks when every state is on", () => {
    const markup = parseHtml('<a class="x">x</a>').nodes;
    const mask = ".x:active { color: green !important }";
    expect(
      differencesOf(
        `.x:hover { color: red } .x:focus { color: blue } ${mask}`,
        `.x:focus { color: blue } .x:hover { color: red } ${mask}`,
        markup,
      )[0],
    ).toContain("with :hover and :focus");
    expect(
      differencesOf(
        "@media screen { .x { color: red } .x { color: blue } } @media print { .x { color: black !important } }",
        "@media screen { .x { color: blue } .x { color: red } } @media print { .x { color: black !important } }",
        markup,
      )[0],
    ).toContain("with @media screen");
  });

  it("knows which properties decide one another from the engine", () => {
    const markup = parseHtml('<a class="x">x</a>').nodes;
    expect(
      differencesOf(
        ".x { border-top: 1px solid red } .x { border-color: blue }",
        ".x { border-color: blue } .x { border-top: 1px solid red }",
        markup,
      ).length,
    ).toBeGreaterThan(0);
    expect(
      differencesOf(
        ".x { color: red } .x { margin: 0 }",
        ".x { margin: 0 } .x { color: red }",
        markup,
      ),
    ).toEqual([]);
  });

  it("finds a flip between two modifiers on a large component", () => {
    const elements = Array.from(
      { length: 16 },
      (_, index) => `<div class="big__part-${index}">x</div>`,
    ).join("");
    const markup = parseHtml(
      `<section class="big">${elements}</section>`,
    ).nodes;
    const rules = Array.from(
      { length: 18 },
      (_, index) => `.big--m${index} { top: ${index}px; left: 0 }`,
    );
    const flipped = [...rules];
    [flipped[3], flipped[11]] = [flipped[11], flipped[3]];
    const comparison = compareStylesheets(
      rules.join("\n"),
      flipped.join("\n"),
      markup,
    );
    expect(comparison.unchecked).toBe(0);
    expect(comparison.differences[0].message).toContain(".big--m3");
  });

  it("says how much it did not look at, and the import then attaches nothing", () => {
    const count = 60;
    const parts = Array.from(
      { length: count },
      (_, index) => `<div class="huge__p${index}">x</div>`,
    ).join("");
    const page = `<section class="huge">${parts}</section>`;
    const sheet = Array.from(
      { length: count },
      (_, index) =>
        `.huge__p${index} { top: ${index}px }\n.huge__p${index}.is-s${index} { left: ${index}px }`,
    ).join("\n");
    const comparison = compareStylesheets(
      sheet,
      `${sheet}\n.huge { margin: 0 }`,
      parseHtml(page).nodes,
    );
    expect(comparison.unchecked).toBeGreaterThan(0);

    const imported = importHtml(page, { stylesheet: sheet });
    expect(imported.stylesheet).toBeUndefined();
    expect(imported.template.style).toBe(sheet);
    expect(imported.report.entries).toContainEqual(
      expect.objectContaining({
        kind: "left",
        message: expect.stringMatching(
          /^Not attached: the check of the attached result looked at \d+ states of the component and could not look at \d+ more/,
        ),
      }),
    );
  }, 60_000);
});

describe("style elements that do not simply apply", () => {
  it("reads a print stylesheet inside its media query", () => {
    const imported = importHtml(
      '<style media="print">.card{display:none}</style><div class="card">x</div>',
    );
    expect(imported.stylesheet).toBe("@media print {\n.card{display:none}\n}");
    expect(imported.report.entries).toContainEqual(
      expect.objectContaining({
        kind: "inferred",
        message: expect.stringContaining("read inside '@media print'"),
      }),
    );
  });

  it("reads one with a disabled attribute, which turns nothing off in markup", () => {
    const imported = importHtml(
      '<style disabled>.card{margin:0}</style><div class="card">x</div>',
    );
    expect(imported.stylesheet).toBe(".card{margin:0}");
  });

  it("does not read one that is not CSS or cannot be wrapped, and says so", () => {
    const imported = importHtml(
      '<style type="text/x-scss">.card{color:red}</style><style media="print">@import "p.css";</style><div class="card">x</div>',
    );
    expect(imported.stylesheet).toBeUndefined();
    expect(imported.template.style).toBeUndefined();
    expect(
      imported.report.entries.filter((entry) =>
        entry.message.startsWith("A <style> element is not read"),
      ),
    ).toHaveLength(2);
  });
});

describe("variants", () => {
  const variantCss = `${css}
.card--large { padding: 3rem; }
.card--large .card__title { font-size: 3rem; }
.card__title--muted { opacity: 0.6; }`;
  const result = importHtml(html, { stylesheet: variantCss });
  const root = result.template.children[0] as ElementNode;

  it("writes a modifier with rules and no element as a variant with an empty condition", () => {
    expect(root.variants).toEqual([{ condition: "", modifier: "large" }]);
    expect((root.children?.[0] as ElementNode).variants).toEqual([
      { condition: "", modifier: "muted" },
    ]);
  });

  it("keeps the whole stylesheet, the variant rules included", () => {
    expect(result.stylesheet).toBe(variantCss);
    expect(result.template.style).toBeUndefined();
  });

  it("lists each as a required edit at the path of the variant", () => {
    expect(result.report.entries.filter((entry) => entry.required)).toEqual([
      expect.objectContaining({
        kind: "left",
        topic: "variant",
        path: "children[0].variants[0]",
        message: expect.stringContaining(
          "The stylesheet styles '.card--large'",
        ),
      }),
      expect.objectContaining({
        path: "children[0].children[0].variants[0]",
      }),
    ]);
  });

  it("fails validation loudly, at the condition, until a person names the prop", () => {
    let thrown: unknown;
    try {
      validateTemplate(result.template, { extensions: result.extensions });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(TemplateError);
    expect((thrown as TemplateError).message).toContain(
      "Expressions must be non-empty strings (at children[0].variants[0].condition)",
    );
  });

  it("builds once the conditions are written, with the rules on the arms", () => {
    const edited = structuredClone(result.template);
    const editedRoot = edited.children[0] as ElementNode;
    edited.props = { large: { type: "boolean" }, muted: { type: "boolean" } };
    editedRoot.variants = [{ condition: "large", modifier: "large" }];
    (editedRoot.children?.[0] as ElementNode).variants = [
      { condition: "muted", modifier: "muted" },
    ];
    const styled = attachStylesheet(edited, result.stylesheet ?? "", {
      extensions: result.extensions,
    });
    const built = process(styled, { extensions: result.extensions }).files[0]
      .content;
    expect(built).toContain(".card--large {\n  padding: 3rem;\n}");
    expect(built).toContain('<!-- if large: class="card--large"');
  });

  it("writes a literal class arm where no convention names the node", () => {
    const literal = importHtml(html, {
      stylesheet: variantCss,
      convention: "none",
    });
    expect((literal.template.children[0] as ElementNode).variants).toEqual([
      { condition: "", class: "card--large" },
    ]);
  });

  it("reads a state class beside the component class as a state variant", () => {
    const suit = importHtml(
      '<div class="Menu"><a class="Menu-item">x</a></div>',
      {
        stylesheet:
          ".Menu { display: flex } :where(.Menu).is-open { gap: 1rem }",
      },
    );
    expect((suit.template.children[0] as ElementNode).variants).toEqual([
      { condition: "", state: "open" },
    ]);
  });

  it("leaves variants out with variants off, and the rules to the loader", () => {
    const off = importHtml(html, { stylesheet: variantCss, variants: false });
    expect(JSON.stringify(off.template)).not.toContain("variants");
    expect(off.template.style).toContain(".card--large { padding: 3rem; }");
    expect(off.report.entries.filter((entry) => entry.required)).toEqual([]);
  });
});
