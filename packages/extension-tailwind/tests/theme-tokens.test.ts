import { process } from "@js-template-engine/core";
import type { Template } from "@js-template-engine/types";
import { beforeAll, describe, expect, it } from "vitest";

import {
  loadTailwindCompiler,
  type TailwindCompiler,
} from "../src/compiler/load-tailwind-compiler";
import { convertStyleToUtilities } from "../src/conversion/from-styles";
import { TAILWIND_FUNCTIONAL_ROOTS } from "../src/conversion/tailwind-utilities";
import {
  defaultThemeUtility,
  themeUtilitiesOf,
} from "../src/conversion/theme-tokens";
import { tailwind } from "../src/tailwind-extension";
import { tailwindStylesheet } from "./support/real-tailwind";

function fail(message: string): never {
  throw new Error(message);
}

function classesFor(style: Record<string, unknown>): string[] {
  return convertStyleToUtilities(style as never, fail).classes;
}

/** The component as the html output writes it. */
function rendered(
  template: Template,
  options: Parameters<typeof tailwind>[0],
): string {
  return process(template, {
    extensions: [tailwind(options)],
  }).files[0].content;
}

function element(style: Record<string, unknown>): Template {
  return {
    type: "component",
    name: "Box",
    children: [{ type: "element", tag: "div", attributes: { style } }],
  } as never;
}

/**
 * The declarations of the one rule a utility compiles to in a Tailwind
 * build with the default theme, a `--tw-*` property repeating the value
 * beside it left out, as the generated tables read a utility.
 */
async function declarationsOf(utility: string): Promise<string> {
  const css = await tailwindStylesheet([utility]);
  const selector = `.${utility.replace(/[.:/[\]()]/g, "\\$&")}`;
  const start = css.indexOf(`${selector} {`);
  if (start === -1) {
    return "";
  }
  const declarations = css
    .slice(css.indexOf("{", start) + 1, css.indexOf("}", start))
    .split(";")
    .map((declaration) => declaration.trim().replace(/\s+/g, " "))
    .filter((declaration) => declaration !== "");
  const valueOf = (declaration: string): string =>
    declaration.slice(declaration.indexOf(":") + 1).trim();
  return declarations
    .filter(
      (declaration) =>
        !(
          declaration.startsWith("--tw-") &&
          declarations.some(
            (other) =>
              !other.startsWith("--") &&
              valueOf(other) === valueOf(declaration),
          )
        ),
    )
    .map((declaration) => `${declaration};`)
    .join(" ");
}

describe("theme variables of the default theme", () => {
  it.each([
    ["backgroundColor", "var(--color-zinc-900)", "bg-zinc-900"],
    ["color", "var(--color-zinc-900)", "text-zinc-900"],
    ["borderColor", "var(--color-zinc-900)", "border-zinc-900"],
    ["borderTopColor", "var(--color-red-500)", "border-t-red-500"],
    ["outlineColor", "var(--color-white)", "outline-white"],
    ["borderRadius", "var(--radius-md)", "rounded-md"],
    ["borderTopLeftRadius", "var(--radius-lg)", "rounded-tl-lg"],
    ["fontFamily", "var(--font-mono)", "font-mono"],
    ["fontWeight", "var(--font-weight-bold)", "font-bold"],
    ["letterSpacing", "var(--tracking-tight)", "tracking-tight"],
    ["lineHeight", "var(--leading-relaxed)", "leading-relaxed"],
    ["maxWidth", "var(--container-md)", "max-w-md"],
    ["maxWidth", "var(--breakpoint-lg)", "max-w-screen-lg"],
    ["transitionTimingFunction", "var(--ease-in-out)", "ease-in-out"],
    ["animation", "var(--animate-spin)", "animate-spin"],
    ["aspectRatio", "var(--aspect-video)", "aspect-video"],
    ["padding", "calc(var(--spacing) * 4)", "p-4"],
    ["paddingInline", "calc(var(--spacing)*2.5)", "px-2.5"],
    ["marginTop", "calc(var(--spacing) * -2)", "-mt-2"],
    ["width", "var(--spacing)", "w-1"],
  ])("writes %s: %s as %s", (property, value, utility) => {
    expect(classesFor({ [property]: value })).toEqual([utility]);
  });

  it("writes only utilities that declare exactly the authored declaration in a Tailwind build", async () => {
    const authored: Array<[string, string]> = [
      ["background-color", "var(--color-zinc-900)"],
      ["border-radius", "var(--radius-md)"],
      ["font-family", "var(--font-sans)"],
      ["font-weight", "var(--font-weight-semibold)"],
      ["max-width", "var(--breakpoint-sm)"],
      ["padding", "calc(var(--spacing) * 4)"],
      ["margin-top", "calc(var(--spacing) * -2)"],
      ["width", "var(--spacing)"],
    ];
    for (const [property, value] of authored) {
      const utility = defaultThemeUtility(property, value)?.utility as string;
      expect(await declarationsOf(utility)).toContain(`${property}: ${value};`);
    }
  });

  it("writes a multiple of the spacing unit for every root that takes one, as Tailwind does", async () => {
    for (const [root, definition] of Object.entries(
      TAILWIND_FUNCTIONAL_ROOTS,
    )) {
      if (definition.spacing === undefined) {
        continue;
      }
      const values = [
        "var(--spacing)",
        "calc(var(--spacing) * 0.5)",
        "calc(var(--spacing) * 7)",
        ...(definition.spacing === "signed"
          ? ["calc(var(--spacing) * -1)", "calc(var(--spacing) * -3)"]
          : []),
      ];
      for (const value of values) {
        const utility = defaultThemeUtility(definition.property, value)
          ?.utility as string;
        expect(utility, `${root} ${value}`).toMatch(new RegExp(`^-?${root}-`));
        expect(await declarationsOf(utility), utility).toBe(
          `${definition.property}: ${value};`,
        );
      }
    }
  });

  it("converts a hover key to the variant of the token's utility", () => {
    expect(
      classesFor({
        backgroundColor: "var(--color-zinc-900)",
        ":hover": { backgroundColor: "var(--color-zinc-700)" },
      }),
    ).toEqual(["bg-zinc-900", "hover:bg-zinc-700"]);
  });

  it("keeps !important as the trailing !", () => {
    expect(
      classesFor({ backgroundColor: "var(--color-zinc-900) !important" }),
    ).toEqual(["bg-zinc-900!"]);
  });

  it("converts the style of a variant arm", () => {
    const html = rendered(
      {
        type: "component",
        name: "Button",
        props: { tone: { type: "'plain' | 'strong'", default: "plain" } },
        children: [
          {
            type: "element",
            tag: "button",
            attributes: {
              style: { backgroundColor: "var(--color-zinc-100)" },
            },
            variants: [
              {
                prop: "tone",
                values: {
                  strong: {
                    style: { backgroundColor: "var(--color-zinc-900)" },
                  },
                },
              },
            ],
          },
        ],
      } as never,
      { convertStyles: true },
    );
    expect(html).toContain("bg-zinc-100");
    expect(html).toContain("bg-zinc-900");
    expect(html).not.toContain("[var(");
  });

  it.each([
    // No variable of the default theme.
    ["backgroundColor", "var(--color-primary)", "bg-[var(--color-primary)]"],
    // A fallback is no part of the utility's declaration.
    [
      "backgroundColor",
      "var(--color-zinc-900, #000)",
      "bg-[var(--color-zinc-900,_#000)]",
    ],
    // A variable of another namespace than the property's utility reads.
    ["color", "var(--radius-md)", "text-[var(--radius-md)]"],
    // text-sm declares a line height too; shadow-md composes its layers.
    ["fontSize", "var(--text-sm)", "text-[length:var(--text-sm)]"],
    ["boxShadow", "var(--shadow-md)", "[box-shadow:var(--shadow-md)]"],
    // A rounded-t-* utility declares two corners.
    [
      "borderTopLeftRadius",
      "var(--color-zinc-900)",
      "rounded-tl-[var(--color-zinc-900)]",
    ],
    // p-1 writes var(--spacing), p-0 writes 0px.
    ["padding", "calc(var(--spacing) * 1)", "p-[calc(var(--spacing)_*_1)]"],
    ["padding", "calc(var(--spacing) * 0)", "p-[calc(var(--spacing)_*_0)]"],
    ["padding", "calc(var(--spacing) * 0.3)", "p-[calc(var(--spacing)_*_0.3)]"],
    // A non-negative root has no negative utility.
    [
      "paddingTop",
      "calc(var(--spacing) * -2)",
      "pt-[calc(var(--spacing)_*_-2)]",
    ],
  ])("keeps %s: %s an arbitrary value", (property, value, utility) => {
    expect(classesFor({ [property]: value })).toEqual([utility]);
  });
});

const KIT_THEME = `
@theme {
  --color-primary: #123456;
  --radius-card: 12px;
  --spacing-gutter: 1.25rem;
  --color-zinc-900: #18181b;
}
@theme inline {
  --color-accent: var(--accent);
  --font-display: var(--display-font);
}
`;

describe("theme variables of a kit's theme, with a compiler", () => {
  let compiler: TailwindCompiler;
  beforeAll(async () => {
    compiler = await loadTailwindCompiler({ themeCss: KIT_THEME });
  });

  const classes = (style: Record<string, unknown>): string[] =>
    convertStyleToUtilities(style as never, fail, {
      themeUtilities: themeUtilitiesOf((property, value) =>
        compiler.themeUtility?.(property, value, { kitTheme: true }),
      ),
    }).classes;

  it.each([
    ["backgroundColor", "var(--color-primary)", "bg-primary"],
    ["color", "var(--color-primary)", "text-primary"],
    ["borderColor", "var(--color-primary)", "border-primary"],
    ["borderRadius", "var(--radius-card)", "rounded-card"],
    ["padding", "var(--spacing-gutter)", "p-gutter"],
    // Declared again by the kit, without inline: still a reference.
    ["backgroundColor", "var(--color-zinc-900)", "bg-zinc-900"],
    // Left as the default theme has it.
    ["backgroundColor", "var(--color-zinc-700)", "bg-zinc-700"],
    ["padding", "calc(var(--spacing) * 4)", "p-4"],
    // @theme inline: the utility declares the inlined value.
    ["backgroundColor", "var(--accent)", "bg-accent"],
    ["fontFamily", "var(--display-font)", "font-display"],
  ])("writes %s: %s as %s", (property, value, utility) => {
    expect(
      compiler.themeUtility?.(toKebab(property), value, { kitTheme: true }),
    ).toBe(utility);
    expect(classes({ [property]: value })).toEqual([utility]);
  });

  it.each([
    // An inline variable's utility does not declare the variable.
    ["backgroundColor", "var(--color-accent)", "bg-[var(--color-accent)]"],
    // A variable neither theme declares.
    [
      "backgroundColor",
      "var(--color-secondary)",
      "bg-[var(--color-secondary)]",
    ],
    ["backgroundColor", "var(--primary)", "bg-[var(--primary)]"],
  ])("keeps %s: %s an arbitrary value", (property, value, utility) => {
    expect(classes({ [property]: value })).toEqual([utility]);
  });

  it.each([
    // The kit gives the utility another variable to read.
    ["@theme { --spacing-md: 1rem; }", "max-width", "var(--container-md)"],
    ["@theme { --spacing-md: 1rem; }", "width", "var(--container-md)"],
    ["@theme { --spacing-4: 1.5rem; }", "padding", "calc(var(--spacing) * 4)"],
    [
      "@theme { --background-color-zinc-900: red; }",
      "background-color",
      "var(--color-zinc-900)",
    ],
    ["@theme { --text-color-red-500: blue; }", "color", "var(--color-red-500)"],
  ])(
    "keeps a default variable an arbitrary value where %s makes its utility declare another",
    async (themeCss, property, value) => {
      const shadowed = await loadTailwindCompiler({ themeCss });
      expect(
        shadowed.themeUtility?.(property, value, { kitTheme: true }),
      ).toBeUndefined();
      // Without the shadowing variable the same declaration resolves.
      expect(
        compiler.themeUtility?.(property, value, { kitTheme: true }),
      ).toBeDefined();
    },
  );

  it("still resolves a default utility the kit's theme leaves reading its variable", async () => {
    const other = await loadTailwindCompiler({
      themeCss: "@theme { --spacing: 0.3rem; --container-md: 50rem; }",
    });
    expect(
      other.themeUtility?.("padding", "calc(var(--spacing) * 4)", {
        kitTheme: true,
      }),
    ).toBe("p-4");
    expect(
      other.themeUtility?.("padding", "var(--spacing)", { kitTheme: true }),
    ).toBe("p-1");
    expect(
      other.themeUtility?.("max-width", "var(--container-md)", {
        kitTheme: true,
      }),
    ).toBe("max-w-md");
    expect(
      other.themeUtility?.("margin-top", "calc(var(--spacing) * -2)", {
        kitTheme: true,
      }),
    ).toBe("-mt-2");
  });

  it("reads whitespace inside var() the same way with and without a compiler", () => {
    expect(classesFor({ backgroundColor: "var( --color-zinc-900 )" })).toEqual([
      "bg-zinc-900",
    ]);
    expect(classes({ backgroundColor: "var( --color-primary )" })).toEqual([
      "bg-primary",
    ]);
    expect(classes({ backgroundColor: "var( --accent )" })).toEqual([
      "bg-accent",
    ]);
  });

  it("keeps a default variable the kit's theme removes an arbitrary value", async () => {
    const cleared = await loadTailwindCompiler({
      themeCss: "@theme { --color-*: initial; --color-primary: #123456; }",
    });
    expect(
      cleared.themeUtility?.("background-color", "var(--color-zinc-900)", {
        kitTheme: true,
      }),
    ).toBeUndefined();
    expect(
      cleared.themeUtility?.("background-color", "var(--color-primary)", {
        kitTheme: true,
      }),
    ).toBe("bg-primary");
  });

  it("keeps a default variable the kit's theme declares inline an arbitrary value", async () => {
    const inlined = await loadTailwindCompiler({
      themeCss: "@theme inline { --color-zinc-900: #18181b; }",
    });
    expect(
      inlined.themeUtility?.("background-color", "var(--color-zinc-900)", {
        kitTheme: true,
      }),
    ).toBeUndefined();
  });

  it("converts through tailwind({ convertStyles, compiler, themeShared }) under output: 'classes', a hover key and a variant arm included", () => {
    const html = rendered(
      {
        type: "component",
        name: "Button",
        props: { tone: { type: "'plain' | 'strong'", default: "plain" } },
        children: [
          {
            type: "element",
            tag: "button",
            attributes: {
              style: {
                backgroundColor: "var(--color-primary)",
                borderRadius: "var(--radius-card)",
                ":hover": { backgroundColor: "var(--accent)" },
              },
            },
            variants: [
              {
                prop: "tone",
                values: {
                  strong: { style: { color: "var(--color-primary)" } },
                },
              },
            ],
          },
        ],
      } as never,
      { convertStyles: true, compiler, themeShared: true },
    );
    expect(html).toContain("bg-primary rounded-card hover:bg-accent");
    expect(html).toContain("text-primary");
    expect(html).not.toContain("[var(");
  });

  it("resolves the default theme's variables alone unless asked for the kit theme's", () => {
    expect(
      compiler.themeUtility?.("background-color", "var(--color-primary)"),
    ).toBeUndefined();
    expect(
      compiler.themeUtility?.("background-color", "var(--color-zinc-700)"),
    ).toBe("bg-zinc-700");
  });

  it("keeps the kit theme's variables arbitrary values unless the theme is shared", () => {
    const html = rendered(
      element({
        backgroundColor: "var(--color-primary)",
        color: "var(--color-zinc-700)",
        ":hover": { backgroundColor: "var(--accent)" },
      }),
      { convertStyles: true, compiler },
    );
    expect(html).toContain(
      "bg-[var(--color-primary)] text-zinc-700 hover:bg-[var(--accent)]",
    );
    expect(
      compiler.themeUtility?.("background-color", "var(--color-primary)", {
        kitTheme: false,
      }),
    ).toBeUndefined();
    // The default theme's variables are still checked against the theme.
    expect(
      compiler.themeUtility?.("background-color", "var(--color-zinc-700)", {
        kitTheme: false,
      }),
    ).toBe("bg-zinc-700");
  });

  it("converts through the default theme alone without a compiler", () => {
    const html = rendered(
      element({ backgroundColor: "var(--color-primary)" }),
      { convertStyles: true },
    );
    expect(html).toContain("bg-[var(--color-primary)]");
  });
});

function toKebab(property: string): string {
  return property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}
