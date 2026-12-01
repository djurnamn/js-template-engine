import type {
  NestedStyleObject,
  Stylesheet,
  StylesheetWriter,
  Template,
} from "@js-template-engine/types";
import lessCompiler from "less";
import { describe, expect, it } from "vitest";

import {
  process,
  selfCompoundClassReadersOf,
  type CollapseVocabulary,
} from "@js-template-engine/core";
import {
  cssWriter,
  stylesheetToolsFor,
} from "@js-template-engine/core/emitter";

import {
  LAYER_FIXTURE,
  STYLE_FIXTURES,
  type StyleFixture,
} from "../../core/tests/support/style-fixtures";
import { less, lessComponentStyle } from "../src/index";

const LESS_WRITER = less().writer;
const CSS_WRITER = cssWriter();

/**
 * The blocks a writer of stylesheet text makes of one rule, before they are
 * assembled into a stylesheet.
 */
function writeRule(
  writer: StylesheetWriter,
  selector: string,
  style: NestedStyleObject,
  collapse?: readonly CollapseVocabulary[],
): string[] {
  let blocks: string[] = [];
  const stylesheet: Stylesheet = {
    componentName: "Card",
    rules: [
      {
        selector,
        style,
        selfCompoundClasses: selfCompoundClassReadersOf(collapse),
      },
    ],
    resolvedAtRules: ["include"],
    overrides: {},
    classNames: () => new Set(),
    carriedTogether: () => true,
  };
  writer.write(stylesheet, {
    ...stylesheetToolsFor(["include"], writer.passesThrough),
    textStylesheet: (source, format) => {
      blocks = source.rules.flatMap((rule) => format.rule(rule));
      return "";
    },
  });
  return blocks;
}

/** What a writer makes of a fixture. */
function write(
  writer: StylesheetWriter,
  { selector, style, collapse }: StyleFixture,
): string[] {
  return writeRule(writer, selector, style, collapse);
}

/**
 * Compiled CSS as a list of its innermost rules, each with the at-rules
 * around it and its declarations, whitespace collapsed: two stylesheets
 * with the same list style the same elements the same way, in the same
 * order, however their at-rule blocks are split or merged.
 */
function ruleList(css: string): string[] {
  const entries: string[] = [];
  const stack: string[] = [];
  let buffer = "";
  const squash = (text: string): string => text.trim().replace(/\s+/g, " ");
  for (const character of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
    if (character === "{") {
      stack.push(squash(buffer));
      buffer = "";
    } else if (character === "}") {
      const declarations = buffer.split(";").map(squash).filter(Boolean);
      if (declarations.length > 0) {
        entries.push(`${stack.join(" | ")} { ${declarations.join("; ")} }`);
      }
      stack.pop();
      buffer = "";
    } else if (character === ";" && buffer.trim().startsWith("@")) {
      entries.push([...stack, squash(buffer)].join(" | "));
      buffer = "";
    } else {
      buffer += character;
    }
  }
  return entries;
}

/** Compiles Less source to CSS. */
async function compileLess(source: string): Promise<string> {
  return (await lessCompiler.render(source)).css;
}

/** The fixtures every writer writes without Sass source. */
const PLAIN_FIXTURES = Object.entries(STYLE_FIXTURES).filter(
  ([name]) => name !== "include",
);

/** The files a one-node component styled with `style` gives under a layer. */
function layeredFiles(
  language: "css" | "less",
  componentStyle?: string,
): Record<string, string> {
  const template: Template = {
    type: "component",
    name: "Card",
    ...(componentStyle === undefined ? {} : { style: componentStyle }),
    children: [
      {
        type: "element",
        tag: "div",
        attributes: {
          class: ["card"],
          style: STYLE_FIXTURES.pseudoSelector.style,
        },
      },
    ],
  };
  const result = process(template, {
    extensions: language === "less" ? [less()] : [],
    styling: { placement: "separate-file", layer: LAYER_FIXTURE },
  });
  return Object.fromEntries(
    result.files.map((file) => [file.path, file.content]),
  );
}

describe("the less writer", () => {
  it("describes Less", () => {
    expect(LESS_WRITER.language).toBe("less");
    expect(LESS_WRITER.fileExtension).toBe("less");
    expect(LESS_WRITER.styleBlockLanguage).toBe("less");
    expect(LESS_WRITER.needsCompilation).toBe(true);
    expect(LESS_WRITER.passesThrough).toBeUndefined();
    expect(LESS_WRITER.unresolvedSource).toBeUndefined();
    expect(LESS_WRITER.companionFiles).toBeUndefined();
  });

  it("writes plain declarations as one block", () => {
    expect(write(LESS_WRITER, STYLE_FIXTURES.declarations)).toEqual([
      ".card {\n  display: flex;\n  border-radius: 4px;\n  --card-gap: 1rem;\n}",
    ]);
  });

  it("nests a pseudo selector under &", () => {
    expect(write(LESS_WRITER, STYLE_FIXTURES.pseudoSelector)).toEqual([
      ".card {\n  color: black;\n\n  &:hover {\n    color: blue;\n  }\n}",
    ]);
  });

  it("nests an at-rule inside the block", () => {
    expect(write(LESS_WRITER, STYLE_FIXTURES.atRule)).toEqual([
      ".card {\n  padding: 1rem;\n\n  @media (min-width: 40rem) {\n    padding: 2rem;\n  }\n}",
    ]);
  });

  it("nests a selector list as one block", () => {
    expect(write(LESS_WRITER, STYLE_FIXTURES.selectorList)).toEqual([
      ".card {\n  &:hover, &:focus-visible {\n    outline: 1px solid;\n  }\n}",
    ]);
  });

  it("writes a statement at-rule among the declarations, as Less keeps it", async () => {
    const [source] = write(LESS_WRITER, STYLE_FIXTURES.statement);
    expect(source).toBe(
      '.card {\n  @apply ~"px-4 hover:underline";\n  color: black;\n\n  &:hover {\n    @apply ~"underline";\n  }\n\n  @media (min-width: 40rem) {\n    @apply ~"py-2";\n    margin: 0;\n  }\n}',
    );
    expect(ruleList(await compileLess(source))).toEqual(
      ruleList(write(CSS_WRITER, STYLE_FIXTURES.statement).join("\n")),
    );
  });

  // Less reads an unescaped prelude as a value: it splits `py-0.5` into
  // `py-0 0.5`, detaches `[30deg]` from `rotate-`, and fails on `w-[50%]`.
  const AWKWARD_STATEMENT =
    "@apply inline-flex px-2 py-0.5 text-xs rotate-[30deg] w-[50%] data-[state=open]:flex aspect-[4/3] w-[calc(100%-1px)] @md:p-2 -mt-1.5 w-1/2 bg-[url(/a.png)] content-['a_b'] text-[#fff] p-[3px]! [&>svg]:size-4 ~x 2+2";

  it.each(["always", "parens-division", "parens", "strict"] as const)(
    "always writes the prelude of a statement as an escape, which math %s writes out as it stands",
    async (math) => {
      const [source] = writeRule(LESS_WRITER, ".card", {
        [AWKWARD_STATEMENT]: true,
        "@layer a, b": true,
      });
      expect(source).toBe(
        `.card {\n  @apply ~"${AWKWARD_STATEMENT.slice("@apply ".length)}";\n  @layer ~"a, b";\n}`,
      );
      const { css } = await lessCompiler.render(source, { math });
      expect(css).toBe(`.card {\n  ${AWKWARD_STATEMENT};\n  @layer a, b;\n}\n`);
    },
  );

  it("quotes the escape with the quote the statement does not hold", async () => {
    const [source] = writeRule(LESS_WRITER, ".card", {
      '@apply content-["a"]': true,
    });
    expect(source).toBe(`.card {\n  @apply ~'content-["a"]';\n}`);
    expect(await compileLess(source)).toContain('@apply content-["a"];');
  });

  it("rejects a statement Less runs itself, or cannot escape", () => {
    expect(() =>
      writeRule(LESS_WRITER, ".card", { '@import "x"': true }),
    ).toThrow(/not a block at-rule of CSS/);
    expect(() =>
      writeRule(LESS_WRITER, ".card", {
        [`@apply @md:content-['a'] content-["b"]`]: true,
      }),
    ).toThrow(/holds both quote characters/);
    expect(() => writeRule(LESS_WRITER, ".card", { "@unknown": true })).toThrow(
      /reads a bare '@unknown;' in a rule as a call of a variable/,
    );
  });

  it("leaves out @include keys, which Sass resolution consumes first", () => {
    expect(write(LESS_WRITER, STYLE_FIXTURES.include)).toEqual([
      ".card {\n  color: black;\n}",
    ]);
  });

  it("writes a collapsed BEM modifier as a suffix of &", () => {
    expect(write(LESS_WRITER, STYLE_FIXTURES.collapse)).toEqual([
      ".card {\n  padding: 1rem;\n\n  &:hover {\n    color: blue;\n  }\n\n  &--featured {\n    padding: 2rem;\n\n    &:hover {\n      color: red;\n    }\n  }\n\n  @media (min-width: 40rem) {\n    padding: 3rem;\n\n    &--featured {\n      padding: 4rem;\n    }\n  }\n}",
    ]);
  });

  it("writes nothing for an empty style", () => {
    expect(write(LESS_WRITER, STYLE_FIXTURES.empty)).toEqual([]);
  });

  it.each(PLAIN_FIXTURES)(
    "compiles %s to the rules the css writer writes",
    async (_name, fixture) => {
      expect(
        ruleList(await compileLess(write(LESS_WRITER, fixture).join("\n\n"))),
      ).toEqual(ruleList(write(CSS_WRITER, fixture).join("\n\n")));
    },
  );

  /** Values Less would read as its own syntax, unless escaped. */
  const HAZARDS: NestedStyleObject = {
    width: "clamp(1rem, 2vw + 1rem, 3rem)",
    height: "max(1px, 2px)",
    margin: "1px -2px",
    padding: "1px - 2px",
    transition: "opacity .2s ease-in-out",
    color: "rgb(0 0 0 / 50%)",
    backgroundColor: "rgb(255, 0, 0)",
    font: "12px/1.5 sans-serif",
    gridArea: "1 / 2 / 3",
    inset: "calc(100% - 1px * 2)",
    zIndex: 10,
    content: '"it\'s"',
    quotes: `'"' '"'`,
    background: "url(//cdn.example/a.png)",
    "--token": "@brand",
    "--rounded": "round(up, 10.5px, 1px)",
    "--escape": 'e("x")',
    "--tilde": '~"x"',
    "--size": "percentage(0.5)",
    "--tick": "`1 + 1`",
    "--wrapped": "a\n  b + c",
    "--important": "1px + 2px !important",
    ":hover": { width: "10px + 5px" },
  };

  it("escapes each value Less would read as its own syntax", () => {
    expect(writeRule(LESS_WRITER, ".card", HAZARDS)).toEqual([
      [
        ".card {",
        '  width: ~"clamp(1rem, 2vw + 1rem, 3rem)";',
        '  height: ~"max(1px, 2px)";',
        "  margin: 1px -2px;",
        '  padding: ~"1px - 2px";',
        '  transition: ~"opacity .2s ease-in-out";',
        '  color: ~"rgb(0 0 0 / 50%)";',
        '  background-color: ~"rgb(255, 0, 0)";',
        '  font: ~"12px/1.5 sans-serif";',
        '  grid-area: ~"1 / 2 / 3";',
        '  inset: ~"calc(100% - 1px * 2)";',
        "  z-index: 10;",
        '  content: "it\'s";',
        `  quotes: '"' '"';`,
        '  background: ~"url(//cdn.example/a.png)";',
        '  --token: ~"@brand";',
        '  --rounded: ~"round(up, 10.5px, 1px)";',
        `  --escape: ~'e("x")';`,
        `  --tilde: ~'~"x"';`,
        '  --size: ~"percentage(0.5)";',
        '  --tick: ~"`1 + 1`";',
        '  --wrapped: ~"a b + c";',
        '  --important: ~"1px + 2px !important";',
        "",
        "  &:hover {",
        '    width: ~"10px + 5px";',
        "  }",
        "}",
      ].join("\n"),
    ]);
  });

  it("compiles escaped values to the values the css writer writes", async () => {
    const { "--wrapped": _wrapped, ...singleLine } = HAZARDS;
    expect(
      ruleList(
        await compileLess(
          writeRule(LESS_WRITER, ".card", singleLine).join("\n\n"),
        ),
      ),
    ).toEqual(
      ruleList(writeRule(CSS_WRITER, ".card", singleLine).join("\n\n")),
    );
  });

  it("refuses a value holding @{, which no escape keeps from interpolation", () => {
    expect(() =>
      writeRule(LESS_WRITER, ".card", { content: '"@{name}"' }),
    ).toThrow(
      `The value '"@{name}"' of 'content' holds '@{', which Less reads as interpolation`,
    );
  });

  it("refuses a value needing an escape that holds both quotes", () => {
    expect(() =>
      writeRule(LESS_WRITER, ".card", { background: `url("a") 'b' + c` }),
    ).toThrow("holds both quote characters, which no Less escape can carry");
  });

  it("refuses a selector or at-rule holding @{", () => {
    expect(() =>
      writeRule(LESS_WRITER, ".card", { '&[data-x="@{y}"]': { gap: 0 } }),
    ).toThrow(`The selector '&[data-x="@{y}"]' holds '@{'`);
    expect(() =>
      writeRule(LESS_WRITER, ".card", { "@media @{query}": { gap: 0 } }),
    ).toThrow(`The at-rule '@media @{query}' holds '@{'`);
  });

  it("refuses ${ property interpolation in a value or selector", () => {
    expect(() =>
      writeRule(LESS_WRITER, ".card", { content: '"${color}"' }),
    ).toThrow(`The value '"\${color}"' of 'content' holds '\${'`);
    expect(() =>
      writeRule(LESS_WRITER, ".card", { '&[data-x="${y}"]': { gap: 0 } }),
    ).toThrow(`The selector '&[data-x="\${y}"]' holds '\${'`);
  });

  it.each([
    ["&:extend(.base)", "an :extend()"],
    ["& when (@mode = dark)", "a guard (when ...)"],
    [".mixin()", "a mixin call or definition"],
    ["&:not(.a(1))", "a mixin call or definition"],
    ['~"&.x"', "a Less escape"],
  ])("refuses the Less syntax in the key %s", (key, name) => {
    expect(() =>
      writeRule(LESS_WRITER, ".card", { [key]: { gap: 0 } }),
    ).toThrow(`holds ${name}`);
  });

  it("refuses a Less variable or detached ruleset as a key", () => {
    expect(() =>
      writeRule(LESS_WRITER, ".card", { "@detached:": { gap: 0 } }),
    ).toThrow("The key '@detached:' is a Less variable or detached ruleset");
  });

  it("takes an arithmetic-looking prelude from an escaped variable", () => {
    expect(
      writeRule(LESS_WRITER, ".card", {
        "@media (min-aspect-ratio: 16/9)": { color: "red" },
      }),
    ).toEqual([
      '.card {\n  @prelude-21345e62: ~"(min-aspect-ratio: 16/9)";\n  @media @prelude-21345e62 {\n    color: red;\n  }\n}',
    ]);
  });

  it("writes an at-rule Less keeps inside the rule at the top level", () => {
    expect(
      writeRule(LESS_WRITER, ".card", {
        padding: "1rem",
        "@scope (.a) to (.b)": { color: "red" },
      }),
    ).toEqual([
      ".card {\n  padding: 1rem;\n}",
      "@scope (.a) to (.b) {\n  .card {\n    color: red;\n  }\n}",
    ]);
  });

  describe("the component style", () => {
    const style = [
      '@import "tokens.css" layer(base);',
      "@import url(reset.css);",
      "@layer kit.base, kit.components;",
      ":root { --gap: clamp(1rem, 2vw + 1rem, 3rem); }",
      "/* a comment */",
      "@keyframes spin { from { rotate: 0deg; } to { rotate: max(1turn, 2turn); } }",
      '@font-face { font-family: "Inter"; src: url("inter.woff2") format("woff2"); }',
      "@media (min-aspect-ratio: 16/9) { .x { width: calc(100% - 1px * 2); } }",
    ].join("\n");

    it("is written through the escapes", () => {
      expect(lessComponentStyle(style)).toBe(
        [
          '@import (css) "tokens.css" layer(base);',
          "@import (css) url(reset.css);",
          "@layer kit.base, kit.components;",
          ':root {\n  --gap: ~"clamp(1rem, 2vw + 1rem, 3rem)";\n}',
          '@keyframes spin {\n  from {\n    rotate: 0deg;\n  }\n  to {\n    rotate: ~"max(1turn, 2turn)";\n  }\n}',
          `@font-face {\n  font-family: "Inter";\n  src: ~'url("inter.woff2") format("woff2")';\n}`,
          '@prelude-21345e62: ~"(min-aspect-ratio: 16/9)";\n@media @prelude-21345e62 {\n  .x {\n    width: ~"calc(100% - 1px * 2)";\n  }\n}',
        ].join("\n\n"),
      );
    });

    it.each(["always", "parens-division", "parens", "strict"] as const)(
      "compiles under math %s to the style as written",
      async (math) => {
        const { css } = await lessCompiler.render(lessComponentStyle(style), {
          math,
        });
        expect(ruleList(css)).toEqual(ruleList(style));
      },
    );

    it.each([
      ['.a { content: "@{y}"; }', "holds '@{'"],
      ['.a { content: "${y}"; }', "holds '${'"],
      ["@var: 1px;", "is a Less variable or detached ruleset"],
      [
        ".a { .mixin(); }",
        "'.mixin()' is neither a declaration nor an at-rule",
      ],
      [".a { color: red; ", "a '{' is never closed"],
      ['@plugin "x";', "holds the statement '@plugin \"x\"'"],
      ["color: red;", "declares 'color' outside any rule"],
    ])("refuses %s", (source, message) => {
      expect(() => lessComponentStyle(source)).toThrow(message);
    });
  });

  it("writes the layer order statement ahead of the layer", async () => {
    const files = layeredFiles("less");
    expect(files).toEqual({
      "Card.html":
        '<link rel="stylesheet" href="Card.less">\n\n<div class="card"></div>\n',
      "Card.less":
        "@layer kit.base, kit.components;\n\n@layer kit.components {\n  .card {\n    color: black;\n\n    &:hover {\n      color: blue;\n    }\n  }\n}\n",
    });
    expect(ruleList(await compileLess(files["Card.less"]))).toEqual(
      ruleList(layeredFiles("css")["Card.css"]),
    );
  });

  it("writes the component style ahead of the node rules", () => {
    expect(
      layeredFiles("less", "@keyframes spin { to { rotate: 1turn; } }")[
        "Card.less"
      ],
    ).toMatch(
      /^@layer kit\.base, kit\.components;\n\n@layer kit\.components \{\n {2}@keyframes spin \{\n {4}to \{\n {6}rotate: 1turn;\n {4}\}\n {2}\}\n/,
    );
  });

  it("writes nothing for a block at-rule whose value is true", () => {
    expect(
      writeRule(LESS_WRITER, ".card", {
        color: "black",
        "@media print": true,
        "@supports (display: grid)": true,
        "@container (min-width: 20rem)": true,
        "@layer base": true,
        "@layer": true,
        "@scope (.a)": true,
        "@starting-style": true,
        "@font-face": true,
        "@keyframes spin": true,
        "@-webkit-keyframes spin": true,
        "@property --x": true,
        "@page :first": true,
        "@include ring": true,
      }).join("\n"),
    ).toBe(".card {\n  color: black;\n}");
  });
});
