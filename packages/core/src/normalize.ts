import type {
  Attributes,
  ConditionalAttributes,
  ComponentExtensionOverrides,
  DeclaredId,
  ElementNode,
  NamingTokenResolver,
  NestedStyleObject,
  PropDefinition,
  RestDefinition,
  SelfCompoundClassReader,
  Template,
  TemplateNode,
} from "@js-template-engine/types";

import type { ClassListFunctionBinding } from "./class-list-function";
import type { ConditionalModifier } from "./class-runtime-call";
import { isExpressionBinding } from "./expression-binding";
import type { CollapseVocabulary } from "./self-compound-class";

export type { CollapseVocabulary };

/**
 * The names a runtime class helper goes by in generated code.
 */
export interface ClassRuntimeHelper {
  /** The hook a React component sets the helper up with, e.g. `'useBem'`. */
  hook: string;
  /** The factory the other targets set it up with, e.g. `'createBem'`. */
  factory: string;
  /** The local name the component calls it by, e.g. `'bem'`. */
  local: string;
}

/**
 * Component-level binding for runtime class mode, declared by a styling
 * extension when it renders classes as helper calls (`bem(...)`) instead of
 * literal strings. Scripted targets use it to emit the helper import and
 * the single `const bem = createBem('block')` / `useBem('block')` setup line;
 * the per-element {@link ClassRuntimeCall} entries supply the call
 * expressions. Absent when no component uses runtime mode. Never inferred by
 * core - an extension supplies it (`StylingExtension.runtime`).
 */
export interface ClassRuntimeBinding {
  /** The component's single block, e.g. `'AcmeBadge'`. */
  block: string;
  /** The element separator the helper must be configured with. */
  elementSeparator: string;
  /** The modifier separator the helper must be configured with. */
  modifierSeparator: string;
  /** The package the helper is imported from, e.g. `'use-bem'`. */
  importSource: string;
  /**
   * The names the helper goes by, when the extension declares them
   * (`StylingRuntime.helper`). Read through `classRuntimeHelperOf`.
   */
  helper?: ClassRuntimeHelper;
}

/**
 * @deprecated Use {@link ClassRuntimeBinding} instead; removed in 3.0.0.
 */
export type BemRuntimeBinding = ClassRuntimeBinding;

/**
 * One element's runtime class call, for scripted targets in runtime mode. The
 * statically-determinable literal classes stay on the element's `class`
 * attribute (so the html target and stylesheet targeting are unaffected); a
 * target renderer instead suppresses {@link contributedClasses} from its
 * static class output and emits the helper call in their place.
 */
export interface ClassRuntimeCall {
  /** The effective block this call binds to (declared or inherited). */
  block: string;
  /** Whether this element declares the block (vs. inheriting it). */
  declaresBlock: boolean;
  /**
   * The element name passed as the call's first argument, or `undefined`
   * for a block-level call.
   */
  elementName?: string;
  /** Unconditional modifier names for the call's record/array argument. */
  staticModifiers: readonly string[];
  /**
   * Condition-gated modifiers folded into the call's record argument. The
   * conditions are authored expression text: a target renderer rewrites
   * any named-slot reference inside each one to its own presence form
   * (`!icon` -> `!$$slots.icon`) before formatting the call with
   * `formatClassRuntimeCall`. Building the call in the target renderer -
   * rather than baking a single cross-target string here - is what lets each
   * target resolve slot references differently.
   */
  conditionalModifiers: readonly ConditionalModifier[];
  /**
   * The literal classes this call replaces - a target renderer drops
   * these from its static class output (they remain on `class` for HTML and
   * stylesheet targeting).
   */
  contributedClasses: readonly string[];
  /**
   * `conditionalAttributes` classes folded into the call's record argument -
   * a target renderer omits these from its conditional class output.
   */
  foldedConditionalClasses: readonly string[];
  /**
   * Literal classes of the element that follow the call's classes in its
   * class list, such as its state classes. A target renderer drops them from
   * its static class output and joins them after the call's result, so the
   * rendered order matches the element's `class`.
   */
  trailingClasses?: readonly string[];
}

/**
 * @deprecated Use {@link ClassRuntimeCall} instead; removed in 3.0.0.
 */
export type BemRuntimeCall = ClassRuntimeCall;

/**
 * A template reduced to a uniform component shape: the root component
 * wrapper unwrapped (or synthesized from the component name option), ready
 * for rendering.
 */
/** A type parameter in its object form. */
export interface NormalizedTypeParameter {
  name: string;
  constraint?: string;
  default?: string;
}

/**
 * A component's type parameters as a TypeScript declaration list -
 * `<Item extends object = Record<string, unknown>>` - or `''` when it has none.
 *
 * @param parameters - The normalized type parameters.
 * @returns The declaration list, angle brackets included.
 */
export function typeParameterDeclarations(
  parameters: readonly NormalizedTypeParameter[] = [],
): string {
  if (parameters.length === 0) {
    return "";
  }
  return `<${parameters.map(typeParameterDeclaration).join(", ")}>`;
}

/**
 * The same list without angle brackets, as Vue's `generic` and Svelte's
 * `generics` attributes take it.
 *
 * @param parameters - The normalized type parameters.
 * @returns The comma-separated declarations, or `''`.
 */
export function typeParameterAttribute(
  parameters: readonly NormalizedTypeParameter[] = [],
): string {
  return parameters.map(typeParameterDeclaration).join(", ");
}

/**
 * The type parameters as arguments - `<Item>` - to pass a generic type on,
 * or `''` when there are none.
 *
 * @param parameters - The normalized type parameters.
 * @returns The argument list, angle brackets included.
 */
export function typeParameterArguments(
  parameters: readonly NormalizedTypeParameter[] = [],
): string {
  if (parameters.length === 0) {
    return "";
  }
  return `<${parameters.map((parameter) => parameter.name).join(", ")}>`;
}

/**
 * The type parameters as an attribute of a script tag - ` generic="Item"` -
 * quoted with single quotes when a constraint or default holds a double
 * quote, or `''` when there are none.
 *
 * @param name - The attribute's name: Vue's `generic`, Svelte's `generics`.
 * @param parameters - The normalized type parameters.
 * @returns The attribute with its leading space, or `''`.
 */
export function typeParameterScriptAttribute(
  name: string,
  parameters: readonly NormalizedTypeParameter[] = [],
): string {
  const value = typeParameterAttribute(parameters);
  if (value === "") {
    return "";
  }
  const quote = value.includes('"') ? "'" : '"';
  return ` ${name}=${quote}${value}${quote}`;
}

function typeParameterDeclaration(parameter: NormalizedTypeParameter): string {
  return [
    parameter.name,
    parameter.constraint === undefined
      ? ""
      : ` extends ${parameter.constraint}`,
    parameter.default === undefined ? "" : ` = ${parameter.default}`,
  ].join("");
}

export interface NormalizedComponent {
  name: string;
  /** What the component is, written as its doc comment; markdown allowed. */
  description?: string;
  props: Record<string, PropDefinition>;
  /** Verbatim import statements. */
  imports: string[];
  /** Framework-agnostic JavaScript (handlers, utilities). */
  script?: string;
  /**
   * The component's derived values, each name with its expression, in
   * declaration order; absent when it declares none.
   */
  derived?: Record<string, string>;
  /**
   * The component's per-instance ids, each name with its prefix or
   * `{ prefix, prop }`, in declaration order; absent when it declares none.
   */
  ids?: Record<string, string | DeclaredId>;
  /** Component-level CSS. */
  style?: string;
  children: TemplateNode[];
  /** Component-level per-extension overrides, keyed by extension name. */
  extensions: ComponentExtensionOverrides;
  /** Where the consumer's leftover attributes land, when the component declares it. */
  rest?: RestDefinition;
  /** The component's type parameters, each in its object form, in order. */
  typeParameters?: NormalizedTypeParameter[];
  /**
   * The names the build's extensions declare in every component
   * (`Extension.reservedNames`), present once processing has set it. Prop
   * aliases steer clear of them, so an alias never meets a name the output
   * declares itself.
   */
  reservedNames?: ReadonlySet<string>;
  /**
   * Per-element selector-eligible classes, present once styling extensions
   * have been applied: the element's static classes followed by classes
   * contributed by semantic styling extensions. CSS targeting uses the
   * first entry; utility-extension classes are never used as selectors.
   */
  selectorClasses?: ReadonlyMap<ElementNode, readonly string[]>;
  /**
   * The selector of a conditional entry's rule, for each entry whose style
   * is the rule of something other than its first class: a variant arm that
   * turns on a class other nodes share (a state's) has the compound of the
   * element's selector and that class, written so it weighs one class
   * (`:where(.Button).is-open`). An entry without one is the rule of its
   * first class. Present once styling extensions have been applied. The
   * map holds selectors and says nothing of why an entry has one: anything
   * that writes or reads the component's stylesheet takes each entry's
   * selector from here.
   */
  conditionalRuleSelectors?: ReadonlyMap<ConditionalAttributes, string>;
  /**
   * Per element, the readers of the build's styling extensions
   * (`StylingExtension.selfCompoundClassReader`), in extension order: what
   * each makes of a class a key of the element's style compounds with `&`,
   * the node's own class, written alone, a class it never carries, whose
   * rule is dropped, or neither. Present once styling extensions have been
   * applied; an element absent from the map has every such key written as
   * the compound it is.
   */
  selfCompoundClasses?: ReadonlyMap<
    ElementNode,
    readonly SelfCompoundClassReader[]
  >;
  /**
   * Per element, what writes the naming tokens in its style keys
   * (`:--part()`, `:--modifier()`, `:--state()`) as the classes of the
   * build's naming convention. Present once styling extensions have been
   * applied in a build with one naming extension; an element absent from
   * the map has its tokens written as they stand.
   */
  namingTokens?: ReadonlyMap<ElementNode, NamingTokenResolver>;
  /**
   * What writes the naming tokens of the component-level style, from the
   * component's own class. Present where {@link namingTokens} is.
   */
  componentNamingTokens?: NamingTokenResolver;
  /**
   * @deprecated The vocabularies styling extensions declare through
   * `collapseVocabulary`, for names joined by separators;
   * {@link selfCompoundClasses} answers for every extension. Removed in
   * 3.0.0.
   */
  collapseVocabulary?: ReadonlyMap<ElementNode, readonly CollapseVocabulary[]>;
  /**
   * Whether the build's target has its framework scope the component's
   * stylesheet and read `:global(...)` in it (the target's
   * `scopesStylesheet`); present once `process()` has asked the target.
   */
  stylesheetScoped?: boolean;
  /**
   * The at-rule names, without the `@`, that the build's extensions
   * resolve; present once `process()` has read the build's at-rule claims.
   * A stylesheet writer leaves a key under one of them out unless it passes
   * the name through.
   */
  resolvedAtRules?: readonly string[];
  /**
   * CSS styling extensions add once to the component's stylesheet
   * (`StylingExtension.contributeComponentCss`), present once styling
   * extensions have been applied and one adds any. Emitted after the
   * component's rules, outside its cascade layer.
   */
  contributedCss?: string;
  /**
   * The authored style of each element whose style a styling extension
   * converted to classes (`StylingExtension.convertStyleToClasses`), present
   * once styling extensions have been applied and one converted any. The
   * shared-selector check reads it, since the same template built as a
   * stylesheet shares the rules.
   */
  stylesBeforeConversion?: ReadonlyMap<ElementNode, NestedStyleObject>;
  /**
   * Component-level runtime class binding, present once styling extensions
   * have been applied and a styling extension is in runtime mode with at
   * least one named element. Scripted targets emit the helper import and
   * setup line from it; the html target ignores it and renders the literal
   * classes.
   */
  classRuntime?: ClassRuntimeBinding;
  /**
   * @deprecated Use {@link classRuntime} instead; removed in 3.0.0. Holds the
   * same binding without its `helper`.
   */
  bemRuntime?: ClassRuntimeBinding;
  /**
   * Per-element runtime class calls, present alongside {@link classRuntime}.
   * A target renderer consults it to emit the helper calls; an element
   * absent from the map renders its classes literally.
   */
  classRuntimeCalls?: ReadonlyMap<ElementNode, ClassRuntimeCall>;
  /**
   * @deprecated Use {@link classRuntimeCalls} instead, which holds the same
   * map; removed in 3.0.0.
   */
  bemRuntimeCalls?: ReadonlyMap<ElementNode, ClassRuntimeCall>;
  /**
   * The elements whose class a scripted target may write through a class
   * list function, each with the function and the classes that are its
   * arguments: the ones the declaring styling extension
   * (`StylingExtension.classListFunction`) gives the element and nothing
   * else does. Present once styling extensions have been applied and one
   * declares a function and contributes such a class. A target writes the
   * call where it has a run-time argument too
   * (`classListFunctionCallFor`); the html target ignores the map.
   */
  classListFunctions?: ReadonlyMap<ElementNode, ClassListFunctionBinding>;
}

/**
 * Unwraps a template's root component node, or synthesizes a component
 * around a bare node array using the given name.
 */
export function normalizeTemplate(
  template: Template,
  componentName: string,
): NormalizedComponent {
  if (Array.isArray(template)) {
    return {
      name: componentName,
      props: {},
      imports: [],
      children: template,
      extensions: {},
    };
  }
  return {
    name: template.name,
    ...(template.description !== undefined
      ? { description: template.description }
      : {}),
    props: template.props ?? {},
    imports: template.imports ?? [],
    script: template.script,
    ...(template.derived !== undefined &&
    Object.keys(template.derived).length > 0
      ? { derived: template.derived }
      : {}),
    ...(template.ids !== undefined && Object.keys(template.ids).length > 0
      ? { ids: template.ids }
      : {}),
    style: template.style,
    children: template.children,
    extensions: template.extensions ?? {},
    ...(template.rest !== undefined ? { rest: template.rest } : {}),
    ...(template.typeParameters !== undefined
      ? {
          typeParameters: template.typeParameters.map((parameter) =>
            typeof parameter === "string" ? { name: parameter } : parameter,
          ),
        }
      : {}),
  };
}

/**
 * Normalizes a `class` attribute value to the canonical array of literal
 * class names, dropping duplicates (the first occurrence wins) and empty
 * entries. Expression entries are runtime values and are excluded -
 * codegen-time deduplication covers literals only; `classExpressions`
 * collects the expression entries.
 */
export function normalizeClassList(
  value: Attributes["class"] | undefined,
): string[] {
  if (value === undefined || isExpressionBinding(value)) {
    return [];
  }
  const classes = Array.isArray(value) ? value : value.split(/\s+/);
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const className of classes) {
    if (
      typeof className === "string" &&
      className !== "" &&
      !seen.has(className)
    ) {
      seen.add(className);
      normalized.push(className);
    }
  }
  return normalized;
}

/**
 * Collects the `$expression` entries of a `class` attribute value - the
 * sole-value form or expression entries of the array form - as trimmed
 * expression strings in authored order. Expression classes render after
 * every other class source and are never deduplicated at codegen time.
 */
export function classExpressions(
  value: Attributes["class"] | undefined,
): string[] {
  if (value === undefined || typeof value === "string") {
    return [];
  }
  if (isExpressionBinding(value)) {
    return [value.$expression.trim()];
  }
  return value
    .filter(isExpressionBinding)
    .map((entry) => entry.$expression.trim());
}
