import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { InvalidArgumentError } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createProgram, parseStylingList } from "../src/program";

let directory: string;
let exitCodeBefore: number | string | undefined;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "cli-program-"));
  exitCodeBefore = process.exitCode;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
  process.exitCode = exitCodeBefore;
  vi.restoreAllMocks();
});

function run(...commandArguments: string[]): Promise<unknown> {
  return createProgram().parseAsync([
    "node",
    "js-template-engine",
    ...commandArguments,
  ]);
}

function writeTemplate(name: string, template: unknown): string {
  const filePath = join(directory, name);
  writeFileSync(filePath, JSON.stringify(template));
  return filePath;
}

const buttonTemplate = {
  type: "component",
  name: "Button",
  children: [
    {
      type: "element",
      tag: "button",
      attributes: { class: ["button"] },
      children: [{ type: "text", content: "Click me" }],
    },
  ],
};

describe("parseStylingList", () => {
  it("splits a comma-separated list, keeping order", () => {
    expect(parseStylingList("tailwind,bem")).toEqual(["tailwind", "bem"]);
  });

  it("trims whitespace and drops empty entries", () => {
    expect(parseStylingList(" bem , ")).toEqual(["bem"]);
  });

  it("rejects unknown names", () => {
    expect(() => parseStylingList("bem,scss")).toThrow(InvalidArgumentError);
  });

  it("accepts suit", () => {
    expect(parseStylingList("suit")).toEqual(["suit"]);
  });
});

describe("render", () => {
  it("renders a template to the output directory", async () => {
    const source = writeTemplate("button.json", buttonTemplate);
    const outputDirectory = join(directory, "output");

    await run("render", source, "--output-directory", outputDirectory);

    expect(process.exitCode).toBe(exitCodeBefore);
    const html = readFileSync(join(outputDirectory, "Button.html"), "utf8");
    expect(html).toContain('<button class="button">');
  });

  it("gives a prop the alias validate expects, clear of every target's names", async () => {
    // `useAttrs` is a name only Vue's output declares; a React render still
    // aliases `use-attrs` clear of it, as the expression reads it.
    const source = writeTemplate("field.json", {
      type: "component",
      name: "Field",
      props: { "use-attrs": { type: "string" } },
      children: [
        {
          type: "element",
          tag: "span",
          children: [{ type: "text", expression: "useAttrsProp" }],
        },
      ],
    });
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--target",
      "react",
      "--output-directory",
      outputDirectory,
    );

    const component = readFileSync(join(outputDirectory, "Field.tsx"), "utf8");
    expect(component).toContain("'use-attrs': useAttrsProp");
    expect(component).toContain("{useAttrsProp}");
  });

  it("renders with a target extension", async () => {
    const source = writeTemplate("button.json", buttonTemplate);
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--target",
      "react",
      "--output-directory",
      outputDirectory,
    );

    const component = readFileSync(join(outputDirectory, "Button.tsx"), "utf8");
    expect(component).toContain("export function Button");
  });

  it("renders a legacy Svelte component by default", async () => {
    const source = writeTemplate("button.json", buttonTemplate);
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--target",
      "svelte",
      "--output-directory",
      outputDirectory,
    );

    const component = readFileSync(
      join(outputDirectory, "Button.svelte"),
      "utf8",
    );
    expect(component).not.toContain("$props()");
    expect(component).not.toContain("svelte:options");
  });

  it("renders a Svelte runes component with --svelte-mode runes", async () => {
    const source = writeTemplate("button.json", buttonTemplate);
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--target",
      "svelte",
      "--svelte-mode",
      "runes",
      "--output-directory",
      outputDirectory,
    );

    const component = readFileSync(
      join(outputDirectory, "Button.svelte"),
      "utf8",
    );
    expect(component).toMatch(/\$props\(\)|svelte:options/);
  });

  it("renders HTML with --target html", async () => {
    const source = writeTemplate("button.json", buttonTemplate);
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--target",
      "html",
      "--output-directory",
      outputDirectory,
    );

    expect(process.exitCode).toBe(exitCodeBefore);
    expect(console.error).not.toHaveBeenCalled();
    const html = readFileSync(join(outputDirectory, "Button.html"), "utf8");
    expect(html).toContain('<button class="button">');
  });

  it("puts the styles in a stylesheet of their own with --stylesheet-placement separate-file", async () => {
    const source = writeTemplate("banner.json", {
      type: "component",
      name: "Banner",
      children: [
        {
          type: "element",
          tag: "div",
          attributes: { class: ["banner"], style: { color: "red" } },
        },
      ],
    });
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--stylesheet-placement",
      "separate-file",
      "--output-directory",
      outputDirectory,
    );

    expect(console.error).not.toHaveBeenCalled();
    expect(existsSync(join(outputDirectory, "Banner.css"))).toBe(true);
  });

  it("writes a .less stylesheet with --styling-language less", async () => {
    const source = writeTemplate("banner.json", {
      type: "component",
      name: "Banner",
      children: [
        {
          type: "element",
          tag: "div",
          attributes: {
            class: ["banner"],
            style: { color: "red", ":hover": { color: "blue" } },
          },
        },
      ],
    });
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--styling-language",
      "less",
      "--stylesheet-placement",
      "separate-file",
      "--output-directory",
      outputDirectory,
    );

    expect(console.error).not.toHaveBeenCalled();
    expect(readFileSync(join(outputDirectory, "Banner.less"), "utf8")).toBe(
      ".banner {\n  color: red;\n\n  &:hover {\n    color: blue;\n  }\n}\n",
    );
  });

  it("writes native css nesting with --styling-nesting native", async () => {
    const source = writeTemplate("banner.json", {
      type: "component",
      name: "Banner",
      children: [
        {
          type: "element",
          tag: "div",
          attributes: {
            class: ["banner"],
            style: { color: "red", ":hover": { color: "blue" } },
          },
        },
      ],
    });
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--styling-nesting",
      "native",
      "--stylesheet-placement",
      "separate-file",
      "--output-directory",
      outputDirectory,
    );

    expect(console.error).not.toHaveBeenCalled();
    expect(readFileSync(join(outputDirectory, "Banner.css"), "utf8")).toBe(
      ".banner {\n  color: red;\n\n  &:hover {\n    color: blue;\n  }\n}\n",
    );
  });

  it("reports --styling-nesting native beside another language", async () => {
    const source = writeTemplate("banner.json", buttonTemplate);
    await run(
      "render",
      source,
      "--styling-language",
      "scss",
      "--styling-nesting",
      "native",
      "--stylesheet-placement",
      "separate-file",
      "--output-directory",
      join(directory, "output"),
    );
    expect(process.exitCode).toBe(1);
    expect(
      String(vi.mocked(console.error).mock.calls.flat().join("\n")),
    ).toContain(
      "The 'native' styling nesting applies to the 'css' styling language only",
    );
  });

  it("writes a CSS Modules stylesheet with --styling-class-scope module", async () => {
    const source = writeTemplate("banner.json", {
      type: "component",
      name: "Banner",
      children: [
        {
          type: "element",
          tag: "div",
          attributes: {
            class: ["banner", "p-4"],
            style: { color: "red" },
          },
        },
      ],
    });
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--target",
      "react",
      "--styling-class-scope",
      "module",
      "--stylesheet-placement",
      "separate-file",
      "--output-directory",
      outputDirectory,
    );

    expect(console.error).not.toHaveBeenCalled();
    expect(
      readFileSync(join(outputDirectory, "Banner.module.css"), "utf8"),
    ).toBe(".banner {\n  color: red;\n}\n");
    const component = readFileSync(join(outputDirectory, "Banner.tsx"), "utf8");
    expect(component).toContain("import styles from './Banner.module.css';");
    expect(component).toContain("className={styles['banner'] + ' p-4'}");
  });

  it("writes a vanilla-extract stylesheet with --styling-language vanilla-extract", async () => {
    const source = writeTemplate("banner.json", {
      type: "component",
      name: "Banner",
      children: [
        {
          type: "element",
          tag: "div",
          attributes: {
            class: ["banner", "p-4"],
            style: { color: "red", ":hover": { color: "blue" } },
          },
        },
      ],
    });
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--target",
      "react",
      "--styling-language",
      "vanilla-extract",
      "--stylesheet-placement",
      "separate-file",
      "--output-directory",
      outputDirectory,
    );

    expect(console.error).not.toHaveBeenCalled();
    expect(readFileSync(join(outputDirectory, "Banner.css.ts"), "utf8")).toBe(
      [
        "import { style } from '@vanilla-extract/css';",
        "",
        "export const banner = style({",
        "  color: 'red',",
        "  ':hover': {",
        "    color: 'blue',",
        "  },",
        "});",
        "",
      ].join("\n"),
    );
    const component = readFileSync(join(outputDirectory, "Banner.tsx"), "utf8");
    expect(component).toContain("import * as styles from './Banner.css';");
    expect(component).toContain("className={styles.banner + ' p-4'}");
  });

  it("reports --styling-language vanilla-extract on the html target and beside a module scope", async () => {
    const source = writeTemplate("banner.json", buttonTemplate);
    const flags = [
      "--styling-language",
      "vanilla-extract",
      "--stylesheet-placement",
      "separate-file",
      "--output-directory",
      join(directory, "output"),
    ];
    await run("render", source, ...flags);
    expect(process.exitCode).toBe(1);
    await run(
      "render",
      source,
      "--target",
      "react",
      "--styling-class-scope",
      "module",
      ...flags,
    );
    const reported = String(
      vi.mocked(console.error).mock.calls.flat().join("\n"),
    );
    expect(reported).toContain(
      "The 'html' target does not support the 'vanilla-extract' styling language",
    );
    expect(reported).toContain(
      "--styling-language vanilla-extract brings its own class scope, each class an export of the stylesheet, so it does not combine with --styling-class-scope module; leave --styling-class-scope out",
    );
  });

  it("reports --styling-class-scope module on the html target", async () => {
    const source = writeTemplate("banner.json", buttonTemplate);
    await run(
      "render",
      source,
      "--styling-class-scope",
      "module",
      "--stylesheet-placement",
      "separate-file",
      "--output-directory",
      join(directory, "output"),
    );
    expect(process.exitCode).toBe(1);
    expect(
      String(vi.mocked(console.error).mock.calls.flat().join("\n")),
    ).toContain("The 'html' target does not support the 'module' class scope");
  });

  it("accepts the deprecated --framework with one warning", async () => {
    const source = writeTemplate("button.json", buttonTemplate);
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--framework",
      "react",
      "--output-directory",
      outputDirectory,
    );

    expect(process.exitCode).toBe(exitCodeBefore);
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(
      "warning: --framework is deprecated and will be removed in 3.0.0; use --target",
    );
    expect(existsSync(join(outputDirectory, "Button.tsx"))).toBe(true);
  });

  it("accepts the deprecated --styling-strategy with one warning", async () => {
    const source = writeTemplate("banner.json", {
      type: "component",
      name: "Banner",
      children: [
        {
          type: "element",
          tag: "div",
          attributes: { class: ["banner"], style: { color: "red" } },
        },
      ],
    });
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--styling-strategy",
      "separate-file",
      "--output-directory",
      outputDirectory,
    );

    expect(process.exitCode).toBe(exitCodeBefore);
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(
      "warning: --styling-strategy is deprecated and will be removed in 3.0.0; use --stylesheet-placement",
    );
    expect(existsSync(join(outputDirectory, "Banner.css"))).toBe(true);
  });

  it("accepts a deprecated flag that agrees with its successor, with the warning", async () => {
    const source = writeTemplate("button.json", buttonTemplate);
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--target",
      "vue",
      "--framework",
      "vue",
      "--output-directory",
      outputDirectory,
    );

    expect(process.exitCode).toBe(exitCodeBefore);
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(existsSync(join(outputDirectory, "Button.vue"))).toBe(true);
  });

  it("rejects --framework and --target that disagree", async () => {
    const source = writeTemplate("button.json", buttonTemplate);
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--target",
      "vue",
      "--framework",
      "react",
      "--output-directory",
      outputDirectory,
    );

    expect(process.exitCode).toBe(1);
    expect(console.error).toHaveBeenCalledWith(
      "error: --framework react and --target vue disagree; pass --target alone",
    );
    expect(existsSync(outputDirectory)).toBe(false);
  });

  it("rejects --styling-strategy and --stylesheet-placement that disagree", async () => {
    const source = writeTemplate("button.json", buttonTemplate);
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--stylesheet-placement",
      "inline",
      "--styling-strategy",
      "separate-file",
      "--output-directory",
      outputDirectory,
    );

    expect(process.exitCode).toBe(1);
    expect(console.error).toHaveBeenCalledWith(
      "error: --styling-strategy separate-file and --stylesheet-placement inline disagree; pass --stylesheet-placement alone",
    );
    expect(existsSync(outputDirectory)).toBe(false);
  });

  it("renders SUIT CSS classes with --styling suit", async () => {
    const source = writeTemplate("button.json", {
      type: "component",
      name: "Button",
      children: [
        {
          type: "element",
          tag: "button",
          naming: { modifiers: ["primary"] },
          children: [
            {
              type: "element",
              tag: "span",
              naming: { part: "label" },
              children: [{ type: "text", content: "Save" }],
            },
          ],
        },
      ],
    });
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--target",
      "html",
      "--styling",
      "suit",
      "--output-directory",
      outputDirectory,
    );

    expect(process.exitCode).not.toBe(1);
    const output = readFileSync(join(outputDirectory, "Button.html"), "utf8");
    expect(output).toContain('<button class="Button Button--primary"');
    expect(output).toContain('<span class="Button-label">');
  });

  it("renders a template written with extensions.bem as SUIT CSS classes, with no flag for it", async () => {
    const source = writeTemplate("alert.json", {
      type: "component",
      name: "Alert",
      children: [
        {
          type: "element",
          tag: "div",
          extensions: { bem: { block: "mk-alert", modifiers: ["with-icon"] } },
          children: [
            {
              type: "element",
              tag: "span",
              extensions: { bem: { element: "icon-label" } },
            },
          ],
        },
      ],
    });
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--target",
      "html",
      "--styling",
      "suit",
      "--output-directory",
      outputDirectory,
    );

    expect(process.exitCode).not.toBe(1);
    const output = readFileSync(join(outputDirectory, "Alert.html"), "utf8");
    expect(output).toContain('<div class="MkAlert MkAlert--withIcon"');
    expect(output).toContain('<span class="MkAlert-iconLabel">');
  });

  it("gives the naming conventions --naming-namespace and --naming-root", async () => {
    const source = writeTemplate("button.json", {
      type: "component",
      name: "Button",
      children: [{ type: "element", tag: "button" }],
    });
    const render = async (styling: string): Promise<string> => {
      const outputDirectory = join(directory, `output-${styling}`);
      await run(
        "render",
        source,
        "--target",
        "html",
        "--styling",
        styling,
        "--naming-namespace",
        "djui",
        "--naming-root",
        "always",
        "--output-directory",
        outputDirectory,
      );
      expect(process.exitCode).not.toBe(1);
      return readFileSync(join(outputDirectory, "Button.html"), "utf8");
    };

    expect(await render("bem")).toContain('<button class="djui-button">');
    expect(await render("suit")).toContain('<button class="djui-Button">');
  });

  it("names suit among the styling extensions in the help", () => {
    const render = createProgram().commands.find(
      (command) => command.name() === "render",
    );
    expect(render?.helpInformation()).toContain("(bem, suit, tailwind)");
  });

  it("keeps the deprecated flags out of the help", () => {
    const render = createProgram().commands.find(
      (command) => command.name() === "render",
    );
    const help = render?.helpInformation() ?? "";
    expect(help).toContain("--target <name>");
    expect(help).toContain("--stylesheet-placement <placement>");
    expect(help).not.toContain("--framework");
    expect(help).not.toContain("--styling-strategy");
  });

  it("rejects an invalid --tailwind-dark-selector once, naming the flag", async () => {
    const source = writeTemplate("button.json", buttonTemplate);
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--styling",
      "tailwind",
      "--tailwind-output",
      "styles",
      "--tailwind-dark-selector",
      '.dark &, [data-mode="dark"]',
      "--output-directory",
      outputDirectory,
    );

    expect(process.exitCode).toBe(1);
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(vi.mocked(console.error).mock.calls[0][0]).toContain(
      "error: --tailwind-dark-selector takes a selector",
    );
    expect(existsSync(outputDirectory)).toBe(false);
  });

  it("converts through the installed tailwindcss and a theme with --tailwind-theme", async () => {
    const source = writeTemplate("button.json", {
      ...buttonTemplate,
      children: [
        {
          ...buttonTemplate.children[0],
          extensions: {
            tailwind: { classes: ["bg-primary", "dark:[&>svg]:size-4"] },
          },
        },
      ],
    });
    const theme = join(directory, "tokens.css");
    writeFileSync(theme, "@theme { --color-primary: #123456; }");
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--styling",
      "tailwind",
      "--tailwind-output",
      "styles",
      "--tailwind-theme",
      theme,
      "--tailwind-dark-selector",
      ".dark",
      "--output-directory",
      outputDirectory,
    );

    expect(console.error).not.toHaveBeenCalled();
    const html = readFileSync(join(outputDirectory, "Button.html"), "utf8");
    expect(html).toContain("background-color: var(--color-primary);");
    expect(html).toContain(":where(:root:is(.dark)) .button > svg {");
    // The variables the output reads, beside it.
    expect(
      readFileSync(join(outputDirectory, "tailwind-theme.css"), "utf8"),
    ).toContain("--color-primary: #123456;");
    expect(vi.mocked(console.log).mock.calls.flat().join("\n")).toContain(
      "tailwind-theme.css",
    );
  });

  it("writes @apply statements with --tailwind-output apply, with the reference it is given or none", async () => {
    const source = writeTemplate("button.json", {
      ...buttonTemplate,
      children: [
        {
          ...buttonTemplate.children[0],
          extensions: { tailwind: { classes: ["px-4", "hover:bg-primary"] } },
        },
      ],
    });
    const outputDirectory = join(directory, "output");
    const render = (...flags: string[]) =>
      run(
        "render",
        source,
        "--target",
        "react",
        "--styling",
        "tailwind",
        "--tailwind-output",
        "apply",
        "--stylesheet-placement",
        "separate-file",
        "--output-directory",
        outputDirectory,
        ...flags,
      );

    await render();
    expect(console.error).not.toHaveBeenCalled();
    expect(readFileSync(join(outputDirectory, "Button.css"), "utf8")).toBe(
      '.button {\n  @apply px-4 hover:bg-primary;\n}\n\n@reference "tailwindcss";\n',
    );
    expect(
      readFileSync(join(outputDirectory, "Button.tsx"), "utf8"),
    ).not.toContain("px-4");

    await render("--tailwind-reference", "../app.css");
    expect(readFileSync(join(outputDirectory, "Button.css"), "utf8")).toContain(
      '@reference "../app.css";',
    );

    await render("--no-tailwind-reference");
    expect(
      readFileSync(join(outputDirectory, "Button.css"), "utf8"),
    ).not.toContain("@reference");
  });

  it("reports that the html target has no build for --tailwind-output apply", async () => {
    const source = writeTemplate("button.json", {
      ...buttonTemplate,
      children: [
        {
          ...buttonTemplate.children[0],
          extensions: { tailwind: { classes: ["px-4"] } },
        },
      ],
    });
    await run(
      "render",
      source,
      "--styling",
      "tailwind",
      "--tailwind-output",
      "apply",
      "--output-directory",
      join(directory, "output"),
    );
    expect(process.exitCode).toBe(1);
    expect(vi.mocked(console.error).mock.calls.flat().join("\n")).toContain(
      "the html target's output passes through no build",
    );
  });

  it("takes the fallbacks of the two conversions by flag", async () => {
    const source = writeTemplate("button.json", {
      ...buttonTemplate,
      children: [
        {
          ...buttonTemplate.children[0],
          attributes: {
            class: ["button"],
            style: { color: "red", "& .icon": { margin: "0" } },
          },
          extensions: { tailwind: { classes: ["px-4", "float-left"] } },
        },
      ],
    });
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--styling",
      "tailwind",
      "--tailwind-output",
      "styles",
      "--tailwind-unconvertible",
      "keep-class",
      "--output-directory",
      outputDirectory,
    );
    expect(process.exitCode).toBe(exitCodeBefore);
    let html = readFileSync(join(outputDirectory, "Button.html"), "utf8");
    expect(html).toContain('class="button float-left"');
    expect(html).toContain("padding-inline: 1rem;");
    expect(vi.mocked(console.error).mock.calls.flat().join("\n")).toContain(
      "stay classes (unconvertible: 'keep-class'): 'float-left'",
    );

    await run(
      "render",
      source,
      "--styling",
      "tailwind",
      "--tailwind-convert-styles",
      "--tailwind-unconverted-styles",
      "keep-style",
      "--output-directory",
      outputDirectory,
    );
    expect(process.exitCode).toBe(exitCodeBefore);
    html = readFileSync(join(outputDirectory, "Button.html"), "utf8");
    expect(html).toContain('class="button px-4 float-left text-[red]"');
    expect(html).toContain(".button .icon {\n  margin: 0;\n}");
  });

  it("rejects the compiler flags without --tailwind-output styles", async () => {
    const source = writeTemplate("button.json", buttonTemplate);
    const outputDirectory = join(directory, "output");
    const attempts: string[][] = [
      ["--styling", "tailwind", "--tailwind-compiler"],
      ["--styling", "tailwind", "--tailwind-theme", "tokens.css"],
      ["--tailwind-output", "styles", "--tailwind-compiler"],
    ];
    for (const flags of attempts) {
      vi.mocked(console.error).mockClear();
      process.exitCode = exitCodeBefore;
      await run(
        "render",
        source,
        ...flags,
        "--output-directory",
        outputDirectory,
      );
      expect(process.exitCode).toBe(1);
      expect(vi.mocked(console.error).mock.calls).toEqual([
        [
          `error: ${flags.includes("--tailwind-theme") ? "--tailwind-theme" : "--tailwind-compiler"} converts utilities to styles, or styles' theme variables to utilities, so it takes --styling tailwind and --tailwind-output styles or --tailwind-convert-styles`,
        ],
      ]);
      expect(existsSync(outputDirectory)).toBe(false);
    }
  });

  it("takes --tailwind-theme with --tailwind-convert-styles, writing the theme's variables as their utilities under --tailwind-theme-shared", async () => {
    const source = writeTemplate("chip.json", {
      type: "component",
      name: "Chip",
      children: [
        {
          type: "element",
          tag: "span",
          attributes: {
            class: "chip",
            style: {
              backgroundColor: "var(--color-primary)",
              color: "var(--color-zinc-900)",
              borderColor: "var(--color-secondary)",
            },
          },
        },
      ],
    });
    const theme = join(directory, "theme.css");
    writeFileSync(theme, "@theme { --color-primary: #123456; }");
    const outputDirectory = join(directory, "output");
    await run(
      "render",
      source,
      "--styling",
      "tailwind",
      "--tailwind-convert-styles",
      "--tailwind-theme",
      theme,
      "--output-directory",
      outputDirectory,
    );
    expect(console.error).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(exitCodeBefore);
    // Without --tailwind-theme-shared the theme's variables stay arbitrary
    // values; the default theme's convert.
    expect(readFileSync(join(outputDirectory, "Chip.html"), "utf8")).toContain(
      'class="chip bg-[var(--color-primary)] text-zinc-900 border-[var(--color-secondary)]"',
    );
    rmSync(outputDirectory, { recursive: true, force: true });
    await run(
      "render",
      source,
      "--styling",
      "tailwind",
      "--tailwind-convert-styles",
      "--tailwind-theme",
      theme,
      "--tailwind-theme-shared",
      "--output-directory",
      outputDirectory,
    );
    expect(console.error).not.toHaveBeenCalled();
    expect(readFileSync(join(outputDirectory, "Chip.html"), "utf8")).toContain(
      'class="chip bg-primary text-zinc-900 border-[var(--color-secondary)]"',
    );
    // It takes the theme and the conversion of styles.
    rmSync(outputDirectory, { recursive: true, force: true });
    await run(
      "render",
      source,
      "--styling",
      "tailwind",
      "--tailwind-convert-styles",
      "--tailwind-theme-shared",
      "--output-directory",
      outputDirectory,
    );
    expect(process.exitCode).toBe(1);
    expect(vi.mocked(console.error).mock.calls).toEqual([
      [
        "error: --tailwind-theme-shared says the stylesheet of --tailwind-theme reaches the Tailwind build of the output, so its variables convert to their utilities; it takes --tailwind-theme and --tailwind-convert-styles",
      ],
    ]);
    process.exitCode = exitCodeBefore;
    // The consumer's Tailwind build generates the utilities from the theme.
    expect(existsSync(join(outputDirectory, "tailwind-theme.css"))).toBe(false);
  });

  it("names the class merge flags in their errors, and takes them only with --styling tailwind and classes", async () => {
    const source = writeTemplate("button.json", buttonTemplate);
    const outputDirectory = join(directory, "output");
    const importSource = [
      "--tailwind-class-merge-import-source",
      "tailwind-merge",
    ];
    const name = ["--tailwind-class-merge-name", "twMerge"];
    const attempts: [string[], string][] = [
      [
        ["--styling", "tailwind", ...importSource],
        "--tailwind-class-merge-import-source names the module of a function, so it takes --tailwind-class-merge-name",
      ],
      [
        ["--styling", "tailwind", ...name],
        "--tailwind-class-merge-name names the export of a module, so it takes --tailwind-class-merge-import-source",
      ],
      [
        [
          "--styling",
          "tailwind",
          ...importSource,
          "--tailwind-class-merge-name",
          "default",
        ],
        `--tailwind-class-merge-import-source takes a module, such as 'tailwind-merge', and --tailwind-class-merge-name the name it exports a function under, an identifier that is no reserved word, such as 'twMerge'; received "tailwind-merge" and "default"`,
      ],
      [
        [...importSource, ...name],
        "--tailwind-class-merge-import-source passes utility classes through a function, so it takes --styling tailwind and --tailwind-output classes",
      ],
      [
        [
          "--styling",
          "tailwind",
          "--tailwind-output",
          "styles",
          ...importSource,
          ...name,
        ],
        "--tailwind-class-merge-import-source passes utility classes through a function, so it takes --styling tailwind and --tailwind-output classes",
      ],
    ];
    for (const [flags, message] of attempts) {
      vi.mocked(console.error).mockClear();
      process.exitCode = exitCodeBefore;
      await run(
        "render",
        source,
        ...flags,
        "--output-directory",
        outputDirectory,
      );
      expect(process.exitCode).toBe(1);
      expect(vi.mocked(console.error).mock.calls).toEqual([
        [`error: ${message}`],
      ]);
      expect(existsSync(outputDirectory)).toBe(false);
    }
  });

  it("converts with the table when --tailwind-compiler is left out", async () => {
    const source = writeTemplate("button.json", {
      ...buttonTemplate,
      children: [
        {
          ...buttonTemplate.children[0],
          extensions: { tailwind: { classes: ["space-x-2"] } },
        },
      ],
    });
    const outputDirectory = join(directory, "output");
    const flags = [
      "render",
      source,
      "--styling",
      "tailwind",
      "--tailwind-output",
      "styles",
      "--output-directory",
      outputDirectory,
    ];

    await run(...flags);
    expect(process.exitCode).toBe(1);
    expect(vi.mocked(console.error).mock.calls[0][0]).toContain(
      "Cannot convert Tailwind utility 'space-x-2'",
    );

    process.exitCode = exitCodeBefore;
    vi.mocked(console.error).mockClear();
    await run(...flags, "--tailwind-compiler");
    expect(console.error).not.toHaveBeenCalled();
    expect(
      readFileSync(join(outputDirectory, "Button.html"), "utf8"),
    ).toContain(":where(.button > :not(:last-child)) {");
    // Nothing to load beside it: the default theme is written inline.
    expect(existsSync(join(outputDirectory, "tailwind-theme.css"))).toBe(false);
  });

  it("takes the three compiler flags: a reset, plain composition and utilities read from class", async () => {
    const source = writeTemplate("button.json", {
      ...buttonTemplate,
      children: [
        {
          ...buttonTemplate.children[0],
          attributes: { class: "button shadow-sm ring-1" },
          extensions: {},
        },
      ],
    });
    const outputDirectory = join(directory, "output");
    const flags = [
      "render",
      source,
      "--styling",
      "tailwind",
      "--output-directory",
      outputDirectory,
    ];

    // Each works through the installed tailwindcss.
    for (const flag of [
      "--tailwind-preflight-reset",
      "--tailwind-plain-composition",
      "--tailwind-class-source",
    ]) {
      vi.mocked(console.error).mockClear();
      process.exitCode = exitCodeBefore;
      await run(...flags, "--tailwind-output", "styles", flag);
      expect(process.exitCode).toBe(1);
      expect(vi.mocked(console.error).mock.calls).toEqual([
        [
          `error: ${flag} works through the installed tailwindcss, so it takes --tailwind-compiler or --tailwind-theme`,
        ],
      ]);
      expect(existsSync(outputDirectory)).toBe(false);
    }

    vi.mocked(console.error).mockClear();
    process.exitCode = exitCodeBefore;
    await run(
      ...flags,
      "--tailwind-output",
      "styles",
      "--tailwind-compiler",
      "--tailwind-preflight-reset",
      "--tailwind-plain-composition",
      "--tailwind-class-source",
    );
    expect(console.error).not.toHaveBeenCalled();
    const html = readFileSync(join(outputDirectory, "Button.html"), "utf8");
    // The utilities left the class and became one plain declaration.
    expect(html).toContain('class="button"');
    expect(html).toContain("box-shadow: 0 0 0 1px currentcolor, 0 1px 3px 0 ");
    expect(html).not.toContain("--tw-");
    expect(html).toContain("@layer base.reset {\n  .button {");
    // Preflight's rules for the page itself are the theme file's.
    expect(
      readFileSync(join(outputDirectory, "tailwind-theme.css"), "utf8"),
    ).toContain("@layer base.reset {\n  html, body {");

    // As classes the compiler only tells which classes are utilities, so
    // the markup is as written and no theme file is needed.
    rmSync(outputDirectory, { recursive: true, force: true });
    await run(...flags, "--tailwind-compiler", "--tailwind-class-source");
    expect(console.error).not.toHaveBeenCalled();
    expect(
      readFileSync(join(outputDirectory, "Button.html"), "utf8"),
    ).toContain('class="button shadow-sm ring-1"');
    expect(existsSync(join(outputDirectory, "tailwind-theme.css"))).toBe(false);

    // A class listed as the author's stays one.
    rmSync(outputDirectory, { recursive: true, force: true });
    await run(
      ...flags,
      "--tailwind-output",
      "styles",
      "--tailwind-compiler",
      "--tailwind-class-source",
      "--tailwind-class-source-except",
      "ring-1, shadow-sm",
    );
    expect(console.error).not.toHaveBeenCalled();
    expect(
      readFileSync(join(outputDirectory, "Button.html"), "utf8"),
    ).toContain('class="button shadow-sm ring-1"');

    // The reset is for converted utilities, and the list for the flag it
    // belongs to.
    for (const [extra, message] of [
      [
        [
          "--tailwind-compiler",
          "--tailwind-class-source",
          "--tailwind-preflight-reset",
        ],
        "error: --tailwind-preflight-reset resets the elements of utilities converted to CSS, so it takes --tailwind-output styles",
      ],
      [
        [
          "--tailwind-output",
          "styles",
          "--tailwind-compiler",
          "--tailwind-class-source-except",
          "grid",
        ],
        "error: --tailwind-class-source-except names classes --tailwind-class-source leaves alone, so it takes --tailwind-class-source",
      ],
    ] as const) {
      rmSync(outputDirectory, { recursive: true, force: true });
      vi.mocked(console.error).mockClear();
      process.exitCode = exitCodeBefore;
      await run(...flags, ...extra);
      expect(process.exitCode).toBe(1);
      expect(vi.mocked(console.error).mock.calls).toEqual([[message]]);
      expect(existsSync(outputDirectory)).toBe(false);
    }
  });

  it("reports a --tailwind-theme that does not exist and renders nothing", async () => {
    const source = writeTemplate("button.json", buttonTemplate);
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--styling",
      "tailwind",
      "--tailwind-output",
      "styles",
      "--tailwind-theme",
      join(directory, "missing.css"),
      "--output-directory",
      outputDirectory,
    );

    expect(process.exitCode).toBe(1);
    expect(vi.mocked(console.error).mock.calls[0][0]).toMatch(
      /^error: The Tailwind theme stylesheet .*missing\.css does not exist/,
    );
    expect(existsSync(outputDirectory)).toBe(false);
  });

  it("derives the component name from the filename", async () => {
    const source = writeTemplate("icon-badge.json", [
      { type: "element", tag: "span" },
    ]);
    const outputDirectory = join(directory, "output");

    await run("render", source, "--output-directory", outputDirectory);

    expect(existsSync(join(outputDirectory, "IconBadge.html"))).toBe(true);
  });

  it("prefers --component-name over the filename", async () => {
    const source = writeTemplate("icon-badge.json", [
      { type: "element", tag: "span" },
    ]);
    const outputDirectory = join(directory, "output");

    await run(
      "render",
      source,
      "--component-name",
      "Badge",
      "--output-directory",
      outputDirectory,
    );

    expect(existsSync(join(outputDirectory, "Badge.html"))).toBe(true);
  });

  it("continues past a failing template in a directory and exits non-zero", async () => {
    writeTemplate("good.json", [{ type: "element", tag: "div" }]);
    writeTemplate("bad.json", [{ type: "mystery" }]);
    const outputDirectory = join(directory, "output");

    await run("render", directory, "--output-directory", outputDirectory);

    expect(process.exitCode).toBe(1);
    expect(existsSync(join(outputDirectory, "Good.html"))).toBe(true);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("bad.json: error:"),
    );
  });

  it("reports each error of a failing template on its own line", async () => {
    const source = writeTemplate("pair.json", [
      { type: "component", name: "First", children: [] },
      { type: "component", name: "Second", children: [] },
    ]);

    await run(
      "render",
      source,
      "--output-directory",
      join(directory, "output"),
    );

    expect(process.exitCode).toBe(1);
    const lines = vi
      .mocked(console.error)
      .mock.calls.map(([line]) => String(line));
    expect(lines).toEqual([
      expect.stringMatching(
        /pair\.json: error: Component nodes are only allowed at the template root \(at \[0\]\)$/,
      ),
      expect.stringMatching(
        /pair\.json: error: Component nodes are only allowed at the template root \(at \[1\]\)$/,
      ),
    ]);
  });

  describe("--stylesheet", () => {
    const cardTemplate = {
      type: "component",
      name: "Card",
      props: { size: { type: "'small' | 'large'" } },
      children: [
        {
          type: "element",
          tag: "article",
          variants: [{ prop: "size", values: { small: {}, large: {} } }],
          children: [{ type: "element", tag: "h2", naming: { part: "title" } }],
        },
      ],
    };

    it("attaches a stylesheet's rules by the classes --styling gives the nodes", async () => {
      const source = writeTemplate("card.json", cardTemplate);
      const stylesheet = join(directory, "card.styles.scss");
      writeFileSync(
        stylesheet,
        ".card { padding: 1rem; &--large { padding: 2rem; } &__title { margin: 0; } }",
      );
      const outputDirectory = join(directory, "output");

      await run(
        "render",
        source,
        "--styling",
        "bem",
        "--stylesheet",
        stylesheet,
        "--stylesheet-placement",
        "separate-file",
        "--output-directory",
        outputDirectory,
      );

      expect(console.error).not.toHaveBeenCalled();
      expect(readFileSync(join(outputDirectory, "Card.css"), "utf8")).toBe(
        ".card {\n  padding: 1rem;\n}\n\n.card--large {\n  padding: 2rem;\n}\n\n.card__title {\n  margin: 0;\n}\n",
      );
    });

    it("reads an SCSS stylesheet as SCSS under --styling-language scss", async () => {
      const source = writeTemplate("card.json", cardTemplate);
      mkdirSync(join(directory, "styles"));
      writeFileSync(
        join(directory, "styles", "_typography.scss"),
        "@mixin heading { font-weight: 700; }\n",
      );
      const stylesheet = join(directory, "card.styles.scss");
      writeFileSync(
        stylesheet,
        '@use "typography" as *;\n.card { padding: 1rem; &__title { @include heading; margin: 0; } }',
      );
      const outputDirectory = join(directory, "output");

      await run(
        "render",
        source,
        "--styling",
        "bem",
        "--styling-language",
        "scss",
        "--load-path",
        join(directory, "styles"),
        "--stylesheet",
        stylesheet,
        "--stylesheet-placement",
        "separate-file",
        "--output-directory",
        outputDirectory,
      );

      expect(console.error).not.toHaveBeenCalled();
      const scss = readFileSync(join(outputDirectory, "Card.scss"), "utf8");
      expect(scss).toContain('@use "typography" as *;');
      expect(scss).toContain("@include heading;");
    });

    it("reports each rule it cannot attach on its own line and writes nothing", async () => {
      const source = writeTemplate("card.json", cardTemplate);
      const stylesheet = join(directory, "card.styles.css");
      writeFileSync(stylesheet, ".card__footer { margin: 0 }\n.nope { a: 1 }");
      const outputDirectory = join(directory, "output");

      await run(
        "render",
        source,
        "--styling",
        "bem",
        "--stylesheet",
        stylesheet,
        "--output-directory",
        outputDirectory,
      );

      expect(process.exitCode).toBe(1);
      expect(existsSync(outputDirectory)).toBe(false);
      const lines = vi
        .mocked(console.error)
        .mock.calls.map(([line]) => String(line));
      expect(lines).toEqual([
        expect.stringMatching(
          /card\.json: error: No node of the component carries a class of the rule '\.card__footer' \(line 1 of [^)]*card\.styles\.css\)\. The component's classes in this build are \.card, \.card--small, \.card--large, \.card__title\. /,
        ),
        expect.stringContaining(`the rule '.nope' (line 2 of ${stylesheet})`),
      ]);
    });

    it("refuses a stylesheet ordering layers of its own under --styling-layer", async () => {
      const source = writeTemplate("card.json", cardTemplate);
      const stylesheet = join(directory, "card.styles.css");
      writeFileSync(
        stylesheet,
        "@layer a { .card { color: red } }\n@layer b { .card { color: blue } }",
      );
      const flags = [
        "render",
        source,
        "--styling",
        "bem",
        "--stylesheet",
        stylesheet,
        "--stylesheet-placement",
        "separate-file",
        "--output-directory",
        join(directory, "output"),
      ];

      await run(...flags, "--styling-layer", "kit.components");

      expect(process.exitCode).toBe(1);
      expect(console.error).toHaveBeenCalledWith(
        expect.stringContaining(
          "card.json: error: The stylesheet orders cascade layers (a, b)",
        ),
      );

      vi.mocked(console.error).mockClear();
      process.exitCode = exitCodeBefore;
      await run(...flags);

      expect(console.error).not.toHaveBeenCalled();
      expect(
        readFileSync(join(directory, "output", "Card.css"), "utf8"),
      ).toMatch(/^@layer a, b;\n/);
    });

    it("takes one template file, not a directory", async () => {
      writeTemplate("card.json", cardTemplate);
      const stylesheet = join(directory, "card.styles.css");
      writeFileSync(stylesheet, ".card { a: 1 }");

      await run("render", directory, "--stylesheet", stylesheet);

      expect(process.exitCode).toBe(1);
      expect(console.error).toHaveBeenCalledWith(
        expect.stringContaining(
          "--stylesheet holds the styles of one component",
        ),
      );
    });

    it("reports a stylesheet that cannot be read", async () => {
      const source = writeTemplate("card.json", cardTemplate);

      await run(
        "render",
        source,
        "--stylesheet",
        join(directory, "missing.css"),
      );

      expect(process.exitCode).toBe(1);
      expect(console.error).toHaveBeenCalledWith(
        expect.stringContaining("cannot be read"),
      );
    });
  });

  it("reports a missing source and exits non-zero", async () => {
    await run("render", join(directory, "missing.json"));

    expect(process.exitCode).toBe(1);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("does not exist"),
    );
  });

  describe("--stylesheet-styling", () => {
    const cardTemplate = {
      type: "component",
      name: "Card",
      props: { size: { type: "'small' | 'large'" } },
      children: [
        {
          type: "element",
          tag: "article",
          variants: [
            {
              prop: "size",
              values: { small: {}, large: { modifier: "large" } },
            },
          ],
          children: [
            {
              type: "element",
              tag: "h2",
              naming: { part: "title" },
              attributes: { style: { ".card--large &": { margin: "0" } } },
            },
            { type: "element", tag: "p", naming: { part: "body" } },
          ],
        },
      ],
    };

    it("re-spells a stylesheet written for another styling", async () => {
      const source = writeTemplate("card.json", cardTemplate);
      const stylesheet = join(directory, "card.styles.css");
      writeFileSync(
        stylesheet,
        ".card { padding: 1rem }\n.card--large .card__body { font-size: 2rem }\n",
      );
      const outputDirectory = join(directory, "output");

      await run(
        "render",
        source,
        "--styling",
        "suit",
        "--stylesheet",
        stylesheet,
        "--stylesheet-styling",
        "bem",
        "--output-directory",
        outputDirectory,
      );

      expect(process.exitCode).not.toBe(1);
      const html = readFileSync(join(outputDirectory, "Card.html"), "utf8");
      expect(html).toContain(".Card {");
      expect(html).toContain(".Card--large .Card-body {");
      // The template's own key names a BEM class, which no node carries.
      expect(console.error).toHaveBeenCalledWith(
        expect.stringContaining(
          "warning: the style key '.card--large &' at children[0].children[0] names the class 'card--large'",
        ),
      );
    });

    it("takes --stylesheet", async () => {
      const source = writeTemplate("card.json", cardTemplate);

      await run("render", source, "--stylesheet-styling", "bem");

      expect(process.exitCode).toBe(1);
      expect(console.error).toHaveBeenCalledWith(
        expect.stringContaining("so it takes --stylesheet"),
      );
    });
  });
});

describe("validate", () => {
  it("confirms a valid template", async () => {
    const source = writeTemplate("button.json", buttonTemplate);

    await run("validate", source);

    expect(process.exitCode).toBe(exitCodeBefore);
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining("valid"));
  });

  it("reports each violation of a template on its own line", async () => {
    const source = writeTemplate("tabs.json", [
      {
        type: "element",
        tag: "div",
        events: [
          { name: "keydown", handler: "go", modifiers: ["home", "end"] },
        ],
      },
    ]);

    await run("validate", source);

    expect(process.exitCode).toBe(1);
    const lines = vi
      .mocked(console.error)
      .mock.calls.map(([line]) => String(line));
    expect(lines).toEqual([
      expect.stringMatching(
        /tabs\.json: invalid - Unknown event modifier "home".* \(at \[0\]\.events\[0\]\.modifiers\[0\]\)$/,
      ),
      expect.stringMatching(
        /tabs\.json: invalid - Unknown event modifier "end".* \(at \[0\]\.events\[0\]\.modifiers\[1\]\)$/,
      ),
    ]);
  });

  it("reserves the names any target declares", async () => {
    const source = writeTemplate("field.json", {
      ...buttonTemplate,
      props: { useAttrs: { type: "string" } },
    });

    await run("validate", source);

    expect(process.exitCode).toBe(1);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("The prop 'useAttrs' takes the name of"),
    );
  });

  it("reports an invalid template and exits non-zero", async () => {
    const source = writeTemplate("broken.json", [{ type: "mystery" }]);

    await run("validate", source);

    expect(process.exitCode).toBe(1);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("invalid"),
    );
  });
});
