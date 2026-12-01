import type {
  ClassScope,
  ClassScopeLink,
  Extension,
  ProcessResult,
  ScopedBlock,
  StyleLayer,
  StylesheetLanguageExtension,
  StylesheetLink,
  StylesheetPlacement,
  StylesheetWriter,
  TargetStylesheetLinks,
} from "@js-template-engine/types";

import type { NormalizedComponent } from "./normalize";

export type { StylesheetLanguageExtension };

/**
 * What links a component to its stylesheet in one build: the plain link
 * every target writes, an import in the script that binds a name, or a
 * style block with a scope attribute, as the build's target declares it.
 */
export type ResolvedClassScopeLink =
  | { readonly kind: "stylesheet" }
  | Extract<ClassScopeLink, { kind: "binding" }>
  | ({ readonly kind: "scoped-block" } & Pick<
      ScopedBlock,
      "attribute" | "binding"
    >);

/** A build's class scope: the scope and the link its target reads it through. */
export interface ResolvedClassScope {
  /** The class scope; the global one when the build passes none. */
  readonly scope: ClassScope;
  /** The link the build's target reads the scope's classes through. */
  readonly link: ResolvedClassScopeLink;
  /**
   * The name of the stylesheet language that brings the scope; `undefined`
   * for a scope passed on its own, and for the global one.
   */
  readonly language?: string;
}

/** Styling options with defaults applied. */
export interface ResolvedStylingOptions {
  /**
   * The name of the stylesheet language the build writes: `'css'` when
   * none was configured, otherwise the language of the build's writer.
   */
  language: "css" | "scss" | (string & {});
  /**
   * The stylesheet writer of the build: the built-in `css` writer, flat or
   * nested as `nesting` says, or the writer of the stylesheet language
   * extension that was passed. It is what the functions of
   * `@js-template-engine/core/emitter` take.
   */
  writer: StylesheetWriter;
  /**
   * How the `css` writer writes nested style objects: `'flat'` rules or
   * `'native'` CSS nesting; `'flat'` when none was configured.
   */
  nesting: "flat" | "native";
  /**
   * The build's class scope and the link its target reads it through; the
   * global scope, linked as a plain stylesheet, when no extension brings
   * one.
   */
  classScope: ResolvedClassScope;
  /** Where the stylesheet is placed; `'in-file'` when none was configured. */
  placement: StylesheetPlacement;
  /**
   * @deprecated Use `placement` instead, which holds the same value.
   * `outputStrategy` is kept as an alias until 3.0.0.
   */
  outputStrategy: StylesheetPlacement;
  /**
   * Whether the component links the stylesheet the `separate-file` placement
   * emits; `'component'` when none was configured.
   */
  stylesheetLink: StylesheetLink;
  /**
   * The stylesheets the component links ahead of its own, in order; empty
   * when none were configured. Optional so options built by hand without it
   * still type-check; read an absent list as empty.
   */
  precedingStylesheets?: string[];
  /** Sass load-path directories; empty when none were configured. */
  loadPaths: string[];
  /** Sass importers tried on every compile; empty when none were given. */
  sassImporters: readonly unknown[];
  /**
   * The cascade layer emitted stylesheet rules are wrapped in; `undefined`
   * when none was configured (rules emit unlayered).
   */
  layer: StyleLayer | undefined;
}

/**
 * Scripting options with defaults applied.
 *
 * @deprecated No target reads them: the html target emits no script and the
 * scripted targets write their own. Removed in 3.0.0.
 */
export interface ResolvedScriptingOptions {
  language: "javascript" | "typescript";
  outputStrategy: StylesheetPlacement;
}

/** Processing options with all defaults applied. */
export interface ResolvedProcessingOptions {
  componentName: string;
  extensions: Extension[];
  styling: ResolvedStylingOptions;
  /**
   * @deprecated No target reads it; kept so extensions that read it still
   * compile. Removed in 3.0.0.
   */
  scripting: ResolvedScriptingOptions;
}

/**
 * A target extension: takes over rendering from the built-in HTML
 * renderer and produces the target's component files (React, Vue, Svelte).
 *
 * At most one target extension may be passed per `process()` call.
 */
export interface TargetExtension extends Extension {
  /**
   * `'target'`. `'framework'` is accepted as well and kept until 3.0.0, so
   * an extension that declares it keeps working.
   */
  readonly kind: "target" | "framework";
  /**
   * Stylesheet placements this target cannot produce. Requesting one is a
   * processing error, never a silent fallback.
   */
  readonly unsupportedPlacements?: StylesheetPlacement[];
  /**
   * @deprecated Use `unsupportedPlacements` instead; its `styling` list is
   * read when `unsupportedPlacements` is absent. `unsupportedStrategies` is
   * kept as an alias until 3.0.0.
   */
  readonly unsupportedStrategies?: {
    styling?: StylesheetPlacement[];
    /**
     * @deprecated Ignored: the `scripting` option has no effect. Removed in
     * 3.0.0.
     */
    scripting?: StylesheetPlacement[];
  };
  /**
   * The links to a stylesheet the target writes beside the plain one, each
   * with the placements it writes it under: an import in its script that
   * binds a name (`{ binding: ['separate-file'] }`), and the style blocks
   * it writes with a scope attribute, by name. A class scope is read
   * through the first of its links the target declares. A scope none of
   * whose links the target declares, and a placement outside the link's
   * list, are a processing error naming the target and the scope, never a
   * silent fallback to global classes.
   */
  readonly stylesheetLinks?: TargetStylesheetLinks;
  /**
   * Whether the framework scopes the stylesheet the target writes for a
   * component under a placement, and so gives a `:global(...)` or
   * `:local(...)` wrapper in a selector its meaning (a Svelte component's
   * style block, a Vue style block marked `scoped`). Such a stylesheet
   * keeps the wrappers a template writes. Where it is absent or answers
   * `false`, and the class scope renames no class, nothing reads a wrapper
   * and it is written as its content.
   *
   * @param component - The normalized component, styling extensions applied.
   * @param placement - The build's stylesheet placement.
   * @returns Whether the framework scopes that stylesheet.
   */
  readonly scopesStylesheet?: (
    component: NormalizedComponent,
    placement: StylesheetPlacement,
  ) => boolean;
  /**
   * Whether the target's in-document style blocks pass through a build
   * step that compiles the language their `lang` attribute names (a Vue or
   * Svelte SFC `<style lang="...">`, compiled by
   * the toolchain's preprocessor for that language). When `false` or absent,
   * a styling language that needs compilation is
   * supported only with the `separate-file` placement - an in-document
   * `<style>` block (or the html target's preview) cannot parse it, so
   * `in-file`/`inline` under such a language are a processing error.
   */
  readonly compilesInDocumentStyles?: boolean;
  /**
   * The capitalized tags the target renders without an import (Vue's
   * `Transition` or `Teleport`). Processing warns about any other component
   * reference that no import, prop or binding of the component names.
   */
  readonly builtInComponents?: readonly string[];
  /**
   * Whether the target resolves a component registered globally (Vue's
   * `app.component`), so a component reference nothing imports may still
   * resolve; the processing warning about it says so.
   */
  readonly globalComponentRegistration?: boolean;
  /**
   * How a node spreading `rest` keeps the consumer's class and style, which
   * `rest` carries unmerged. `'merged'`: the target merges them with the
   * node's own (Vue). Otherwise the key of `rest` holding the consumer's class
   * (React's `className`, Svelte's `class`): a node whose class reads it, in
   * an expression entry of its own or in its class override, and whose style
   * override reads `rest.style`, keeps them. Omitted, every
   * node spreading `rest` with a class or style of its own is warned about.
   * `styleString` marks a target whose `rest.style` is the consumer's
   * style string (Svelte), which an object spread or `Object.assign` would
   * break into characters: a style override doing so is warned about.
   * `styleDirectives` marks a target that writes expression-valued style
   * properties as directives beside the spread's `style` attribute (Svelte's
   * `style:`), which keep the consumer's style: only a whole-object
   * expression or a static inline style replaces it there. A node whose
   * style leaves nothing inline - all of it in the stylesheet - replaces
   * nothing and is never warned about.
   */
  readonly restClassAndStyle?:
    | "merged"
    | {
        readonly classKey: string;
        readonly styleString?: boolean;
        readonly styleDirectives?: boolean;
      };
  /**
   * Applies the extension's component-level overrides as its render does,
   * for the checks that read the component a target sees (the component
   * references in scope). Omitted, the shared `extensions.<key>` override is
   * applied through `resolveComponentOverrides`; an extension with override
   * blocks of its own - the Svelte extension's per-mode blocks - applies
   * those too.
   */
  readonly resolveComponentOverrides?: (
    component: NormalizedComponent,
  ) => NormalizedComponent;
  render(
    component: NormalizedComponent,
    options: ResolvedProcessingOptions,
  ): ProcessResult;
}

/** @deprecated Use `TargetExtension`; removed in 3.0.0. */
export type FrameworkExtension = TargetExtension;

/**
 * Returns true when an extension is a target extension: one whose `kind` is
 * `'target'` (or `'framework'`) and that renders.
 *
 * @param extension - The extension to check.
 * @returns Whether the extension is a target extension.
 */
export function isTargetExtension(
  extension: Extension,
): extension is TargetExtension {
  const kind = (extension as TargetExtension).kind;
  return (
    (kind === "target" || kind === "framework") &&
    typeof (extension as TargetExtension).render === "function"
  );
}

/**
 * Returns true when an extension is a stylesheet language extension: one
 * whose `kind` is `'stylesheet-language'` and that carries a writer.
 *
 * @param extension - The extension to check.
 * @returns Whether the extension is a stylesheet language extension.
 */
export function isStylesheetLanguageExtension(
  extension: Extension,
): extension is StylesheetLanguageExtension {
  const candidate = extension as Partial<StylesheetLanguageExtension>;
  return (
    candidate.kind === "stylesheet-language" &&
    typeof candidate.writer === "object" &&
    candidate.writer !== null
  );
}

/**
 * @deprecated Use `isTargetExtension` instead. `isFrameworkExtension` is kept
 * as an alias until 3.0.0.
 */
export function isFrameworkExtension(
  extension: Extension,
): extension is TargetExtension {
  return isTargetExtension(extension);
}
