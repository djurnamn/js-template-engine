import { readFileSync } from "node:fs";
import { join } from "node:path";

import { svelteModes } from "@js-template-engine/extension-svelte";
import { Command, InvalidArgumentError, Option } from "commander";

import { registerImportCommand } from "./commands/import";
import { renderCommand } from "./commands/render";
import { validateCommand } from "./commands/validate";
import {
  stylingClassScopeNames,
  stylingLanguageNames,
  stylingNames,
  targetNames,
  type StylingName,
} from "./extensions";

const stylesheetPlacements = ["inline", "in-file", "separate-file"];
const stylesheetLinks = ["component", "none"];

/**
 * Parses the `--styling` value: a comma-separated list of styling
 * extension names, kept in the order given.
 *
 * @param value - The raw flag value, e.g. `'bem,tailwind'`.
 * @returns The styling extension names.
 */
export function parseStylingList(value: string): StylingName[] {
  const names = value
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name.length > 0);

  for (const name of names) {
    if (!(stylingNames as readonly string[]).includes(name)) {
      throw new InvalidArgumentError(
        `Unknown styling extension '${name}'. Allowed choices are ${stylingNames.join(", ")}.`,
      );
    }
  }
  return names as StylingName[];
}

/**
 * Parses the `--styling-layer-order` value: a comma-separated list of
 * cascade-layer names, kept in the order given.
 *
 * @param value - The raw flag value, e.g. `'kit.reset,kit.components'`.
 * @returns The layer names.
 */
export function parseLayerOrder(value: string): string[] {
  return value
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name.length > 0);
}

/**
 * Collects a repeatable option's values into an array, preserving order.
 * Used for `--load-path`, which may be given more than once.
 *
 * @param value - One occurrence's value.
 * @param previous - The values accumulated so far.
 * @returns The accumulated values including this one.
 */
export function collectRepeated(value: string, previous: string[]): string[] {
  return [...previous, value];
}

/**
 * Creates the `js-template-engine` command-line program.
 *
 * @returns The configured program; call `parseAsync` to run it.
 */
export function createProgram(): Command {
  const { version } = JSON.parse(
    readFileSync(join(__dirname, "..", "package.json"), "utf8"),
  ) as { version: string };

  const program = new Command();
  program
    .name("js-template-engine")
    .description(
      "Render data-defined component templates to HTML, React, Vue, or Svelte",
    )
    .version(version);

  program
    .command("render")
    .description(
      "Render a template file, or every template in a directory, to output files",
    )
    .argument("<source>", "template file or directory of template files")
    .addOption(
      new Option(
        "--target <name>",
        "target to render to; html is annotated HTML and CSS (default 'html')",
      ).choices(targetNames),
    )
    .addOption(
      new Option("--framework <name>", "deprecated alias of --target")
        .choices(targetNames.filter((name) => name !== "html"))
        .hideHelp(),
    )
    .option(
      "--styling <names>",
      `comma-separated styling extensions (${stylingNames.join(", ")}), applied in order`,
      parseStylingList,
      [] as StylingName[],
    )
    .option(
      "-o, --output-directory <path>",
      "directory generated files are written to",
      "./output",
    )
    .option(
      "-n, --component-name <name>",
      "component name for templates that declare none; defaults to the source filename in PascalCase",
    )
    .addOption(
      new Option(
        "--stylesheet-placement <placement>",
        "where the component's styles go: inline style attributes, a style block in the component, or a stylesheet file of its own (default 'in-file')",
      ).choices(stylesheetPlacements),
    )
    .addOption(
      new Option(
        "--styling-strategy <placement>",
        "deprecated alias of --stylesheet-placement",
      )
        .choices(stylesheetPlacements)
        .hideHelp(),
    )
    .addOption(
      new Option(
        "--styling-language <language>",
        "stylesheet output language; vanilla-extract writes <Name>.css.ts, each class an export the component reads",
      )
        .choices([...stylingLanguageNames])
        .default("css"),
    )
    .addOption(
      new Option(
        "--styling-nesting <nesting>",
        "how the css language writes nested styles: flat rules, or native CSS nesting (css only)",
      )
        .choices(["flat", "native"])
        .default("flat"),
    )
    .addOption(
      new Option(
        "--styling-class-scope <scope>",
        "whether the stylesheet's classes are global names, or local to a CSS Modules stylesheet (<Name>.module.css) the component reads them from",
      )
        .choices([...stylingClassScopeNames])
        .default("global"),
    )
    .addOption(
      new Option(
        "--stylesheet-link <mode>",
        "whether the component links the stylesheet emitted by --stylesheet-placement separate-file; 'none' emits it unlinked",
      )
        .choices(stylesheetLinks)
        .default("component"),
    )
    .option(
      "--styling-layer <name>",
      "cascade layer emitted stylesheet rules are wrapped in; omitted emits them unlayered",
    )
    .option(
      "--styling-layer-order <names>",
      "comma-separated cascade layer order declared ahead of the wrapper, e.g. kit.reset,kit.components",
      parseLayerOrder,
      [] as string[],
    )
    .option(
      "--stylesheet <path>",
      "a CSS, SCSS or Less stylesheet holding the template's styles, each rule attached to the node its selector names before rendering; takes one template file",
    )
    .option(
      "--stylesheet-styling <names>",
      "with --stylesheet, the comma-separated styling extensions whose classes the stylesheet names, when they are not --styling's: each class is paired with the one --styling gives the same place, and the rules re-spelled (default: --styling)",
      parseStylingList,
    )
    .option(
      "--load-path <path>",
      "sass load-path directory for resolving @use/@include under styling-language css, less or vanilla-extract, and the imports of a --stylesheet (repeatable)",
      collectRepeated,
      [] as string[],
    )
    .addOption(
      new Option(
        "--scripting-strategy <strategy>",
        "deprecated, has no effect: no output contains a script",
      ).choices(stylesheetPlacements),
    )
    .addOption(
      new Option(
        "--scripting-language <language>",
        "deprecated, has no effect: no output contains a script",
      ).choices(["javascript", "typescript"]),
    )
    .option(
      "--bem-element-separator <separator>",
      "separator between BEM block and element (default '__')",
    )
    .option(
      "--bem-modifier-separator <separator>",
      "separator before a BEM modifier (default '--')",
    )
    .addOption(
      new Option(
        "--bem-mode <mode>",
        "how BEM classes are rendered: literal class strings, or use-bem bem(...) calls for the react, vue and svelte targets (default 'literal')",
      ).choices(["literal", "runtime"]),
    )
    .option(
      "--bem-import-source <package>",
      "package the use-bem helper is imported from in runtime mode (default 'use-bem')",
    )
    .option(
      "--naming-namespace <word>",
      "word put in front of every component's name by the naming conventions, bem and suit: 'djui' gives djui-button under BEM and djui-Button under SUIT CSS",
    )
    .addOption(
      new Option(
        "--naming-root <root>",
        "when a naming convention names a component's root element without a name of its own: in a component that names at least one node, or in every component (default 'named-components')",
      ).choices(["named-components", "always"]),
    )
    .addOption(
      new Option(
        "--tailwind-output <output>",
        "what the Tailwind extension contributes: utility classes, styles converted from them, or @apply statements in the rules of the component's own classes for a Tailwind build to resolve (default 'classes')",
      ).choices(["classes", "styles", "apply"]),
    )
    .option(
      "--tailwind-reference <specifier>",
      "with --tailwind-output apply or --tailwind-unconvertible apply, the stylesheet the @apply statements resolve against, written as @reference at the end of the stylesheet (default 'tailwindcss')",
    )
    .option(
      "--no-tailwind-reference",
      "write no @reference, for stylesheets imported into a Tailwind entry stylesheet",
    )
    .addOption(
      new Option(
        "--tailwind-unconvertible <fallback>",
        "with --tailwind-output styles, what happens to a utility that cannot be converted: an error, the class is kept, or it is written as an @apply statement (default 'error')",
      ).choices(["error", "keep-class", "apply"]),
    )
    .addOption(
      new Option(
        "--tailwind-unconverted-styles <fallback>",
        "with --tailwind-convert-styles, what happens to a style with no utility form: an error, or it stays a stylesheet rule (default 'error')",
      ).choices(["error", "keep-style"]),
    )
    .option(
      "--tailwind-dark-selector <selector>",
      "with --tailwind-output styles, the selector dark: utilities follow instead of prefers-color-scheme, such as ':root[data-mode=\"dark\"] &' or '.dark'",
    )
    .option(
      "--tailwind-compiler",
      "with --tailwind-output styles, convert utilities through the installed tailwindcss (version 4) in place of the built-in table; with --tailwind-convert-styles, check a style's default theme variables against the theme before writing them as their utilities",
    )
    .option(
      "--tailwind-theme <path>",
      "with --tailwind-output styles, the theme stylesheet the installed tailwindcss compiles utilities against, and with --tailwind-convert-styles the theme whose variables become their tokens' utilities (var(--color-primary) as bg-primary) under --tailwind-theme-shared; turns --tailwind-compiler on",
    )
    .option(
      "--tailwind-preflight-reset",
      "with --tailwind-output styles and --tailwind-compiler or --tailwind-theme, give every element of a converted component the part of Tailwind's preflight that applies to it, in the base.reset cascade layer, so the page needs no reset",
    )
    .option(
      "--tailwind-plain-composition",
      "with --tailwind-compiler or --tailwind-theme, write shadows, rings, transforms, filters and gradients as plain declarations where the utilities composing them sit in one rule of a node",
    )
    .option(
      "--tailwind-class-source",
      "with --tailwind-compiler or --tailwind-theme, read the utilities written in a node's class and in the classes of its conditionalAttributes entries as if they were written in extensions.tailwind.classes; works under every --tailwind-output",
    )
    .option(
      "--tailwind-class-source-except <classes>",
      "with --tailwind-class-source, a comma-separated list of the classes that stay the author's although Tailwind has a utility of that name, such as 'container,grid'",
      (value: string) =>
        value
          .split(",")
          .map((name) => name.trim())
          .filter((name) => name !== ""),
    )
    .option(
      "--tailwind-convert-styles",
      "convert each element's authored style into Tailwind utility classes",
    )
    .option(
      "--tailwind-theme-shared",
      "with --tailwind-convert-styles and --tailwind-theme, say the theme stylesheet reaches the Tailwind build of the output, so its variables become their tokens' utilities (var(--color-primary) as bg-primary); without it they stay arbitrary values",
    )
    .option(
      "--tailwind-class-merge-import-source <module>",
      "with --styling tailwind and --tailwind-output classes, the module of a function the react, vue and svelte targets pass a node's utilities through where they meet a class decided at run time, so the later class replaces a utility it collides with, such as 'tailwind-merge'; takes --tailwind-class-merge-name",
    )
    .option(
      "--tailwind-class-merge-name <name>",
      "the name the module of --tailwind-class-merge-import-source exports the function under, an identifier that is no reserved word, such as 'twMerge'",
    )
    .addOption(
      new Option(
        "--svelte-mode <mode>",
        "how the Svelte target emits: classic component syntax, or Svelte 5 runes components with $props() and snippets (default 'legacy')",
      ).choices(svelteModes),
    )
    .action(renderCommand);

  program
    .command("validate")
    .description("Validate a template file, or every template in a directory")
    .argument("<source>", "template file or directory of template files")
    .action(validateCommand);

  registerImportCommand(program);

  return program;
}
