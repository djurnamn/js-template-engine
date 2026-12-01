import {
  flattenStylesheet,
  stylesheetClassNames,
} from "@js-template-engine/core/emitter";
import type {
  ClassScope,
  ClassScopeWarningContext,
  StylesheetLanguageExtension,
  StylesheetWriter,
  Warning,
} from "@js-template-engine/types";

import {
  vanillaExtractExportNames,
  writeVanillaExtractModule,
} from "./write-module";

/**
 * The lowest version of `@vanilla-extract/css` a written stylesheet builds
 * and type-checks against: the module uses its `@layer`, `@container`,
 * `@scope` and `@starting-style` keys and `createGlobalVar`.
 */
export const MINIMUM_VANILLA_EXTRACT_CSS_VERSION = "1.21.3";

/** The vanilla-extract extension: a stylesheet language extension. */
export type VanillaExtractExtension = StylesheetLanguageExtension;

/** The export names of each set of scoped classes read so far. */
const EXPORT_NAMES = new WeakMap<
  ReadonlySet<string>,
  ReadonlyMap<string, string>
>();

/** The export name of each class of a stylesheet. */
function exportNamesOf(
  scopedClasses: ReadonlySet<string>,
): ReadonlyMap<string, string> {
  let names = EXPORT_NAMES.get(scopedClasses);
  if (names === undefined) {
    names = vanillaExtractExportNames(scopedClasses);
    EXPORT_NAMES.set(scopedClasses, names);
  }
  return names;
}

/**
 * The scope's warning: a class the stylesheet names and none of the
 * component's nodes carries as a literal is an export of the stylesheet,
 * local to it, and matches nothing outside it.
 */
function warnings(context: ClassScopeWarningContext): Warning[] {
  return [...stylesheetClassNames(context.stylesheet.source)]
    .filter((className) => !context.carriedClasses.has(className))
    .map((className) => ({
      message:
        `The class '${className}' is named by the stylesheet of '${context.componentName}' and carried by none of its nodes; ` +
        "under the 'vanilla-extract' styling language it is an export of that stylesheet with a generated name, so a selector naming it matches no element that takes the class elsewhere. " +
        `Write it as ':global(.${className})' to keep it a global class`,
    }));
}

/**
 * The class scope vanilla-extract brings: the stylesheet is the module
 * `<Name>.css.ts`, imported as `./<Name>.css`, each class it defines is one
 * of its exports, and the component reads a class as a property of the
 * module's namespace (`styles.buttonPrimary`). An export that is missing
 * fails the component's type check.
 */
const CLASS_SCOPE: ClassScope = {
  name: "vanilla-extract",
  links: [{ kind: "binding", form: "namespace", name: "styles" }],
  stylesheetFileName: (name, fileExtension) => `${name}.${fileExtension}`,
  importSpecifier: (name, fileExtension) =>
    `./${name}.${fileExtension.replace(/\.ts$/, "")}`,
  lookup: (binding, className, scopedClasses) =>
    `${binding}.${exportNamesOf(scopedClasses ?? new Set([className])).get(className)}`,
  scopedClasses: (stylesheet) => stylesheetClassNames(stylesheet.source),
  warnings,
};

/**
 * The stylesheet writer: the component's stylesheet as a TypeScript module,
 * `<Name>.css.ts`, for the consumer's vanilla-extract build. The module is
 * written from the component's rules, flat and in the order the `css`
 * language writes them.
 */
const WRITER: StylesheetWriter = {
  language: "vanilla-extract",
  fileExtension: "css.ts",
  needsCompilation: true,
  write: (stylesheet) =>
    writeVanillaExtractModule(flattenStylesheet(stylesheet), {
      componentName: stylesheet.componentName,
      exported: stylesheet.classNames(),
      carriedTogether: (first, second) =>
        stylesheet.carriedTogether(first, second),
    }),
};

/**
 * Creates the vanilla-extract extension, which writes a component's
 * stylesheet as a vanilla-extract module: `<Name>.css.ts` with an exported
 * `style()` for each class, which the React, Vue or Svelte component
 * imports and reads its classes from. Passing it selects the language; it
 * needs a target extension and the `separate-file` placement.
 *
 * @returns The extension.
 *
 * @example
 * process(template, {
 *   extensions: [react(), bem(), vanillaExtract()],
 *   styling: { placement: 'separate-file' },
 * });
 * // files: Button.tsx, Button.css.ts
 */
export function vanillaExtract(): VanillaExtractExtension {
  return {
    key: "vanilla-extract",
    kind: "stylesheet-language",
    writer: WRITER,
    classScope: CLASS_SCOPE,
  };
}
