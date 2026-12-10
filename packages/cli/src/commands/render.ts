import { statSync } from "node:fs";
import { relative, resolve } from "node:path";

import {
  normalizeTemplate,
  process as processTemplate,
  uncarriedStyleClassesOf,
} from "@js-template-engine/core";
import { lessSourceCompilers } from "@js-template-engine/extension-less";
import { sassSourceCompilers } from "@js-template-engine/extension-sass";
import {
  isClassMerge,
  isDarkSelector,
  loadTailwindCompiler,
  type TailwindCompiler,
} from "@js-template-engine/extension-tailwind";
import { attachStylesheetSource } from "@js-template-engine/stylesheet-loader";
import type {
  StylesheetLink,
  StylesheetPlacement,
} from "@js-template-engine/types";

import { componentNameFromFilePath } from "../component-name";
import {
  buildExtensions,
  everyTargetExtension,
  stylesheetExtensions,
  type FrameworkName,
  type StylingClassScopeName,
  type StylingLanguageName,
  type StylingName,
  type TargetName,
} from "../extensions";
import { writeOutputFiles } from "../output";
import { errorLines, formatError, sourceLabel } from "../reporting";
import { loadTemplate, resolveTemplateSources } from "../template-sources";

/** The `render` command's parsed options. */
export interface RenderCommandOptions {
  /** The target to render to; omitted or `html` renders HTML. */
  target?: TargetName;
  /**
   * @deprecated Use `target` instead. `framework` is kept as an alias until
   * 3.0.0.
   */
  framework?: FrameworkName;
  styling: StylingName[];
  outputDirectory: string;
  componentName?: string;
  /** Where the component's styles go; defaults to `'in-file'`. */
  stylesheetPlacement?: StylesheetPlacement;
  /**
   * @deprecated Use `stylesheetPlacement` instead. `stylingStrategy` is kept
   * as an alias until 3.0.0.
   */
  stylingStrategy?: StylesheetPlacement;
  stylingLanguage: StylingLanguageName;
  /** How the `css` language writes nested styles; defaults to `'flat'`. */
  stylingNesting: "flat" | "native";
  /**
   * Whether the stylesheet's classes are global names or local to a CSS
   * Modules stylesheet; defaults to `'global'`.
   */
  stylingClassScope: StylingClassScopeName;
  stylesheetLink: StylesheetLink;
  stylingLayer?: string;
  stylingLayerOrder: string[];
  loadPath: string[];
  /**
   * A CSS, SCSS or Less stylesheet holding the template's styles, relative
   * to the working directory. Its rules are attached to the template's
   * nodes before rendering; it takes one template file as the source.
   */
  stylesheet?: string;
  /**
   * The styling extensions whose classes the stylesheet names, when they
   * are not `styling`: the stylesheet is read in their classes and attached
   * in the render's. Takes `stylesheet`.
   */
  stylesheetStyling?: StylingName[];
  /** @deprecated Has no effect; accepted with a warning. */
  scriptingStrategy?: StylesheetPlacement;
  /** @deprecated Has no effect; accepted with a warning. */
  scriptingLanguage?: "javascript" | "typescript";
  bemElementSeparator?: string;
  bemModifierSeparator?: string;
  bemMode?: "literal" | "runtime";
  bemImportSource?: string;
  namingNamespace?: string;
  namingRoot?: "named-components" | "always";
  tailwindOutput?: "classes" | "styles" | "apply";
  /**
   * The stylesheet `@apply` statements resolve against; `false` (from
   * `--no-tailwind-reference`) writes no `@reference`.
   */
  tailwindReference?: string | boolean;
  /** What a utility `tailwindOutput: 'styles'` cannot convert becomes. */
  tailwindUnconvertible?: "error" | "keep-class" | "apply";
  /** What a style `tailwindConvertStyles` cannot convert becomes. */
  tailwindUnconvertedStyles?: "error" | "keep-style";
  tailwindDarkSelector?: string;
  tailwindConvertStyles?: boolean;
  /** The module of the function class sources pass through, with its name. */
  tailwindClassMergeImportSource?: string;
  /** The name that module exports the function under. */
  tailwindClassMergeName?: string;
  /**
   * Converts utilities through the installed `tailwindcss` under
   * `tailwindOutput: 'styles'`, in place of the built-in table.
   */
  tailwindCompiler?: boolean;
  /**
   * The theme stylesheet the compiler compiles utilities against, relative
   * to the working directory; turns the compiler on.
   */
  tailwindTheme?: string;
  /**
   * Says the theme stylesheet reaches the Tailwind build of the rendered
   * output, so `tailwindConvertStyles` writes its variables as their
   * tokens' utilities; takes `tailwindTheme`.
   */
  tailwindThemeShared?: boolean;
  /**
   * Gives every element of a converted component the part of Tailwind's
   * preflight that applies to it; takes the Tailwind compiler.
   */
  tailwindPreflightReset?: boolean;
  /**
   * Writes composed utilities as plain declarations where they sit in one
   * rule of a node; takes the Tailwind compiler.
   */
  tailwindPlainComposition?: boolean;
  /**
   * Reads the utilities written in `class` and in `conditionalAttributes`
   * classes as a style source; takes the Tailwind compiler, under every
   * `tailwindOutput`.
   */
  tailwindClassSource?: boolean;
  /**
   * With `tailwindClassSource`, the classes that stay the author's
   * although Tailwind has a utility of that name.
   */
  tailwindClassSourceExcept?: string[];
  svelteMode?: "legacy" | "runes";
}

/**
 * The compiled theme stylesheet written beside the rendered files when the
 * Tailwind compiler converts them.
 */
const TAILWIND_THEME_FILE = "tailwind-theme.css";

/** Printed once when a deprecated scripting flag is passed. */
const SCRIPTING_DEPRECATION =
  "warning: --scripting-strategy and --scripting-language are deprecated, have no effect " +
  "and will be removed in 3.0.0; the html target writes events as comments and emits no script.";

/**
 * Resolves a flag that has a deprecated alias: the current flag's value, or
 * the alias's with a warning on stderr. Both given with different values is
 * an error, reported on stderr.
 *
 * @param current - The current flag's name and value.
 * @param alias - The deprecated alias's name and value.
 * @returns The resolved value, or `{ error: true }` when the two disagree.
 */
function resolveAliasedFlag<Value>(
  current: { flag: string; value: Value | undefined },
  alias: { flag: string; value: Value | undefined },
): { value: Value | undefined } | { error: true } {
  if (alias.value === undefined) {
    return { value: current.value };
  }
  if (current.value !== undefined && current.value !== alias.value) {
    console.error(
      `error: ${alias.flag} ${String(alias.value)} and ${current.flag} ${String(current.value)} disagree; pass ${current.flag} alone`,
    );
    return { error: true };
  }
  console.error(
    `warning: ${alias.flag} is deprecated and will be removed in 3.0.0; use ${current.flag}`,
  );
  return { value: alias.value };
}

/**
 * Renders one template file, or every template in a directory, and writes
 * the generated files under the output directory.
 *
 * With the Tailwind compiler on, the compiled theme the converted output
 * reads is written to `tailwind-theme.css` in the output directory, when
 * the theme and the utilities need one.
 *
 * With a stylesheet, its rules are attached to the template's nodes, by the
 * classes the styling extensions give them, before the template renders.
 * With `stylesheetStyling`, the stylesheet names the classes of those
 * styling extensions instead, and is re-spelled into the render's.
 *
 * Warnings go to stderr; written files are listed on stdout. A template
 * that fails to load or process is reported and does not stop the
 * remaining templates; any failure makes the command exit non-zero.
 *
 * @param source - A template file or a directory of template files.
 * @param options - The parsed command-line options.
 */
export async function renderCommand(
  source: string,
  options: RenderCommandOptions,
): Promise<void> {
  let sources: string[];
  try {
    sources = resolveTemplateSources(source);
  } catch (error) {
    console.error(`error: ${formatError(error)}`);
    process.exitCode = 1;
    return;
  }

  if (
    options.tailwindDarkSelector !== undefined &&
    !isDarkSelector(options.tailwindDarkSelector)
  ) {
    console.error(
      `error: --tailwind-dark-selector takes a selector, such as '[data-mode="dark"]' or ':root[data-mode="dark"] &', with & in every member of a list or in none; received ${JSON.stringify(options.tailwindDarkSelector)}`,
    );
    process.exitCode = 1;
    return;
  }

  const target = resolveAliasedFlag<TargetName>(
    { flag: "--target", value: options.target },
    { flag: "--framework", value: options.framework },
  );
  const placement = resolveAliasedFlag<StylesheetPlacement>(
    { flag: "--stylesheet-placement", value: options.stylesheetPlacement },
    { flag: "--styling-strategy", value: options.stylingStrategy },
  );
  if ("error" in target || "error" in placement) {
    process.exitCode = 1;
    return;
  }

  if (
    options.scriptingStrategy !== undefined ||
    options.scriptingLanguage !== undefined
  ) {
    console.error(SCRIPTING_DEPRECATION);
  }

  // Loaded once for every template; a conversion to styles reads it, and a
  // conversion of styles to utilities reads its theme.
  let tailwindCompiler: TailwindCompiler | undefined;
  if (
    options.tailwindCompiler === true ||
    options.tailwindTheme !== undefined
  ) {
    const flag =
      options.tailwindTheme !== undefined
        ? "--tailwind-theme"
        : "--tailwind-compiler";
    if (
      !options.styling.includes("tailwind") ||
      (options.tailwindOutput !== "styles" &&
        options.tailwindConvertStyles !== true &&
        options.tailwindClassSource !== true)
    ) {
      console.error(
        `error: ${flag} converts utilities to styles, or styles' theme variables to utilities, so it takes --styling tailwind and --tailwind-output styles or --tailwind-convert-styles`,
      );
      process.exitCode = 1;
      return;
    }
    try {
      tailwindCompiler = await loadTailwindCompiler({
        theme: options.tailwindTheme,
        darkSelector: options.tailwindDarkSelector,
        ...(options.tailwindPreflightReset === true
          ? { preflightReset: true }
          : {}),
      });
    } catch (error) {
      console.error(`error: ${formatError(error)}`);
      process.exitCode = 1;
      return;
    }
  }

  if (
    options.tailwindPreflightReset === true &&
    options.tailwindOutput !== "styles"
  ) {
    console.error(
      "error: --tailwind-preflight-reset resets the elements of utilities converted to CSS, so it takes --tailwind-output styles",
    );
    process.exitCode = 1;
    return;
  }
  if (
    options.tailwindThemeShared === true &&
    (options.tailwindTheme === undefined ||
      options.tailwindConvertStyles !== true)
  ) {
    console.error(
      "error: --tailwind-theme-shared says the stylesheet of --tailwind-theme reaches the Tailwind build of the output, so its variables convert to their utilities; it takes --tailwind-theme and --tailwind-convert-styles",
    );
    process.exitCode = 1;
    return;
  }
  if (
    options.tailwindClassSourceExcept !== undefined &&
    options.tailwindClassSource !== true
  ) {
    console.error(
      "error: --tailwind-class-source-except names classes --tailwind-class-source leaves alone, so it takes --tailwind-class-source",
    );
    process.exitCode = 1;
    return;
  }
  for (const [flag, set] of [
    ["--tailwind-preflight-reset", options.tailwindPreflightReset],
    ["--tailwind-plain-composition", options.tailwindPlainComposition],
    ["--tailwind-class-source", options.tailwindClassSource],
  ] as const) {
    if (set === true && tailwindCompiler === undefined) {
      console.error(
        `error: ${flag} works through the installed tailwindcss, so it takes --tailwind-compiler or --tailwind-theme`,
      );
      process.exitCode = 1;
      return;
    }
  }

  if (
    options.stylesheetStyling !== undefined &&
    options.stylesheet === undefined
  ) {
    console.error(
      "error: --stylesheet-styling names the styling a --stylesheet is written for, so it takes --stylesheet",
    );
    process.exitCode = 1;
    return;
  }

  // Its rules are attached to the template before it renders.
  if (options.stylesheet !== undefined && statSync(source).isDirectory()) {
    console.error(
      `error: --stylesheet holds the styles of one component, so it takes a template file; '${source}' is a directory`,
    );
    process.exitCode = 1;
    return;
  }

  // The two flags name one function, for utilities that stay classes.
  let tailwindClassMerge: { importSource: string; name: string } | undefined;
  if (
    options.tailwindClassMergeImportSource !== undefined ||
    options.tailwindClassMergeName !== undefined
  ) {
    const candidate = {
      importSource: options.tailwindClassMergeImportSource,
      name: options.tailwindClassMergeName,
    };
    const problem =
      candidate.importSource === undefined
        ? "--tailwind-class-merge-name names the export of a module, so it takes --tailwind-class-merge-import-source"
        : candidate.name === undefined
          ? "--tailwind-class-merge-import-source names the module of a function, so it takes --tailwind-class-merge-name"
          : !isClassMerge(candidate)
            ? `--tailwind-class-merge-import-source takes a module, such as 'tailwind-merge', and --tailwind-class-merge-name the name it exports a function under, an identifier that is no reserved word, such as 'twMerge'; received ${JSON.stringify(candidate.importSource)} and ${JSON.stringify(candidate.name)}`
            : !options.styling.includes("tailwind") ||
                (options.tailwindOutput ?? "classes") !== "classes"
              ? "--tailwind-class-merge-import-source passes utility classes through a function, so it takes --styling tailwind and --tailwind-output classes"
              : undefined;
    if (problem !== undefined) {
      console.error(`error: ${problem}`);
      process.exitCode = 1;
      return;
    }
    tailwindClassMerge = candidate as { importSource: string; name: string };
  }

  let failed = false;
  for (const filePath of sources) {
    const label = sourceLabel(filePath);
    try {
      const componentName =
        options.componentName ?? componentNameFromFilePath(filePath);
      const extensions = buildExtensions(
        target.value,
        options.styling,
        {
          elementSeparator: options.bemElementSeparator,
          modifierSeparator: options.bemModifierSeparator,
          mode: options.bemMode,
          importSource: options.bemImportSource,
        },
        {
          output: options.tailwindOutput,
          darkSelector: options.tailwindDarkSelector,
          convertStyles: options.tailwindConvertStyles,
          compiler: tailwindCompiler,
          // `--no-tailwind-reference` gives `false`; a bare `true` names
          // no stylesheet and reads as the default.
          reference:
            options.tailwindReference === true
              ? undefined
              : options.tailwindReference,
          unconvertible: options.tailwindUnconvertible,
          unconvertedStyles: options.tailwindUnconvertedStyles,
          classMerge: tailwindClassMerge,
          plainComposition: options.tailwindPlainComposition,
          themeShared: options.tailwindThemeShared,
          classSource:
            options.tailwindClassSource === true &&
            options.tailwindClassSourceExcept !== undefined
              ? { except: options.tailwindClassSourceExcept }
              : options.tailwindClassSource,
        },
        {
          mode: options.svelteMode,
        },
        {
          namespace: options.namingNamespace,
          root: options.namingRoot,
        },
      );
      // The styling the stylesheet is written for, with the render's
      // options: its classes are paired with the render's.
      const writtenFor =
        options.stylesheetStyling === undefined
          ? undefined
          : buildExtensions(
              undefined,
              options.stylesheetStyling,
              {
                elementSeparator: options.bemElementSeparator,
                modifierSeparator: options.bemModifierSeparator,
              },
              {
                output: options.tailwindOutput,
                convertStyles: options.tailwindConvertStyles,
              },
              {},
              { namespace: options.namingNamespace, root: options.namingRoot },
            );
      const loaded = await loadTemplate(filePath);
      // Under --styling-language scss an SCSS stylesheet is read as SCSS,
      // so the SCSS written keeps its includes and @use lines.
      const template =
        options.stylesheet === undefined
          ? loaded
          : await attachStylesheetSource(loaded, options.stylesheet, {
              extensions,
              componentName,
              layered: options.stylingLayer !== undefined,
              stylesheetLanguage: options.stylingLanguage,
              loadPaths: options.loadPath,
              compilers: {
                ...sassSourceCompilers(),
                ...lessSourceCompilers(),
              },
              ...(writtenFor === undefined ? {} : { writtenFor }),
            });
      // A style key naming a class of the stylesheet's styling that this
      // render gives no node matches nothing.
      for (const { path, key, className } of writtenFor === undefined
        ? []
        : uncarriedStyleClassesOf(
            normalizeTemplate(template, componentName),
            extensions,
            writtenFor,
          )) {
        const where =
          path === ""
            ? `the selector '${key}' of the component's style`
            : `the style key '${key}' at ${path}`;
        console.error(
          `${label}: warning: ${where} names the class '${className}', which a node carries in the styling of --stylesheet-styling and none carries in this render's, so its rule matches nothing here`,
        );
      }
      const result = processTemplate(template, {
        componentName,
        // Every target's names stay reserved, as `validate` reserves them,
        // so a prop's alias is the same whichever target renders.
        reserveNamesOf: everyTargetExtension(),
        // The stylesheet language and the class scope are extensions too:
        // the one that writes the language selects it.
        extensions: [
          ...extensions,
          ...stylesheetExtensions({
            language: options.stylingLanguage,
            classScope: options.stylingClassScope,
            sass: { loadPaths: options.loadPath.map((path) => resolve(path)) },
          }),
        ],
        styling: {
          placement: placement.value ?? "in-file",
          nesting: options.stylingNesting,
          stylesheetLink: options.stylesheetLink,
          layer:
            options.stylingLayer === undefined
              ? undefined
              : {
                  name: options.stylingLayer,
                  order:
                    options.stylingLayerOrder.length > 0
                      ? options.stylingLayerOrder
                      : undefined,
                },
        },
      });

      for (const warning of result.warnings) {
        const location =
          warning.nodePath === undefined || warning.nodePath === ""
            ? ""
            : ` (at ${warning.nodePath})`;
        console.error(
          `${label}: ${warning.kind === "note" ? "note" : "warning"}: ${warning.message}${location}`,
        );
      }

      for (const writtenPath of writeOutputFiles(
        result.files,
        options.outputDirectory,
      )) {
        console.log(`wrote ${relative(process.cwd(), writtenPath)}`);
      }
    } catch (error) {
      failed = true;
      for (const line of errorLines(error)) {
        console.error(`${label}: error: ${line}`);
      }
    }
  }

  // The theme variables the converted output reads, once every template
  // has been converted.
  // A compiler loaded only to tell which classes are utilities converts
  // nothing, so its output has no theme stylesheet to load.
  const tailwindTheme =
    options.tailwindOutput === "styles"
      ? (tailwindCompiler?.themeCss() ?? "")
      : "";
  if (tailwindTheme !== "") {
    for (const writtenPath of writeOutputFiles(
      [{ path: TAILWIND_THEME_FILE, content: tailwindTheme }],
      options.outputDirectory,
    )) {
      console.log(`wrote ${relative(process.cwd(), writtenPath)}`);
    }
  }

  if (failed) {
    process.exitCode = 1;
  }
}
