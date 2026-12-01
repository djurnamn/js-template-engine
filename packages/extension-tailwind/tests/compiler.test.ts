import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { process } from "@js-template-engine/core";
import type { Template } from "@js-template-engine/types";
import { beforeAll, describe, expect, it } from "vitest";

import {
  loadTailwindCompiler,
  type TailwindCompiler,
} from "../src/compiler/load-tailwind-compiler";
import { astToCss, topLevelStatements } from "../src/compiler/css-text";
import { appendInOrder } from "../src/conversion/convert";
import { tailwind } from "../src/tailwind-extension";

const THEME = [
  "@theme {",
  "  --color-primary: #123456;",
  "  --animate-wiggle: wiggle 1s ease-in-out infinite;",
  "  @keyframes wiggle {",
  "    50% { rotate: 3deg; }",
  "  }",
  "}",
  ":root { --radius: 0.5rem; }",
  ".dark { --radius: 0.25rem; }",
  "@layer base { body { color: var(--color-primary); } }",
].join("\n");

function template(...classLists: string[][]): Template {
  return {
    type: "component",
    name: "Probe",
    children: classLists.map((classes, index) => ({
      type: "element" as const,
      tag: "div",
      attributes: { class: [`probe-${index}`] },
      extensions: { tailwind: { classes } },
    })),
  };
}

function render(compiler: TailwindCompiler, ...classLists: string[][]): string {
  return process(template(...classLists), {
    extensions: [tailwind({ output: "styles", compiler })],
  }).files[0].content;
}

let compiler: TailwindCompiler;
let darkCompiler: TailwindCompiler;

beforeAll(async () => {
  compiler = await loadTailwindCompiler({ themeCss: THEME });
  darkCompiler = await loadTailwindCompiler({
    themeCss: THEME,
    darkSelector: ".dark",
  });
});

describe("loadTailwindCompiler", () => {
  it("names the installed tailwindcss version", () => {
    expect(compiler.tailwindVersion).toMatch(/^4\.\d+\.\d+/);
  });

  it("reads the theme from a file, resolving its imports beside it", async () => {
    const base = mkdtempSync(join(tmpdir(), "tailwind-compiler-"));
    mkdirSync(join(base, "styles"));
    writeFileSync(
      join(base, "styles", "tokens.css"),
      '@import "./brand.css";\n@theme { --color-surface: #fafafa; }',
    );
    writeFileSync(
      join(base, "styles", "brand.css"),
      "@theme { --color-brand: #ff0000; }",
    );
    const fromFile = await loadTailwindCompiler({
      base,
      theme: "styles/tokens.css",
    });
    expect(
      fromFile.convertUtilities(["bg-brand", "text-surface"]).style,
    ).toEqual({
      backgroundColor: "var(--color-brand)",
      color: "var(--color-surface)",
    });
  });

  it("puts a reset the theme imports into the theme stylesheet a page loads", async () => {
    const base = mkdtempSync(join(tmpdir(), "tailwind-compiler-"));
    mkdirSync(join(base, "styles"));
    writeFileSync(
      join(base, "styles", "reset.css"),
      [
        "*, ::before, ::after { box-sizing: border-box; border: 0 solid; }",
        "button { background-color: transparent; font: inherit; }",
      ].join("\n"),
    );
    for (const [importLine, layered] of [
      ['@import "./reset.css";', false],
      ['@import "./reset.css" layer(base);', true],
    ] as const) {
      writeFileSync(
        join(base, "styles", "tokens.css"),
        `${importLine}\n@theme { --color-brand: #ff0000; }`,
      );
      const fromFile = await loadTailwindCompiler({
        base,
        theme: "styles/tokens.css",
      });
      // The reset is the theme's own, whatever the components use.
      const unused = fromFile.themeCss();
      expect(unused).toContain("border: 0 solid;");
      expect(unused).toMatch(/button\s*\{\s*background-color: transparent;/);
      fromFile.convertUtilities(["bg-brand"]);
      const css = fromFile.themeCss();
      expect(css).toContain("--color-brand: #ff0000;");
      expect(css).toContain("box-sizing: border-box;");
      expect(css).toMatch(/button\s*\{\s*background-color: transparent;/);
      expect(css.includes("@layer base {")).toBe(layered);
      expect(css).not.toContain("@import");
    }
  });

  it("rejects a theme file that does not exist", async () => {
    await expect(
      loadTailwindCompiler({ base: tmpdir(), theme: "missing/tokens.css" }),
    ).rejects.toThrow(
      /The Tailwind theme stylesheet missing\/tokens\.css does not exist/,
    );
  });

  it("rejects theme and themeCss together", async () => {
    await expect(
      loadTailwindCompiler({ theme: "tokens.css", themeCss: THEME }),
    ).rejects.toThrow(/theme \(a path\) or themeCss \(CSS text\), not both/);
  });

  it("rejects a darkSelector that is no selector", async () => {
    await expect(
      loadTailwindCompiler({ darkSelector: "@media print" }),
    ).rejects.toThrow(/darkSelector \}\) takes a selector/);
  });

  it("rejects a tailwindcss older than the first version with every function it calls", async () => {
    const fake = (version: string, source: string): string => {
      const base = mkdtempSync(join(tmpdir(), "tailwind-version-"));
      const directory = join(base, "node_modules", "tailwindcss");
      mkdirSync(directory, { recursive: true });
      writeFileSync(
        join(directory, "package.json"),
        JSON.stringify({ name: "tailwindcss", version, main: "index.js" }),
      );
      writeFileSync(join(directory, "index.js"), source);
      writeFileSync(join(directory, "theme.css"), "");
      return base;
    };
    const loads =
      'exports.compile = async () => ({ build: () => "" }); exports.__unstable__loadDesignSystem = async () => ({ getClassOrder() { return []; }, theme: { getKeyframes() { return []; } } });';
    await expect(
      loadTailwindCompiler({ base: fake("4.1.17", loads) }),
    ).rejects.toThrow(
      "The Tailwind compiler needs tailwindcss 4.1.18 or later, below 5, and version 4.1.17 is installed.",
    );
    await expect(
      loadTailwindCompiler({ base: fake("3.4.17", "module.exports = {};") }),
    ).rejects.toThrow("and version 3.4.17 is installed");
    await expect(
      loadTailwindCompiler({ base: fake("5.0.0", loads) }),
    ).rejects.toThrow("and version 5.0.0 is installed");
    // A version in range whose design system lacks a function is refused
    // when it loads, not at the first conversion.
    await expect(
      loadTailwindCompiler({ base: fake("4.2.0", loads) }),
    ).rejects.toThrow(
      "The Tailwind compiler needs tailwindcss 4.1.18 or later, below 5, and version 4.2.0 is installed.",
    );
  });

  describe("a theme written as a Tailwind entry stylesheet", () => {
    let base: string;
    beforeAll(() => {
      base = mkdtempSync(join(tmpdir(), "tailwind-entry-"));
      const animate = join(base, "node_modules", "animate-kit");
      mkdirSync(join(animate, "dist"), { recursive: true });
      writeFileSync(
        join(animate, "package.json"),
        JSON.stringify({
          name: "animate-kit",
          exports: { ".": { style: "./dist/animate.css" } },
        }),
      );
      writeFileSync(
        join(animate, "dist", "animate.css"),
        "@theme inline { --animate-fade: fade 1s; @keyframes fade { to { opacity: 0; } } }",
      );
      const scoped = join(base, "node_modules", "@acme", "tokens");
      mkdirSync(scoped, { recursive: true });
      writeFileSync(
        join(scoped, "package.json"),
        JSON.stringify({ name: "@acme/tokens", style: "tokens.css" }),
      );
      writeFileSync(
        join(scoped, "tokens.css"),
        "@theme { --color-acme: #abcdef; }",
      );
      writeFileSync(
        join(scoped, "extra.css"),
        "@theme { --color-extra: #fedcba; }",
      );
      writeFileSync(
        join(base, "plugin.cjs"),
        "module.exports = function ({ addUtilities }) { addUtilities({ '.tab-4': { 'tab-size': '4' } }); };",
      );
      writeFileSync(
        join(base, "broken.cjs"),
        "throw new Error('no such export');",
      );
      writeFileSync(
        join(base, "entry.css"),
        [
          '@import "tailwindcss";',
          '@import "animate-kit";',
          '@import "@acme/tokens";',
          '@import "@acme/tokens/extra.css";',
          '@plugin "./plugin.cjs";',
          "@tailwind utilities;",
          "@theme { --color-brand: #123456; }",
          "@layer base { body { color: var(--color-brand); } }",
        ].join("\n"),
      );
    });

    it("resolves package imports and plugins, and keeps the default theme inline", async () => {
      const entry = await loadTailwindCompiler({ base, theme: "entry.css" });
      expect(
        entry.convertUtilities([
          "p-4",
          "bg-acme",
          "text-extra",
          "tab-4",
          "animate-fade",
        ]),
      ).toEqual({
        style: {
          animation: "fade 1s",
          backgroundColor: "var(--color-acme)",
          padding: "calc(0.25rem * 4)",
          color: "var(--color-extra)",
          tabSize: "4",
        },
        unrecognized: [],
        rules: ["@keyframes fade {\n  to {\n    opacity: 0;\n  }\n}"],
      });
    });

    it("keeps preflight and utilities out of the theme stylesheet", async () => {
      const entry = await loadTailwindCompiler({ base, theme: "entry.css" });
      entry.convertUtilities(["p-4", "bg-acme", "tab-4"]);
      const css = entry.themeCss();
      expect(css).toContain("--color-acme: #abcdef;");
      expect(css).toContain("--color-brand: #123456;");
      expect(css).toContain("body {\n    color: var(--color-brand);");
      expect(css).not.toContain(".p-4");
      expect(css).not.toContain(".tab-4");
      expect(css).not.toContain(".bg-acme");
      // Nothing of Tailwind's preflight.
      expect(css).not.toContain("box-sizing");
      expect(css).not.toContain("::file-selector-button");
      // themeCss text with the directive behaves the same.
      const inline = await loadTailwindCompiler({
        themeCss:
          '@import "tailwindcss";\n@tailwind utilities;\n:root { --x: 1; }',
      });
      inline.convertUtilities(["p-4"]);
      expect(inline.themeCss()).not.toContain(".p-4");
      expect(inline.themeCss()).toContain(":root {\n  --x: 1;\n}");
    });

    it("compiles preflight in where the theme imports it by name, once, in the layer the import names", async () => {
      const preflightRules = (css: string) => ({
        universal: css.match(/box-sizing: border-box;/g)?.length ?? 0,
        document: css.match(/line-height: 1\.5;/g)?.length ?? 0,
      });
      const pathImport = `@import ${JSON.stringify(
        require.resolve("tailwindcss/preflight.css"),
      )} layer(base);`;
      for (const themeCss of [
        '@import "tailwindcss/preflight.css" layer(base);',
        '@import "tailwindcss/preflight" layer(base);',
        pathImport,
      ]) {
        const loaded = await loadTailwindCompiler({ base, themeCss });
        const css = loaded.themeCss();
        expect(preflightRules(css)).toEqual({ universal: 1, document: 1 });
        const layer = topLevelStatements(css).find((statement) =>
          statement.startsWith("@layer base {"),
        )!;
        expect(layer).toContain("box-sizing: border-box;");
        expect(layer).toMatch(/button, input:where\(\[type='button'\]/);
        // Tailwind's theme function is resolved, as in a Tailwind build.
        expect(css).not.toContain("--theme(");
        expect(layer).toMatch(/font-family: [^;]*sans-serif/);
        // The default theme stays inline and no utility is written.
        expect(loaded.convertUtilities(["p-4"]).style).toEqual({
          padding: "calc(0.25rem * 4)",
        });
        expect(loaded.themeCss()).not.toContain(".p-4");
      }
      // Without a layer the rules are outside every layer.
      const unlayered = await loadTailwindCompiler({
        base,
        themeCss: '@import "tailwindcss/preflight.css";',
      });
      expect(preflightRules(unlayered.themeCss())).toEqual({
        universal: 1,
        document: 1,
      });
      expect(
        topLevelStatements(unlayered.themeCss()).some((statement) =>
          statement.startsWith("*, ::after, ::before"),
        ),
      ).toBe(true);
      // The whole framework beside it brings no second preflight.
      const both = await loadTailwindCompiler({
        base,
        themeCss:
          '@import "tailwindcss";\n@import "tailwindcss/preflight.css" layer(base);',
      });
      expect(preflightRules(both.themeCss())).toEqual({
        universal: 1,
        document: 1,
      });
    });

    it("keeps the rules of the page single when the theme imports preflight and preflightReset is on", async () => {
      for (const themeCss of [
        '@import "tailwindcss/preflight.css" layer(base);',
        `@import ${JSON.stringify(require.resolve("tailwindcss/preflight.css"))} layer(base);`,
      ]) {
        const loaded = await loadTailwindCompiler({
          base,
          themeCss,
          preflightReset: true,
        });
        const css = loaded.themeCss();
        // The imported preflight is the page's; the reset layer adds no copy.
        expect(css.match(/line-height: 1\.5;/g)).toHaveLength(1);
        expect(css.match(/box-sizing: border-box;/g)).toHaveLength(1);
        expect(css).not.toContain("@layer base.reset {");
        expect(css).toContain(
          "@layer theme, base.reset, base, components, utilities;",
        );
        // Each element still carries its own part.
        expect(loaded.resetStyles!({ tag: "button" })).not.toEqual({});
      }
    });

    it("reads an import of the theme stylesheet as the theme and one of the utilities as nothing", async () => {
      const themed = await loadTailwindCompiler({
        base,
        themeCss: '@import "tailwindcss/theme.css" layer(theme);',
      });
      expect(themed.convertUtilities(["p-4"]).style).toEqual({
        padding: "calc(var(--spacing) * 4)",
      });
      expect(themed.themeCss()).toContain("--spacing: 0.25rem;");
      const inline = await loadTailwindCompiler({
        base,
        themeCss: '@import "tailwindcss/theme.css" layer(theme) theme(inline);',
      });
      expect(inline.convertUtilities(["p-4"]).style).toEqual({
        padding: "calc(0.25rem * 4)",
      });
      expect(inline.themeCss()).toBe("");
      for (const themeCss of [
        '@import "tailwindcss/utilities.css" layer(utilities);',
        `@import ${JSON.stringify(require.resolve("tailwindcss/utilities.css"))} layer(utilities);`,
      ]) {
        const utilities = await loadTailwindCompiler({ base, themeCss });
        expect(utilities.convertUtilities(["p-4"]).style).toEqual({
          padding: "calc(0.25rem * 4)",
        });
        expect(utilities.themeCss()).toBe("");
      }
    });

    it("names the directive of a plugin or an import it cannot load", async () => {
      await expect(
        loadTailwindCompiler({ base, themeCss: '@plugin "./broken.cjs";' }),
      ).rejects.toThrow(
        'The Tailwind theme names @plugin "./broken.cjs", which could not be loaded, so this plugin is not supported by the compiler: no such export',
      );
      await expect(
        loadTailwindCompiler({ base, themeCss: '@config "./missing.js";' }),
      ).rejects.toThrow(
        /names @config "\.\/missing\.js", which is not found from/,
      );
      await expect(
        loadTailwindCompiler({ base, themeCss: '@import "tw-missing-css";' }),
      ).rejects.toThrow(
        /imports "tw-missing-css", which is neither a file in .* nor an installed package; install tw-missing-css/,
      );
    });
  });

  it("compiles against the default theme alone without a theme", async () => {
    const plain = await loadTailwindCompiler();
    expect(plain.convertUtilities(["p-4", "bg-primary"])).toEqual({
      style: { padding: "calc(0.25rem * 4)" },
      unrecognized: ["bg-primary"],
      rules: [],
    });
    expect(plain.themeCss()).toBe("");
  });
});

describe("convertUtilities", () => {
  it("converts theme tokens to references to their variables", () => {
    expect(
      compiler.convertUtilities(["bg-primary", "hover:bg-primary/90"]).style,
    ).toEqual({
      backgroundColor: "var(--color-primary)",
      "@media (hover: hover)": {
        "&:hover": {
          backgroundColor:
            "color-mix(in oklab, var(--color-primary) 90%, transparent)",
        },
      },
    });
  });

  it("writes default-theme values inline", () => {
    expect(compiler.convertUtilities(["p-4", "text-blue-600"]).style).toEqual({
      padding: "calc(0.25rem * 4)",
      color: "oklch(54.6% 0.245 262.881)",
    });
  });

  it("converts arbitrary variants and has-[...] to selectors on the element", () => {
    expect(
      compiler.convertUtilities([
        "[&>svg]:size-4",
        "[&_p]:leading-relaxed",
        "has-[>svg]:px-3",
      ]).style,
    ).toEqual({
      "&:has( > svg)": { paddingInline: "calc(0.25rem * 3)" },
      "& > svg": { width: "calc(0.25rem * 4)", height: "calc(0.25rem * 4)" },
      "& p": {
        "--tw-leading": "1.625",
        lineHeight: "1.625",
      },
    });
  });

  it("converts rings and shadows with their registered properties", () => {
    const { style, rules } = compiler.convertUtilities(["ring-2", "shadow-sm"]);
    expect(style).toEqual({
      "--tw-shadow":
        "0 1px 3px 0 var(--tw-shadow-color, rgb(0 0 0 / 0.1)), 0 1px 2px -1px var(--tw-shadow-color, rgb(0 0 0 / 0.1))",
      boxShadow:
        "var(--tw-inset-shadow, 0 0 #0000), var(--tw-inset-ring-shadow, 0 0 #0000), var(--tw-ring-offset-shadow, 0 0 #0000), var(--tw-ring-shadow), var(--tw-shadow)",
      "--tw-ring-shadow":
        "var(--tw-ring-inset, ) 0 0 0 calc(2px + var(--tw-ring-offset-width, 0px)) var(--tw-ring-color, currentcolor)",
    });
    // The whole shadow and ring group, once, whichever utility brings it.
    expect(rules).toHaveLength(14);
    expect(rules[0]).toBe(
      '@property --tw-shadow {\n  syntax: "*";\n  inherits: false;\n  initial-value: 0 0 #0000;\n}',
    );
    expect(compiler.convertUtilities(["ring-2"]).rules).toEqual(rules);
  });

  it("gives a registered property its initial value as a fallback where the rule does not set it", () => {
    // Without the @property rules, as under the inline placement, each
    // declaration still computes: the properties shadow-sm reads and does
    // not set fall back to what their registrations start them at.
    expect(compiler.convertUtilities(["shadow-sm"]).style.boxShadow).toBe(
      "var(--tw-inset-shadow, 0 0 #0000), var(--tw-inset-ring-shadow, 0 0 #0000), var(--tw-ring-offset-shadow, 0 0 #0000), var(--tw-ring-shadow, 0 0 #0000), var(--tw-shadow)",
    );
    // Per rule: the hover rule sets --tw-shadow, the base rule does not.
    expect(
      compiler.convertUtilities(["ring-2", "hover:shadow-sm"]).style,
    ).toMatchObject({
      boxShadow: expect.stringContaining("var(--tw-shadow, 0 0 #0000)"),
      "@media (hover: hover)": {
        "&:hover": {
          boxShadow: expect.stringMatching(
            /var\(--tw-ring-shadow, 0 0 #0000\), var\(--tw-shadow\)$/,
          ),
        },
      },
    });
    // A registration without an initial value gets no fallback.
    expect(compiler.convertUtilities(["font-bold"]).style).toEqual({
      "--tw-font-weight": "700",
      fontWeight: "700",
    });
  });

  it("converts translate and transition", () => {
    const { style, rules } = compiler.convertUtilities([
      "-translate-x-1/2",
      "transition-colors",
    ]);
    expect(style).toEqual({
      "--tw-translate-x": "calc(calc(1 / 2 * 100%) * -1)",
      translate: "var(--tw-translate-x) var(--tw-translate-y, 0)",
      transitionProperty:
        "color, background-color, border-color, outline-color, text-decoration-color, fill, stroke, --tw-gradient-from, --tw-gradient-via, --tw-gradient-to",
      transitionTimingFunction: "var(--tw-ease, cubic-bezier(0.4, 0, 0.2, 1))",
      transitionDuration: "var(--tw-duration, 150ms)",
    });
    expect(rules.map((rule) => rule.split(" {")[0])).toEqual([
      "@property --tw-translate-x",
      "@property --tw-translate-y",
      "@property --tw-translate-z",
    ]);
  });

  it("converts space-x-* to a selector reaching the children", () => {
    expect(compiler.convertUtilities(["space-x-2"])).toEqual({
      style: {
        ":where(& > :not(:last-child))": {
          "--tw-space-x-reverse": "0",
          marginInlineStart:
            "calc(calc(0.25rem * 2) * var(--tw-space-x-reverse))",
          marginInlineEnd:
            "calc(calc(0.25rem * 2) * calc(1 - var(--tw-space-x-reverse)))",
        },
      },
      unrecognized: [],
      rules: [
        '@property --tw-space-x-reverse {\n  syntax: "*";\n  inherits: false;\n  initial-value: 0;\n}',
      ],
    });
  });

  it("brings the keyframes of an animation its declaration names", () => {
    expect(compiler.convertUtilities(["animate-spin"])).toEqual({
      style: { animation: "spin 1s linear infinite" },
      unrecognized: [],
      rules: [
        "@keyframes spin {\n  to {\n    transform: rotate(360deg);\n  }\n}",
      ],
    });
  });

  it("leaves the keyframes of an animation a theme variable names to the theme stylesheet", async () => {
    const fresh = await loadTailwindCompiler({ themeCss: THEME });
    // The variable is global, so its keyframes are too: a target that
    // scopes a component's keyframes does not rename a name in a variable.
    expect(fresh.convertUtilities(["animate-wiggle"])).toEqual({
      style: { animation: "var(--animate-wiggle)" },
      unrecognized: [],
      rules: [],
    });
    const css = fresh.themeCss();
    expect(css).toContain("--animate-wiggle: wiggle 1s ease-in-out infinite;");
    expect(css).toContain(
      "@keyframes wiggle {\n  50% {\n    rotate: 3deg;\n  }\n}",
    );
    expect(css).not.toContain("@keyframes spin");
  });

  it("lets an important utility win over one that is not, whatever the order", () => {
    const important = { padding: "calc(0.25rem * 2) !important" };
    expect(compiler.convertUtilities(["p-4", "p-2!"]).style).toEqual(important);
    expect(compiler.convertUtilities(["p-2!", "p-4"]).style).toEqual(important);
    // p-8 sorts after p-2 in the stylesheet of Tailwind and still loses.
    expect(compiler.convertUtilities(["p-2!", "p-8"]).style).toEqual(important);
    const hovered = {
      "@media (hover: hover)": {
        "&:hover": { padding: "calc(0.25rem * 2) !important" },
      },
    };
    expect(
      compiler.convertUtilities(["hover:p-8", "hover:p-2!"]).style,
    ).toEqual(hovered);
    expect(
      compiler.convertUtilities(["hover:p-2!", "hover:p-8"]).style,
    ).toEqual(hovered);
    // Between two important ones the order of Tailwind decides.
    expect(compiler.convertUtilities(["p-8!", "p-2!"]).style).toEqual({
      padding: "calc(0.25rem * 8) !important",
    });
    // Importance is per context: the plain rule keeps its own value.
    expect(compiler.convertUtilities(["hover:p-2!", "p-8"]).style).toEqual({
      padding: "calc(0.25rem * 8)",
      ...hovered,
    });
  });

  it("follows the theme or prefers-color-scheme for dark: without a darkSelector", () => {
    expect(compiler.convertUtilities(["dark:bg-primary"]).style).toEqual({
      "@media (prefers-color-scheme: dark)": {
        backgroundColor: "var(--color-primary)",
      },
    });
  });

  it("writes dark: under a root-anchored darkSelector, stacked variants included", () => {
    expect(darkCompiler.darkSelector).toBe(".dark");
    expect(
      darkCompiler.convertUtilities([
        "dark:bg-primary",
        "md:dark:px-6",
        "hover:dark:underline",
      ]).style,
    ).toEqual({
      "@media (hover: hover)": {
        ":where(:root:is(.dark)) &:hover": { textDecorationLine: "underline" },
      },
      "@media (width >= 48rem)": {
        ":where(:root:is(.dark)) &": { paddingInline: "calc(0.25rem * 6)" },
      },
      ":where(:root:is(.dark)) &": {
        backgroundColor: "var(--color-primary)",
      },
    });
  });

  it("replaces a dark variant the theme declares with the darkSelector", async () => {
    const theme = "@custom-variant dark (&:is(.dark *));";
    const themed = await loadTailwindCompiler({ themeCss: theme });
    expect(themed.convertUtilities(["dark:p-2"]).style).toEqual({
      "&:is(.dark *)": { padding: "calc(0.25rem * 2)" },
    });
    const anchored = await loadTailwindCompiler({
      themeCss: theme,
      darkSelector: '[data-mode="dark"]',
    });
    expect(anchored.convertUtilities(["dark:p-2"]).style).toEqual({
      ':where(:root:is([data-mode="dark"])) &': {
        padding: "calc(0.25rem * 2)",
      },
    });
  });

  it("orders rules as the stylesheet of Tailwind does, whatever the class order", () => {
    const forwards = compiler.convertUtilities([
      "p-1",
      "hover:p-2",
      "focus:p-3",
      "md:p-4",
      "dark:p-5",
      "md:hover:p-6",
      "dark:md:hover:p-7",
    ]).style;
    expect(JSON.stringify(forwards)).toBe(
      JSON.stringify({
        padding: "0.25rem",
        "@media (hover: hover)": {
          "&:hover": { padding: "calc(0.25rem * 2)" },
        },
        "&:focus": { padding: "calc(0.25rem * 3)" },
        "@media (width >= 48rem)": {
          padding: "calc(0.25rem * 4)",
          "@media (hover: hover)": {
            "&:hover": { padding: "calc(0.25rem * 6)" },
          },
        },
        "@media (prefers-color-scheme: dark)": {
          padding: "calc(0.25rem * 5)",
          "@media (width >= 48rem)": {
            "@media (hover: hover)": {
              "&:hover": { padding: "calc(0.25rem * 7)" },
            },
          },
        },
      }),
    );
    const backwards = compiler.convertUtilities([
      "dark:md:hover:p-7",
      "md:hover:p-6",
      "dark:p-5",
      "md:p-4",
      "focus:p-3",
      "hover:p-2",
      "p-1",
    ]).style;
    expect(JSON.stringify(backwards)).toBe(JSON.stringify(forwards));
  });

  it("lets the order of Tailwind decide between two utilities of one property", () => {
    expect(compiler.convertUtilities(["p-4", "p-2"]).style).toEqual({
      padding: "calc(0.25rem * 4)",
    });
    expect(compiler.convertUtilities(["p-0", "px-6", "pt-px"]).style).toEqual({
      padding: "0px",
      paddingInline: "calc(0.25rem * 6)",
      paddingTop: "1px",
    });
  });

  it("keeps a declaration after the nested block of an earlier utility", () => {
    const { style } = compiler.convertUtilities(["max-w-none", "container"]);
    expect(Object.keys(style)).toEqual([
      "width",
      "@media (width >= 40rem)",
      "@media (width >= 48rem)",
      "@media (width >= 64rem)",
      "@media (width >= 80rem)",
      "@media (width >= 96rem)",
      "&",
    ]);
    expect(style["&"]).toEqual({ maxWidth: "none" });
  });

  describe("two utilities under one variant", () => {
    const selection = {
      backgroundColor: "var(--color-primary)",
      color: "#fff",
    };

    it("merges selection: into one block per selector the variant reaches", () => {
      expect(
        compiler.convertUtilities([
          "selection:bg-primary",
          "selection:text-white",
        ]).style,
      ).toEqual({ "& ::selection": selection, "&::selection": selection });
      const css = render(compiler, [
        "selection:bg-primary",
        "selection:text-white",
      ]);
      expect(css.match(/\.probe-0 ::selection \{/g)).toHaveLength(1);
      expect(css.match(/\.probe-0::selection \{/g)).toHaveLength(1);
      expect(css).toContain(
        ".probe-0 ::selection {\n  background-color: var(--color-primary);\n  color: #fff;\n}\n\n.probe-0::selection {\n  background-color: var(--color-primary);\n  color: #fff;\n}",
      );
    });

    it("merges marker: into one block for each of its four selectors", () => {
      const { style } = compiler.convertUtilities([
        "marker:text-primary",
        "marker:font-bold",
      ]);
      expect(Object.keys(style)).toEqual([
        "& ::marker",
        "&::marker",
        "& ::-webkit-details-marker",
        "&::-webkit-details-marker",
      ]);
      for (const block of Object.values(style)) {
        expect(block).toEqual({
          "--tw-font-weight": "700",
          fontWeight: "700",
          color: "var(--color-primary)",
        });
      }
    });

    it("merges file:, placeholder: and *: into their one block", () => {
      expect(
        Object.keys(
          compiler.convertUtilities([
            "file:border-0",
            "file:bg-transparent",
            "file:text-sm",
          ]).style,
        ),
      ).toEqual(["&::file-selector-button"]);
      expect(
        compiler.convertUtilities([
          "placeholder:text-primary",
          "placeholder:italic",
        ]).style,
      ).toEqual({
        "&::placeholder": {
          color: "var(--color-primary)",
          fontStyle: "italic",
        },
      });
      expect(
        compiler.convertUtilities(["*:p-2", "*:text-primary"]).style,
      ).toEqual({
        ":is(& > *)": {
          padding: "calc(0.25rem * 2)",
          color: "var(--color-primary)",
        },
      });
    });

    it("lets the order of Tailwind decide inside the merged blocks, and merges below a stacked variant", () => {
      // Tailwind orders bg-black ahead of bg-primary, whatever the class order.
      const winner = { backgroundColor: "var(--color-primary)", color: "#fff" };
      expect(
        compiler.convertUtilities([
          "selection:bg-primary",
          "hover:underline",
          "selection:text-white",
          "selection:bg-black",
        ]).style,
      ).toEqual({
        "& ::selection": winner,
        "&::selection": winner,
        "@media (hover: hover)": {
          "&:hover": { textDecorationLine: "underline" },
        },
      });
      expect(
        compiler.convertUtilities([
          "dark:selection:bg-primary",
          "dark:selection:text-white",
        ]).style,
      ).toEqual({
        "@media (prefers-color-scheme: dark)": {
          "& ::selection": selection,
          "&::selection": selection,
        },
      });
    });

    it("keeps a second rule where a block that follows is none the utility repeats", () => {
      const base = {
        "&:focus": { color: "red" },
        "&:hover": { color: "blue" },
      };
      // The hover rule stays between the two focus rules.
      expect(appendInOrder(base, { "&:focus": { color: "green" } })).toEqual({
        ...base,
        "&": { "&:focus": { color: "green" } },
      });
      // One body under both keys merges into both blocks.
      expect(
        appendInOrder(base, {
          "&:focus": { margin: "0" },
          "&:hover": { margin: "0" },
        }),
      ).toEqual({
        "&:focus": { color: "red", margin: "0" },
        "&:hover": { color: "blue", margin: "0" },
      });
      // As it does appended one rule at a time, named part of the whole.
      const partOf = {
        "&:focus": { margin: "0" },
        "&:hover": { margin: "0" },
      };
      expect(
        appendInOrder(base, { "&:focus": { margin: "0" } }, { partOf }),
      ).toEqual({
        "&:focus": { color: "red", margin: "0" },
        "&:hover": { color: "blue" },
      });
    });
  });

  it("marks an important utility", () => {
    expect(compiler.convertUtilities(["p-2!"]).style).toEqual({
      padding: "calc(0.25rem * 2) !important",
    });
  });

  it("returns the classes that are no utility and converts the rest", () => {
    expect(
      compiler.convertUtilities(["bogus-4", "p-2", "bogus:p-2", "w-screen-sm"]),
    ).toEqual({
      style: { padding: "calc(0.25rem * 2)" },
      unrecognized: ["bogus-4", "bogus:p-2", "w-screen-sm"],
      rules: [],
    });
  });

  it("tells a utility from another class", () => {
    expect(compiler.recognizes("hover:bg-primary/90")).toBe(true);
    expect(compiler.recognizes("[&>svg]:size-4")).toBe(true);
    expect(compiler.recognizes("card__title")).toBe(false);
  });
});

describe("themeCss", () => {
  it("holds the theme rules and the variables the converted utilities use", async () => {
    const fresh = await loadTailwindCompiler({ themeCss: THEME });
    fresh.convertUtilities([
      "bg-primary",
      "p-4",
      "ring-2",
      "animate-wiggle",
      "grid-cols-[calc(var(--spacing)*4)_1fr]",
    ]);
    const css = fresh.themeCss();
    expect(css).toContain("--color-primary: #123456;");
    expect(css).toContain("--animate-wiggle: wiggle 1s ease-in-out infinite;");
    // A default-theme variable an arbitrary value names itself.
    expect(css).toContain("--spacing: 0.25rem;");
    expect(css).toContain(":root {\n  --radius: 0.5rem;\n}");
    expect(css).toContain(".dark {\n  --radius: 0.25rem;\n}");
    expect(css).toContain(
      "@layer base {\n  body {\n    color: var(--color-primary);\n  }\n}",
    );
    // Utilities and registrations travel with the components.
    expect(css).not.toContain(".bg-primary");
    expect(css).not.toContain("@property");
    expect(css).toContain("@keyframes wiggle");
    expect(css).not.toMatch(/@layer utilities\s*\{/);
  });

  it("leaves out theme variables neither a utility nor a theme rule uses", async () => {
    const fresh = await loadTailwindCompiler({ themeCss: THEME });
    fresh.convertUtilities(["p-4"]);
    const css = fresh.themeCss();
    expect(css).toContain("--color-primary: #123456;");
    expect(css).not.toContain("--animate-wiggle");
  });
});

describe("tailwind({ output: 'styles', compiler })", () => {
  it("writes the converted rules and their registrations into the stylesheet", () => {
    expect(render(compiler, ["group", "bg-primary", "space-x-2"]))
      .toMatchInlineSnapshot(`
      "<style>
      .probe-0 {
        background-color: var(--color-primary);
      }

      :where(.probe-0 > :not(:last-child)) {
        --tw-space-x-reverse: 0;
        margin-inline-start: calc(calc(0.25rem * 2) * var(--tw-space-x-reverse));
        margin-inline-end: calc(calc(0.25rem * 2) * calc(1 - var(--tw-space-x-reverse)));
      }

      @property --tw-space-x-reverse {
        syntax: "*";
        inherits: false;
        initial-value: 0;
      }
      </style>

      <div class="probe-0 group"></div>
      "
    `);
  });

  it("writes a registration once for a component whose elements share it", () => {
    const output = render(
      compiler,
      ["ring-2"],
      ["shadow-sm"],
      ["animate-spin"],
    );
    expect(output.match(/@property --tw-shadow \{/g)).toHaveLength(1);
    expect(output.match(/@property /g)).toHaveLength(14);
    expect(output.match(/@keyframes spin \{/g)).toHaveLength(1);
  });

  it("keeps group and peer markers as classes and selects them", () => {
    const output = render(
      compiler,
      ["group/card", "peer"],
      ["group-hover/card:underline", "peer-checked:font-bold"],
    );
    expect(output).toContain('<div class="probe-0 group/card peer"></div');
    expect(output).toContain(
      ":is(:where(.group\\/card):hover .probe-1) {\n    text-decoration-line: underline;",
    );
    expect(output).toContain(":is(:where(.peer):checked ~ .probe-1) {");
  });

  it("reports every unrecognized utility of a component in one error, with the node path", () => {
    expect(() =>
      render(
        compiler,
        ["p-2", "bogus-4"],
        ["bogus:p-2", "p-bogus", "space-x-bogus"],
      ),
    ).toThrowErrorMatchingInlineSnapshot(`
      [TemplateError: 4 styling errors:
        Cannot convert Tailwind utility 'bogus-4': not a utility of the installed Tailwind or the kit's theme (at children[0])
        Cannot convert Tailwind utility 'bogus:p-2': unknown variant 'bogus' (at children[1])
        Cannot convert Tailwind utility 'p-bogus': its value is in neither the installed Tailwind's default theme nor the theme the compiler was loaded with; check its spelling, or add the token to that theme (at children[1])
        Cannot convert Tailwind utility 'space-x-bogus': not a utility of the installed Tailwind or the kit's theme (at children[1])]
    `);
  });

  it("names the theme file a misspelled token's value is missing from, or that there is none", async () => {
    const base = mkdtempSync(join(tmpdir(), "tailwind-compiler-"));
    mkdirSync(join(base, "styles"));
    writeFileSync(
      join(base, "styles", "theme.css"),
      "@theme { --color-brand: #ff0000; }",
    );
    const fromFile = await loadTailwindCompiler({
      base,
      theme: "styles/theme.css",
    });
    expect(() => render(fromFile, ["bg-brand", "bg-brnad"])).toThrow(
      "Cannot convert Tailwind utility 'bg-brnad': its value is in neither the installed Tailwind's default theme nor the kit's theme, styles/theme.css; check its spelling, or add the token to that theme (at children[0])",
    );
    const withoutTheme = await loadTailwindCompiler();
    expect(() => render(withoutTheme, ["bg-brand"])).toThrow(
      "Cannot convert Tailwind utility 'bg-brand': its value is not in the installed Tailwind's default theme, and the compiler was loaded with no theme of the kit's; check its spelling, or load the compiler with the theme that defines it (at children[0])",
    );
    // Without a compiler the table's own message stands.
    expect(() =>
      process(template(["bg-brnad"]), {
        extensions: [tailwind({ output: "styles" })],
      }),
    ).toThrow("Cannot convert Tailwind utility 'bg-brnad': unsupported value");
  });

  it("names a misspelled variant as unknown, whatever its utility", () => {
    expect(() =>
      render(compiler, ["hovr:bg-primary", "!hovr:p-2", "md:hovr:flex"]),
    ).toThrowErrorMatchingInlineSnapshot(`
      [TemplateError: 3 styling errors:
        Cannot convert Tailwind utility 'hovr:bg-primary': unknown variant 'hovr' (at children[0])
        Cannot convert Tailwind utility '!hovr:p-2': unknown variant 'hovr' (at children[0])
        Cannot convert Tailwind utility 'md:hovr:flex': unknown variant 'hovr' (at children[0])]
    `);
  });

  it("rejects a compiler that is not a loaded one", () => {
    const message = /takes the compiler loadTailwindCompiler resolves to/;
    expect(() =>
      tailwind({ output: "styles", compiler: true as never }),
    ).toThrow(message);
    expect(() =>
      tailwind({ compiler: loadTailwindCompiler() as never }),
    ).toThrow(message);
    expect(() =>
      tailwind({ output: "styles", compiler: { themeCss: () => "" } as never }),
    ).toThrow(message);
  });

  it("lets an authored style win over a converted utility", () => {
    const output = process(
      {
        type: "component",
        name: "Probe",
        children: [
          {
            type: "element",
            tag: "div",
            attributes: { class: ["probe"], style: { padding: "3px" } },
            extensions: { tailwind: { classes: ["p-4", "bg-primary"] } },
          },
        ],
      },
      { extensions: [tailwind({ output: "styles", compiler })] },
    ).files[0].content;
    expect(output).toContain("padding: 3px;");
    expect(output).not.toContain("calc(0.25rem * 4)");
  });

  it("warns about a utility in a class expression the compiler would convert", () => {
    const result = process(
      {
        type: "component",
        name: "Probe",
        children: [
          {
            type: "element",
            tag: "div",
            attributes: {
              class: { $expression: "active ? 'bg-primary' : 'card'" },
            },
            extensions: { tailwind: { classes: ["p-4"] } },
          },
        ],
      },
      { extensions: [tailwind({ output: "styles", compiler })] },
    );
    expect(result.warnings.map((warning) => warning.message)).toEqual([
      expect.stringContaining(
        "a class expression are not converted under output: 'styles'",
      ),
    ]);
    expect(result.warnings[0].message).toContain("'bg-primary'");
    expect(result.warnings[0].message).not.toContain("'card'");
  });

  it("warns about a utility in a static class, theme tokens included, unless classSource reads it", () => {
    const probe: Template = {
      type: "component",
      name: "Probe",
      children: [
        {
          type: "element",
          tag: "div",
          attributes: { class: ["card", "p-4", "bg-primary", "group"] },
        },
      ],
    };
    const messages = (options: Parameters<typeof tailwind>[0]) =>
      process(probe, { extensions: [tailwind(options)] }).warnings.map(
        (warning) => warning.message,
      );
    expect(messages({ output: "styles", compiler })).toEqual([
      "Tailwind utilities in class are not converted under output: 'styles' and stay class names with no CSS behind them: 'p-4', 'bg-primary'. Move them to the node's extensions.tailwind.classes, which are converted, or have the utilities written in class read where they are: load a compiler with loadTailwindCompiler() and pass it with classSource: true",
    ]);
    expect(messages({ compiler })).toEqual([]);
    expect(
      messages({ output: "styles", compiler, classSource: true }).filter(
        (message) => message.includes("are not converted"),
      ),
    ).toEqual([]);
  });

  it("ignores the compiler under the default output", () => {
    const output = process(template(["bg-primary", "bogus-4"]), {
      extensions: [tailwind({ compiler })],
    }).files[0].content;
    expect(output).toBe('<div class="probe-0 bg-primary bogus-4"></div>\n');
  });

  it("takes the darkSelector the compiler was loaded with", () => {
    expect(render(darkCompiler, ["dark:bg-primary"])).toContain(
      ":where(:root:is(.dark)) .probe-0 {",
    );
    expect(() =>
      tailwind({
        output: "styles",
        compiler: darkCompiler,
        darkSelector: ".dark",
      }),
    ).not.toThrow();
    expect(() =>
      tailwind({ output: "styles", compiler, darkSelector: ".dark" }),
    ).toThrow(/takes the darkSelector the compiler was loaded with/);
    expect(() =>
      tailwind({
        output: "styles",
        compiler: darkCompiler,
        darkSelector: '[data-mode="dark"]',
      }),
    ).toThrow(/takes the darkSelector the compiler was loaded with/);
  });

  it("converts with the table, unchanged, without a compiler", () => {
    expect(
      process(template(["p-4"]), {
        extensions: [tailwind({ output: "styles" })],
      }).files[0].content,
    ).toContain("padding: 1rem;");
  });
});

describe("css text", () => {
  it("writes a syntax tree as CSS", () => {
    expect(
      astToCss({
        kind: "at-rule",
        name: "@media",
        params: "(hover: hover)",
        nodes: [
          {
            kind: "rule",
            selector: ".a:hover",
            nodes: [
              {
                kind: "declaration",
                property: "color",
                value: "red",
                important: true,
              },
            ],
          },
        ],
      }),
    ).toBe(
      "@media (hover: hover) {\n  .a:hover {\n    color: red !important;\n  }\n}",
    );
  });

  it("splits a stylesheet into its top-level statements", () => {
    expect(
      topLevelStatements(
        '/*! banner; { */\n@layer a, b;\n@layer a {\n  :root { --x: "}"; }\n}\n.b\\{ { color: red }',
      ),
    ).toEqual([
      "/*! banner; { */",
      "@layer a, b;",
      '@layer a {\n  :root { --x: "}"; }\n}',
      ".b\\{ { color: red }",
    ]);
  });
});
