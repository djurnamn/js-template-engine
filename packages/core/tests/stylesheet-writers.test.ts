import type { StylingOptions, Template } from "@js-template-engine/types";
import * as sass from "sass";
import { describe, expect, it } from "vitest";

import { stylesheetWriterFor, type StylesheetWriter } from "../src/emitter";
import {
  cssWriter,
  CSS_NATIVE_NESTING_WRITER,
  CSS_WRITER,
} from "../src/html/writers/css";
import { process } from "../src/process";
import { writeRule } from "./support/write-rule";
import {
  LAYER_FIXTURE,
  STYLE_FIXTURES,
  type StyleFixture,
} from "./support/style-fixtures";

/** What a writer makes of a fixture. */
function write(
  writer: StylesheetWriter,
  { selector, style, collapse }: StyleFixture,
): string[] {
  return writeRule(writer, selector, style, collapse);
}

/** The SCSS writer, as `styling.language: 'scss'` selects it. */
const SCSS_WRITER = stylesheetWriterFor("scss");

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

/** Compiles nested CSS (a subset of SCSS) to flat CSS. */
function compileNested(source: string): string {
  return sass.compileString(source, { style: "expanded" }).css;
}

/** The fixtures every writer writes without Sass source. */
const PLAIN_FIXTURES = Object.entries(STYLE_FIXTURES).filter(
  ([name]) => name !== "include",
);

/** The files a one-node component styled with `style` gives under a layer. */
function layeredFiles(
  language: "css" | "scss",
  componentStyle?: string,
  nesting?: StylingOptions["nesting"],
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
    styling: {
      language,
      nesting,
      placement: "separate-file",
      layer: LAYER_FIXTURE,
    },
  });
  return Object.fromEntries(
    result.files.map((file) => [file.path, file.content]),
  );
}

describe("stylesheetWriterFor", () => {
  it("selects the writer a language names", () => {
    expect(stylesheetWriterFor("css")).toBe(CSS_WRITER);
    expect(stylesheetWriterFor("scss").language).toBe("scss");
    expect(stylesheetWriterFor("scss")).toBe(stylesheetWriterFor("scss"));
  });

  it("returns a writer as it is", () => {
    expect(stylesheetWriterFor(CSS_NATIVE_NESTING_WRITER)).toBe(
      CSS_NATIVE_NESTING_WRITER,
    );
  });

  it("selects the css writer for no language, or one no writer claims", () => {
    expect(stylesheetWriterFor(undefined)).toBe(CSS_WRITER);
    expect(stylesheetWriterFor("stylus")).toBe(CSS_WRITER);
  });
});

describe("cssWriter", () => {
  it("selects the css writer by its nesting", () => {
    expect(cssWriter()).toBe(CSS_WRITER);
    expect(cssWriter("flat")).toBe(CSS_WRITER);
    expect(cssWriter("native")).toBe(CSS_NATIVE_NESTING_WRITER);
  });
});

describe("the css writer", () => {
  it("describes plain CSS", () => {
    expect(CSS_WRITER.language).toBe("css");
    expect(CSS_WRITER.fileExtension).toBe("css");
    expect(CSS_WRITER.styleBlockLanguage).toBeUndefined();
    expect(CSS_WRITER.needsCompilation).toBe(false);
    expect(CSS_WRITER.passesThrough).toBeUndefined();
    expect(CSS_WRITER.unresolvedSource).toBeUndefined();
    expect(CSS_WRITER.companionFiles).toBeUndefined();
  });

  it("writes plain declarations as one rule", () => {
    expect(write(CSS_WRITER, STYLE_FIXTURES.declarations)).toEqual([
      ".card {\n  display: flex;\n  border-radius: 4px;\n  --card-gap: 1rem;\n}",
    ]);
  });

  it("writes a pseudo selector as a rule of its own", () => {
    expect(write(CSS_WRITER, STYLE_FIXTURES.pseudoSelector)).toEqual([
      ".card {\n  color: black;\n}",
      ".card:hover {\n  color: blue;\n}",
    ]);
  });

  it("wraps an at-rule around the rule", () => {
    expect(write(CSS_WRITER, STYLE_FIXTURES.atRule)).toEqual([
      ".card {\n  padding: 1rem;\n}",
      "@media (min-width: 40rem) {\n  .card {\n    padding: 2rem;\n  }\n}",
    ]);
  });

  it("resolves each selector of a list", () => {
    expect(write(CSS_WRITER, STYLE_FIXTURES.selectorList)).toEqual([
      ".card:hover, .card:focus-visible {\n  outline: 1px solid;\n}",
    ]);
  });

  it("leaves out @include keys, which Sass resolution consumes first", () => {
    expect(write(CSS_WRITER, STYLE_FIXTURES.include)).toEqual([
      ".card {\n  color: black;\n}",
    ]);
  });

  it("writes a statement at-rule among the declarations, where it stands", () => {
    expect(write(CSS_WRITER, STYLE_FIXTURES.statement)).toEqual([
      ".card {\n  @apply px-4 hover:underline;\n  color: black;\n}",
      ".card:hover {\n  @apply underline;\n}",
      "@media (min-width: 40rem) {\n  .card {\n    @apply py-2;\n    margin: 0;\n  }\n}",
    ]);
  });

  it("writes a statement after the declarations it follows", () => {
    expect(
      writeRule(CSS_WRITER, ".card", {
        color: "black",
        "@apply px-4": true,
        "@media print": false,
      }),
    ).toEqual([".card {\n  color: black;\n  @apply px-4;\n}"]);
  });

  // An at-rule that takes a block has none under `true`, and writes
  // nothing, as before statements.
  const BLOCK_AT_RULES_UNDER_TRUE = {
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
  };

  it.each([
    ["css", CSS_WRITER],
    ["css under native nesting", CSS_NATIVE_NESTING_WRITER],
  ] as const)(
    "writes nothing for a block at-rule whose value is true under %s",
    (_name, writer) => {
      expect(
        writeRule(writer, ".card", BLOCK_AT_RULES_UNDER_TRUE).join("\n"),
      ).toBe(".card {\n  color: black;\n}");
    },
  );

  it("keeps the include of a block at-rule list under scss, and nothing else", () => {
    expect(
      writeRule(SCSS_WRITER, ".card", BLOCK_AT_RULES_UNDER_TRUE).join("\n"),
    ).toBe(".card {\n  color: black;\n  @include ring;\n}");
  });

  it("writes a layer list, a statement by form", () => {
    expect(writeRule(CSS_WRITER, ".card", { "@layer a, b": true })).toEqual([
      ".card {\n  @layer a, b;\n}",
    ]);
  });

  it("drops the base class of a collapsed BEM modifier", () => {
    expect(write(CSS_WRITER, STYLE_FIXTURES.collapse)).toEqual([
      ".card {\n  padding: 1rem;\n}",
      ".card:hover {\n  color: blue;\n}",
      ".card--featured {\n  padding: 2rem;\n}",
      ".card--featured:hover {\n  color: red;\n}",
      "@media (min-width: 40rem) {\n  .card {\n    padding: 3rem;\n  }\n\n  .card--featured {\n    padding: 4rem;\n  }\n}",
    ]);
  });

  it("writes nothing for an empty style", () => {
    expect(write(CSS_WRITER, STYLE_FIXTURES.empty)).toEqual([]);
  });

  it("states the layer order ahead of the layer", () => {
    expect(layeredFiles("css")).toEqual({
      "Card.html":
        '<link rel="stylesheet" href="Card.css">\n\n<div class="card"></div>\n',
      "Card.css":
        "@layer kit.base, kit.components;\n\n@layer kit.components {\n  .card {\n    color: black;\n  }\n\n  .card:hover {\n    color: blue;\n  }\n}\n",
    });
  });
});

describe("the scss writer", () => {
  it("describes SCSS", () => {
    expect(SCSS_WRITER.language).toBe("scss");
    expect(SCSS_WRITER.fileExtension).toBe("scss");
    expect(SCSS_WRITER.styleBlockLanguage).toBe("scss");
    expect(SCSS_WRITER.needsCompilation).toBe(true);
    expect(SCSS_WRITER.passesThrough).toEqual(["include"]);
    expect(SCSS_WRITER.unresolvedSource?.lineComments).toBe(true);
    expect(
      SCSS_WRITER.companionFiles?.("@use './layer-order' as *;\n.a {}", {
        layer: { name: "kit", order: ["base", "kit"] },
      }),
    ).toEqual([{ path: "_layer-order.scss", content: "@layer base, kit;\n" }]);
    expect(
      SCSS_WRITER.companionFiles?.(".a {}", {
        layer: { name: "kit", order: ["base", "kit"] },
      }),
    ).toEqual([]);
  });

  it("writes plain declarations as one block", () => {
    expect(write(SCSS_WRITER, STYLE_FIXTURES.declarations)).toEqual([
      ".card {\n  display: flex;\n  border-radius: 4px;\n  --card-gap: 1rem;\n}",
    ]);
  });

  it("nests a pseudo selector under &", () => {
    expect(write(SCSS_WRITER, STYLE_FIXTURES.pseudoSelector)).toEqual([
      ".card {\n  color: black;\n\n  &:hover {\n    color: blue;\n  }\n}",
    ]);
  });

  it("nests an at-rule inside the block", () => {
    expect(write(SCSS_WRITER, STYLE_FIXTURES.atRule)).toEqual([
      ".card {\n  padding: 1rem;\n\n  @media (min-width: 40rem) {\n    padding: 2rem;\n  }\n}",
    ]);
  });

  it("nests a selector list as one block", () => {
    expect(write(SCSS_WRITER, STYLE_FIXTURES.selectorList)).toEqual([
      ".card {\n  &:hover, &:focus-visible {\n    outline: 1px solid;\n  }\n}",
    ]);
  });

  it("writes @include keys in authored order, with or without content", () => {
    expect(write(SCSS_WRITER, STYLE_FIXTURES.include)).toEqual([
      ".card {\n  @include focus-ring;\n  @include breakpoint(md) {\n    padding: 2rem;\n  }\n  color: black;\n}",
    ]);
  });

  it("writes a statement at-rule among the declarations, as Sass keeps it", () => {
    const [scss] = write(SCSS_WRITER, STYLE_FIXTURES.statement);
    expect(scss).toBe(
      ".card {\n  @apply px-4 hover:underline;\n  color: black;\n\n  &:hover {\n    @apply underline;\n  }\n\n  @media (min-width: 40rem) {\n    @apply py-2;\n    margin: 0;\n  }\n}",
    );
    expect(ruleList(compileNested(scss))).toEqual(
      ruleList(write(CSS_WRITER, STYLE_FIXTURES.statement).join("\n")),
    );
  });

  it("writes a collapsed BEM modifier as a suffix of &", () => {
    expect(write(SCSS_WRITER, STYLE_FIXTURES.collapse)).toEqual([
      ".card {\n  padding: 1rem;\n\n  &:hover {\n    color: blue;\n  }\n\n  &--featured {\n    padding: 2rem;\n\n    &:hover {\n      color: red;\n    }\n  }\n\n  @media (min-width: 40rem) {\n    padding: 3rem;\n\n    &--featured {\n      padding: 4rem;\n    }\n  }\n}",
    ]);
  });

  it("writes nothing for an empty style", () => {
    expect(write(SCSS_WRITER, STYLE_FIXTURES.empty)).toEqual([]);
  });

  it.each(PLAIN_FIXTURES)(
    "compiles %s to the rules the css writer writes",
    (_name, fixture) => {
      expect(
        ruleList(compileNested(write(SCSS_WRITER, fixture).join("\n\n"))),
      ).toEqual(ruleList(write(CSS_WRITER, fixture).join("\n\n")));
    },
  );

  it("loads the layer order module ahead of the Sass loads and the layer", () => {
    expect(layeredFiles("scss", "@use 'tokens';")).toEqual({
      "Card.html":
        '<link rel="stylesheet" href="Card.scss">\n\n<div class="card"></div>\n',
      "Card.scss":
        "@use './layer-order' as *;\n@use 'tokens';\n\n@layer kit.components {\n  .card {\n    color: black;\n\n    &:hover {\n      color: blue;\n    }\n  }\n}\n",
      "_layer-order.scss": "@layer kit.base, kit.components;\n",
    });
  });
});

describe("the css writer under native nesting", () => {
  it("describes plain CSS", () => {
    expect(CSS_NATIVE_NESTING_WRITER.language).toBe("css");
    expect(CSS_NATIVE_NESTING_WRITER.fileExtension).toBe("css");
    expect(CSS_NATIVE_NESTING_WRITER.styleBlockLanguage).toBeUndefined();
    expect(CSS_NATIVE_NESTING_WRITER.needsCompilation).toBe(false);
    expect(CSS_NATIVE_NESTING_WRITER.passesThrough).toBeUndefined();
    expect(CSS_NATIVE_NESTING_WRITER.unresolvedSource).toBeUndefined();
    expect(CSS_NATIVE_NESTING_WRITER.companionFiles).toBeUndefined();
  });

  it("writes plain declarations as one block", () => {
    expect(
      write(CSS_NATIVE_NESTING_WRITER, STYLE_FIXTURES.declarations),
    ).toEqual([
      ".card {\n  display: flex;\n  border-radius: 4px;\n  --card-gap: 1rem;\n}",
    ]);
  });

  it("nests a pseudo selector under &", () => {
    expect(
      write(CSS_NATIVE_NESTING_WRITER, STYLE_FIXTURES.pseudoSelector),
    ).toEqual([
      ".card {\n  color: black;\n\n  &:hover {\n    color: blue;\n  }\n}",
    ]);
  });

  it("nests an at-rule inside the block", () => {
    expect(write(CSS_NATIVE_NESTING_WRITER, STYLE_FIXTURES.atRule)).toEqual([
      ".card {\n  padding: 1rem;\n\n  @media (min-width: 40rem) {\n    padding: 2rem;\n  }\n}",
    ]);
  });

  it("nests a selector list as one block", () => {
    expect(
      write(CSS_NATIVE_NESTING_WRITER, STYLE_FIXTURES.selectorList),
    ).toEqual([
      ".card {\n  &:hover, &:focus-visible {\n    outline: 1px solid;\n  }\n}",
    ]);
  });

  it("leaves out @include keys, which Sass resolution consumes first", () => {
    expect(write(CSS_NATIVE_NESTING_WRITER, STYLE_FIXTURES.include)).toEqual([
      ".card {\n  color: black;\n}",
    ]);
  });

  it("writes a statement at-rule among the declarations of each block", () => {
    expect(write(CSS_NATIVE_NESTING_WRITER, STYLE_FIXTURES.statement)).toEqual([
      ".card {\n  @apply px-4 hover:underline;\n  color: black;\n\n  &:hover {\n    @apply underline;\n  }\n\n  @media (min-width: 40rem) {\n    @apply py-2;\n    margin: 0;\n  }\n}",
    ]);
  });

  it("writes a collapsed BEM modifier as a top-level rule, in the flat order", () => {
    expect(write(CSS_NATIVE_NESTING_WRITER, STYLE_FIXTURES.collapse)).toEqual([
      ".card {\n  padding: 1rem;\n\n  &:hover {\n    color: blue;\n  }\n}",
      ".card--featured {\n  padding: 2rem;\n\n  &:hover {\n    color: red;\n  }\n}",
      ".card {\n  @media (min-width: 40rem) {\n    padding: 3rem;\n  }\n}",
      "@media (min-width: 40rem) {\n  .card--featured {\n    padding: 4rem;\n  }\n}",
    ]);
  });

  it("writes a list holding a selector extending & with a name as a top-level rule", () => {
    expect(
      writeRule(CSS_NATIVE_NESTING_WRITER, ".card", {
        color: "black",
        "&--dense, &:hover": { gap: 0 },
      }),
    ).toEqual([
      ".card {\n  color: black;\n}",
      ".card--dense, .card:hover {\n  gap: 0;\n}",
    ]);
  });

  it("writes the children of a parent & cannot stand for as top-level rules", () => {
    expect(
      writeRule(CSS_NATIVE_NESTING_WRITER, ".card", {
        "&::placeholder": { color: "gray", ".dark &": { color: "white" } },
        "& > li": { "@media (min-width: 40rem)": { margin: "1rem" } },
      }),
    ).toEqual([
      ".card {\n  &::placeholder {\n    color: gray;\n  }\n}",
      ".dark .card::placeholder {\n  color: white;\n}",
      "@media (min-width: 40rem) {\n  .card > li {\n    margin: 1rem;\n  }\n}",
    ]);
  });

  it("writes an at-rule other than the conditional group rules at the top level", () => {
    expect(
      writeRule(CSS_NATIVE_NESTING_WRITER, ".card", {
        opacity: "1",
        "@starting-style": { opacity: "0" },
      }),
    ).toEqual([
      ".card {\n  opacity: 1;\n}",
      "@starting-style {\n  .card {\n    opacity: 0;\n  }\n}",
    ]);
  });

  it("writes nothing for an empty style", () => {
    expect(write(CSS_NATIVE_NESTING_WRITER, STYLE_FIXTURES.empty)).toEqual([]);
  });

  it.each(PLAIN_FIXTURES)(
    "compiles %s to the rules the flat css writer writes",
    (_name, fixture) => {
      expect(
        ruleList(
          compileNested(write(CSS_NATIVE_NESTING_WRITER, fixture).join("\n\n")),
        ),
      ).toEqual(ruleList(write(CSS_WRITER, fixture).join("\n\n")));
    },
  );

  it("states the layer order ahead of the layer", () => {
    expect(layeredFiles("css", undefined, "native")).toEqual({
      "Card.html":
        '<link rel="stylesheet" href="Card.css">\n\n<div class="card"></div>\n',
      "Card.css":
        "@layer kit.base, kit.components;\n\n@layer kit.components {\n  .card {\n    color: black;\n\n    &:hover {\n      color: blue;\n    }\n  }\n}\n",
    });
  });
});
