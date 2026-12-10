import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import {
  applyStylingExtensions,
  collectCss,
  createNamingExtension,
  normalizeTemplate,
  planTargets,
  process,
  renderInstance,
  type StylingExtension,
  type TargetExtension,
} from "@js-template-engine/core";
import type {
  ElementNode,
  NestedStyleObject,
  Template,
} from "@js-template-engine/types";
import { beforeAll, describe, expect, it } from "vitest";

import {
  loadTailwindCompiler,
  type TailwindCompiler,
} from "../src/compiler/load-tailwind-compiler";
import { topLevelStatements } from "../src/compiler/css-text";
import {
  asWritten,
  keyStylesElement,
  resolveComposition,
} from "../src/compiler/plain-composition";
import { tailwind, type TailwindOptions } from "../src/tailwind-extension";

/*
 * The three options of the compiler path: a reset generated from the
 * installed Tailwind's preflight, composed utilities as plain declarations,
 * and utilities read from `class`. Every expectation about Tailwind is read
 * from the installed tailwindcss, never copied from it.
 */

const require = createRequire(import.meta.url);
const TAILWIND_DIRECTORY = path.dirname(
  require.resolve("tailwindcss/package.json"),
);

const THEME = "@theme {\n  --color-primary: #123456;\n}\n";

let compiler: TailwindCompiler;
let resetCompiler: TailwindCompiler;

beforeAll(async () => {
  compiler = await loadTailwindCompiler({ themeCss: THEME });
  resetCompiler = await loadTailwindCompiler({
    themeCss: THEME,
    preflightReset: true,
  });
});

/**
 * A naming extension in miniature: the component's name in lower case as
 * its root's class, a part as `<component>__<part>` and an arm's modifier
 * as `<class>--<modifier>`.
 */
const naming = (): StylingExtension =>
  createNamingExtension(
    {
      key: "naming",
      component: "component",
      part: "part",
      modifiers: "modifiers",
    },
    {
      component: (name) => name.toLowerCase(),
      part: (componentClass, part) => `${componentClass}__${part}`,
      modifier: (baseClass, modifier) => `${baseClass}--${modifier}`,
      state: (_baseClass, state) => `is-${state}`,
      separators: { part: "__", modifier: "--" },
    },
  );

/**
 * A scripted target in miniature: the root's classes on one line and each
 * conditional entry's on its own, and the component's stylesheet as a file.
 */
function target(): TargetExtension {
  return {
    key: "scripted",
    kind: "target",
    compilesInDocumentStyles: false,
    render(component, options) {
      const { placement } = options.styling;
      const plan = planTargets(
        component.children,
        placement,
        undefined,
        component.selectorClasses,
        component.name,
      );
      const root = component.children[0] as ElementNode;
      return {
        files: [
          {
            path: "markup",
            content: [
              JSON.stringify(root.attributes?.class ?? []),
              ...(root.conditionalAttributes ?? []).map(
                (entry) =>
                  `${entry.condition} ? ${JSON.stringify(entry.attributes.class)}`,
              ),
            ].join("\n"),
          },
          {
            path: "stylesheet.css",
            content: collectCss(component, plan, placement, options.styling),
          },
        ],
        warnings: [],
      };
    },
  };
}

const element = (
  tag: ElementNode["tag"],
  classes: string,
  more: Partial<ElementNode> = {},
): ElementNode => ({
  type: "element",
  tag,
  ...(classes === "" ? {} : { extensions: { tailwind: { classes } } }),
  ...more,
});

const component = (...children: ElementNode[]): Template => ({
  type: "component",
  name: "Probe",
  children,
});

function stylesheet(
  template: Template,
  options: TailwindOptions,
  styling: Record<string, unknown> = {},
): { css: string; markup: string; warnings: string[] } {
  const result = process(template, {
    extensions: [naming(), tailwind({ output: "styles", ...options })],
    styling: { placement: "separate-file", ...styling },
  });
  return {
    css: result.files.find((file) => file.path.endsWith(".css"))?.content ?? "",
    markup:
      result.files.find((file) => file.path.endsWith(".html"))?.content ?? "",
    warnings: result.warnings.map((warning) => warning.message),
  };
}

/** The declarations of a reset's layer block, at every depth, as `property: value`. */
function declarationsOf(style: NestedStyleObject): Set<string> {
  const found = new Set<string>();
  const kebab = (key: string): string =>
    key.startsWith("-")
      ? key
      : key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  const walk = (block: object): void => {
    for (const [key, value] of Object.entries(block)) {
      if (typeof value === "object" && value !== null) {
        walk(value);
      } else {
        found.add(`${kebab(key)}: ${String(value)}`);
      }
    }
  };
  walk(style);
  return found;
}

const layerOf = (style: NestedStyleObject): Record<string, unknown> =>
  (style as Record<string, Record<string, unknown>>)["@layer base.reset"];

describe("preflightReset: the reset read from the installed preflight", () => {
  it("is absent from a compiler loaded without the option", () => {
    expect(compiler.resetStyles).toBeUndefined();
    expect(compiler.themeCss()).not.toContain("base.reset");
  });

  it("gives every element the universal rule, on itself and on its ::before and ::after", () => {
    const reset = layerOf(resetCompiler.resetStyles!({ tag: "div" }));
    // With every attribute of the element known, a rule that needs another
    // is left out.
    const closed = layerOf(
      resetCompiler.resetStyles!({ tag: "div", attributes: { id: "card" } }),
    );
    expect(Object.keys(closed)).toEqual([
      "boxSizing",
      "margin",
      "padding",
      "border",
      "&::after, &::before",
    ]);
    // A div takes the focus only with a tabindex, and is no form control.
    expect(
      Object.keys(
        layerOf(
          resetCompiler.resetStyles!({
            tag: "div",
            attributes: { tabindex: "0" },
          }),
        ),
      ),
    ).toContain("&:-moz-focusring:where(:not(iframe))");
    expect(
      Object.keys(
        layerOf(resetCompiler.resetStyles!({ tag: "select", attributes: {} })),
      ),
    ).toEqual(
      expect.arrayContaining([
        "&:-moz-focusring:where(:not(iframe))",
        "&:-moz-ui-invalid",
      ]),
    );
    expect(
      layerOf(
        resetCompiler.resetStyles!({
          tag: "div",
          attributes: { hidden: undefined },
        }),
      ),
    ).toHaveProperty(["&[hidden]:where(:not([hidden='until-found']))"]);
    expect(reset).toMatchObject({
      boxSizing: "border-box",
      margin: "0",
      padding: "0",
      border: "0 solid",
      // An element whose attributes are not all known may take `popover`.
      "&::after, &::before, &::backdrop": {
        boxSizing: "border-box",
        margin: "0",
        padding: "0",
        border: "0 solid",
      },
      "&[hidden]:where(:not([hidden='until-found']))": {
        display: "none !important",
      },
    });
    // No rule of another element reaches a div.
    expect(Object.keys(reset).some((key) => key.includes(":is("))).toBe(false);
    expect(reset).not.toHaveProperty("font");
    expect(reset).not.toHaveProperty("listStyle");
  });

  it("gives an element the rules of its tag after the universal ones", () => {
    const button = layerOf(resetCompiler.resetStyles!({ tag: "button" }));
    expect(button).toMatchObject({
      border: "0 solid",
      font: "inherit",
      color: "inherit",
      borderRadius: "0",
      backgroundColor: "transparent",
      appearance: "button",
    });
    // The tag's declarations follow the universal ones, as in preflight.
    const keys = Object.keys(button);
    expect(keys.indexOf("border")).toBeLessThan(keys.indexOf("borderRadius"));

    expect(layerOf(resetCompiler.resetStyles!({ tag: "a" }))).toMatchObject({
      color: "inherit",
      textDecoration: "inherit",
    });
    for (const heading of ["h1", "h2", "h3", "h4", "h5", "h6"]) {
      expect(
        layerOf(resetCompiler.resetStyles!({ tag: heading })),
      ).toMatchObject({ fontSize: "inherit", fontWeight: "inherit" });
    }
    for (const list of ["ul", "ol", "menu"]) {
      expect(layerOf(resetCompiler.resetStyles!({ tag: list }))).toMatchObject({
        listStyle: "none",
      });
    }
    expect(layerOf(resetCompiler.resetStyles!({ tag: "img" }))).toMatchObject({
      display: "block",
      verticalAlign: "middle",
      maxWidth: "100%",
      height: "auto",
    });
    expect(layerOf(resetCompiler.resetStyles!({ tag: "table" }))).toMatchObject(
      { textIndent: "0", borderColor: "inherit", borderCollapse: "collapse" },
    );
    expect(layerOf(resetCompiler.resetStyles!({ tag: "hr" }))).toMatchObject({
      height: "0",
      color: "inherit",
      borderTopWidth: "1px",
    });
    expect(
      layerOf(resetCompiler.resetStyles!({ tag: "summary" })),
    ).toMatchObject({ display: "list-item" });
  });

  it("writes a rule's conditions, ancestors and pseudo-elements around the element", () => {
    expect(layerOf(resetCompiler.resetStyles!({ tag: "abbr" }))).toMatchObject({
      "&:where([title])": { textDecoration: "underline dotted" },
    });
    expect(
      layerOf(resetCompiler.resetStyles!({ tag: "abbr", attributes: {} })),
    ).not.toHaveProperty(["&:where([title])"]);
    // The button rule of an input needs one of three types.
    const typed = (type: string | undefined): object =>
      layerOf(
        resetCompiler.resetStyles!({ tag: "input", attributes: { type } }),
      );
    const buttonRule = [
      "&:where([type='button'], [type='reset'], [type='submit'])",
    ];
    expect(typed("text")).not.toHaveProperty(buttonRule);
    expect(typed("submit")).toHaveProperty(buttonRule);
    // A type decided when the component runs may be one of them.
    expect(typed(undefined)).toHaveProperty(buttonRule);
    expect(
      layerOf(resetCompiler.resetStyles!({ tag: "input", attributes: {} })),
    ).not.toHaveProperty(buttonRule);
    const input = layerOf(resetCompiler.resetStyles!({ tag: "input" }));
    expect(input).toMatchObject({
      font: "inherit",
      "&:where([type='button'], [type='reset'], [type='submit'])": {
        appearance: "button",
      },
      "&::placeholder": { opacity: "1" },
      "&::file-selector-button": {
        boxSizing: "border-box",
        font: "inherit",
        marginInlineEnd: "4px",
        appearance: "button",
      },
      "&::-webkit-search-decoration": { "-webkit-appearance": "none" },
    });
    // The placeholder color sits in preflight's @supports block.
    const supports = Object.keys(input).find((key) =>
      key.startsWith("@supports"),
    );
    expect(supports).toBeDefined();
    expect(input[supports!]).toEqual({
      "&::placeholder": {
        color: "color-mix(in oklab, currentcolor 50%, transparent)",
      },
    });
    expect(
      layerOf(resetCompiler.resetStyles!({ tag: "optgroup" })),
    ).toMatchObject({
      // The ancestor is no element of the component's own.
      ":global(:where(select:is([multiple], [size]))) &": {
        fontWeight: "bolder",
      },
    });
    expect(
      layerOf(resetCompiler.resetStyles!({ tag: "textarea" })),
    ).toMatchObject({ resize: "vertical", "&::placeholder": { opacity: "1" } });
    // A pseudo-element only some elements have goes to those elements.
    expect(
      layerOf(resetCompiler.resetStyles!({ tag: "div" })),
    ).not.toHaveProperty("&::placeholder");
    expect(
      Object.keys(layerOf(resetCompiler.resetStyles!({ tag: "dialog" }))),
    ).toContain("&::after, &::before, &::backdrop");
    expect(
      Object.keys(
        layerOf(
          resetCompiler.resetStyles!({
            tag: "div",
            attributes: { popover: "" },
          }),
        ),
      ),
    ).toContain("&::after, &::before, &::backdrop");
    expect(
      Object.keys(
        layerOf(resetCompiler.resetStyles!({ tag: "div", attributes: {} })),
      ),
    ).toContain("&::after, &::before");
  });

  it("gives an input whose type is written only the rules that type can take", () => {
    const keysFor = (attributes: Record<string, string | undefined>) =>
      Object.keys(
        layerOf(resetCompiler.resetStyles!({ tag: "input", attributes })),
      ).join(" | ");
    // A text input, and one with no type, has a placeholder and no more.
    for (const attributes of [{ type: "text" }, {}, { type: "nonsense" }]) {
      const keys = keysFor(attributes);
      expect(keys).toContain("&::placeholder");
      expect(keys).not.toContain("::file-selector-button");
      expect(keys).not.toContain("::-webkit-");
    }
    expect(keysFor({ type: "file" })).toContain("&::file-selector-button");
    expect(keysFor({ type: "file" })).not.toContain("::placeholder");
    expect(keysFor({ type: "search" })).toContain(
      "&::-webkit-search-decoration",
    );
    expect(keysFor({ type: "date" })).toContain("&::-webkit-datetime-edit");
    expect(keysFor({ type: "date" })).toContain(
      "&::-webkit-calendar-picker-indicator",
    );
    expect(keysFor({ type: "number" })).toContain(
      "&::-webkit-inner-spin-button",
    );
    expect(keysFor({ type: "checkbox" })).not.toMatch(/::(?!after|before)/);
    // A text input paired with a datalist shows the picker's marker.
    expect(keysFor({ type: "text", list: "options" })).toContain(
      "&::-webkit-calendar-picker-indicator",
    );
    // A type decided when the component runs may be any.
    const open = keysFor({ type: undefined });
    for (const pseudoElement of [
      "::placeholder",
      "::file-selector-button",
      "::-webkit-search-decoration",
      "::-webkit-inner-spin-button",
    ]) {
      expect(open).toContain(pseudoElement);
    }
  });

  it("names the tag in every rule of an element whose tag is not known", () => {
    const reset = layerOf(resetCompiler.resetStyles!({}));
    expect(reset).toMatchObject({
      boxSizing: "border-box",
      "&:is(h1, h2, h3, h4, h5, h6)": {
        fontSize: "inherit",
        fontWeight: "inherit",
      },
      "&:is(a)": { color: "inherit", textDecoration: "inherit" },
      "&:is(button, input, select, optgroup, textarea)": { font: "inherit" },
      "&:is(hr)": { height: "0" },
      "&:is(input, textarea)::placeholder": { opacity: "1" },
    });
    // An element with children is no void element.
    const withChildren = layerOf(
      resetCompiler.resetStyles!({
        excludedTags: new Set(["hr", "img", "input", "embed"]),
      }),
    );
    expect(withChildren).not.toHaveProperty("&:is(hr)");
    expect(withChildren).toMatchObject({
      "&:is(button, select, optgroup, textarea)": { font: "inherit" },
      "&:is(textarea)::placeholder": { opacity: "1" },
      "&:is(svg, video, canvas, audio, iframe, object)": { display: "block" },
    });
    expect(
      Object.keys(withChildren).some((key) => /:is\([^)]*input/.test(key)),
    ).toBe(false);
  });

  it("accounts for every declaration of the installed preflight, on an element or in the theme stylesheet", async () => {
    // Preflight as the installed tailwindcss compiles it, by itself.
    const tailwindcss = require("tailwindcss") as {
      compile(
        css: string,
        options: {
          polyfills: number;
          loadStylesheet(
            id: string,
            base: string,
          ): Promise<{ path: string; base: string; content: string }>;
        },
      ): Promise<{ build(candidates: string[]): string }>;
    };
    const built = (
      await tailwindcss.compile(
        `@import "tailwindcss/theme.css" theme(inline);\n${THEME}@import "tailwindcss/preflight.css" layer(base);`,
        {
          // As the compiler loads it: no fallback rules for older browsers.
          polyfills: 0,
          loadStylesheet: async (id) => {
            const file = path.join(
              TAILWIND_DIRECTORY,
              id.slice("tailwindcss/".length),
            );
            return {
              path: file,
              base: TAILWIND_DIRECTORY,
              content: readFileSync(file, "utf8"),
            };
          },
        },
      )
    ).build([]);
    const preflight = topLevelStatements(built).find((statement) =>
      statement.startsWith("@layer base"),
    )!;
    const declared = [
      ...preflight
        .replace(/\s*\n\s*/g, " ")
        .matchAll(/(?:^|[{;}])\s*([\w-]+):\s*([^;{}]+);/g),
    ].map((match) => `${match[1]}: ${match[2].trim()}`);
    expect(declared.length).toBeGreaterThan(40);

    const carried = new Set<string>();
    for (const tag of [
      "a",
      "abbr",
      "b",
      "button",
      "code",
      "dialog",
      "h1",
      "hr",
      "img",
      "input",
      "ol",
      "optgroup",
      "option",
      "progress",
      "small",
      "sub",
      "summary",
      "sup",
      "table",
      "textarea",
      "video",
    ]) {
      declarationsOf(
        resetCompiler.resetStyles!({
          tag,
        }),
      ).forEach((declaration) => carried.add(declaration));
    }
    const theme = resetCompiler.themeCss().replace(/\s*\n\s*/g, " ");
    const missing = declared.filter(
      (declaration) =>
        !carried.has(declaration) && !theme.includes(declaration),
    );
    expect(missing).toEqual([]);
  });

  it("writes the rules of the page itself to the theme stylesheet, in the reset layer", () => {
    const theme = resetCompiler.themeCss();
    expect(theme).toContain("@layer base.reset {");
    const reset = topLevelStatements(theme).find((statement) =>
      statement.startsWith("@layer base.reset"),
    )!;
    expect(reset).toMatch(/html, :host \{[^}]*line-height: 1\.5;/);
    expect(reset).toMatch(/html, :host \{[^}]*font-family: [^;]+sans-serif/);
    expect(reset).toMatch(
      /html, body \{\s*box-sizing: border-box;\s*margin: 0;\s*padding: 0;\s*border: 0 solid;\s*\}/,
    );
    // No rule of an element is repeated there, and the layer preflight was
    // read from leaves no trace.
    expect(reset).not.toMatch(/\bbutton\b|\bh1\b|list-style/);
    expect(theme).not.toContain("preflight-reset");
    // The layer order leads, naming the reset's layer below the others.
    expect(topLevelStatements(theme)[1]).toBe(
      "@layer theme, base.reset, base, components, utilities;",
    );
  });
});

describe("preflightReset: the reset on the nodes of a component", () => {
  it("changes nothing without the option", () => {
    const template = component(
      element("button", "px-4 rounded-md", { naming: {} }),
    );
    expect(stylesheet(template, { compiler }).css).not.toContain("@layer");
  });

  it("puts the reset in the reset layer under the node's selector and leaves out what the node's own rule sets", () => {
    const { css } = stylesheet(
      component(
        element("button", "px-4 rounded-md bg-primary", { naming: {} }),
      ),
      { compiler: resetCompiler },
    );
    const [own, reset] = topLevelStatements(css);
    expect(own).toContain(".probe {");
    expect(own).toContain("border-radius: 0.375rem;");
    expect(reset).toMatch(/^@layer base\.reset \{\s*\.probe \{/);
    expect(reset).toContain("font: inherit;");
    expect(reset).toContain(".probe::after, .probe::before {");
    // The node's utilities set these, so the reset does not.
    expect(reset).not.toContain("border-radius");
    expect(reset).not.toContain("background-color");
    // `px-4` sets padding-inline, which is not the reset's `padding`.
    expect(reset).toContain("padding: 0;");
  });

  it("resets an element without utilities, naming it as any node that needs a selector", () => {
    const { css, markup } = stylesheet(
      component(
        element("div", "p-4", {
          naming: {},
          children: [
            element("button", "", {
              children: [{ type: "text", content: "Save" }],
            }),
          ],
        }),
      ),
      { compiler: resetCompiler },
    );
    expect(markup).toContain('<button data-jte-node="Probe-0">');
    expect(css).toMatch(
      /@layer base\.reset \{\s*\[data-jte-node~="Probe-0"\] \{[^}]*appearance: button;/,
    );
  });

  it("writes every rule with its tag for a dynamic tag and notes it once per component", () => {
    const heading: Template = {
      type: "component",
      name: "Heading",
      props: { as: { type: "string", default: "h2" } },
      children: [
        element({ $expression: "as", default: "h2" }, "font-bold", {
          naming: {},
          children: [
            element({ $expression: "as", default: "span" }, "italic", {
              naming: { part: "inner" },
              children: [{ type: "slot" }],
            }),
          ],
        }),
      ],
    };
    const { css, warnings } = stylesheet(heading, { compiler: resetCompiler });
    // A note: what the option did, asking nothing of the author.
    expect(
      process(heading, {
        extensions: [
          naming(),
          tailwind({ output: "styles", compiler: resetCompiler }),
        ],
      }).warnings.map((warning) => warning.kind),
    ).toEqual(["note"]);
    // Outside a build, each such node gets the note.
    expect(
      renderInstance(heading, {
        extensions: [
          naming(),
          tailwind({ output: "styles", compiler: resetCompiler }),
        ],
      }).warnings.map(({ kind, nodePath }) => ({ kind, nodePath })),
    ).toEqual([
      { kind: "note", nodePath: "children[0]" },
      { kind: "note", nodePath: "children[0].children[0]" },
    ]);
    expect(css).toContain(".heading:is(h1, h2, h3, h4, h5, h6) {");
    expect(css).toContain(".heading:is(a) {");
    expect(css).toContain(".heading__inner:is(a) {");
    // Both nodes have children, so no void element's rule is written.
    expect(css).not.toMatch(/:is\([^)]*\b(hr|input|img)\b/);
    expect(warnings).toEqual([
      "The preflight reset of a node with a tag decided when the component runs holds every element's rule, each matched by its tag (&:is(a)), since the element is not known when the component is built",
    ]);
  });

  it("gives a node rendering another component no reset, and leaves out a node whose style is one run-time value", () => {
    const { css, warnings } = stylesheet(
      {
        type: "component",
        name: "Probe",
        props: { look: { type: "object" } },
        children: [
          element("div", "p-4", {
            naming: {},
            children: [
              element("Icon", "size-4", { naming: { part: "icon" } }),
              element("span", "", {
                attributes: { style: { $expression: "look" } },
              }),
            ],
          }),
        ],
      },
      { compiler: resetCompiler },
    );
    expect(css).toContain(".probe__icon {");
    expect(
      topLevelStatements(css).filter((one) => one.startsWith("@layer")),
    ).toHaveLength(1);
    expect(warnings).toEqual([
      "1 node whose style is one run-time value takes no preflight reset, having no rule to carry it",
    ]);
  });

  it("keeps a variant arm's rule free of the reset and sits inside the kit's cascade layer", () => {
    const template: Template = {
      type: "component",
      name: "Probe",
      props: { size: { type: "'small' | 'large'", default: "small" } },
      children: [
        element("button", "px-4 dark:bg-primary", {
          naming: {},
          variants: [
            {
              prop: "size",
              values: {
                large: { extensions: { tailwind: { classes: "px-8" } } },
              },
            },
          ],
        }),
      ],
    };
    const { css } = stylesheet(template, { compiler: resetCompiler });
    expect(css.match(/@layer base\.reset/g)).toHaveLength(1);
    expect(css).toMatch(/\.probe--large \{\s*padding-inline: [^;]+;\s*\}/);
    const layered = stylesheet(
      template,
      { compiler: resetCompiler },
      { layer: { name: "kit" } },
    ).css;
    // A sublayer of the kit's layer, so it is weaker than the kit's rules.
    expect(layered).toMatch(/^@layer kit \{[\s\S]*\n {2}@layer base\.reset \{/);
  });
});

describe("plainComposition: composed utilities as plain declarations", () => {
  const plain = (classes: string): { css: string; warnings: string[] } =>
    stylesheet(component(element("div", classes, { naming: {} })), {
      compiler,
      plainComposition: true,
    });
  const composed = (classes: string): string =>
    stylesheet(component(element("div", classes, { naming: {} })), { compiler })
      .css;

  it("takes a compiler under output styles, and is ignored under the other outputs", () => {
    expect(() =>
      tailwind({ output: "styles", plainComposition: true }),
    ).toThrow(/plainComposition.*takes a compiler/);
    expect(() => tailwind({ plainComposition: true })).not.toThrow();
    expect(() =>
      tailwind({ output: "apply", plainComposition: true }),
    ).not.toThrow();
  });

  it("changes nothing for utilities that compose nothing", () => {
    expect(plain("p-4 text-sm hover:underline").css).toBe(
      composed("p-4 text-sm hover:underline"),
    );
  });

  it("resolves a shadow and a ring of one rule to one box-shadow, with no variable and no @property rule", () => {
    const { css } = plain("shadow-sm ring-2 ring-primary");
    expect(css).not.toContain("--tw-");
    expect(css).not.toContain("@property");
    // The layers that draw, without Tailwind's empty ones, the ring's
    // width folded from `calc(2px + 0px)`.
    expect(css).toContain(
      "box-shadow: 0 0 0 2px var(--color-primary), 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1);",
    );
    expect(composed("shadow-sm ring-2 ring-primary")).toContain("--tw-shadow");
  });

  it.each([
    ["translate-x-4", "translate: 1rem 0;"],
    ["-translate-y-1/2 translate-x-2", "translate: 0.5rem -50%;"],
    ["scale-95", "scale: 95% 95%;"],
    ["skew-x-6 skew-y-3", "transform: skewX(6deg) skewY(3deg);"],
    ["blur-sm brightness-75", "filter: blur(8px) brightness(75%);"],
    ["backdrop-blur-md", "backdrop-filter: blur(12px);"],
    [
      "tabular-nums slashed-zero",
      "font-variant-numeric: slashed-zero tabular-nums;",
    ],
    ["outline-2", "outline-style: solid;"],
    ["border border-dashed", "border-style: dashed;"],
    ["inset-ring-2", "inset 0 0 0 2px currentcolor"],
    ["ring-2 ring-inset", "box-shadow: inset 0 0 0 2px currentcolor;"],
    ["shadow-none", "box-shadow: none;"],
    [
      "ring-2 ring-offset-2",
      "box-shadow: 0 0 0 2px #fff, 0 0 0 4px currentcolor;",
    ],
  ])("resolves %s", (classes, declaration) => {
    const { css } = plain(classes);
    expect(css).toContain(declaration);
    expect(css).not.toContain("--tw-");
    expect(css).not.toContain("@property");
  });

  it("resolves a gradient with the values of Tailwind's @supports block in that block", () => {
    const { css } = plain("bg-linear-to-r from-red-500 to-blue-500");
    expect(css).not.toContain("--tw-");
    expect(css).toMatch(
      /\.probe \{\s*background-image: linear-gradient\(to right, oklch\([^)]+\) 0%, oklch\([^)]+\) 100%\);\s*\}/,
    );
    expect(css).toMatch(
      /@supports \(background-image: linear-gradient\(in lab, red, red\)\) \{\s*\.probe \{\s*background-image: linear-gradient\(to right in oklab, /,
    );
  });

  it("resolves a composition under a variant in the rule of that variant", () => {
    const { css } = plain("hover:shadow-lg hover:ring-1");
    expect(css).not.toContain("--tw-");
    expect(css).toMatch(
      /\.probe:hover \{\s*box-shadow: 0 0 0 1px currentcolor, 0 10px 15px -3px /,
    );
  });

  it("leaves a composition spread over rules of the node exactly as without the option", () => {
    for (const classes of [
      "shadow-sm focus-visible:ring-2",
      "shadow-sm hover:shadow-lg",
      "ring-2 hover:ring-primary",
      "blur-sm hover:brightness-50",
      "translate-x-4 md:translate-y-2",
      "bg-linear-to-r from-red-500 hover:to-blue-500",
    ]) {
      expect(plain(classes).css, classes).toBe(composed(classes));
    }
  });

  it("resolves one composition and keeps another of the same node, never one in part", () => {
    const { css } = plain("translate-x-4 shadow-sm hover:ring-2");
    expect(css).toContain("translate: 1rem 0;");
    expect(css).not.toContain("--tw-translate");
    expect(css).not.toContain("@property --tw-translate-x");
    expect(css).toContain("--tw-shadow:");
    expect(css).toContain("@property --tw-ring-shadow");
    // The composition left whole keeps every rule its utilities bring, the
    // registrations no declaration of the node names included.
    expect(css).toContain("@property --tw-shadow-alpha");
    const whole = composed("shadow-sm hover:ring-2");
    expect(css.slice(css.indexOf("@property --tw-shadow {"))).toBe(
      whole.slice(whole.indexOf("@property --tw-shadow {")),
    );
    expect(css).toContain(
      "box-shadow: var(--tw-inset-shadow, 0 0 #0000), var(--tw-inset-ring-shadow, 0 0 #0000), var(--tw-ring-offset-shadow, 0 0 #0000), var(--tw-ring-shadow, 0 0 #0000), var(--tw-shadow);",
    );
  });

  it("keeps a composition a variant arm takes part in, and resolves one an arm holds alone", () => {
    const template = (arm: string): Template => ({
      type: "component",
      name: "Probe",
      props: { raised: { type: "boolean", default: false } },
      children: [
        element("div", "shadow-sm", {
          naming: {},
          variants: [
            {
              condition: "raised",
              modifier: "raised",
              extensions: { tailwind: { classes: arm } },
            },
          ],
        }),
      ],
    });
    const options = { compiler, plainComposition: true };
    expect(stylesheet(template("ring-2"), options).css).toBe(
      stylesheet(template("ring-2"), { compiler }).css,
    );
    const separate = stylesheet(template("rotate-x-12 translate-y-1"), options);
    expect(separate.css).not.toContain("--tw-");
    expect(separate.css).toMatch(/\.probe \{\s*box-shadow: 0 1px 3px 0 /);
    expect(separate.css).toMatch(
      /\.probe--raised \{\s*translate: 0 0\.25rem;\s*transform: rotateX\(12deg\);\s*\}/,
    );
  });

  it("keeps a composition an authored style or a rule of another node reaches", () => {
    const authored = stylesheet(
      component(
        element("div", "shadow-sm ring-1", {
          naming: {},
          attributes: { style: { "&:focus": { "--tw-ring-color": "red" } } },
        }),
      ),
      { compiler, plainComposition: true },
    ).css;
    expect(authored).toContain("--tw-shadow:");

    // The parent's rule gives its children a shadow, which composes with
    // the child's own ring.
    const nested = stylesheet(
      component(
        element("div", "[&>*]:shadow-md blur-sm", {
          naming: {},
          children: [
            element("span", "ring-2 translate-x-1", {
              naming: { part: "item" },
            }),
          ],
        }),
      ),
      { compiler, plainComposition: true },
    ).css;
    expect(nested).toContain("filter: blur(8px);");
    expect(nested).toMatch(/\.probe > \* \{\s*--tw-shadow:/);
    expect(nested).toMatch(/\.probe__item \{[^}]*--tw-ring-shadow:/);
    expect(nested).toMatch(/\.probe__item \{\s*translate: 0\.25rem 0;/);
  });

  it("resolves the utilities that space the children of a node, in the rule that styles them", () => {
    const { css } = plain("space-x-2");
    expect(css).not.toContain("--tw-");
    expect(css).toContain("margin-inline-start: 0rem;");
    expect(css).toContain("margin-inline-end: 0.5rem;");
  });

  it("leaves a property set alone on a node, which no utility of the node registers", () => {
    // Another element's ring may read these, and nothing here tells.
    expect(plain("ring-primary").css).toBe(composed("ring-primary"));
    expect(plain("ring-offset-2").css).toBe(composed("ring-offset-2"));
  });

  it("leaves out the registration of a resolved property that a utility of a kept composition brought", () => {
    // `divide-y` reads the border style `border` sets in another rule, so
    // that composition stays; its own reverse flag resolves.
    const { css } = plain("divide-y border");
    expect(css).toContain("border-top-width: 0px;");
    expect(css).toContain("@property --tw-border-style");
    expect(css).not.toContain("--tw-divide-y-reverse");
  });

  it("writes a resolved value as a person would, and leaves an inexact division a calculation", () => {
    expect(asWritten("boxShadow", "0 0 #0000, 0 0 #0000")).toBe("none");
    expect(
      asWritten(
        "boxShadow",
        "0 0 #0000, inset 0 0 0 calc(1px + 0px) red, 0 0 #0000 !important",
      ),
    ).toBe("inset 0 0 0 1px red !important");
    // A layer that draws is kept, whatever it looks like.
    expect(asWritten("boxShadow", "0 0 0 0px currentcolor, 0 0 #0000")).toBe(
      "0 0 0 0px currentcolor",
    );
    expect(asWritten("translate", "calc(calc(1 / 2 * 100%) * -1) 0")).toBe(
      "-50% 0",
    );
    expect(asWritten("lineHeight", "calc(1.25 / 0.875)")).toBe(
      "calc(1.25 / 0.875)",
    );
    expect(asWritten("width", "calc(100% - 2px)")).toBe("calc(100% - 2px)");
    expect(asWritten("width", "calc(var(--gap) * 2)")).toBe(
      "calc(var(--gap) * 2)",
    );
    expect(asWritten("transform", "rotateX(0deg) skewX(6deg)")).toBe(
      "skewX(6deg)",
    );
    expect(asWritten("transform", "rotateX(0deg)")).toBe("rotateX(0deg)");
  });

  it("reads a rule that styles another element from its selector", () => {
    expect(keyStylesElement("&:hover")).toBe(true);
    expect(keyStylesElement(":is(:where(.group):hover &)")).toBe(true);
    expect(keyStylesElement("@media (width >= 48rem)")).toBe(true);
    expect(keyStylesElement(":where(& > :not(:last-child))")).toBe(false);
    expect(keyStylesElement("& > *")).toBe(false);
    expect(keyStylesElement("& svg")).toBe(false);
  });

  it("does not resolve a property that inherits, or a value with nothing to fall back on", () => {
    const rules = [
      '@property --own {\n  syntax: "*";\n  inherits: true;\n}',
      '@property --bare {\n  syntax: "*";\n  inherits: false;\n}',
      '@property --set {\n  syntax: "*";\n  inherits: false;\n  initial-value: 1px;\n}',
    ];
    const style = {
      "--own": "2px",
      width: "var(--own)",
      height: "var(--bare)",
      margin: "var(--set) var(--bare, 3px) var(--other, var(--set))",
    } as NestedStyleObject;
    const [resolved] = resolveComposition([{ style, rules }], () => false);
    expect(resolved.style).toEqual({
      "--own": "2px",
      width: "var(--own)",
      height: "var(--bare)",
      margin: "var(--set) var(--bare, 3px) var(--other, var(--set))",
    });
    // Without the declaration that cannot resolve, the rest of the group does.
    const { height: _height, ...rest } = style as Record<string, string>;
    const [partial] = resolveComposition(
      [{ style: rest as NestedStyleObject, rules }],
      () => false,
    );
    expect(partial.style).toEqual({
      "--own": "2px",
      width: "var(--own)",
      margin: "1px 3px var(--other, 1px)",
    });
    expect(partial.rules).toEqual([rules[0]]);
    // Something outside the element holding the property keeps it.
    expect(
      resolveComposition(
        [{ style: rest as NestedStyleObject, rules }],
        (property) => property === "--set",
      )[0].style,
    ).toEqual(rest);
  });
});

describe("classSource: utilities read from class", () => {
  const html = (
    template: Template,
    options: TailwindOptions,
    extensions: "naming" | "none" = "none",
  ): { css: string; markup: string; warnings: string[] } => {
    const result = process(template, {
      extensions: [
        ...(extensions === "naming" ? [naming()] : []),
        tailwind(options),
      ],
      styling: { placement: "separate-file" },
    });
    return {
      css:
        result.files.find((file) => file.path.endsWith(".css"))?.content ?? "",
      markup:
        result.files.find((file) => file.path.endsWith(".html"))?.content ?? "",
      warnings: result.warnings.map((warning) => warning.message),
    };
  };
  const card: Template = {
    type: "component",
    name: "Card",
    props: { size: { type: "'small' | 'large'", default: "small" } },
    children: [
      {
        type: "element",
        tag: "div",
        attributes: { class: "card p-4 bg-primary peer not-a-utility" },
        extensions: { tailwind: { classes: "text-sm" } },
        conditionalAttributes: [
          {
            condition: "size === 'large'",
            attributes: { class: "card--large p-8 hover:underline" },
          },
        ],
        children: [{ type: "slot" }],
      },
    ],
  };

  it("takes a compiler, under every output", () => {
    for (const output of ["classes", "styles", "apply"] as const) {
      expect(() => tailwind({ output, classSource: true })).toThrow(
        /classSource.*only the installed tailwindcss tells a utility/,
      );
    }
    expect(() => tailwind({ classSource: true, compiler })).not.toThrow();
  });

  it("is an error under an output that converts nothing, for a compiler loaded with preflightReset", () => {
    for (const output of ["classes", "apply"] as const) {
      expect(() => tailwind({ output, compiler: resetCompiler })).toThrow(
        new RegExp(
          `was given a compiler loaded with preflightReset, which resets the elements of utilities converted to CSS and does nothing under output: '${output}'`,
        ),
      );
    }
    expect(() =>
      tailwind({ output: "styles", compiler: resetCompiler }),
    ).not.toThrow();
  });

  it("keeps the classes listed in except the author's, and takes a list of names only", () => {
    const template: Template = {
      type: "component",
      name: "Layout",
      children: [
        {
          type: "element",
          tag: "div",
          attributes: { class: "container grid p-4" },
          conditionalAttributes: [
            {
              condition: "wide",
              attributes: { class: "container--wide grid" },
            },
          ],
        },
      ],
      props: { wide: { type: "boolean", default: false } },
    };
    const { css, markup, warnings } = html(template, {
      output: "styles",
      compiler,
      classSource: { except: ["container", "grid"] },
    });
    expect(markup).toContain('class="container grid"');
    expect(markup).toContain('class="container--wide grid"');
    expect(css).toMatch(
      /^\.container \{\s*padding: calc\(0\.25rem \* 4\);\s*\}\s*$/,
    );
    expect(warnings).toEqual([]);
    for (const classSource of [{ except: "container" }, { only: [] }, "all"]) {
      expect(() =>
        tailwind({ compiler, classSource: classSource as never }),
      ).toThrow(
        /classSource.*takes true, false or an object with a list of the classes that stay the author's/,
      );
    }
    expect(() => tailwind({ classSource: { except: [] } })).toThrow(
      /only the installed tailwindcss tells a utility/,
    );
    expect(() => tailwind({ classSource: false })).not.toThrow();
  });

  it("warns once per component when a common class name on a node with no other class was read as a utility", () => {
    const template: Template = {
      type: "component",
      name: "Layout",
      children: [
        {
          type: "element",
          tag: "div",
          attributes: { class: "container p-4" },
          children: [
            { type: "element", tag: "div", attributes: { class: "grid" } },
            // A node with a class of its own is selected by that class.
            {
              type: "element",
              tag: "div",
              attributes: { class: "row hidden" },
            },
          ],
        },
      ],
    };
    for (const output of ["styles", "classes"] as const) {
      expect(
        html(template, { output, compiler, classSource: true }).warnings,
      ).toEqual([
        "classSource read 'container', 'grid' as Tailwind utilities, on a node with no other class of its own. The names are also common for a component's own class: if one is the node's name, list it in classSource.except (classSource: { except: ['container'] }) and it stays a class",
      ]);
    }
    expect(
      html(template, {
        output: "styles",
        compiler,
        classSource: { except: ["container", "grid"] },
      }).warnings,
    ).toEqual([]);
  });

  it("is an error for two entries whose utilities would share the rule of one class", () => {
    const template = (second: string): Template => ({
      type: "component",
      name: "Card",
      props: {
        open: { type: "boolean", default: false },
        wide: { type: "boolean", default: false },
      },
      children: [
        {
          type: "element",
          tag: "div",
          attributes: { class: "card" },
          conditionalAttributes: [
            { condition: "open", attributes: { class: "on p-8" } },
            { condition: "wide", attributes: { class: second } },
          ],
        },
      ],
    });
    const options = { output: "styles", compiler, classSource: true } as const;
    expect(() => html(template("on m-2"), options)).toThrow(
      /The conditionalAttributes entries for 'open' \(conditionalAttributes\[0\]\) and for 'wide' both turn on the class 'on', and 'tailwind' writes the classes it takes from each \(here 'm-2'\) as the rule of that class.*Give each entry a class of its own, or write the conditions as arms of the node's variants.*conditionalAttributes\[1\]/s,
    );
    expect(() => html(template("on p-8"), options)).not.toThrow();
    expect(() => html(template("wide m-2"), options)).not.toThrow();
    // As classes nothing is written as a rule.
    expect(() =>
      html(template("on m-2"), { compiler, classSource: true }),
    ).not.toThrow();
  });

  it("reads nothing without the option", () => {
    const { css, markup, warnings } = html(card, {
      output: "styles",
      compiler,
    });
    expect(markup).toContain('class="card p-4 bg-primary peer not-a-utility"');
    expect(css).not.toContain("background-color");
    expect(warnings.join("\n")).toContain(
      "Tailwind utilities in conditionalAttributes are not converted under output: 'styles'",
    );
  });

  it("converts the utilities of class and of a conditional entry, and leaves every other class", () => {
    const { css, markup, warnings } = html(card, {
      output: "styles",
      compiler,
      classSource: true,
    });
    // The marker and the classes Tailwind does not know stay the author's.
    expect(markup).toContain('class="card peer not-a-utility"');
    expect(markup).toContain(
      `<!-- if size === 'large': class="card--large" -->`,
    );
    expect(css).toMatch(
      /\.card \{\s*background-color: var\(--color-primary\);\s*padding: calc\(0\.25rem \* 4\);\s*font-size: [^}]*\}/,
    );
    // The entry's utilities are the rule of its remaining class.
    expect(css).toMatch(/\.card--large \{\s*padding: calc\(0\.25rem \* 8\);/);
    expect(css).toMatch(
      /\.card--large:hover \{\s*text-decoration-line: underline;/,
    );
    expect(warnings).toEqual([]);
  });

  it("gives the same stylesheet as the utilities written in the extension block and on a variant arm", () => {
    const written: Template = {
      type: "component",
      name: "Card",
      props: { size: { type: "'small' | 'large'", default: "small" } },
      children: [
        {
          type: "element",
          tag: "div",
          attributes: { class: "card peer not-a-utility" },
          extensions: { tailwind: { classes: "p-4 bg-primary text-sm" } },
          variants: [
            {
              condition: "size === 'large'",
              class: "card--large",
              extensions: { tailwind: { classes: "p-8 hover:underline" } },
            },
          ],
          children: [{ type: "slot" }],
        },
      ],
    };
    expect(
      html(card, { output: "styles", compiler, classSource: true }).css,
    ).toBe(html(written, { output: "styles", compiler }).css);
  });

  it("writes them ahead of the block's utilities, in written order, under output apply", () => {
    const result = process(card, {
      extensions: [
        target(),
        tailwind({ output: "apply", compiler, classSource: true }),
      ],
      styling: { placement: "separate-file" },
    });
    const css = result.files.find((file) =>
      file.path.endsWith(".css"),
    )!.content;
    expect(css).toContain("@apply p-4 bg-primary text-sm;");
    expect(css).toMatch(/\.card--large \{\s*@apply p-8 hover:underline;/);
    expect(result.files.find((file) => file.path === "markup")!.content).toBe(
      `["card","peer","not-a-utility"]\nsize === 'large' ? ["card--large"]`,
    );
  });

  it("changes no output under output classes without a class merge function", () => {
    for (const scripted of [[], [target()]]) {
      const build = (options: TailwindOptions) =>
        process(card, {
          extensions: [...scripted, tailwind(options)],
          styling: { placement: "separate-file" },
        });
      const without = build({});
      const read = build({ compiler, classSource: true });
      expect(read.files).toEqual(without.files);
      expect(read.warnings).toEqual(without.warnings);
    }
  });

  it("makes them arguments of the class merge function, a conditional entry's included", () => {
    const classMerge = { importSource: "tailwind-merge", name: "twMerge" };
    const argumentsOf = (options: TailwindOptions): string[] | undefined => {
      const { component } = applyStylingExtensions(
        normalizeTemplate(card, "Card"),
        [tailwind({ classMerge, ...options })],
      );
      const binding = component.classListFunctions?.get(
        component.children[0] as ElementNode,
      );
      return binding === undefined ? undefined : [...binding.classes];
    };
    // Without the option only the block's utility is the extension's.
    expect(argumentsOf({})).toEqual(["text-sm"]);
    expect(argumentsOf({ compiler, classSource: true })).toEqual([
      "p-4",
      "bg-primary",
      "p-8",
      "hover:underline",
      "text-sm",
    ]);
  });

  it("warns about an entry's utility Tailwind would not apply over the node's, as for an arm", () => {
    // Tailwind writes `p-4` after `p-2`, so the entry's `p-2` never applies.
    const template: Template = {
      type: "component",
      name: "Card",
      props: { size: { type: "'small' | 'large'", default: "large" } },
      children: [
        {
          type: "element",
          tag: "div",
          attributes: { class: "card p-4" },
          conditionalAttributes: [
            {
              condition: "size === 'small'",
              attributes: { class: "card--small p-2" },
            },
          ],
        },
      ],
    };
    const { warnings } = html(template, { compiler, classSource: true });
    expect(warnings).toHaveLength(1);
    // Named as the author wrote it, with which class applies in each build.
    expect(warnings[0]).toBe(
      "This build writes the utilities as classes (output: 'classes'), and the same template built as rules (output: 'styles' or 'apply') renders differently, since a class list has no cascade and Tailwind orders utilities by variant and by property, not by condition: 'p-2' of the conditionalAttributes entry for 'size === 'small'' and 'p-4' of the node (padding): as rules 'p-2' applies, its rule following the other's; as classes 'p-4' applies, which Tailwind's stylesheet writes after it. For one result in every build, take the overridden utility off the node and write it under the conditions it is meant for",
    );
    // The build as rules says the same of itself.
    const asRules = html(template, {
      output: "styles",
      compiler,
      classSource: true,
    }).warnings;
    expect(asRules).toHaveLength(1);
    expect(asRules[0]).toContain(
      "This build writes the utilities as rules (output: 'styles' or 'apply'), and the same template built as classes (output: 'classes') renders differently",
    );
    expect(asRules[0]).toContain(
      "as rules 'p-2' applies, its rule following the other's; as classes 'p-4' applies",
    );
    expect(html(template, {}).warnings).toEqual([]);
    expect(html(card, { compiler, classSource: true }).warnings).toEqual([]);
  });

  it("never reads a class expression, and keeps the warning about utilities in one", () => {
    const template: Template = {
      type: "component",
      name: "Card",
      props: { wide: { type: "boolean", default: false } },
      children: [
        {
          type: "element",
          tag: "div",
          attributes: {
            class: [
              "card",
              "p-4",
              { $expression: "wide ? 'w-full' : 'w-auto'" },
            ],
          },
        },
      ],
    };
    const { css, warnings } = html(template, {
      output: "styles",
      compiler,
      classSource: true,
    });
    expect(css).toContain("padding: calc(0.25rem * 4);");
    expect(css).not.toContain("width");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(
      "Tailwind utilities in a class expression are not converted under output: 'styles'",
    );
  });

  it("carries the rule of an entry of only utilities built as css on a marker the entry sets", () => {
    const template: Template = {
      type: "component",
      name: "Card",
      props: {
        wide: { type: "boolean", default: false },
        tall: { type: "boolean", default: false },
      },
      children: [
        {
          type: "element",
          tag: "div",
          attributes: { class: "card" },
          conditionalAttributes: [
            {
              condition: "wide",
              attributes: { class: "w-full p-8", "aria-expanded": "true" },
            },
            { condition: "tall", attributes: { class: "h-96" } },
          ],
        },
      ],
    };
    const styles = html(template, {
      output: "styles",
      compiler,
      classSource: true,
    });
    expect(styles.css).toBe(
      [
        '[data-jte-card-0="Card"] {',
        "  width: 100%;",
        "  padding: calc(0.25rem * 8);",
        "}",
        "",
        '[data-jte-card-1="Card"] {',
        "  height: calc(0.25rem * 96);",
        "}",
        "",
      ].join("\n"),
    );
    // Each entry sets its own marker under its condition, beside its other
    // attributes; the node keeps its class.
    expect(styles.markup).toContain(
      '<!-- if wide: aria-expanded="true" data-jte-card-0="Card" -->' +
        '<!-- if tall: data-jte-card-1="Card" -->' +
        '<div class="card"></div>',
    );
    expect(styles.warnings).toEqual([]);
    // As classes the entry needs no rule, and no marker.
    const classes = html(template, { compiler, classSource: true }).markup;
    expect(classes).toContain(
      `<!-- if wide: class="w-full p-8" aria-expanded="true" -->`,
    );
    expect(classes).not.toContain("data-jte-node");
  });

  it("is an error for a recognized utility in an entry that has a style of its own", () => {
    const template: Template = {
      type: "component",
      name: "Card",
      props: { wide: { type: "boolean", default: false } },
      children: [
        {
          type: "element",
          tag: "div",
          attributes: { class: "card" },
          conditionalAttributes: [
            {
              condition: "wide",
              attributes: { class: "card--wide p-8", style: { color: "red" } },
            },
          ],
        },
      ],
    };
    // The error is the entry's, at the entry's path.
    expect(() =>
      html(template, { output: "styles", compiler, classSource: true }),
    ).toThrow(
      /Cannot read the Tailwind utility 'p-8' of the conditionalAttributes entry for 'wide' as a style source: the entry has a style of its own.*children\[0\]\.conditionalAttributes\[0\]/s,
    );
  });

  it("is an error for a recognized utility a naming extension gives the node too", () => {
    const template: Template = {
      type: "component",
      name: "Grid",
      children: [
        {
          type: "element",
          tag: "div",
          naming: {},
          attributes: { class: "grid gap-4" },
        },
      ],
    };
    for (const output of ["classes", "styles"] as const) {
      expect(() =>
        html(template, { output, compiler, classSource: true }, "naming"),
      ).toThrow(
        /The class 'grid' is written on the node and taken by 'tailwind' as a class of its own, and 'naming' gives the node a class of the same name/,
      );
    }
    // Without the option the written class is the author's, as it was.
    expect(() =>
      html(template, { output: "styles", compiler }, "naming"),
    ).not.toThrow();
  });

  it("is an error for a recognized utility a style of the node or of an ancestor names in a selector", () => {
    const own: Template = {
      type: "component",
      name: "Layout",
      children: [
        {
          type: "element",
          tag: "div",
          attributes: {
            class: "layout container",
            style: { "&.container": { maxWidth: "60rem" } },
          },
        },
      ],
    };
    expect(() =>
      html(own, { output: "styles", compiler, classSource: true }),
    ).toThrow(
      /Cannot tell whether the class 'container' is a Tailwind utility or a class of the component's own: the installed Tailwind recognizes it as a utility, and the selector '&\.container' of the node's style styles it as a class\. If it is the component's own class, list it in classSource\.except \(classSource: \{ except: \['container'\] \}\) and it stays a class; if the utility is meant, give the class that selector styles another name/,
    );
    const ancestor: Template = {
      type: "component",
      name: "Layout",
      children: [
        {
          type: "element",
          tag: "div",
          attributes: {
            class: "layout",
            style: { "& .grid": { gap: "1rem" } },
          },
          children: [
            { type: "element", tag: "div", attributes: { class: "grid" } },
          ],
        },
      ],
    };
    expect(() => html(ancestor, { compiler, classSource: true })).toThrow(
      /Cannot tell whether the class 'grid' is a Tailwind utility.*the selector '& \.grid' of an ancestor's style/,
    );
  });

  it("resolves compositions and resets the node with the other options", () => {
    const { css, markup } = html(
      {
        type: "component",
        name: "Card",
        children: [
          {
            type: "element",
            tag: "button",
            attributes: { class: "card shadow-sm ring-1 rounded-md" },
          },
        ],
      },
      {
        output: "styles",
        compiler: resetCompiler,
        classSource: true,
        plainComposition: true,
      },
    );
    expect(markup).toContain('<button class="card">');
    expect(css).not.toContain("--tw-");
    expect(css).toMatch(
      /\.card \{\s*border-radius: 0\.375rem;\s*box-shadow: 0 0 0 1px currentcolor, 0 1px 3px 0 /,
    );
    expect(css).toMatch(
      /@layer base\.reset \{\s*\.card \{[^}]*appearance: button;/,
    );
  });
});
