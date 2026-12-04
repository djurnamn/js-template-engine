import type {
  ClassScopeExtension,
  Extension,
  ProcessingOptions,
  ProcessResult,
  StylesheetLanguageExtension,
  StylesheetPlacement,
  Template,
  Warning,
} from "@js-template-engine/types";

import {
  assertOneClaimPerAtRule,
  atRuleClaimsOf,
  carriesClaimedKeys,
  collectUnresolvedKeyWarnings,
  resolveClaimedStyles,
  resolvedAtRulesOf,
} from "./claimed-at-rules";
import {
  isStylesheetLanguageExtension,
  isTargetExtension,
  type ResolvedClassScope,
  type ResolvedProcessingOptions,
  type TargetExtension,
} from "./extension";
import { collectClassOverrideWarnings } from "./class-overrides";
import { classRuntimeOf } from "./class-runtime";
import { resolveComponentOverrides } from "./component-overrides";
import { collectComponentReferenceWarnings } from "./component-references";
import { collectEventOverrideWarnings } from "./event-overrides";
import { topLevelDeclarations } from "./expression-scope";
import {
  classScopeLinkFor,
  classScopeLinkPlacements,
  collectClassScopeWarnings,
  describeClassScope,
  GLOBAL_CLASS_SCOPE,
  isClassScopeExtension,
} from "./html/class-scope";
import { renderHtml } from "./html/render-html";
import { collectSharedSelectorWarnings } from "./html/styles";
import { stylesheetToolsFor } from "./html/stylesheet-tools";
import { cssWriter } from "./html/writers/css";
import { importedNames, partitionImports } from "./import-statements";
import { isBindableName, scriptDeclarations } from "./local-bindings";
import { normalizeTemplate, type NormalizedComponent } from "./normalize";
import { collectOverrideKeyWarnings } from "./override-keys";
import { collectRoutingWarnings } from "./passthrough-routing";
import {
  asProcessingReservation,
  reservedBindingNames,
  resolveReservedNames,
} from "./reserved-names";
import { collectRestSpreadWarnings } from "./rest-spread";
import {
  collectIncludeDeprecations,
  IMPLIED_LANGUAGES,
  impliedWriter,
  withImpliedSass,
} from "./sass-transition";
import {
  applyStylingExtensions,
  isStylingExtension,
  type StylingExtension,
} from "./styling-extensions";
import { TemplateError } from "./TemplateError";
import { validateOverridesOf, validateTemplate } from "./validate";

/**
 * Processes a template into output files.
 *
 * The pipeline validates the template for the extensions passed (throwing a
 * `TemplateError` with a node path for each violation), then renders it - with the built-in
 * HTML renderer, or with the target extension passed in
 * `options.extensions`. Styling defaults to the `in-file` stylesheet
 * placement.
 * The `scripting` option is deprecated and has no effect: no target emits a
 * script the option could shape.
 *
 * A template is trusted input: an expression that reads only the
 * component's declared ids is run as JavaScript to print its value in the
 * html output, and `renderInstance` runs every expression.
 *
 * @param template - The template to process.
 * @param options - Processing options; extensions are passed directly.
 * @returns The generated files and any non-fatal warnings.
 *
 * @example
 * const result = process(template, { componentName: 'Button' });
 * // result.files[0] = { path: 'Button.html', content: '...' }
 */
export function process(
  template: Template,
  options: ProcessingOptions = {},
): ProcessResult {
  assertOneClaimPerAtRule(options.extensions ?? []);
  // The extensions the build's styles are read with, an extension the
  // engine brings itself among them.
  const stylesheetExtensions = withImpliedSass(options);
  const stylesheetLanguage = stylesheetLanguageOf(options);
  const classScopeExtension = classScopeExtensionOf(
    options,
    stylesheetLanguage,
  );
  const scope =
    stylesheetLanguage?.classScope ??
    classScopeExtension?.classScope ??
    GLOBAL_CLASS_SCOPE;
  const targets = (options.extensions ?? []).filter(isTargetExtension);
  // The link the build's target reads the scope's classes through. A scope
  // the target cannot link is an error once the template is validated, so
  // until then it stands as its first link says.
  const classScope: ResolvedClassScope = {
    scope,
    link: classScopeLinkFor(scope, targets[0]?.stylesheetLinks) ??
      scope.links.find((link) => link.kind === "binding") ?? {
        kind: "stylesheet",
      },
    ...(stylesheetLanguage?.classScope === undefined
      ? {}
      : { language: stylesheetLanguage.writer.language }),
  };
  // The binding a scripted target imports its stylesheet's classes as is a
  // name of the component's scope, reserved like an extension's own.
  const reserveNamesOf = [
    ...(options.reserveNamesOf ?? []),
    ...classScopeReservation(options, classScope),
    ...classListFunctionReservation(options),
  ];
  validateTemplate(template, {
    extensions: options.extensions,
    reserveNamesOf,
    wholeBuild: true,
  });

  const placement = resolvePlacement(options);
  assertLayerShape(options);
  assertLanguageValue(options, stylesheetLanguage);
  const writer =
    stylesheetLanguage?.writer ??
    impliedWriter(options.styling?.language) ??
    cssWriter(options.styling?.nesting);
  const resolved: ResolvedProcessingOptions = {
    componentName: options.componentName ?? "Component",
    extensions: options.extensions ?? [],
    styling: {
      language: writer.language,
      writer,
      nesting: options.styling?.nesting ?? "flat",
      classScope,
      placement,
      outputStrategy: placement,
      stylesheetLink: options.styling?.stylesheetLink ?? "component",
      precedingStylesheets: precedingStylesheetsOf(options),
      loadPaths: options.styling?.loadPaths ?? [],
      sassImporters: options.styling?.sassImporters ?? [],
      layer: options.styling?.layer,
    },
    scripting: {
      language: options.scripting?.language ?? "javascript",
      outputStrategy: options.scripting?.outputStrategy ?? "in-file",
    },
  };

  const normalized = normalizeTemplate(template, resolved.componentName);

  // An at-rule key an extension claims is resolved to CSS before styling
  // extensions and rendering, unless the build's writer passes it through
  // for its language's own build.
  const claims = atRuleClaimsOf(stylesheetExtensions);
  const resolvedAtRules = resolvedAtRulesOf(claims);
  const resolving = new Set<unknown>();
  const component = {
    ...resolveClaimedStyles(
      normalized,
      claims,
      writer,
      (passedThrough) => stylesheetToolsFor(resolvedAtRules, passedThrough),
      (claim) => resolving.add(claim),
    ),
    resolvedAtRules,
  };
  // An extension the engine brings itself takes part in the build where
  // the template holds a key it claims (validation checked its block
  // then), where it writes the build's language, or where it resolved the
  // component's styles. In any other build its override block is inert, as
  // an absent extension's is.
  const passedExtensions = options.extensions ?? [];
  const implied = stylesheetExtensions.filter(
    (extension) => !passedExtensions.includes(extension),
  );
  const writesImpliedLanguage =
    stylesheetLanguage === undefined &&
    impliedWriter(options.styling?.language) !== undefined;
  const joinedLate = implied.filter(
    (extension) =>
      !carriesClaimedKeys(template, extension.atRules) &&
      (writesImpliedLanguage || resolving.has(extension.atRules)),
  );
  validateOverridesOf(template, joinedLate);
  const takingPart = [
    ...passedExtensions,
    ...implied.filter(
      (extension) =>
        joinedLate.includes(extension) ||
        carriesClaimedKeys(template, extension.atRules),
    ),
  ];

  if (targets.length > 1) {
    throw new TemplateError(
      `At most one target extension may be passed per process() call; received: ${targets
        .map((extension) => extension.key)
        .join(", ")}`,
    );
  }

  const styling = applyStylingExtensions(
    component,
    resolved.extensions,
    resolved.styling,
  );

  const target = targets[0];
  assertStylesheetLinkSupport(resolved);
  assertLanguageSupport(target, resolved);
  assertClassScopeSupport(target, resolved, styling.component);
  if (target !== undefined) {
    assertClassListFunctionsFree(target, resolved, styling.component);
  }
  let result: ProcessResult;
  if (target === undefined) {
    result = renderHtml(styling.component, resolved);
  } else {
    assertPlacementSupport(target, resolved);
    // The names the build's extensions, and those it reserves names of,
    // declare in every component, which the target's prop aliases steer
    // clear of.
    const reservedNames = reservedBindingNames(
      resolveReservedNames([...resolved.extensions, ...reserveNamesOf], {
        template,
        twoWayProps: [],
      }),
    );
    result = target.render(
      {
        ...styling.component,
        reservedNames,
        stylesheetScoped:
          target.scopesStylesheet?.(
            styling.component,
            resolved.styling.placement,
          ) === true,
      },
      resolved,
    );
  }

  const deprecations = [
    ...placementDeprecations(options),
    ...scriptingDeprecations(options),
    ...collectIncludeDeprecations(normalized),
  ];
  // A static preview spreads nothing, so the rest-spread hazard is a
  // scripted target's alone.
  const restSpreads =
    target === undefined
      ? []
      : [
          ...collectRestSpreadWarnings(
            styling.component,
            target,
            resolved.styling.placement,
          ),
          // A class override that leaves out a styling extension's classes.
          ...(styling.contributedClasses === undefined
            ? []
            : collectClassOverrideWarnings(
                styling.component,
                styling.contributedClasses,
                target,
              )),
          ...collectRoutingWarnings(
            normalized.children,
            Array.isArray(template) ? "" : "children",
          ),
        ];
  // A component reference and a tag override are a scripted target's alone:
  // the html target writes a reference as a comment, which needs no import,
  // and reads no override.
  const rootPath = Array.isArray(template) ? "" : "children";
  const references =
    target === undefined
      ? []
      : [
          ...collectComponentReferenceWarnings(
            normalized,
            target.key,
            target.builtInComponents,
            rootPath,
            target.globalComponentRegistration === true,
            target.resolveComponentOverrides,
          ),
        ];
  const overrideKeys = collectOverrideKeyWarnings(
    normalized,
    takingPart,
    rootPath,
  );
  // Only the target being built renders its events override.
  const eventOverrides =
    target === undefined
      ? []
      : collectEventOverrideWarnings(normalized, target.key, rootPath);
  // Every target writes the same stylesheet, so a shared selector styled
  // two ways warns in each.
  const sharedSelectors = collectSharedSelectorWarnings(
    styling.component,
    resolved.styling.placement,
    rootPath,
  );
  const unresolvedKeys = collectUnresolvedKeyWarnings(
    styling.component,
    claims,
    writer,
    rootPath,
  );
  // What the stylesheet names that a class scope makes local and that is
  // meant to be read outside it.
  const classScopeNames = collectClassScopeWarnings(
    styling.component,
    resolved.styling,
    rootPath,
  );
  if (
    styling.warnings.length === 0 &&
    sharedSelectors.length === 0 &&
    classScopeNames.length === 0 &&
    unresolvedKeys.length === 0 &&
    deprecations.length === 0 &&
    restSpreads.length === 0 &&
    references.length === 0 &&
    overrideKeys.length === 0 &&
    eventOverrides.length === 0
  ) {
    return result;
  }
  return {
    ...result,
    warnings: [
      ...deprecations,
      ...overrideKeys,
      ...eventOverrides,
      ...styling.warnings,
      ...sharedSelectors,
      ...classScopeNames,
      ...unresolvedKeys,
      ...restSpreads,
      ...references,
      ...result.warnings,
    ],
  };
}

/**
 * Resolves the stylesheet placement from `styling.placement` and its
 * deprecated alias `styling.outputStrategy`, defaulting to `'in-file'`.
 * Both set to different placements is a processing error.
 */
function resolvePlacement(options: ProcessingOptions): StylesheetPlacement {
  const placement = options.styling?.placement;
  const outputStrategy = options.styling?.outputStrategy;
  if (
    placement !== undefined &&
    outputStrategy !== undefined &&
    placement !== outputStrategy
  ) {
    throw new TemplateError(
      `'styling.placement' ('${placement}') and the deprecated 'styling.outputStrategy' ('${outputStrategy}') are both set and differ; keep styling.placement`,
    );
  }
  return placement ?? outputStrategy ?? "in-file";
}

/**
 * Checks the shape of `styling.layer` when it is passed: an object whose
 * `name` is a non-empty string, with an `order` that is a list of strings
 * or absent. A JavaScript caller or a kit's configuration can hand the
 * option a bare string, which would otherwise be written as the layer name
 * `undefined`.
 */
function assertLayerShape(options: ProcessingOptions): void {
  const layer: unknown = options.styling?.layer;
  if (layer === undefined) {
    return;
  }
  const described = describeOptionValue;
  if (typeof layer !== "object" || layer === null || Array.isArray(layer)) {
    throw new TemplateError(
      `'styling.layer' must be an object with a 'name' (such as { name: 'components' }); got ${described(layer)}`,
    );
  }
  const { name, order } = layer as { name?: unknown; order?: unknown };
  if (typeof name !== "string" || name.trim() === "") {
    throw new TemplateError(
      `'styling.layer.name' must be a non-empty string naming the cascade layer; got ${name === undefined ? "no name" : typeof name === "string" ? "an empty string" : described(name)}`,
    );
  }
  if (
    order !== undefined &&
    (!Array.isArray(order) ||
      order.some((entry) => typeof entry !== "string" || entry.trim() === ""))
  ) {
    throw new TemplateError(
      `'styling.layer.order' must be a list of layer names; got ${Array.isArray(order) ? "a list with an entry that is not a non-empty string" : described(order)}`,
    );
  }
}

/**
 * Describes an option value of the wrong kind for an error message: `an
 * array`, `null`, `the string 'x'`, `an object`, `a number`.
 */
function describeOptionValue(value: unknown): string {
  if (Array.isArray(value)) return "an array";
  if (value === null) return "null";
  if (typeof value === "string") return `the string '${value}'`;
  const kind = typeof value;
  return /^[aeiou]/.test(kind) ? `an ${kind}` : `a ${kind}`;
}

/**
 * The `styling.language` values a call takes with no stylesheet language
 * extension: the built-in `css`, and a language written through an
 * extension the engine brings itself.
 */
const STYLING_LANGUAGES: readonly string[] = ["css", ...IMPLIED_LANGUAGES];

/**
 * The stylesheet language extension a call passes, when it passes one.
 *
 * @throws TemplateError When more than one is passed.
 */
function stylesheetLanguageOf(
  options: ProcessingOptions,
): StylesheetLanguageExtension | undefined {
  const passed = (options.extensions ?? []).filter(
    isStylesheetLanguageExtension,
  );
  if (passed.length > 1) {
    throw new TemplateError(
      `At most one stylesheet language extension may be passed per process() call; received: ${passed
        .map((extension) => extension.key)
        .join(", ")}`,
    );
  }
  return passed[0];
}

/**
 * The class scope extension a call passes, when it passes one.
 *
 * @throws TemplateError When more than one is passed, when one is passed
 *   beside a stylesheet language that brings a class scope of its own, or
 *   when the call sets `styling.classScope`, which is no styling option.
 */
function classScopeExtensionOf(
  options: ProcessingOptions,
  stylesheetLanguage: StylesheetLanguageExtension | undefined,
): ClassScopeExtension | undefined {
  const option: unknown = (options.styling as { classScope?: unknown })
    ?.classScope;
  if (option !== undefined) {
    throw new TemplateError(
      `'styling.classScope' is not a styling option; a class scope is an extension passed in 'extensions', such as cssModules() from '@js-template-engine/extension-css-modules' for CSS Modules. Got ${describeOptionValue(option)}`,
    );
  }
  const passed = (options.extensions ?? []).filter(isClassScopeExtension);
  if (passed.length > 1) {
    throw new TemplateError(
      `At most one class scope extension may be passed per process() call; received: ${passed
        .map((extension) => extension.key)
        .join(", ")}`,
    );
  }
  if (passed.length === 1 && stylesheetLanguage?.classScope !== undefined) {
    throw new TemplateError(
      `The '${stylesheetLanguage.writer.language}' styling language brings its own class scope, each class an export of the stylesheet, so it cannot be combined with the '${passed[0].classScope.name}' class scope; pass one or the other`,
    );
  }
  return passed[0];
}

/**
 * Checks `styling.language` and `styling.nesting` when they are passed.
 * Without a stylesheet language extension the language is one of
 * {@link STYLING_LANGUAGES}; with one it is unset or the extension's own,
 * since the extension selects the language. The nesting is `'flat'` or
 * `'native'`, and `'native'` only beside the `'css'` language, whose option
 * it is.
 */
function assertLanguageValue(
  options: ProcessingOptions,
  stylesheetLanguage: StylesheetLanguageExtension | undefined,
): void {
  const languageOption: unknown = options.styling?.language;
  const brought = stylesheetLanguage?.writer.language;
  if (
    brought !== undefined &&
    languageOption !== undefined &&
    languageOption !== brought
  ) {
    throw new TemplateError(
      `The '${stylesheetLanguage!.key}' extension writes the '${brought}' styling language, so 'styling.language' is left unset or set to '${brought}'; got ${describeOptionValue(languageOption)}. Remove the extension to write another language`,
    );
  }
  if (
    brought === undefined &&
    languageOption !== undefined &&
    !(STYLING_LANGUAGES as readonly unknown[]).includes(languageOption)
  ) {
    throw new TemplateError(
      `'styling.language' must be one of ${STYLING_LANGUAGES.map((language) => `'${language}'`).join(", ")}, or the language of a stylesheet language extension passed in 'extensions' (such as less() from '@js-template-engine/extension-less' for 'less'); got ${describeOptionValue(languageOption)}`,
    );
  }
  const nesting: unknown = options.styling?.nesting;
  if (nesting === undefined) {
    return;
  }
  if (nesting !== "flat" && nesting !== "native") {
    throw new TemplateError(
      `'styling.nesting' must be 'flat' or 'native'; got ${describeOptionValue(nesting)}`,
    );
  }
  const language = brought ?? options.styling?.language ?? "css";
  if (nesting === "native" && language !== "css") {
    throw new TemplateError(
      `The 'native' styling nesting applies to the 'css' styling language only; received the '${language}' language, which ${stylesheetLanguage?.classScope === undefined ? "writes nested blocks of its own" : "writes no CSS text to nest"}`,
    );
  }
}

/**
 * The processing warning emitted when `styling.outputStrategy` is passed
 * without `styling.placement`.
 */
const OUTPUT_STRATEGY_DEPRECATION_MESSAGE =
  "The 'styling.outputStrategy' option is deprecated and will be removed " +
  "in 3.0.0; use 'styling.placement', which takes the same values.";

/**
 * Returns the `styling.outputStrategy` deprecation warning when the old key
 * is passed and `styling.placement` is not.
 */
function placementDeprecations(options: ProcessingOptions): Warning[] {
  return options.styling?.outputStrategy !== undefined &&
    options.styling.placement === undefined
    ? [{ message: OUTPUT_STRATEGY_DEPRECATION_MESSAGE }]
    : [];
}

/** The processing warning emitted when the `scripting` option is passed. */
const SCRIPTING_DEPRECATION_MESSAGE =
  "The 'scripting' option is deprecated, has no effect and will be removed " +
  "in 3.0.0; the html target writes events as comments and emits no script.";

/**
 * Returns the `scripting` deprecation warning when the option is passed at
 * all, whatever its values.
 */
function scriptingDeprecations(options: ProcessingOptions): Warning[] {
  return options.scripting === undefined
    ? []
    : [{ message: SCRIPTING_DEPRECATION_MESSAGE }];
}

/**
 * The stylesheets the component links ahead of its own, as passed: an array
 * of non-empty specifiers, each listed once. Any other value is a
 * processing error, never a silently dropped link.
 */
function precedingStylesheetsOf(options: ProcessingOptions): string[] {
  const listed: unknown = options.styling?.precedingStylesheets;
  if (listed === undefined) {
    return [];
  }
  if (!Array.isArray(listed)) {
    throw new TemplateError(
      `'precedingStylesheets' must be an array of stylesheet specifiers, such as ['./Base.css']; got ${typeof listed}`,
    );
  }
  const seen = new Set<string>();
  for (const specifier of listed) {
    if (typeof specifier !== "string" || specifier.trim() === "") {
      throw new TemplateError(
        "Each of 'precedingStylesheets' must be a non-empty stylesheet specifier, such as './Base.css'",
      );
    }
    if (/["'<>\n]/.test(specifier)) {
      throw new TemplateError(
        `The preceding stylesheet '${specifier}' holds a quote, an angle bracket or a line break, which would end its link early`,
      );
    }
    if (seen.has(specifier)) {
      throw new TemplateError(
        `The preceding stylesheet '${specifier}' is listed twice`,
      );
    }
    seen.add(specifier);
  }
  return [...listed];
}

/**
 * Enforces the `stylesheetLink` reach: leaving the emitted stylesheet
 * unlinked is meaningful only under the `separate-file` placement, the one
 * that emits a stylesheet of its own. Under `in-file` and `inline` there is
 * no separate file to leave unlinked, so `'none'` is a processing error
 * rather than a silently ignored option.
 */
function assertStylesheetLinkSupport(options: ResolvedProcessingOptions): void {
  if (options.styling.stylesheetLink !== "none") {
    return;
  }
  if ((options.styling.precedingStylesheets ?? []).length > 0) {
    throw new TemplateError(
      "The 'none' stylesheet link links no stylesheet, so it cannot be passed beside precedingStylesheets, " +
        "which the component links ahead of its own; leave the list out, or link the stylesheets",
    );
  }
  if (options.styling.placement === "separate-file") {
    return;
  }
  throw new TemplateError(
    `The 'none' stylesheet link requires the 'separate-file' stylesheet placement - ` +
      `there is no separate stylesheet to leave unlinked under '${options.styling.placement}'`,
  );
}

/**
 * Enforces the reach of a styling language that needs a compile step: a
 * target that does not compile its in-document style blocks, and the html
 * target, support it only with the `separate-file` placement. A target
 * that declares `compilesInDocumentStyles` is exempt. A processing error,
 * never a silent fallback.
 */
function assertLanguageSupport(
  target: TargetExtension | undefined,
  options: ResolvedProcessingOptions,
): void {
  if (!options.styling.writer.needsCompilation) {
    return;
  }
  if (options.styling.placement === "separate-file") {
    return;
  }
  if (target?.compilesInDocumentStyles === true) {
    return;
  }
  const targetKey = target?.key ?? "html";
  throw new TemplateError(
    `The '${targetKey}' target supports the '${options.styling.language}' styling language only with the 'separate-file' stylesheet placement; received '${options.styling.placement}'`,
  );
}

/**
 * The names a class scope binds in a scripted target's component: the
 * binding its script imports its classes as, and the name each scoped style
 * block a target of the build writes for it reads them from.
 */
function classScopeBindingNames(
  classScope: ResolvedClassScope,
  targets: readonly TargetExtension[],
): string[] {
  const { links } = classScope.scope;
  return [
    ...new Set([
      ...links.flatMap((link) => (link.kind === "binding" ? [link.name] : [])),
      ...links.flatMap((link) =>
        link.kind === "scoped-block"
          ? targets.flatMap(
              (target) =>
                target.stylesheetLinks?.scopedBlocks?.[link.block]?.binding ??
                [],
            )
          : [],
      ),
    ]),
  ];
}

/**
 * The names a class scope binds, as an extension whose only declaration is
 * those reserved names, so no prop, slot, binding, id or derived value of
 * the template takes one; nothing for a scope that binds none, or a build
 * with no target extension, which imports nothing.
 */
function classScopeReservation(
  options: ProcessingOptions,
  classScope: ResolvedClassScope,
): Extension[] {
  if (!(options.extensions ?? []).some(isTargetExtension)) {
    return [];
  }
  const names = classScopeBindingNames(
    classScope,
    [...(options.extensions ?? []), ...(options.reserveNamesOf ?? [])].filter(
      isTargetExtension,
    ),
  );
  if (names.length === 0) {
    return [];
  }
  return [
    asProcessingReservation({
      key: "classScope",
      reservedNames: names.map((name) => ({
        name,
        description: `the binding the component reads its classes from under the ${describeClassScope(classScope)}`,
      })),
    }),
  ];
}

/**
 * The names the build's class list functions are imported under, reserved
 * like an extension's own: each styling extension that declares a function
 * (`StylingExtension.classListFunction`) has its name checked - an
 * identifier that is no reserved word, from a module a quoted string can
 * hold - and reserved in every component a target renders.
 */
function classListFunctionReservation(options: ProcessingOptions): Extension[] {
  const extensions = options.extensions ?? [];
  if (!extensions.some(isTargetExtension)) {
    return [];
  }
  const reservations: Extension[] = [];
  for (const extension of extensions) {
    if (
      !isStylingExtension(extension) ||
      extension.classListFunction === undefined
    ) {
      continue;
    }
    const declared = extension.classListFunction;
    if (
      typeof declared.name !== "string" ||
      !isBindableName(declared.name) ||
      typeof declared.importSource !== "string" ||
      declared.importSource.trim() === "" ||
      /['"\\\r\n]/.test(declared.importSource)
    ) {
      throw new TemplateError(
        `The class list function of the '${extension.key}' styling extension takes the module it is imported from and the name it is exported under, an identifier that is no reserved word; received ${JSON.stringify({ importSource: declared.importSource, name: declared.name })}`,
      );
    }
    reservations.push(
      asProcessingReservation({
        key: `${extension.key}.classListFunction`,
        reservedNames: [
          {
            name: declared.name,
            description: describeClassListFunction(extension),
          },
        ],
      }),
    );
  }
  return reservations;
}

/** What declares an extension's class list function, for an error message. */
function describeClassListFunction(extension: StylingExtension): string {
  return (
    extension.classListFunction?.description ??
    `the function the '${extension.key}' styling extension passes class lists through`
  );
}

/**
 * Checks that nothing the component's own code declares takes the name of a
 * class list function the component imports: a declaration of the script
 * the target renders, or a binding or declaration of its imports, would
 * declare the name twice. The component is read with the target's
 * overrides applied, as the target renders it.
 */
function assertClassListFunctionsFree(
  target: TargetExtension,
  options: ResolvedProcessingOptions,
  component: NormalizedComponent,
): void {
  const functions = new Set(
    [...(component.classListFunctions?.values() ?? [])].map(({ name }) => name),
  );
  if (functions.size === 0) {
    return;
  }
  const declared = declaredNamesOf(target, component);
  for (const extension of options.extensions.filter(isStylingExtension)) {
    const name = extension.classListFunction?.name;
    const path = name === undefined ? undefined : declared.get(name);
    if (name === undefined || path === undefined || !functions.has(name)) {
      continue;
    }
    throw new TemplateError(
      `The component's ${path} declare${path === "script" ? "s" : ""} '${name}', ${describeClassListFunction(extension)}, which the component imports under that name; rename the declaration`,
      path,
    );
  }
}

/**
 * The names a component's own code declares at the top of its module as a
 * target renders it, each with where it is declared: its script, or a
 * binding or declaration of its imports.
 */
function declaredNamesOf(
  target: TargetExtension,
  component: NormalizedComponent,
): Map<string, "script" | "imports"> {
  const rendered =
    target.resolveComponentOverrides?.(component) ??
    resolveComponentOverrides(component, target.key);
  const { importStatements, declarations } = partitionImports(rendered.imports);
  const declared = new Map<string, "script" | "imports">();
  for (const name of scriptDeclarations(rendered.script)) {
    declared.set(name, "script");
  }
  for (const name of [
    ...importedNames(importStatements),
    ...topLevelDeclarations(declarations.join("\n")),
  ]) {
    declared.set(name, "imports");
  }
  return declared;
}

/**
 * Checks that nothing the component's own code declares takes a name the
 * class scope binds: a declaration of the script the target renders, or a
 * binding or declaration of its imports, would declare the name twice or
 * shadow the binding every scoped class is read from. The component is
 * read with the target's overrides applied, as the target renders it.
 */
function assertClassScopeBindingFree(
  target: TargetExtension,
  options: ResolvedProcessingOptions,
  component: NormalizedComponent,
): void {
  const names = classScopeBindingNames(options.styling.classScope, [target]);
  if (names.length === 0) {
    return;
  }
  const declared = declaredNamesOf(target, component);
  for (const name of names) {
    const path = declared.get(name);
    if (path !== undefined) {
      throw new TemplateError(
        `The component's ${path} declare${path === "script" ? "s" : ""} '${name}', the binding the '${target.key}' target reads the component's classes from under the ${describeClassScope(options.styling.classScope)}; rename the declaration`,
        path,
      );
    }
  }
}

/**
 * Enforces the reach of a class scope that renames classes: the target
 * declares the links to a stylesheet it writes and the placements it writes
 * each under (`stylesheetLinks`), and the html target, which has no build
 * step to resolve a scoped stylesheet, declares none. A scope whose classes
 * are read from a binding also needs the component to link its stylesheet,
 * and every class to be known when the component is written, so
 * `stylesheetLink: 'none'` and a styling extension that computes classes at
 * run time are errors beside it. Each is a processing error naming the
 * target, never a silent fallback to global classes.
 */
function assertClassScopeSupport(
  target: TargetExtension | undefined,
  options: ResolvedProcessingOptions,
  component: NormalizedComponent,
): void {
  const classScope = options.styling.classScope;
  const { scope } = classScope;
  if (scope.links.length === 0) {
    return;
  }
  const described = describeClassScope(classScope);
  const targetKey = target?.key ?? "html";
  // The first of the scope's links the target declares, as the build
  // resolved it.
  const placements = scope.links
    .map((link) => classScopeLinkPlacements(link, target?.stylesheetLinks))
    .find((declared) => declared.length > 0);
  if (target === undefined || placements === undefined) {
    throw new TemplateError(
      `The '${targetKey}' target does not support the ${described}`,
    );
  }
  if (!placements.includes(options.styling.placement)) {
    const listed = placements.map((placement) => `'${placement}'`);
    throw new TemplateError(
      `The '${targetKey}' target supports the ${described} only with the ${listed.join(" and ")} stylesheet placement${listed.length > 1 ? "s" : ""}; received '${options.styling.placement}'`,
    );
  }
  if (options.styling.stylesheetLink === "none") {
    throw new TemplateError(
      `The '${targetKey}' target supports the ${described} only with the 'component' stylesheet link; received 'none', ` +
        "which leaves the component no stylesheet to read its classes from",
    );
  }
  if (classRuntimeOf(component).binding !== undefined) {
    // The styling extension that renders its classes as helper calls.
    const computing = options.extensions
      .filter(isStylingExtension)
      .find((extension) => extension.runtime !== undefined);
    throw new TemplateError(
      `The '${targetKey}' target does not support the ${described} beside classes computed at run time ` +
        `(by the '${computing?.key ?? "styling"}' extension): a class built while the component runs cannot be read ` +
        `from the stylesheet's exported names; have the extension write its classes as literals${classScope.language === undefined ? ", or use the 'global' class scope" : ""}`,
    );
  }
  assertClassScopeBindingFree(target, options, component);
}

/**
 * Enforces a target's `unsupportedPlacements` (or the deprecated
 * `unsupportedStrategies.styling` when it declares none): requesting one is a
 * processing error, never a silent fallback.
 */
function assertPlacementSupport(
  target: TargetExtension,
  options: ResolvedProcessingOptions,
): void {
  const unsupported =
    target.unsupportedPlacements ?? target.unsupportedStrategies?.styling;
  if (unsupported?.includes(options.styling.placement)) {
    throw new TemplateError(
      `The '${target.key}' extension does not support the '${options.styling.placement}' stylesheet placement`,
    );
  }
}
