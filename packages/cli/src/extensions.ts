import {
  sortExtensionsByKind,
  type NamingRoot,
} from "@js-template-engine/core";
import {
  bem,
  bemNamingKeys,
  type BemOptions,
} from "@js-template-engine/extension-bem";
import { cssModules } from "@js-template-engine/extension-css-modules";
import { less } from "@js-template-engine/extension-less";
import { react } from "@js-template-engine/extension-react";
import { sass, type SassOptions } from "@js-template-engine/extension-sass";
import { suit, suitNamingKeys } from "@js-template-engine/extension-suit";
import {
  svelte,
  type SvelteOptions,
} from "@js-template-engine/extension-svelte";
import {
  tailwind,
  type TailwindOptions,
} from "@js-template-engine/extension-tailwind";
import { vanillaExtract } from "@js-template-engine/extension-vanilla-extract";
import { vue } from "@js-template-engine/extension-vue";
import type { Extension } from "@js-template-engine/types";

/**
 * The targets the CLI can render to. `html` is the engine's own output and
 * takes no target extension.
 */
export const targetNames = ["react", "vue", "svelte", "html"] as const;

/** The styling extension names the CLI can apply. */
export const stylingNames = ["bem", "suit", "tailwind"] as const;

export type TargetName = (typeof targetNames)[number];
export type StylingName = (typeof stylingNames)[number];

/**
 * @deprecated Use `targetNames` instead. `frameworkNames` is kept as an alias
 * until 3.0.0.
 */
export const frameworkNames = ["react", "vue", "svelte"] as const;

/**
 * @deprecated Use `TargetName` instead. `FrameworkName` is kept as an alias
 * until 3.0.0.
 */
export type FrameworkName = Exclude<TargetName, "html">;

/**
 * What every naming convention of a render receives: the word put in front
 * of every component's name, and when a component's root is named.
 */
export interface NamingOptions {
  namespace?: string;
  root?: NamingRoot;
}

/**
 * The key maps of the first-party naming conventions, given to each of
 * them as sources: a template written with one convention's keys renders
 * under the other with no configuration.
 */
const NAMING_SOURCES = [bemNamingKeys, suitNamingKeys];

/** What a factory of the table below builds its extension from. */
interface ExtensionSources {
  bem?: BemOptions;
  tailwind?: TailwindOptions;
  svelte?: SvelteOptions;
  naming?: NamingOptions;
  sass?: SassOptions;
}

/**
 * The one table of first-party extensions: for each flag that selects an
 * extension, the factory of each value it takes. A value with no entry
 * (`html`, `css`, `global`) is the engine's own and constructs nothing.
 * Nothing else in the CLI branches on one of these names.
 */
const EXTENSION_FACTORIES: Readonly<
  Record<
    "styling" | "target" | "stylingLanguage" | "stylingClassScope",
    Readonly<Record<string, (sources: ExtensionSources) => Extension>>
  >
> = {
  styling: {
    bem: (sources) =>
      bem({ ...sources.bem, ...sources.naming, sources: NAMING_SOURCES }),
    suit: (sources) => suit({ ...sources.naming, sources: NAMING_SOURCES }),
    tailwind: (sources) => tailwind(sources.tailwind ?? {}),
  },
  target: {
    react: () => react(),
    vue: () => vue(),
    svelte: (sources) => svelte(sources.svelte ?? {}),
  },
  stylingLanguage: {
    scss: (sources) => sass(sources.sass ?? {}),
    less: () => less(),
    "vanilla-extract": () => vanillaExtract(),
  },
  stylingClassScope: {
    module: () => cssModules(),
  },
};

/** The extension a flag's value selects, if it selects one. */
function constructed(
  key: keyof typeof EXTENSION_FACTORIES,
  value: string | undefined,
  sources: ExtensionSources,
): Extension[] {
  const factory =
    value === undefined ? undefined : EXTENSION_FACTORIES[key][value];
  return factory === undefined ? [] : [factory(sources)];
}

/**
 * Builds the extension list for one `process()` call.
 *
 * Styling extensions come first, in the order they were named on the
 * command line - the order their classes are contributed in - followed by
 * the target extension, if any.
 *
 * @param target - The target to render to; `html` or `undefined` renders
 *   HTML, which takes no target extension.
 * @param styling - Styling extension names, in application order.
 * @param bemOptions - Options forwarded to the BEM extension factory.
 * @param tailwindOptions - Options forwarded to the Tailwind extension factory.
 * @param svelteOptions - Options forwarded to the Svelte extension factory.
 * @param namingOptions - The namespace and root naming every naming
 *   convention, BEM and SUIT CSS, is built with.
 * @returns Extension instances ready for `process()`.
 */
export function buildExtensions(
  target: TargetName | undefined,
  styling: readonly StylingName[],
  bemOptions: BemOptions = {},
  tailwindOptions: TailwindOptions = {},
  svelteOptions: SvelteOptions = {},
  namingOptions: NamingOptions = {},
): Extension[] {
  const sources: ExtensionSources = {
    bem: bemOptions,
    tailwind: tailwindOptions,
    svelte: svelteOptions,
    naming: namingOptions,
  };
  return sortExtensionsByKind([
    ...styling.flatMap((name) => constructed("styling", name, sources)),
    ...constructed("target", target, sources),
  ]);
}

/** The stylesheet languages the CLI can write. */
export const stylingLanguageNames = [
  "css",
  "scss",
  "less",
  "vanilla-extract",
] as const;

/** The class scopes the CLI can write. */
export const stylingClassScopeNames = ["global", "module"] as const;

export type StylingLanguageName = (typeof stylingLanguageNames)[number];
export type StylingClassScopeName = (typeof stylingClassScopeNames)[number];

/** How a render's stylesheets are written. */
export interface StylesheetChoices {
  /** The stylesheet language; `css` when left out. */
  language?: StylingLanguageName;
  /** The class scope; `global` when left out. */
  classScope?: StylingClassScopeName;
  /** The Sass load paths and importers. */
  sass?: SassOptions;
}

/**
 * The extensions a render's stylesheets are written with: the one that
 * writes the language, the one that brings the class scope, and, where none
 * of them resolves the Sass source of a template, the Sass extension for
 * that alone.
 *
 * @param choices - The language, the class scope and the Sass options.
 * @returns The extensions, the language's first.
 * @throws When the language brings a class scope of its own and a class
 *   scope is chosen beside it.
 *
 * @example
 * stylesheetExtensions({ language: 'less', classScope: 'module' }).map(
 *   (extension) => extension.key
 * );
 * // ['less', 'css-modules', 'sass']
 */
export function stylesheetExtensions(choices: StylesheetChoices): Extension[] {
  const { language = "css", classScope = "global" } = choices;
  const sources: ExtensionSources = { sass: choices.sass };
  const written: (Extension & { classScope?: unknown })[] = constructed(
    "stylingLanguage",
    language,
    sources,
  );
  const scope = constructed("stylingClassScope", classScope, sources);
  const extensions = sortExtensionsByKind([...written, ...scope]);
  // A language whose stylesheet decides how a component reads its classes
  // takes no class scope beside it.
  if (scope.length > 0 && written[0]?.classScope !== undefined) {
    throw new Error(
      `--styling-language ${language} brings its own class scope, each class an export of the stylesheet, so it does not combine with --styling-class-scope ${classScope}; leave --styling-class-scope out`,
    );
  }
  const source = sass({ ...choices.sass, output: false });
  const claimed = new Set(
    extensions.flatMap((extension) => extension.atRules?.names ?? []),
  );
  return source.atRules.names.some((name) => claimed.has(name))
    ? extensions
    : [...extensions, source];
}

/**
 * Every target extension the CLI renders with, for validating a template
 * for all of them: a name any target's output declares is reserved, and
 * each target's own override checks run. `render` reserves their names too
 * (`reserveNamesOf`), so a prop's alias is the same for every target.
 *
 * @returns The React, Vue and Svelte extensions.
 */
export function everyTargetExtension(): Extension[] {
  return [react(), vue(), svelte()];
}
