import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type {
  Extension,
  ProcessingOptions,
  ProcessResult,
  Template,
} from "@js-template-engine/types";
import ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";

import {
  collectCss,
  createNamingExtension,
  planTargets,
  process,
  serializeRules,
  stylesheetFiles,
  type StylingExtension,
  type TargetExtension,
} from "@js-template-engine/core";
import {
  resolveClassScope,
  stylesheetFileName,
} from "@js-template-engine/core/emitter";

import { EQUIVALENCE_CASES } from "../../core/tests/support/equivalence-cases";
import {
  LAYER_FIXTURE,
  STYLE_FIXTURES,
} from "../../core/tests/support/style-fixtures";
import {
  MINIMUM_VANILLA_EXTRACT_CSS_VERSION,
  vanillaExtract,
} from "../src/index";
import {
  typedFontFaceDescriptors,
  typedProperties,
} from "../src/typed-properties";
import {
  vanillaExtractExportNames,
  vanillaExtractExtractionOrder,
  writeVanillaExtractModule,
} from "../src/write-module";
import { cascadeWinners } from "./support/cascade";
import {
  buildVanillaExtract,
  hoistedBlocks,
  layerOrder,
  ruleEntries,
} from "./support/vanilla-extract";

/** Every module the tests write, type-checked together at the end. */
const WRITTEN: string[] = [];

/** Writes flat CSS as a module, keeping it for the type check. */
function write(css: string, componentName = "Card"): string {
  const module = writeVanillaExtractModule(css, { componentName });
  WRITTEN.push(module);
  return module;
}

/**
 * Holds a module's real build to the flat stylesheet it was written from:
 * the same rules, the same winning declaration everywhere, and the rules in
 * the order the writer computes.
 */
async function expectBuildsTo(css: string, name = "Card"): Promise<string> {
  const built = await buildVanillaExtract(css, name);
  WRITTEN.push(built.module);
  const reference = ruleEntries(css);
  const entries = ruleEntries(built.css);
  expect(entries.map((entry) => entry.rule).sort()).toEqual(
    reference.map((entry) => entry.rule).sort(),
  );
  // The oracle: each element of a document made from the stylesheet's
  // classes takes the same declaration for every property, under every
  // combination of the at-rule conditions, as under the flat stylesheet.
  expect(cascadeWinners(built.css, css)).toEqual(cascadeWinners(css));
  // The build writes the rules in the order the writer computed.
  expect(entries.map((entry) => entry.rule)).toEqual(
    vanillaExtractExtractionOrder(css, "The stylesheet").map(
      (index) => reference[index].rule,
    ),
  );
  return built.module;
}

/**
 * A target in miniature: the component's stylesheet under the build's
 * language, and a script holding the stylesheet's import and one class
 * reference per class asked for.
 */
function stylesheetTarget(references: string[] = []): TargetExtension {
  return {
    key: "one",
    kind: "target",
    stylesheetLinks: { binding: ["separate-file"] },
    render: (component, options): ProcessResult => {
      const plan = planTargets(
        component.children,
        options.styling.placement,
        "inline",
        component.selectorClasses,
        component.name,
      );
      const css = collectCss(
        component,
        plan,
        options.styling.placement,
        options.styling,
      );
      const scope = resolveClassScope(component, plan, options.styling);
      return {
        files: [
          {
            path: `${component.name}.one`,
            content: [
              scope.importStatement(references.length > 0),
              ...references.map(
                (className) => scope.reference(className) ?? `'${className}'`,
              ),
            ].join("\n"),
          },
          ...(css === ""
            ? []
            : stylesheetFiles(component.name, css, options.styling)),
        ],
        warnings: [],
      };
    },
  };
}

/** Processes a template to a vanilla-extract stylesheet and the flat one. */
function both(
  template: Template,
  options: ProcessingOptions = {},
  references: string[] = [],
): { module: string; css: string; script: string; warnings: string[] } {
  const run = (language: "css" | "vanilla-extract"): ProcessResult =>
    process(template, {
      ...options,
      extensions: [
        ...(options.extensions ?? []),
        stylesheetTarget(language === "css" ? [] : references),
        ...(language === "css" ? [] : [vanillaExtract()]),
      ],
      styling: { ...options.styling, placement: "separate-file" },
    });
  const written = run("vanilla-extract");
  const module =
    written.files.find((file) => file.path.endsWith(".css.ts"))?.content ?? "";
  WRITTEN.push(module);
  return {
    module,
    css: run("css").files.find((file) => file.path.endsWith(".css"))!.content,
    script: written.files[0].content,
    warnings: written.warnings.map((warning) => warning.message),
  };
}

const button: Template = {
  type: "component",
  name: "Button",
  props: { size: { type: "'small' | 'large'" }, open: { type: "boolean" } },
  style: [
    ":root { --button-gap: 4px; }",
    '@font-face { font-family: "Inter"; src: url(inter.woff2) format("woff2"); font-display: swap; }',
    "@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }",
  ].join("\n"),
  children: [
    {
      type: "element",
      tag: "button",
      attributes: {
        class: "button",
        style: {
          padding: "8px",
          lineHeight: 1.5,
          zIndex: 1,
          ":hover": { color: "blue" },
          "&:focus-visible:not(:disabled)": { outline: "2px solid" },
          ".button-group &": { borderRadius: "0" },
          "@media (min-width: 40rem)": {
            padding: "12px",
            ":hover": { color: "navy" },
          },
        },
      },
      conditionalAttributes: [
        {
          condition: "size === 'large'",
          attributes: {
            class: "button--large",
            style: { fontSize: "1.25rem" },
          },
        },
        {
          condition: "open",
          attributes: {
            class: "is-open",
            style: { animation: "spin 1s linear infinite" },
          },
        },
      ],
      children: [
        {
          type: "element",
          tag: "span",
          attributes: {
            class: "button__label",
            style: {
              fontWeight: 600,
              ".button--large &": { letterSpacing: "0.01em" },
              ".button:hover &": { textDecoration: "underline" },
            },
          },
          children: [{ type: "text", content: "Label" }],
        },
      ],
    },
  ],
};

describe("vanillaExtractExportNames", () => {
  it("names each class in camel case", () => {
    expect([
      ...vanillaExtractExportNames([
        "button",
        "button--primary",
        "button__label",
        "is-open",
        "Card-title",
        "sm:p-4",
      ]),
    ]).toEqual([
      ["button", "button"],
      ["button--primary", "buttonPrimary"],
      ["button__label", "buttonLabel"],
      ["is-open", "isOpen"],
      ["Card-title", "CardTitle"],
      ["sm:p-4", "smP4"],
    ]);
  });

  it("keeps every name a valid identifier, and each one once", () => {
    expect([
      ...vanillaExtractExportNames([
        "button-primary",
        "button--primary",
        "button_primary",
        "2xl",
        "switch",
        "style",
        "--",
      ]).values(),
    ]).toEqual([
      "buttonPrimary",
      "buttonPrimary2",
      "buttonPrimary3",
      "_2xl",
      "switch_",
      "style_",
      "class_",
    ]);
  });
});

describe("the vanilla-extract writer", () => {
  it("is a stylesheet language extension that brings a class scope", () => {
    const extension = vanillaExtract();
    expect(extension.key).toBe("vanilla-extract");
    expect(extension.kind).toBe("stylesheet-language");
    const { writer } = extension;
    expect(writer.language).toBe("vanilla-extract");
    expect(writer.fileExtension).toBe("css.ts");
    expect(writer.needsCompilation).toBe(true);
    expect(writer.passesThrough).toBeUndefined();
    expect(extension.classScope?.links).toEqual([
      { kind: "binding", form: "namespace", name: "styles" },
    ]);
    expect(stylesheetFileName("Button", { writer })).toBe("Button.css.ts");
    expect(extension.classScope?.importSpecifier("Button", "css.ts")).toBe(
      "./Button.css",
    );
  });

  it("is tested against the lowest @vanilla-extract/css it documents", () => {
    const installed = JSON.parse(
      readFileSync(
        join(
          dirname(fileURLToPath(import.meta.url)),
          "../node_modules/@vanilla-extract/css/package.json",
        ),
        "utf8",
      ),
    ) as { version: string };
    expect(installed.version).toBe(MINIMUM_VANILLA_EXTRACT_CSS_VERSION);
    expect(
      readFileSync(
        join(dirname(fileURLToPath(import.meta.url)), "../README.md"),
        "utf8",
      ),
    ).toContain(
      `\`@vanilla-extract/css\` ${MINIMUM_VANILLA_EXTRACT_CSS_VERSION} or later`,
    );
  });

  it("reads the typed property names from the installed csstype", () => {
    for (const name of [
      "color",
      "lineHeight",
      "WebkitLineClamp",
      "MozOsxFontSmoothing",
      "msOverflowStyle",
      "strokeDasharray",
    ]) {
      expect(typedProperties().has(name), name).toBe(true);
    }
    expect(typedProperties().size).toBeGreaterThan(700);
    expect(typedProperties().has("madeUpProperty")).toBe(false);
    for (const name of ["src", "fontDisplay", "unicodeRange", "sizeAdjust"]) {
      expect(typedFontFaceDescriptors().has(name), name).toBe(true);
    }
  });

  it.each(
    // A statement at-rule has no vanilla-extract form; it is refused below.
    Object.entries(EQUIVALENCE_CASES).filter(
      ([name]) => name !== "empty" && name !== "statement",
    ),
  )(
    "builds the %s case to what the flat rules give every element",
    async (_name, { style, collapse, selector = ".card" }) => {
      await expectBuildsTo(
        serializeRules(selector, style, collapse).join("\n\n"),
      );
    },
  );

  it.each(
    Object.entries(STYLE_FIXTURES).filter(
      ([name]) =>
        name !== "include" && name !== "empty" && name !== "statement",
    ),
  )("builds the %s fixture to the flat rules", async (_name, fixture) => {
    await expectBuildsTo(
      serializeRules(
        fixture.selector,
        fixture.style,
        "collapse" in fixture ? fixture.collapse : undefined,
      ).join("\n\n"),
    );
  });

  it("writes nothing for an empty stylesheet", () => {
    expect(writeVanillaExtractModule("", { componentName: "Card" })).toBe("");
  });

  it("writes a class as a style with its pseudos, selectors and at-rules", () => {
    expect(
      write(
        serializeRules(
          ".card",
          STYLE_FIXTURES.collapse.style,
          STYLE_FIXTURES.collapse.collapse,
        ).join("\n\n"),
      ),
    ).toBe(
      [
        "import { style } from '@vanilla-extract/css';",
        "",
        "export const card = style({",
        "  padding: '1rem',",
        "  ':hover': {",
        "    color: 'blue',",
        "  },",
        "  '@media': {",
        "    '(min-width: 40rem)': {",
        "      padding: '3rem',",
        "    },",
        "  },",
        "});",
        "",
        "export const cardFeatured = style({",
        "  padding: '2rem',",
        "  ':hover': {",
        "    color: 'red',",
        "  },",
        "  '@media': {",
        "    '(min-width: 40rem)': {",
        "      padding: '4rem',",
        "    },",
        "  },",
        "});",
      ].join("\n"),
    );
  });

  it("reads another class of the selector from its export, declared first", async () => {
    const module = await expectBuildsTo(
      [
        ".card { color: black; }",
        ".card.is-open { color: blue; }",
        ".theme-dark .card:not(.card--plain) { color: white; }",
        ".card__title { font-weight: 600; }",
        ".card--large .card__title { font-size: 2rem; }",
      ].join("\n"),
    );
    expect(module).toBe(
      [
        "import { style } from '@vanilla-extract/css';",
        "",
        "export const isOpen = style({});",
        "export const themeDark = style({});",
        "export const cardPlain = style({});",
        "",
        "export const card = style({",
        "  color: 'black',",
        "  selectors: {",
        "    [`&.${isOpen}`]: {",
        "      color: 'blue',",
        "    },",
        "    [`.${themeDark} &:not(.${cardPlain})`]: {",
        "      color: 'white',",
        "    },",
        "  },",
        "});",
        "",
        "export const cardLarge = style({});",
        "",
        "export const cardTitle = style({",
        "  fontWeight: '600',",
        "  selectors: {",
        "    [`.${cardLarge} &`]: {",
        "      fontSize: '2rem',",
        "    },",
        "  },",
        "});",
      ].join("\n"),
    );
  });

  it("writes a rule that would sit out of order in its style as a globalStyle", async () => {
    // `.card:hover` follows `.card__title`, so it cannot join the `card`
    // style above it; `.card .card__title` comes ahead of the title's own
    // rule, so the title is declared empty and its rules follow.
    const module = await expectBuildsTo(
      [
        ".card { color: black; }",
        ".card .card__title { color: gray; }",
        ".card__title { font-weight: 600; }",
        ".card:hover { color: blue; }",
      ].join("\n"),
    );
    expect(module).toBe(
      [
        "import { globalStyle, style } from '@vanilla-extract/css';",
        "",
        "export const card = style({",
        "  color: 'black',",
        "});",
        "",
        "export const cardTitle = style({",
        "  selectors: {",
        "    [`.${card} &`]: {",
        "      color: 'gray',",
        "    },",
        "  },",
        "});",
        "",
        "globalStyle(`.${cardTitle}`, {",
        "  fontWeight: '600',",
        "});",
        "",
        "globalStyle(`.${card}:hover`, {",
        "  color: 'blue',",
        "});",
      ].join("\n"),
    );
  });

  it("writes a selector whose subject is no class, and a list of classes, as a globalStyle", async () => {
    const module = await expectBuildsTo(
      [
        ".list > li { margin: 0; }",
        ".list:hover span, .list:focus-visible span { color: red; }",
        ".a, .b { color: blue; }",
        ":root { --gap: 1rem; }",
        "body { margin: 0; }",
      ].join("\n"),
    );
    expect(module).toContain("globalStyle(`.${list} > li`, {");
    expect(module).toContain(
      "globalStyle(`.${list}:hover span, .${list}:focus-visible span`, {",
    );
    expect(module).toContain("globalStyle(`.${a}, .${b}`, {");
    expect(module).toContain(
      ["globalStyle(':root', {", "  vars: {", "    '--gap': '1rem',"].join(
        "\n",
      ),
    );
  });

  it("keeps a selector list on one class as a selectors key", async () => {
    const module = await expectBuildsTo(
      ".card:hover, .card:focus-visible { outline: 1px solid; }",
    );
    expect(module).toContain("    '&:hover, &:focus-visible': {");
  });

  it("writes a pseudo after a selectors key under selectors, to keep the order", async () => {
    const module = await expectBuildsTo(
      [
        ".card { color: black; }",
        ".card[data-open] { color: blue; }",
        ".card:hover { color: red; }",
      ].join("\n"),
    );
    expect(module).toContain(
      [
        "    '&[data-open]': {",
        "      color: 'blue',",
        "    },",
        "    '&:hover': {",
      ].join("\n"),
    );
  });

  it("leaves a class inside :global() a global class", () => {
    const module = write(
      ":global(.theme-dark) .card { color: white; }\n.card:global(.is-active) { color: red; }",
    );
    expect(module).toContain("    '.theme-dark &': {");
    expect(module).toContain("    '&.is-active': {");
    expect(module).not.toContain("themeDark");
  });

  it("writes values as strings, custom properties under vars and repeated properties as arrays", async () => {
    const css = [
      ".card {",
      "  --card-gap: 1rem;",
      "  line-height: 1.5;",
      "  z-index: 1;",
      "  flex-grow: 1;",
      "  display: -webkit-box;",
      "  display: flex;",
      "  -webkit-line-clamp: 2;",
      "  -moz-osx-font-smoothing: grayscale;",
      "  -ms-overflow-style: none;",
      '  content: "\\201C";',
      "  background: url('a;b.png');",
      "}",
    ].join("\n");
    const module = await expectBuildsTo(css);
    expect(module).toBe(
      [
        "import { style } from '@vanilla-extract/css';",
        "",
        "export const card = style({",
        "  vars: {",
        "    '--card-gap': '1rem',",
        "  },",
        "  lineHeight: '1.5',",
        "  zIndex: '1',",
        "  flexGrow: '1',",
        "  display: ['-webkit-box', 'flex'],",
        "  WebkitLineClamp: '2',",
        "  MozOsxFontSmoothing: 'grayscale',",
        "  msOverflowStyle: 'none',",
        "  content: '\"\\\\201C\"',",
        "  background: 'url(\\'a;b.png\\')',",
        "});",
      ].join("\n"),
    );
  });

  it("writes a property the types do not know, and an !important value, where no type is read", async () => {
    const module = await expectBuildsTo(
      [
        ".card {",
        "  color: red;",
        "  made-up-property: 1;",
        "  -webkit-made-up: 2;",
        "  position: absolute !important;",
        "  margin: 0;",
        "}",
      ].join("\n"),
    );
    expect(module).toBe(
      [
        "import { style } from '@vanilla-extract/css';",
        "",
        "export const card = style({",
        "  color: 'red',",
        "  ...({",
        "    'made-up-property': '1',",
        "    '-webkit-made-up': '2',",
        "    position: 'absolute !important',",
        "  } as object),",
        "  margin: '0',",
        "});",
      ].join("\n"),
    );
  });

  it("writes keyframes, font faces and registered properties as global calls", async () => {
    const css = [
      '@font-face { font-family: "Inter"; src: url(inter.woff2) format("woff2"); src: url(inter.woff) format("woff"); font-display: swap; }',
      '@property --angle { syntax: "<angle>"; inherits: false; initial-value: 0deg; }',
      '@property --any { syntax: "*"; inherits: true; }',
      "@keyframes spin { from { transform: rotate(0deg); } 50%, 60% { opacity: 0.5; } to { transform: rotate(360deg); } }",
      ".card { animation: spin 1s linear infinite; }",
    ].join("\n");
    const module = write(css);
    expect(module).toBe(
      [
        "import { createGlobalVar, globalFontFace, globalKeyframes, style } from '@vanilla-extract/css';",
        "",
        "globalFontFace('\"Inter\"', {",
        "  src: ['url(inter.woff2) format(\"woff2\")', 'url(inter.woff) format(\"woff\")'],",
        "  fontDisplay: 'swap',",
        "});",
        "",
        "createGlobalVar('--angle', {",
        "  syntax: '<angle>',",
        "  inherits: false,",
        "  initialValue: '0deg',",
        "});",
        "",
        "createGlobalVar('--any', {",
        "  syntax: '*',",
        "  inherits: true,",
        "});",
        "",
        "globalKeyframes('spin', {",
        "  from: {",
        "    transform: 'rotate(0deg)',",
        "  },",
        "  '50%, 60%': {",
        "    opacity: '0.5',",
        "  },",
        "  to: {",
        "    transform: 'rotate(360deg)',",
        "  },",
        "});",
        "",
        "export const card = style({",
        "  animation: 'spin 1s linear infinite',",
        "});",
      ].join("\n"),
    );
    const built = (await buildVanillaExtract(css)).css.replace(/\s+/g, " ");
    expect(built).toContain(
      '@font-face { src: url(inter.woff2) format("woff2"); src: url(inter.woff) format("woff"); font-display: swap; font-family: "Inter"; }',
    );
    expect(built).toContain(
      '@property --angle { syntax: "<angle>"; inherits: false; initial-value: 0deg; }',
    );
    expect(built).toContain('@property --any { syntax: "*"; inherits: true; }');
    expect(built).toContain(
      "@keyframes spin { from { transform: rotate(0deg); } 50%, 60% { opacity: 0.5; } to { transform: rotate(360deg); } }",
    );
    expect(built).toContain("{ animation: spin 1s linear infinite; }");
  });

  it("nests at-rules, joins a layer inside a layer and reads a scope prelude from the exports", async () => {
    const css = [
      "@layer kit { @layer components { .card { color: black; } } }",
      "@supports (display: grid) { @media (min-width: 40rem) { .card { display: grid; } } }",
      "@scope (.card) to (.card__body) { .card__title { color: red; } }",
      "@container card (min-width: 20rem) { .card { gap: 1rem; } }",
    ].join("\n");
    const module = write(css);
    expect(module).toContain("globalLayer('kit.components');");
    expect(module).toContain(
      [
        "  '@layer': {",
        "    'kit.components': {",
        "      color: 'black',",
        "    },",
        "  },",
        "  '@supports': {",
        "    '(display: grid)': {",
        "      '@media': {",
        "        '(min-width: 40rem)': {",
        "          display: 'grid',",
      ].join("\n"),
    );
    expect(module).toContain("    [`(.${card}) to (.${cardBody})`]: {");
    const built = ruleEntries((await buildVanillaExtract(css)).css);
    expect(built.map((entry) => entry.text).sort()).toEqual(
      [
        "@layer kit.components | .card { color: black }",
        "@supports (display: grid) | @media (min-width: 40rem) | .card { display: grid }",
        "@scope (.card) to (.card__body) | .card__title { color: red }",
        "@container card (min-width: 20rem) | .card { gap: 1rem }",
      ].sort(),
    );
  });

  it("opens each at-rule block the build already has ahead of a new one", async () => {
    const css = [
      ".card { padding: 1rem; }",
      "@media (min-width: 40rem) { .card { padding: 2rem; } }",
      ".card__title { color: black; }",
      "@media (min-width: 60rem) { .card__title { color: gray; } }",
      "@media (min-width: 40rem) { .card__title { color: blue; } }",
    ].join("\n");
    const module = await expectBuildsTo(css);
    // No rule after the first media query declares its property, so each
    // stays where vanilla-extract writes it; the title's later rule of the
    // first query must follow its rule of the second, so it moves.
    expect(vanillaExtractExtractionOrder(css, "The stylesheet")).toEqual([
      0, 2, 1, 3, 4,
    ]);
    expect(module).toContain(
      [
        "export const cardTitle = style({",
        "  color: 'black',",
        "  '@media': {",
        "    '(min-width: 60rem)': {",
        "      color: 'gray',",
        "    },",
        "    'all and (min-width: 40rem)': {",
        "      color: 'blue',",
      ].join("\n"),
    );
  });

  it("joins a media query directly inside another, and a @supports inside one", async () => {
    const css = [
      ".card { color: black; }",
      "@media (min-width: 40rem) { @media (hover: hover) { .card:hover { color: blue; } } }",
      "@media screen, print and (color) { @media (min-width: 60rem) { .card { color: gray; } } }",
      "@supports (display: grid) { @supports (gap: 1px) { .card { display: grid; } } }",
    ].join("\n");
    const module = await expectBuildsTo(css);
    expect(module).toContain("    '(min-width: 40rem) and (hover: hover)': {");
    expect(module).toContain(
      "    'screen and (min-width: 60rem), print and (color) and (min-width: 60rem)': {",
    );
    expect(module).toContain("    '(display: grid) and (gap: 1px)': {");
  });

  it("gives every class name a valid export, and never splits a name at an escape", async () => {
    expect([
      ...vanillaExtractExportNames([
        "x²",
        "x",
        "𝒳-large",
        "10",
        "a,b",
        "$",
        "€uro",
      ]),
    ]).toEqual([
      ["x²", "x"],
      ["x", "x2"],
      ["𝒳-large", "large"],
      ["10", "_10"],
      ["a,b", "aB"],
      ["$", "class_"],
      ["€uro", "uro"],
    ]);
    const css = [
      ".x² { color: red; }",
      ".\\31 0 { color: blue; }",
      ".𝒳-large:hover { color: green; }",
      ".a\\,b, .c { color: gray; }",
    ].join("\n");
    const module = write(css);
    expect(module).toContain("export const x = style({");
    expect(module).toContain("export const _10 = style({");
    expect(module).toContain("export const large = style({");
    expect(module).toContain("globalStyle(`.${aB}, .${c}`, {");
    await expect(buildVanillaExtract(css)).resolves.toBeDefined();
  });

  describe("a rule the build would write ahead of one it follows", () => {
    it.each<[string, string[]]>([
      [
        "a modifier after a media query",
        [
          ".card { padding: 1rem; }",
          "@media (min-width: 40rem) { .card { padding: 2rem; } }",
          ".card--large { padding: 3rem; }",
        ],
      ],
      [
        "a modifier with a media query of its own, then another",
        [
          ".card { padding: 1rem; }",
          "@media (min-width: 40rem) { .card { padding: 2rem; } }",
          ".card--large { padding: 3rem; }",
          "@media (min-width: 40rem) { .card--large { padding: 4rem; } }",
          ".card--dense { padding: 0; }",
          "@media (min-width: 40rem) { .card--dense { padding: 0.5rem; } }",
        ],
      ],
      [
        "a state arm after a media query",
        [
          ".card { opacity: 1; }",
          "@media (hover: none) { .card { opacity: 0.9; } }",
          ".card.is-disabled { opacity: 0.5; }",
        ],
      ],
      [
        "an unconditional rule between two media queries",
        [
          ".card { margin: 0; }",
          "@media (min-width: 40rem) { .card { margin: 1rem; } }",
          ".card--flush { margin-top: 0; }",
          "@media (min-width: 60rem) { .card { margin: 2rem; } }",
          "@media (min-width: 40rem) { .card--flush { margin: 3rem; } }",
        ],
      ],
      [
        "a :hover rule after a media rule",
        [
          ".card { color: black; }",
          "@media (min-width: 40rem) { .card { color: gray; } }",
          ".card:hover { color: blue; }",
        ],
      ],
      [
        "an otherwise arm after a media query",
        [
          ".card { cursor: pointer; }",
          "@media (min-width: 40rem) { .card { cursor: auto; } }",
          ".card:where(:not(.card--interactive)) { cursor: default; }",
          "@media (min-width: 40rem) { .card:where(:not(.card--interactive)) { cursor: text; } }",
        ],
      ],
      [
        "a cascade layer",
        [
          "@layer kit.base, kit.components;",
          "@layer kit.components { .card { padding: 1rem; } @media (min-width: 40rem) { .card { padding: 2rem; } } .card--large { padding: 3rem; } }",
          ".card--loose { padding: 5rem; }",
        ],
      ],
      [
        "a rule of another at-rule after a media rule",
        [
          ".card { display: block; }",
          "@media (min-width: 40rem) { .card { display: flex; } }",
          "@supports (display: grid) { .card { display: grid; } }",
          "@container (min-width: 20rem) { .card { display: inline-grid; } }",
          ".card--hidden { display: none; }",
        ],
      ],
    ])("keeps the flat order for %s", async (_name, lines) => {
      await expectBuildsTo(lines.join("\n"));
    });

    // Each pair interacts: a shorthand and the longhand it sets, or two
    // names of one property. The evaluator expands the shorthand itself.
    it.each<[string, string]>([
      ["font: 1rem/1.2 serif", "line-height: 2"],
      ["line-height: 2", "font: 1rem/1.2 serif"],
      ["columns: 2", "column-width: 10rem"],
      ["-webkit-text-stroke: 1px red", "-webkit-text-stroke-width: 2px"],
      ["mask-border: url(a.png)", "mask-border-width: 2px"],
      ["word-wrap: normal", "overflow-wrap: anywhere"],
      ["margin: 0", "margin-top: 1rem"],
      ["border: 1px solid", "border-top-width: 2px"],
    ])("keeps %s in a media query under a later %s", async (first, second) => {
      const module = await expectBuildsTo(
        [
          `.card { ${first}; }`,
          `@media (min-width: 40rem) { .card { ${first}; } }`,
          `.card--tight { ${second}; }`,
        ].join("\n"),
      );
      expect(module).toContain("    'all': {");
    });

    it.each<[string, string[]]>([
      [
        "@supports",
        [
          ".card { opacity: 1; }",
          "@supports (display: grid) { .card { opacity: 0.5; } }",
          ".card:hover { opacity: 0.8; }",
        ],
      ],
      [
        "@container",
        [
          ".card { gap: 0; }",
          "@container (min-width: 20rem) { .card { gap: 1rem; } }",
          ".card { gap: 2rem; }",
        ],
      ],
      [
        "@starting-style",
        [
          ".card { opacity: 1; }",
          "@starting-style { .card { opacity: 0; } }",
          ".card:hover { opacity: 0.8; }",
          ".card.is-open { opacity: 0.9; }",
        ],
      ],
      [
        "@supports inside a layer",
        [
          "@layer kit { .card { opacity: 1; } @supports (display: grid) { .card { opacity: 0.5; } } .card:hover { opacity: 0.8; } }",
        ],
      ],
    ])(
      "writes a rule after a %s rule of its class as a later statement",
      async (_name, lines) => {
        const module = await expectBuildsTo(lines.join("\n"));
        expect(module).toContain("globalStyle(");
        expect(module).not.toContain("(min-width: 0)");
      },
    );

    it("reads each selector of a list on its own when telling whether two rules meet", async () => {
      const css = [
        "@media (min-width: 1px) { .a, .a .b { color: blue; } }",
        ".a { color: red; }",
      ].join("\n");
      // `b` is another element's class, so `.a .b` never meets `.a`; the
      // list's own `.a` does.
      const built = await buildVanillaExtract(css, "Card", {
        carriedTogether: (first, second) =>
          first === second || ![first, second].includes("b"),
      });
      WRITTEN.push(built.module);
      expect(built.module).toContain("'all': {");
      expect(cascadeWinners(built.css, css)).toEqual(cascadeWinners(css));
    });

    it("is told from a stylesheet with another winner by the evaluator", () => {
      const flat =
        ".a { color: red; } @media (min-width: 1px) { .a { color: blue; } } .a--x { color: green; }";
      const moved =
        ".a { color: red; } .a--x { color: green; } @media (min-width: 1px) { .a { color: blue; } }";
      expect(cascadeWinners(moved, flat)).not.toEqual(cascadeWinners(flat));
      expect(
        cascadeWinners(
          ".a { color: red; } @media (min-width: 1px) { .a { color: blue; } } @media all { .a--x { color: green; } }",
          flat,
        ),
      ).toEqual(cascadeWinners(flat));
      expect(
        cascadeWinners(".a { font: 1rem serif; } .a { line-height: 2; }"),
      ).not.toEqual(
        cascadeWinners(".a { line-height: 2; } .a { font: 1rem serif; }"),
      );
    });

    it("moves only that rule into an always-true media query", async () => {
      const module = await expectBuildsTo(
        [
          ".card { padding: 1rem; color: black; }",
          "@media (min-width: 40rem) { .card { padding: 2rem; } }",
          ".card--large { padding: 3rem; }",
          ".card--accent { color: blue; }",
          "@media (min-width: 40rem) { .card--large { padding: 4rem; } }",
        ].join("\n"),
      );
      expect(module).toBe(
        [
          "import { style } from '@vanilla-extract/css';",
          "",
          "export const card = style({",
          "  padding: '1rem',",
          "  color: 'black',",
          "  '@media': {",
          "    '(min-width: 40rem)': {",
          "      padding: '2rem',",
          "    },",
          "  },",
          "});",
          "",
          "export const cardLarge = style({",
          "  '@media': {",
          "    'all': {",
          "      padding: '3rem',",
          "    },",
          "    'all and (min-width: 40rem)': {",
          "      padding: '4rem',",
          "    },",
          "  },",
          "});",
          "",
          "export const cardAccent = style({",
          "  color: 'blue',",
          "});",
        ].join("\n"),
      );
    });

    it("leaves two rules alone where no element carries both classes", () => {
      const css = [
        ".card { padding: 1rem; }",
        "@media (min-width: 40rem) { .card { padding: 2rem; } }",
        ".card__text { padding: 0; }",
      ].join("\n");
      expect(
        writeVanillaExtractModule(css, {
          componentName: "Card",
          carriedTogether: () => false,
        }),
      ).not.toContain("all");
      expect(write(css)).toContain("    'all': {");
    });

    it.each<[string, string[], string]>([
      [
        "a media query that names a media type",
        [
          ".card { color: black; }",
          "@media (min-width: 40rem) { .card { color: gray; } }",
          ".card--muted { color: silver; }",
          "@media print and (min-width: 40rem) { .card { color: black; } }",
        ],
        "'@media print and (min-width: 40rem) .card' follows '.card--muted' and both can set 'color' on one element, but vanilla-extract writes the rules of an at-rule after the rules outside one and the rules of one at-rule together, and the later rule's media query cannot be kept after it (a query that names a media type, starts with 'not' or 'only', or uses 'or'); declare 'color' in one of the two rules only, or write the two under the same at-rule",
      ],
    ])("rejects %s it cannot put in order", (_name, lines, message) => {
      expect(() =>
        writeVanillaExtractModule(lines.join("\n"), { componentName: "Card" }),
      ).toThrowError(
        `The stylesheet of 'Card' cannot be written as a vanilla-extract stylesheet: ${message}`,
      );
    });
  });

  it.each<[string, string, string]>([
    [
      "an at-rule with no form",
      "@page { margin: 1cm; }",
      "it has no form for '@page'",
    ],
    [
      "an import",
      "@import url(theme.css);\n.card { color: red; }",
      "it has no form for '@import url(theme.css)'",
    ],
    [
      "a container query directly inside another",
      "@container a (min-width: 1px) { @container b (min-width: 2px) { .card { color: red; } } }",
      "'@container b (min-width: 2px)' is directly inside '@container a (min-width: 1px)', and the two cannot be written as one at-rule",
    ],
    [
      "a media query inside one it cannot join",
      "@media not print { @media (min-width: 40rem) { .card { color: red; } } }",
      "'@media (min-width: 40rem)' is directly inside '@media not print', and the two cannot be written as one at-rule (one of them starts with 'not', joins conditions with 'or', or the inner one names a media type)",
    ],
    [
      "a media query holding a function",
      "@media (min-width: calc(40rem + 1px)) { .card { color: red; } }",
      "the media query '(min-width: calc(40rem + 1px))' holds a function (calc(), env(), var()), which vanilla-extract's build rejects; write the value out",
    ],
    [
      "a media query reading a variable",
      "@media (min-width: var(--wide)) { .card { color: red; } }",
      "the media query '(min-width: var(--wide))' holds a function (calc(), env(), var()), which vanilla-extract's build rejects; write the value out",
    ],
    [
      "a nested rule",
      ".card { color: red; .card__title { color: blue; } }",
      "the rule '.card' nests '.card__title'; write the nested rule at the top level",
    ],
    [
      "keyframes inside a media query",
      "@media print { @keyframes spin { to { opacity: 0; } } }",
      "'@keyframes spin' is inside '@media print', and vanilla-extract writes it at the top level only",
    ],
    [
      "a font face with no src",
      '@font-face { font-family: "Inter"; }',
      "an '@font-face' block needs a font-family and a src",
    ],
    [
      "a property declared twice around one it shares a value with",
      ".card { margin: 0; margin-top: 1rem; margin: 2rem; }",
      "a rule declares 'margin' twice with 'margin-top' between the two",
    ],
  ])("rejects %s", (_name, css, message) => {
    expect(() =>
      writeVanillaExtractModule(css, { componentName: "Card" }),
    ).toThrowError(
      `The stylesheet of 'Card' cannot be written as a vanilla-extract stylesheet: ${message}`,
    );
  });
});

describe("a component under the vanilla-extract language", () => {
  it("builds to the rules of its css stylesheet", async () => {
    const { module, css } = both(button);
    expect(module).toContain(
      "import { globalFontFace, globalKeyframes, globalStyle, style } from '@vanilla-extract/css';",
    );
    await expectBuildsTo(css, "Button");
    const built = await buildVanillaExtract(css, "Button");
    expect(hoistedBlocks(built.css)).toEqual(hoistedBlocks(css));
    expect(hoistedBlocks(css)).toHaveLength(2);
    expect(module).toBe(
      `${writeVanillaExtractModule(css.trim(), { componentName: "Button" })}\n`,
    );
  });

  it("wraps every rule in the cascade layer and states the layer order first", async () => {
    const { module, css } = both(button, { styling: { layer: LAYER_FIXTURE } });
    expect(module).toContain(
      "globalLayer('kit.base');\nglobalLayer('kit.components');\n",
    );
    expect(module).toContain(
      [
        "export const buttonLarge = style({",
        "  '@layer': {",
        "    'kit.components': {",
        "      fontSize: '1.25rem',",
      ].join("\n"),
    );
    const built = await buildVanillaExtract(css, "Button");
    expect(layerOrder(built.css)).toEqual(layerOrder(css));
    // Keyframes and font faces are written outside the layer.
    expect(hoistedBlocks(built.css)).toEqual(hoistedBlocks(css));
    expect(cascadeWinners(built.css, css)).toEqual(cascadeWinners(css));
  });

  it("resolves Sass includes to CSS first", () => {
    const { module } = both(
      {
        type: "component",
        name: "Card",
        style: "@mixin ring { outline: 2px solid; }",
        children: [
          {
            type: "element",
            tag: "div",
            attributes: {
              class: "card",
              style: { "@include ring": true, color: "black" },
            },
          },
        ],
      },
      {},
    );
    expect(module).toBe(
      [
        "import { style } from '@vanilla-extract/css';",
        "",
        "export const card = style({",
        "  outline: '2px solid',",
        "  color: 'black',",
        "});",
        "",
      ].join("\n"),
    );
  });

  it("writes a rule two nodes share once, and the css a styling extension adds", () => {
    const registering: StylingExtension = {
      key: "registering",
      kind: "styling",
      classKind: "semantic",
      contributeClasses: () => [],
      contributeCss: () => '@property --tw-x { syntax: "*"; inherits: false; }',
    } as StylingExtension;
    const item = {
      type: "element" as const,
      tag: "li",
      attributes: { class: "list__item", style: { margin: "0" } },
    };
    const { module } = both(
      {
        type: "component",
        name: "List",
        children: [{ type: "element", tag: "ul", children: [item, item] }],
      },
      { extensions: [registering] },
    );
    expect(module.match(/export const listItem/g)).toHaveLength(1);
    expect(module).not.toContain("globalStyle");
    if (module.includes("createGlobalVar")) {
      expect(module).toContain("createGlobalVar('--tw-x', {");
    }
  });

  it("reads each class of the stylesheet as an export of the module", () => {
    const { script } = both(button, {}, [
      "button",
      "button--large",
      "button__label",
      "is-open",
      "button-group",
      "p-4",
    ]);
    expect(script).toBe(
      [
        "import * as styles from './Button.css';",
        "styles.button",
        "styles.buttonLarge",
        "styles.buttonLabel",
        "styles.isOpen",
        "styles.buttonGroup",
        "'p-4'",
      ].join("\n"),
    );
  });

  it("moves a variant arm after the media query it overrides, and leaves exclusive arms and other elements alone", async () => {
    const { module, css, warnings } = both({
      type: "component",
      name: "Card",
      props: { size: { type: "'small' | 'large'" } },
      children: [
        {
          type: "element",
          tag: "div",
          attributes: {
            class: "card",
            style: {
              padding: "1rem",
              ".theme-dark &": { color: "white" },
              "@media (min-width: 40rem)": { padding: "2rem" },
            },
          },
          conditionalAttributes: [
            {
              condition: "size === 'small'",
              attributes: {
                class: "card--small",
                style: {
                  padding: "0.5rem",
                  "@media (min-width: 40rem)": { padding: "0.75rem" },
                },
              },
            },
            {
              condition: "size === 'large'",
              attributes: { class: "card--large", style: { padding: "3rem" } },
            },
          ],
          children: [
            {
              type: "element",
              tag: "p",
              attributes: { class: "card__text", style: { padding: "0" } },
            },
          ],
        },
      ],
    });
    // Each arm follows the base's media rule, which one element can meet it
    // with; the two arms exclude each other and the text is another
    // element, so the large arm stays at the first depth and the text's
    // rule is not moved.
    expect(module).toContain(
      [
        "export const cardSmall = style({",
        "  '@media': {",
        "    'all': {",
        "      padding: '0.5rem',",
        "    },",
        "    'all and (min-width: 40rem)': {",
        "      padding: '0.75rem',",
        "    },",
        "  },",
        "});",
        "",
        "export const cardLarge = style({",
        "  '@media': {",
        "    'all': {",
        "      padding: '3rem',",
        "    },",
        "  },",
        "});",
        "",
        "export const cardText = style({",
        "  padding: '0',",
        "});",
      ].join("\n"),
    );
    expect(warnings).toEqual([
      "The class 'theme-dark' is named by the stylesheet of 'Card' and carried by none of its nodes; under the 'vanilla-extract' styling language it is an export of that stylesheet with a generated name, so a selector naming it matches no element that takes the class elsewhere. Write it as ':global(.theme-dark)' to keep it a global class",
    ]);
    // The same rules, built: the arms' rules after the base's media rule.
    const built = ruleEntries((await buildVanillaExtract(css, "Card")).css).map(
      (entry) => entry.text,
    );
    expect(built.indexOf(".card--large { padding: 3rem }")).toBeGreaterThan(
      built.indexOf("@media (min-width: 40rem) | .card { padding: 2rem }"),
    );
  });
});

describe("the vanilla-extract language in process()", () => {
  const styled: Template = {
    type: "component",
    name: "Box",
    children: [
      {
        type: "element",
        tag: "div",
        attributes: { class: "box", style: { color: "red" } },
      },
    ],
  };
  const run = (
    styling: ProcessingOptions["styling"],
    extensions: ProcessingOptions["extensions"] = [stylesheetTarget()],
  ): ProcessResult =>
    process(styled, {
      extensions: [...(extensions ?? []), vanillaExtract()],
      styling,
    });

  it("writes <Name>.css.ts beside the component", () => {
    expect(
      run({ placement: "separate-file" }).files.map((file) => file.path),
    ).toEqual(["Box.one", "Box.css.ts"]);
  });

  describe("a state arm under a convention whose state class is shared", () => {
    /** A convention in miniature: `Button`, `Button--modifier`, `is-state`. */
    const naming = createNamingExtension(
      {
        key: "naming",
        component: "component",
        part: "part",
        modifiers: "modifiers",
      },
      {
        component: (name) => name,
        part: (componentClass, part) => `${componentClass}-${part}`,
        modifier: (baseClass, modifier) => `${baseClass}--${modifier}`,
        state: (_baseClass, state) => `is-${state}`,
      },
    );
    const modifierArm = {
      condition: "open",
      modifier: "open",
      style: { color: "red" },
    };
    const stateArm = {
      condition: "disabled",
      state: "disabled",
      style: { color: "blue" },
    };
    const moduleOf = (variants: object[]): string => {
      const button: Template = {
        type: "component",
        name: "Button",
        props: { open: { type: "boolean" }, disabled: { type: "boolean" } },
        children: [
          {
            type: "element",
            tag: "button",
            naming: {},
            attributes: { style: { color: "black" } },
            variants,
          } as never,
        ],
      };
      const file = process(button, {
        extensions: [naming, stylesheetTarget(), vanillaExtract()],
        styling: { placement: "separate-file" },
      }).files.find(({ path }) => path === "Button.css.ts");
      expect(file).toBeDefined();
      WRITTEN.push(file!.content);
      return file!.content;
    };

    it("writes the state rule as the compound that weighs one class, on the state export", () => {
      expect(moduleOf([modifierArm, stateArm])).toBe(
        [
          "import { style } from '@vanilla-extract/css';",
          "",
          "export const Button = style({",
          "  color: 'black',",
          "});",
          "",
          "export const ButtonOpen = style({",
          "  color: 'red',",
          "});",
          "",
          "export const isDisabled = style({",
          "  selectors: {",
          "    [`:where(.${Button})&`]: {",
          "      color: 'blue',",
          "    },",
          "  },",
          "});",
          "",
        ].join("\n"),
      );
    });

    it.each([
      ["a modifier arm then a state arm", [modifierArm, stateArm]],
      ["a state arm then a modifier arm", [stateArm, modifierArm]],
    ])("keeps arm order in the built stylesheet: %s", async (_name, arms) => {
      const flat = [
        ".Button { color: black; }",
        ...arms.map((arm) =>
          arm === stateArm
            ? ":where(.Button).is-disabled { color: blue; }"
            : ".Button--open { color: red; }",
        ),
      ].join("\n");
      const built = await buildVanillaExtract(flat, "Button");
      WRITTEN.push(built.module);
      expect(cascadeWinners(built.css, flat)).toEqual(cascadeWinners(flat));
      // The order the two arms are given in decides the winner.
      const reversed = [
        ".Button { color: black; }",
        ...[...arms]
          .reverse()
          .map((arm) =>
            arm === stateArm
              ? ":where(.Button).is-disabled { color: blue; }"
              : ".Button--open { color: red; }",
          ),
      ].join("\n");
      expect(cascadeWinners(reversed, flat)).not.toEqual(cascadeWinners(flat));
    });

    it("writes a naming token as the export of the class it names", () => {
      const tabs: Template = {
        type: "component",
        name: "Tabs",
        props: { open: { type: "boolean" } },
        children: [
          {
            type: "element",
            tag: "div",
            naming: { modifiers: ["solid"] },
            variants: [{ condition: "open", state: "open" }],
            attributes: {
              style: {
                display: "flex",
                "&:--modifier(solid)": { gap: "0" },
                "&:--state(open) > :--part(tab)": { color: "red" },
                ":--part(tab)": { margin: "0" },
              },
            },
            children: [
              { type: "element", tag: "button", naming: { part: "tab" } },
            ],
          } as never,
        ],
      };
      const file = process(tabs, {
        extensions: [naming, stylesheetTarget(), vanillaExtract()],
        styling: { placement: "separate-file" },
      }).files.find(({ path }) => path === "Tabs.css.ts");
      WRITTEN.push(file!.content);
      expect(file!.content).toMatchInlineSnapshot(`
        "import { globalStyle, style } from '@vanilla-extract/css';

        export const Tabs = style({
          display: 'flex',
        });

        export const TabsSolid = style({
          gap: '0',
        });

        export const isOpen = style({});

        export const TabsTab = style({
          selectors: {
            [\`:where(.\${Tabs}).\${isOpen} > &\`]: {
              color: 'red',
            },
          },
        });

        globalStyle(\`.\${TabsTab}\`, {
          margin: '0',
        });
        "
      `);
    });
  });

  it("is not supported by the html target", () => {
    expect(() => run({ placement: "separate-file" }, [])).toThrowError(
      "The 'html' target does not support the 'vanilla-extract' styling language",
    );
  });

  it("is not supported by a target that declares no placement for it", () => {
    const plain: TargetExtension = {
      key: "plain",
      kind: "target",
      render: () => ({ files: [], warnings: [] }),
    };
    expect(() => run({ placement: "separate-file" }, [plain])).toThrowError(
      "The 'plain' target does not support the 'vanilla-extract' styling language",
    );
  });

  it.each(["in-file", "inline"] as const)(
    "needs the separate-file placement, not %s",
    (placement) => {
      expect(() => run({ placement })).toThrowError(
        `The 'one' target supports the 'vanilla-extract' styling language only with the 'separate-file' stylesheet placement; received '${placement}'`,
      );
    },
  );

  it("is an error beside a class scope extension", () => {
    const scope = vanillaExtract().classScope!;
    expect(() =>
      run({ placement: "separate-file" }, [
        stylesheetTarget(),
        {
          key: "modules",
          kind: "class-scope",
          classScope: { ...scope, name: "module" },
        } as Extension,
      ]),
    ).toThrowError(
      "The 'vanilla-extract' styling language brings its own class scope, each class an export of the stylesheet, so it cannot be combined with the 'module' class scope; pass one or the other",
    );
  });

  it("is an error beside nesting: 'native'", () => {
    expect(() =>
      run({ placement: "separate-file", nesting: "native" }),
    ).toThrowError(
      "The 'native' styling nesting applies to the 'css' styling language only; received the 'vanilla-extract' language, which writes no CSS text to nest",
    );
  });

  it("is an error beside stylesheetLink: 'none'", () => {
    expect(() =>
      run({ placement: "separate-file", stylesheetLink: "none" }),
    ).toThrowError(
      "The 'one' target supports the 'vanilla-extract' styling language only with the 'component' stylesheet link; received 'none', which leaves the component no stylesheet to read its classes from",
    );
  });

  it("is an error beside classes computed at run time", () => {
    const runtimeStyling: StylingExtension = {
      key: "bem",
      kind: "styling",
      classKind: "semantic",
      runtime: {
        importSource: "use-bem",
        elementSeparator: "__",
        modifierSeparator: "--",
        call: () => ({
          block: "box",
          declaresBlock: true,
          elementName: undefined,
          staticModifiers: [],
          conditionalModifiers: [],
          contributedClasses: ["box"],
          foldedConditionalClasses: [],
        }),
      },
      contributeClasses: () => ["box"],
    };
    expect(() =>
      run({ placement: "separate-file" }, [stylesheetTarget(), runtimeStyling]),
    ).toThrowError(
      "The 'one' target does not support the 'vanilla-extract' styling language beside classes computed at run time (by the 'bem' extension): a class built while the component runs cannot be read from the stylesheet's exported names; have the extension write its classes as literals",
    );
  });

  it("reserves the binding the classes are read from", () => {
    expect(() =>
      process(
        {
          ...styled,
          props: { styles: { type: "string" } },
        } as Template,
        {
          extensions: [stylesheetTarget(), vanillaExtract()],
          styling: { placement: "separate-file" },
        },
      ),
    ).toThrowError(/'styles'/);
  });
});

describe("the written modules", () => {
  afterAll(() => {
    WRITTEN.length = 0;
  });

  it("type-check against the types of @vanilla-extract/css", () => {
    const directory = join(
      dirname(fileURLToPath(import.meta.url)),
      "../node_modules/.cache/vanilla-extract-tests/type-check",
    );
    mkdirSync(directory, { recursive: true });
    const modules = [...new Set(WRITTEN)].filter((module) => module !== "");
    expect(modules.length).toBeGreaterThan(20);
    const files = modules.map((module, index) => {
      const file = join(directory, `Module${index}.css.ts`);
      writeFileSync(file, module);
      return file;
    });
    const program = ts.createProgram(files, {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      exactOptionalPropertyTypes: true,
      types: [],
    });
    const diagnostics = ts
      .getPreEmitDiagnostics(program)
      .map(
        (diagnostic) =>
          `${diagnostic.file?.fileName.split("/").pop()}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`,
      );
    expect(diagnostics).toEqual([]);
  }, 60_000);
});

describe("a statement at-rule", () => {
  it("has no vanilla-extract form and is refused, naming the statement", () => {
    expect(() =>
      writeVanillaExtractModule(
        serializeRules(".card", {
          "@apply px-4 hover:underline": true,
          color: "black",
        }).join("\n\n"),
        { componentName: "Card", exported: new Set(["card"]) },
      ),
    ).toThrow(
      "The stylesheet of 'Card' cannot be written as a vanilla-extract stylesheet: the rule '.card' holds the statement at-rule '@apply px-4 hover:underline', which is written into a CSS stylesheet for a later build to expand and has no vanilla-extract form",
    );
  });

  it("leaves a block at-rule whose value is true unwritten, as the css writer does", () => {
    expect(
      writeVanillaExtractModule(
        serializeRules(".card", { "@media print": true, color: "black" }).join(
          "\n\n",
        ),
        { componentName: "Card", exported: new Set(["card"]) },
      ),
    ).toContain("color: 'black'");
  });
});
