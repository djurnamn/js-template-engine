import type {
  ElementNode,
  Extension,
  NamingTokenResolver,
  NestedSelectorBlock,
  NestedStyleObject,
  SelfCompoundClassAnswer,
  SelfCompoundClassReader,
  StylesheetPlacement,
  TemplateNode,
  Warning,
} from "@js-template-engine/types";

import { isExpressionBinding } from "./expression-binding";
import { layerStyleObjects, mergeStyleObjects } from "./merge-styles";
import type {
  ClassListFunction,
  ClassListFunctionBinding,
} from "./class-list-function";
import { setByCore } from "./class-runtime";
import {
  classRuleAddress,
  type ConditionalEntryClasses,
  type ElementClasses,
  type RuleAddress,
  type VariantArmClasses,
} from "./component-classes";
import {
  namingScopeOf,
  type NamingDescription,
  type NamingScope,
} from "./naming";
import { namingTokensOf } from "./naming-tokens";
import { normalizeNamedSlots } from "./slots";
import { visitElements } from "./traverse";
import {
  classExpressions,
  normalizeClassList,
  type ClassRuntimeCall,
  type ClassRuntimeHelper,
  type NormalizedComponent,
} from "./normalize";
import {
  answerSelfCompoundClass,
  separatorJoinedReader,
  type CollapseVocabulary,
} from "./self-compound-class";
import {
  TemplateError,
  throwTemplateErrors,
  type TemplateErrorDetail,
} from "./TemplateError";
import {
  closedPropValuesOf,
  expandVariants,
  hasVariants,
  type VariantArm,
} from "./variants";
import { isTargetExtension, type ResolvedStylingOptions } from "./extension";
import { conditionalMarker } from "./html/targeting";

/**
 * The build a styling extension contributes to, as facts about what
 * happens to the output after the engine wrote it. An extension whose
 * output depends on a later build step reasons from these, and never from
 * which target, stylesheet language or class scope the build uses: a new
 * one states the same facts and is supported without the extension knowing
 * it.
 */
export interface StylingBuild {
  /**
   * Whether a target extension renders the component. `false` for the
   * engine's own html output, which is markup served as it is written. It
   * says nothing more: what a target's build does with a stylesheet is
   * {@link compilesInDocumentStyles} and the placement.
   */
  readonly hasTarget: boolean;
  /**
   * Whether the target's in-document style blocks pass through its build
   * (a single-file component's `<style>` block). `false` for the html
   * target and for a target that writes an in-file stylesheet into its
   * script.
   */
  readonly compilesInDocumentStyles: boolean;
  /** Where the component's stylesheet is placed. */
  readonly placement: StylesheetPlacement;
  /**
   * Whether a statement at-rule stands in the component's stylesheet as
   * written, for a build step that reads the stylesheet to expand
   * (`StylesheetWriter.carriesStatements`). `false` under a stylesheet
   * language whose output is not CSS text.
   */
  readonly stylesheetCarriesStatements: boolean;
  /**
   * Whether the build's class scope gives the stylesheet's classes other
   * names than the ones written, so a selector naming a class of another
   * element, written as text, would not match it.
   */
  readonly classScopeRenamesClasses: boolean;
  /**
   * What the build's parts are called, for a message that names the user's
   * own choice back to them. Text only: an extension never compares them.
   */
  readonly names: {
    /** The target, `'react'`; `'html'` for the html target. */
    readonly target: string;
    /** The stylesheet language, `'css'`. */
    readonly language: string;
    /** The class scope, `'global'`. */
    readonly classScope: string;
  };
}

/**
 * What a styling extension sees when contributing to one element.
 */
export interface StylingContext {
  /** The element's ancestor element nodes, outermost first. */
  readonly ancestorElements: readonly ElementNode[];
  /**
   * The naming scope of the element's component: the template's declared
   * name, whether the component names any node, and the key maps of the
   * convention blocks the build reads. A naming extension resolves the
   * element's name against it. Always present on the contexts core passes;
   * optional so a context built by hand, in a test, need not supply it.
   */
  readonly namingScope?: NamingScope;
  /**
   * The arms of the element's variants, in order; empty when it has none.
   * Always present on the contexts core passes; optional so a context built
   * by hand, in a test, need not supply it.
   */
  readonly variantArms?: readonly VariantArm[];
  /**
   * How the element carries a class: `'always'` for a static class or one a
   * styling extension listed earlier contributes; the conditions it is
   * carried under, in order - those of the `conditionalAttributes` entries
   * naming it as a literal class, then those of the variant arms that give
   * it, as a literal class or through a styling extension; or `undefined`
   * for a class the element never carries. Always present on the contexts
   * core passes; optional so a context built by hand, in a test, need not
   * supply it. The answer is the same for any class, whoever gives it: an
   * extension that settles two rules against each other asks when each
   * one's class is on the element, and needs to know nothing of the
   * extension that contributes the class.
   *
   * @example
   * context.classConditions?.('button--large'); // ["size === 'large'"]
   */
  classConditions?(className: string): "always" | readonly string[] | undefined;
  /**
   * The values a prop of the component always holds one of, when its type
   * is a union of string literals and it is required or has a default, so
   * an extension can tell that a list of conditions on the prop is
   * exhaustive; `undefined` for any other name. A fact of the component's
   * props, the same for every extension. Always present on the contexts
   * core passes; optional so a context built by hand, in a test, need not
   * supply it.
   *
   * @example
   * context.closedPropValues?.('variant'); // ['filled', 'light', 'outline']
   */
  closedPropValues?(name: string): readonly string[] | undefined;
  /**
   * What the build's styling extensions make of a class that a key of the
   * element's style compounds with `&` at the top of the element's rule
   * (`&.button--large`): the element's own class, which a stylesheet
   * writes alone, a class the element never carries, whose rule is
   * dropped, or neither ({@link StylingExtension.selfCompoundClassReader}).
   * Always present on the contexts core passes; optional so a context built
   * by hand, in a test, need not supply it.
   *
   * @example
   * context.selfCompoundClass?.('button--large');
   * // { form: 'single-class', ownerClass: 'button', className: 'button--large' }
   */
  selfCompoundClass?(className: string): SelfCompoundClassAnswer;
  /**
   * The build the element is styled for, for an extension whose output
   * depends on what a later build step does with it. Present on the
   * contexts `process()` passes; optional so a context built by hand, in a
   * test, need not supply it.
   */
  readonly build?: StylingBuild;
  /** Records a non-fatal notice on the processing result. */
  warn(message: string): void;
  /**
   * Records a warning of the kind `'note'`, carrying the element's node
   * path: it says what the build did and asks nothing of the author.
   * Always present on the contexts core passes; optional so a context built
   * by hand, in a test, need not supply it.
   */
  note?(message: string): void;
  /**
   * Records a processing error carrying the element's node path and lets
   * styling carry on, so one run reports every such error: processing
   * fails once every element has been visited, with all of them in its
   * message. Always present on the contexts core passes; optional so a
   * context built by hand, in a test, need not supply it. `path` names
   * what the error is about below the element, as the node path continues
   * (`conditionalAttributes[1]`), and is added to the element's path.
   */
  error?(message: string, path?: string): void;
  /** Throws a processing error carrying the element's node path. */
  fail(message: string): never;
}

/**
 * A styling extension: contributes classes or styles to element nodes.
 *
 * Contributions are unconditional, in one of two forms. Classes are
 * appended after the element's static classes, in the order the extensions
 * appear in `ProcessingOptions.extensions`; duplicates are dropped, the
 * first occurrence winning. Styles - for extensions offering a conversion
 * mode - are nested style objects merged beneath the element's authored
 * `style`: authored properties win, recursively inside matching nested
 * blocks, and the merged result rides the normal styling pipeline.
 *
 * `classKind` declares whether the contributed classes may be used as
 * generated CSS selectors: `'semantic'` classes (BEM) identify their node
 * and are selector-eligible, while `'utility'` classes (Tailwind) are
 * shared across nodes by design and are never used as selectors. An
 * extension may also declare single classes ineligible, wherever an element
 * carries them from ({@link StylingExtension.isSelectorEligible}).
 */
export interface StylingExtension extends Extension {
  readonly kind: "styling";
  readonly classKind: "semantic" | "utility";
  /**
   * Returns the classes this extension contributes to an element, usually
   * derived from the element's `extensions.<key>` override block.
   */
  contributeClasses(
    element: ElementNode,
    context: StylingContext,
  ): readonly string[];
  /**
   * Returns the styles this extension contributes to an element, merged
   * beneath the element's authored `style` (authored properties win).
   * Contributed values are static - expression bindings have no defined
   * dynamic rendering for extension-contributed styles.
   */
  contributeStyles?(
    element: ElementNode,
    context: StylingContext,
  ): NestedStyleObject | undefined;
  /**
   * Returns CSS this extension adds once to the component's stylesheet,
   * given every style it contributed to the component's elements through
   * {@link contributeStyles}, in document order - top-level rules its
   * contributed styles rely on, such as `@property` registrations. The CSS
   * is emitted after the component's rules, outside any cascade layer, and
   * is left out under the `inline` placement. Only at-rules that hold no
   * selectors (`@property`, `@font-face`, `@keyframes`) are safe in every
   * target: a selector would bypass the targeting rules and be rescoped by
   * Svelte or Vue's scoped CSS. Returns `undefined`, or an empty string, to
   * add nothing.
   *
   * Called once per component, after every element is visited, so it is
   * also where an extension reports what it gathered over the component:
   * `component.warn` records a warning that names no node,
   * `component.note` a warning of the kind `'note'`, which says what the
   * build did and asks nothing of the author, and `component.build` is the
   * build every element's context carried.
   *
   * @example
   * contributeComponentCss: (styles) =>
   *   styles.length > 0 ? '@property --x { syntax: "*"; inherits: false; }' : undefined
   */
  contributeComponentCss?(
    contributedStyles: readonly NestedStyleObject[],
    component?: {
      readonly build?: StylingBuild;
      warn(message: string): void;
      /** Present on the component `process()` passes. */
      note?(message: string): void;
    },
  ): string | undefined;
  /**
   * Converts the element's authored `style` into classes this extension
   * contributes, returning those classes and the style that remains (the
   * portion that could not be expressed as classes - e.g. per-property
   * `$expression` values). The remaining style replaces the element's
   * authored `style`; an absent remainder removes it. Returning
   * `undefined` leaves the authored `style` untouched.
   *
   * This is the inverse of `contributeStyles`: where that merges classes'
   * meaning beneath the authored style, this lifts the authored style up
   * into classes.
   *
   * The result may also convert the styles of the element's variant arms,
   * read from `context.variantArms`. `variants` lists, per arm, the classes
   * its authored style became, carried with the arm's own classes while its
   * condition holds, and the style that remains, which replaces the arm's
   * authored style (an absent remainder removes it, so the arm needs no
   * rule). `conditional` lists classes carried under a condition that is no
   * arm's own, such as the negation of an arm's condition; they render
   * after the element's `conditionalAttributes` classes and before the
   * arms'. An arm the result does not list keeps its style. Both parts
   * speak of classes and conditions only, so any extension that turns
   * declarations into classes returns them, whatever its classes are.
   */
  convertStyleToClasses?(
    element: ElementNode,
    context: StylingContext,
  ): StyleToClassesConversion | undefined;
  /**
   * Returns what this extension makes of the classes a key of the element's
   * style compounds with `&` (`&.card--large`), as a function asked once
   * per class. It answers `'single-class'` for a modifier or state class
   * that names the element by itself, with the element's own class it
   * belongs to (`ownerClass`), so the rule is written under that class
   * alone and weighs what a hand-written one would; `'dropped'` for a
   * class the element can never carry, whose rule would match nothing; and
   * `'as-written'` for any other. Returns `undefined` for an element the
   * extension has no names for.
   *
   * The reader says what a class is and never where the answer holds:
   * core applies it only where `&` denotes exactly `.ownerClass`, so a key
   * nested under `:hover` or under another key keeps the selector around
   * it whatever the reader returns. How a name is built stays in the
   * extension: core asks, and never parses a class.
   *
   * @example
   * selfCompoundClassReader: (element) => (className) =>
   *   className.startsWith('is-')
   *     ? { form: 'as-written' }
   *     : { form: 'single-class', ownerClass: 'card', className }
   */
  selfCompoundClassReader?(
    element: ElementNode,
    context: StylingContext,
  ): SelfCompoundClassReader | undefined;
  /**
   * @deprecated Use {@link selfCompoundClassReader} instead; removed in
   * 3.0.0. The element's names as a base class and separators, recorded in
   * the component's `collapseVocabulary` map, and read in place of a
   * reader when the extension has no `selfCompoundClassReader`: a class
   * that starts with the base class and the modifier separator is the
   * element's own.
   */
  collapseVocabulary?(
    element: ElementNode,
    context: StylingContext,
  ): CollapseVocabulary | undefined;
  /**
   * Returns the classes this extension contributes for one arm of the
   * element's variants, carried while the arm's condition holds: a naming
   * extension's class for the arm's modifier or state, a utility
   * extension's utilities. An arm's classes render after the element's
   * `conditionalAttributes` classes: its literal classes first, then the
   * classes of semantic extensions, then those of utility extensions, each
   * in extension order. A semantic extension's first class names the arm's
   * rule where the arm has no literal class.
   *
   * @example
   * contributeVariantClasses: (element, arm) =>
   *   arm.modifier === undefined ? [] : [`is-${arm.modifier}`]
   */
  contributeVariantClasses?(
    element: ElementNode,
    arm: VariantArm,
    context: StylingContext,
  ): readonly string[];
  /**
   * Returns `true` when the first class this extension contributes for an
   * arm is one other nodes carry too, such as a state's class `is-open`,
   * instead of one that names the node by itself. Where that class carries
   * the arm's rule, the rule's selector is the compound of the node's
   * selector and the class, written so it weighs one class
   * (`:where(.Button).is-open`), as a class that names its node does. The
   * rule keeps its place among the arms' rules, in arm order.
   *
   * @example
   * sharesVariantClass: (element, arm) => arm.state !== undefined
   */
  sharesVariantClass?(
    element: ElementNode,
    arm: VariantArm,
    context: StylingContext,
  ): boolean;
  /**
   * Present on a naming extension: the keys of its own `extensions` block,
   * which every other naming extension reads as a source of the node's
   * name, and when it names a component's root by itself.
   */
  readonly naming?: NamingDescription;
  /**
   * Returns the style this extension contributes for one arm of the
   * element's variants, layered beneath the arm's authored style (authored
   * properties win) and emitted as the arm's rule. The styles an extension
   * contributes for arms are passed to its {@link contributeComponentCss}
   * with the ones it contributes to elements.
   */
  contributeVariantStyles?(
    element: ElementNode,
    arm: VariantArm,
    context: StylingContext,
  ): NestedStyleObject | undefined;
  /**
   * Returns `false` for a class that must not become an element's selector
   * in generated CSS, whichever source the element carries it from: its own
   * `class` or a styling extension. Such a class stands for something other
   * than the element, a marker that other elements' rules select, so a rule
   * keyed on it would style every element carrying the marker. An element's
   * selector is then its first class that every styling extension of the run
   * leaves eligible. Any extension whose classes include names that stand
   * for something other than their element declares them here, and core
   * knows none by name. A class is passed over only where the element has
   * another eligible class to take its place; an element whose only classes
   * are ineligible keeps the first of them as its selector. The rule of a
   * variant arm is not affected.
   *
   * @example
   * isSelectorEligible: (className) => className !== 'js-toggle'
   */
  isSelectorEligible?(className: string): boolean;
  /**
   * Returns the literal classes of the element that this extension takes
   * as its own: classes of the element's `class`, and classes of entries of
   * its `conditionalAttributes`. An extension that can tell its classes
   * from the author's by name declares them here, so a class written in
   * the markup is treated as one the extension contributed. Called once
   * per element, before any class or style is contributed.
   *
   * A taken class does not count as the author's: it is not a selector of
   * the element where the extension's classes are not (`classKind`), and it
   * passes through the extension's {@link classListFunction}. With
   * `rendered: false` it also leaves the class list, the extension
   * rendering it another way: the style a `conditionalAttributes` entry's
   * taken classes became is returned with them and is the rule of the
   * entry's first remaining class, and the style of the element's own
   * taken classes comes through {@link contributeStyles}. A class two
   * extensions take, or one an extension takes that another gives the
   * element, is a processing error: nothing tells whose it is.
   *
   * @example
   * claimLiteralClasses: (element) => ({
   *   classes: normalizeClassList(element.attributes?.class).filter(isUtility),
   *   rendered: true,
   * })
   */
  claimLiteralClasses?(
    element: ElementNode,
    context: StylingContext,
  ): LiteralClassClaim | undefined;
  /**
   * When present, the extension renders its classes as runtime helper calls
   * (e.g. `bem('icon', { large: true })`) for scripted targets instead of
   * literal strings. The literal classes still flow through
   * `contributeClasses` unchanged, so the html target and stylesheet targeting are
   * unaffected - runtime emission is scripted-target-only.
   */
  readonly runtime?: StylingRuntime;
  /**
   * When present, scripted targets pass the classes this extension
   * contributes to an element through the function, wherever one of the
   * function's arguments is decided only when the component runs: a class
   * of the extension under a condition (a variant arm's, a converted
   * style's), an expression class, the consumer's class. The function
   * receives the extension's own classes and those run-time sources in
   * their rendered order, each a string or a falsy value, and returns a
   * class string; the author's literal classes and the classes of other
   * styling extensions are joined outside the call. An element with fewer
   * than two such arguments keeps its literal class, and the html target,
   * which renders literals, calls no function. An element takes the
   * function of the extension whose classes it carries; classes of two
   * extensions that each declare a function on one element are a
   * processing error. Any extension whose classes have to be settled
   * against each other when the component runs declares one; core names no
   * function and knows nothing of what it does with its arguments.
   *
   * @example
   * classListFunction: { importSource: 'class-merge', name: 'mergeClasses' }
   */
  readonly classListFunction?: ClassListFunction;
}

/**
 * What {@link StylingExtension.claimLiteralClasses} returns: the literal
 * classes of an element a styling extension takes as its own.
 */
export interface LiteralClassClaim {
  /** The classes of the element's own `class` the extension takes. */
  classes: readonly string[];
  /** The classes it takes of entries of the element's `conditionalAttributes`. */
  conditional?: ReadonlyArray<{
    /** The entry's index in the element's `conditionalAttributes`. */
    index: number;
    /** The classes of the entry the extension takes. */
    classes: readonly string[];
    /**
     * With `rendered: false`, the style the taken classes became: the rule
     * of the entry's first remaining class, beneath the entry's own style.
     */
    style?: NestedStyleObject;
  }>;
  /**
   * Whether the taken classes stay in the rendered class list, where they
   * were written. `false` takes them out of it.
   */
  rendered: boolean;
}

/**
 * What {@link StylingExtension.convertStyleToClasses} returns: the classes
 * an element's authored style became, the style that remains, and the same
 * for its variant arms.
 */
export interface StyleToClassesConversion {
  /** The classes the element's style became, carried unconditionally. */
  classes: readonly string[];
  /** The part of the element's style that stays a style. */
  remainingStyle?: NestedStyleObject;
  /** Per arm: the classes its style became and what remains of the style. */
  variants?: ReadonlyArray<{
    arm: VariantArm;
    classes: readonly string[];
    remainingStyle?: NestedStyleObject;
  }>;
  /** Classes carried under a condition that is no arm's own. */
  conditional?: ReadonlyArray<{
    condition: string;
    classes: readonly string[];
  }>;
}

/**
 * A styling extension's runtime-mode binding. The constant fields configure
 * the per-component helper import and setup line; `call` computes one
 * element's runtime call (or `undefined` when the element contributes none).
 */
export interface StylingRuntime {
  /** The package the runtime helper is imported from, e.g. `'use-bem'`. */
  readonly importSource: string;
  /** The element separator the helper is configured with. */
  readonly elementSeparator: string;
  /** The modifier separator the helper is configured with. */
  readonly modifierSeparator: string;
  /**
   * The names the helper goes by in generated code. Without it the targets
   * write `useBem`, `createBem` and `bem`.
   */
  readonly helper?: ClassRuntimeHelper;
  /**
   * Returns the element's runtime call, or `undefined` when it contributes no
   * runtime classes (no effective block).
   */
  call(
    element: ElementNode,
    context: StylingContext,
  ): ClassRuntimeCall | undefined;
}

/** Returns true when an extension is a styling extension. */
export function isStylingExtension(
  extension: Extension,
): extension is StylingExtension {
  return (
    (extension as StylingExtension).kind === "styling" &&
    typeof (extension as StylingExtension).contributeClasses === "function"
  );
}

/** The build facts styling extensions read, from a run's extensions and options. */
function buildOf(
  extensions: Extension[],
  styling: ResolvedStylingOptions,
): StylingBuild {
  const target = extensions.find(isTargetExtension);
  return {
    hasTarget: target !== undefined,
    compilesInDocumentStyles: target?.compilesInDocumentStyles === true,
    placement: styling.placement,
    stylesheetCarriesStatements: styling.writer.carriesStatements === true,
    // A scope with no link leaves every class the string it is.
    classScopeRenamesClasses: styling.classScope.scope.links.length > 0,
    names: {
      target: target?.key ?? "html",
      language: styling.language,
      classScope: styling.classScope.scope.name,
    },
  };
}

/** The outcome of applying styling extensions to a component. */
export interface StylingApplication {
  component: NormalizedComponent;
  warnings: Warning[];
  /**
   * The unconditional classes the styling extensions gave each element of
   * `component`, an extension's own and the ones converted from the
   * element's style. Absent when no element was given any.
   */
  contributedClasses?: ReadonlyMap<ElementNode, readonly string[]>;
  /**
   * The classes the build gives each element of `component`, in document
   * order, with those of its variant arms and conditional entries as they
   * were before the arms were lowered. Absent when no styling extension was
   * passed and no element carries variants.
   */
  elementClasses?: readonly ElementClasses[];
}

/**
 * The error for one class written for the modifiers of two variants: the
 * class, both arms, and the modifier to give one of them, named after its
 * prop where a prop variant's arm took its value key.
 */
function sharedModifierMessage(
  className: string,
  arm: VariantArm,
  first: { path: string; arm: VariantArm },
): string {
  // The arm to rename: one whose modifier is its prop's value key.
  const byValue = [
    { arm, where: "this arm" },
    { arm: first.arm, where: `the arm at ${first.path}` },
  ].find(
    (candidate) =>
      candidate.arm.prop !== undefined &&
      candidate.arm.modifier === candidate.arm.value,
  );
  const modifiers =
    arm.modifier === first.arm.modifier
      ? `The modifier '${arm.modifier}' is turned on by two variants, here and at ${first.path}, and each is written as the class '${className}'`
      : `The modifiers '${arm.modifier}', here, and '${first.arm.modifier}', at ${first.path}, belong to two variants and are both written as the class '${className}', which the casing of the build's naming convention (its 'casing' option) makes of both`;
  return (
    `${modifiers}, so the node would carry the class under either condition and their styles would share one rule. ` +
    (byValue === undefined
      ? "Give one of the arms a 'modifier' of its own"
      : `A prop variant's arm takes its value key as its modifier unless it names one: give one of the arms a modifier of its own, such as modifier: '${byValue.arm.prop}-${byValue.arm.value}' on ${byValue.where}`)
  );
}

/**
 * Whether an element of the nodes has a `conditionalAttributes` entry with a
 * style and no class, whose rule a generated marker carries.
 *
 * @param nodes - The component's nodes.
 * @returns Whether such an entry is written.
 */
function hasClasslessConditionalStyle(nodes: TemplateNode[]): boolean {
  let found = false;
  visitElements(nodes, (element) => {
    for (const entry of element.conditionalAttributes ?? []) {
      const style = entry.attributes.style;
      if (
        style !== undefined &&
        !isExpressionBinding(style) &&
        Object.keys(style).length > 0 &&
        normalizeClassList(entry.attributes.class).length === 0
      ) {
        found = true;
      }
    }
  });
  return found;
}

/**
 * Applies styling extensions to a component's element nodes, and lowers
 * each element's variants onto its `conditionalAttributes`.
 *
 * Returns the component untouched when no styling extension is passed, no
 * element carries variants and no conditional entry has a style without a
 * class. Otherwise returns a copy whose element nodes carry their merged class
 * lists - static classes first, then each extension's contribution in
 * extension order - and whose `selectorClasses` map records each element's
 * selector-eligible classes (static and semantic-extension classes) for
 * CSS targeting. The input template nodes are never mutated.
 *
 * Each arm of an element's variants becomes a conditional attribute entry
 * after the element's own, holding the arm's classes - its literal classes,
 * then the classes semantic extensions contribute for it, then those of
 * utility extensions - and its style, which is the rule of the arm's first
 * literal class, else of the first class a semantic extension contributes.
 * An arm whose rule hangs on a class other nodes share, a state's, has the
 * compound `:where(<node selector>).<state class>` as its rule's selector,
 * recorded in the component's `conditionalRuleSelectors`, and an
 * `otherwise` arm
 * without a class of its own as a nested `&:where(:not(.<class>))` block
 * naming the class of the arm it complements. An arm with no class and no
 * style adds nothing. A style with no class to carry it - an arm's, an
 * authored conditional entry's, or one left so by the classes the styling
 * extensions take from the entry - is the rule of a marker the entry sets
 * under its condition (`data-jte-<component>-<n>`, recorded in
 * `conditionalRuleSelectors`), counted over the component's entries in
 * document order, each node's authored entries ahead of its arms.
 * A class the element always carries is left out of an arm with the rule
 * the arm would key on it, with a warning. One class
 * given two different styles by two arms, or styled by one arm and written
 * another way by a second (a literal class against a modifier or state), is
 * a processing error naming both. So is one class a semantic extension
 * writes for the modifiers of two variants, such as two prop variants with
 * a value key in common; without such an extension no class is written and
 * the variants stand. The returned elements carry no `variants`.
 *
 * Given the run's styling options, each context carries the build the
 * component is styled for (its target and those options).
 *
 * Errors an extension records through `context.error` are thrown together
 * as one `TemplateError` once every element has been visited, or with the
 * error of a later `context.fail`.
 */
export function applyStylingExtensions(
  component: NormalizedComponent,
  extensions: Extension[],
  styling?: ResolvedStylingOptions,
): StylingApplication {
  const stylingExtensions = extensions.filter(isStylingExtension);
  if (
    stylingExtensions.length === 0 &&
    !hasVariants(component.children) &&
    !hasClasslessConditionalStyle(component.children)
  ) {
    return { component, warnings: [] };
  }

  const children = structuredClone(component.children);
  // What writes the naming tokens of each element's style keys, read while
  // the elements still hold their variants.
  const tokens = namingTokensOf({ ...component, children }, extensions);
  const namingTokens = new Map<ElementNode, NamingTokenResolver>();
  if (tokens !== undefined && tokens !== null) {
    visitElements(children, (element) => {
      const resolver = tokens.resolverOf(element);
      if (resolver !== undefined) {
        namingTokens.set(element, resolver);
      }
    });
  }
  const componentNamingTokens = tokens?.resolverOf();
  const selectorClasses = new Map<ElementNode, readonly string[]>();
  const selfCompoundClasses = new Map<
    ElementNode,
    readonly SelfCompoundClassReader[]
  >();
  const collapseVocabulary = new Map<
    ElementNode,
    readonly CollapseVocabulary[]
  >();
  const warnings: Warning[] = [];
  const errors: TemplateErrorDetail[] = [];
  const build =
    styling === undefined ? undefined : buildOf(extensions, styling);

  const runtimeExtension = stylingExtensions.find(
    (extension) => extension.runtime !== undefined,
  );
  const classRuntimeCalls = new Map<ElementNode, ClassRuntimeCall>();
  // Each element that carries classes of an extension declaring a class
  // list function, with the function and those classes.
  const classListFunctions = new Map<ElementNode, ClassListFunctionBinding>();
  const contributedClasses = new Map<ElementNode, readonly string[]>();
  const elementClasses: ElementClasses[] = [];
  const isSelectorEligible = (className: string): boolean =>
    stylingExtensions.every(
      (extension) => extension.isSelectorEligible?.(className) !== false,
    );
  let componentBlock: string | undefined;
  const namingScope = namingScopeOf(component, extensions);
  const conditionalRuleSelectors = new Map<
    NonNullable<ElementNode["conditionalAttributes"]>[number],
    string
  >();
  const contributedStyles = new Map<StylingExtension, NestedStyleObject[]>();
  const stylesBeforeConversion = new Map<ElementNode, NestedStyleObject>();
  // The conditional entries marked so far, in document order: an entry
  // whose rule a styling extension contributes and no class of it carries
  // sets a marker of its own under its condition.
  let markedEntries = 0;
  const nextConditionalMarker = () => {
    const marker = conditionalMarker(component.name, markedEntries);
    markedEntries += 1;
    return marker;
  };

  function applyToElement(
    element: ElementNode,
    nodePath: string,
    ancestorElements: readonly ElementNode[],
  ): void {
    let staticClasses = normalizeClassList(element.attributes?.class);
    const armReports: VariantArmClasses[] = [];
    const contributed: string[] = [];
    // The classes each extension declaring a class list function gives the
    // element, under a condition or not, and the classes anything else
    // gives it: the author, and the extensions that declare no function.
    const functionClasses = new Map<StylingExtension, Set<string>>();
    const otherClasses = new Set<string>();
    const recordClasses = (
      extension: StylingExtension,
      classes: readonly string[],
    ): void => {
      if (extension.classListFunction === undefined) {
        classes.forEach((className) => otherClasses.add(className));
        return;
      }
      const known = functionClasses.get(extension) ?? new Set<string>();
      classes.forEach((className) => known.add(className));
      functionClasses.set(extension, known);
    };
    const expandedArms = expandVariants(element, component);
    // What each extension contributes for an arm and makes of the element's
    // self-compound classes is asked for once, whoever asks first.
    const armClasses = new Map<
      StylingExtension,
      Map<VariantArm, readonly string[]>
    >();
    const armClassesOf = (
      extension: StylingExtension,
      arm: VariantArm,
    ): readonly string[] => {
      const known = armClasses.get(extension) ?? new Map();
      armClasses.set(extension, known);
      if (!known.has(arm)) {
        known.set(
          arm,
          extension.contributeVariantClasses?.(element, arm, context) ?? [],
        );
      }
      return known.get(arm);
    };
    // What each extension makes of the element's self-compound classes:
    // its reader, else one from the vocabulary it still declares.
    const declaredReaders = new Map<
      StylingExtension,
      SelfCompoundClassReader | undefined
    >();
    const legacyVocabularies: CollapseVocabulary[] = [];
    const readerOf = (
      extension: StylingExtension,
    ): SelfCompoundClassReader | undefined => {
      if (!declaredReaders.has(extension)) {
        // The separator form is recorded for whoever still reads the map.
        const vocabulary = extension.collapseVocabulary?.(element, context);
        if (vocabulary !== undefined) {
          legacyVocabularies.push(vocabulary);
        }
        declaredReaders.set(
          extension,
          extension.selfCompoundClassReader === undefined
            ? vocabulary === undefined
              ? undefined
              : separatorJoinedReader(vocabulary)
            : extension.selfCompoundClassReader(element, context),
        );
      }
      return declaredReaders.get(extension);
    };
    const elementReaders = (): SelfCompoundClassReader[] =>
      stylingExtensions
        .map((extension) => readerOf(extension))
        .filter(
          (reader): reader is SelfCompoundClassReader => reader !== undefined,
        );
    const context: StylingContext = {
      ancestorElements,
      namingScope,
      ...(build === undefined ? {} : { build }),
      variantArms: expandedArms.map(({ arm }) => arm),
      classConditions(className) {
        if (
          staticClasses.includes(className) ||
          contributed.includes(className)
        ) {
          return "always";
        }
        const conditions: string[] = [];
        for (const conditional of element.conditionalAttributes ?? []) {
          if (
            normalizeClassList(conditional.attributes.class).includes(className)
          ) {
            conditions.push(conditional.condition.trim());
          }
        }
        for (const { arm } of expandedArms) {
          if (
            arm.classes.includes(className) ||
            stylingExtensions.some((extension) =>
              armClassesOf(extension, arm).includes(className),
            )
          ) {
            conditions.push(arm.condition);
          }
        }
        return conditions.length === 0 ? undefined : [...new Set(conditions)];
      },
      closedPropValues: (name) => closedPropValuesOf(component, name),
      selfCompoundClass: (className) =>
        answerSelfCompoundClass(elementReaders(), className),
      warn(message) {
        warnings.push({ message, nodePath });
      },
      note(message) {
        warnings.push({ message, nodePath, kind: "note" });
      },
      error(message, path) {
        errors.push({
          message,
          nodePath: path === undefined ? nodePath : `${nodePath}.${path}`,
        });
      },
      fail(message) {
        if (errors.length === 0) {
          throw new TemplateError(message, nodePath);
        }
        throwTemplateErrors([...errors, { message, nodePath }], "styling");
      },
    };

    // The literal classes an extension takes as its own
    // (`claimLiteralClasses`): the ones that stay in the class list, by the
    // extension that took them, and the ones that left it.
    const claimedClasses = new Map<string, StylingExtension>();
    const takenClasses = new Map<string, StylingExtension>();
    for (const extension of stylingExtensions) {
      const claim = extension.claimLiteralClasses?.(element, context);
      if (claim === undefined) {
        continue;
      }
      const take = (className: string): void => {
        const other =
          claimedClasses.get(className) ?? takenClasses.get(className);
        if (other !== undefined && other !== extension) {
          context.fail(
            `The class '${className}' is taken by '${other.key}' and by '${extension.key}' as a class of their own, and nothing tells whose it is; rename the class, or turn the reading of literal classes off in one of them`,
          );
        }
        (claim.rendered ? claimedClasses : takenClasses).set(
          className,
          extension,
        );
      };
      const ownClasses = claim.classes.filter((className) =>
        staticClasses.includes(className),
      );
      ownClasses.forEach(take);
      if (!claim.rendered && ownClasses.length > 0) {
        const remaining = [
          ...staticClasses.filter(
            (className) => !ownClasses.includes(className),
          ),
          ...classExpressions(element.attributes?.class).map((expression) => ({
            $expression: expression,
          })),
        ];
        if (remaining.length === 0) {
          const { class: _taken, ...rest } = element.attributes ?? {};
          element.attributes = rest;
        } else {
          element.attributes = { ...element.attributes, class: remaining };
        }
        staticClasses = normalizeClassList(element.attributes?.class);
      }
      const emptied = new Set<
        NonNullable<ElementNode["conditionalAttributes"]>[number]
      >();
      // The entry whose taken classes became the rule of each class.
      const carried = new Map<
        string,
        { index: number; condition: string; style: string }
      >();
      for (const taken of claim.conditional ?? []) {
        const entry = element.conditionalAttributes?.[taken.index];
        if (entry === undefined) {
          continue;
        }
        const entryClasses = normalizeClassList(entry.attributes.class);
        const classes = taken.classes.filter((className) =>
          entryClasses.includes(className),
        );
        classes.forEach(take);
        if (claim.rendered) {
          continue;
        }
        const remaining = entryClasses.filter(
          (className) => !classes.includes(className),
        );
        const { class: _class, style: ownStyle, ...rest } = entry.attributes;
        const style =
          taken.style === undefined || Object.keys(taken.style).length === 0
            ? ownStyle
            : ownStyle === undefined
              ? taken.style
              : layerStyleObjects(taken.style, ownStyle as NestedStyleObject);
        if (taken.style !== undefined && Object.keys(taken.style).length > 0) {
          contributedStyles.set(extension, [
            ...(contributedStyles.get(extension) ?? []),
            taken.style,
          ]);
        }
        const quoted = classes.map((className) => `'${className}'`).join(", ");
        if (style !== undefined && remaining.length === 0) {
          // The entry keeps no class to carry its rule: a marker the entry
          // sets under its condition carries it (below), as the node marker
          // carries the rule of a node without a class.
          entry.attributes = { ...rest, style };
          continue;
        }
        // One class has one rule: two entries that turn the same class on
        // under different conditions would each apply the other's style.
        if (
          taken.style !== undefined &&
          Object.keys(taken.style).length > 0 &&
          remaining.length > 0
        ) {
          const own = {
            index: taken.index,
            condition: entry.condition.trim(),
            style: JSON.stringify(taken.style),
          };
          const first = carried.get(remaining[0]);
          if (first === undefined) {
            carried.set(remaining[0], own);
          } else if (
            first.condition !== own.condition &&
            first.style !== own.style
          ) {
            errors.push({
              message: `The conditionalAttributes entries for '${first.condition}' (conditionalAttributes[${first.index}]) and for '${own.condition}' both turn on the class '${remaining[0]}', and '${extension.key}' writes the classes it takes from each (here ${quoted}) as the rule of that class, so either condition would apply both entries' styles. Give each entry a class of its own, or write the conditions as arms of the node's variants`,
              nodePath: `${nodePath}.conditionalAttributes[${taken.index}]`,
            });
          }
        }
        entry.attributes = {
          ...rest,
          ...(remaining.length === 0 ? {} : { class: remaining }),
          ...(style === undefined || remaining.length === 0 ? {} : { style }),
        };
        if (Object.keys(entry.attributes).length === 0) {
          emptied.add(entry);
        }
      }
      if (emptied.size > 0) {
        element.conditionalAttributes = element.conditionalAttributes?.filter(
          (entry) => !emptied.has(entry),
        );
      }
    }
    // An entry with a style and no class - written so, or left so by the
    // classes an extension took - sets a marker of its own under its
    // condition, and its style is the marker's rule. The node's entries are
    // marked in order, ahead of its arms.
    for (const entry of element.conditionalAttributes ?? []) {
      const { style, ...rest } = entry.attributes;
      if (
        style === undefined ||
        isExpressionBinding(style) ||
        Object.keys(style).length === 0 ||
        normalizeClassList(entry.attributes.class).length > 0 ||
        conditionalRuleSelectors.has(entry)
      ) {
        continue;
      }
      const marker = nextConditionalMarker();
      entry.attributes = { ...rest, [marker.attribute]: marker.value, style };
      conditionalRuleSelectors.set(entry, marker.selector);
    }
    // A class an extension took and another gives the element has two
    // meanings, and nothing tells which one the author wrote.
    const assertNotTaken = (
      extension: StylingExtension,
      classes: readonly string[],
    ): void => {
      for (const className of classes) {
        const taker =
          claimedClasses.get(className) ?? takenClasses.get(className);
        if (taker !== undefined && taker !== extension) {
          errors.push({
            message: `The class '${className}' is written on the node and taken by '${taker.key}' as a class of its own, and '${extension.key}' gives the node a class of the same name, so nothing tells which of the two the written class is. Rename the one '${extension.key}' gives, or write the other through the '${taker.key}' extension's own block`,
            nodePath,
          });
        }
      }
    };
    const claimedBy = (extension: StylingExtension): string[] =>
      [...claimedClasses]
        .filter(([, owner]) => owner === extension)
        .map(([className]) => className);
    const authoredEntries = (element.conditionalAttributes ?? []).map(
      (entry): ConditionalEntryClasses => {
        const classes = normalizeClassList(entry.attributes?.class);
        return {
          condition: entry.condition,
          classes,
          ...(classes.length === 0
            ? {}
            : { rule: classRuleAddress(classes[0]) }),
        };
      },
    );
    // A taken class is a selector where its extension's classes are.
    const eligible = staticClasses.filter(
      (className) =>
        (claimedClasses.get(className)?.classKind ?? "semantic") === "semantic",
    );
    for (const className of [
      ...staticClasses,
      ...(element.conditionalAttributes ?? []).flatMap((conditional) =>
        normalizeClassList(conditional.attributes.class),
      ),
    ]) {
      if (!claimedClasses.has(className)) {
        otherClasses.add(className);
      }
    }
    for (const extension of new Set(claimedClasses.values())) {
      recordClasses(extension, claimedBy(extension));
    }

    let contributedStyle: NestedStyleObject | undefined;
    // What `convertStyleToClasses` made of the arms' styles, and the classes
    // it carries under conditions of its own.
    const convertedArms = new Map<
      VariantArm,
      {
        classes: { name: string; extension: StylingExtension }[];
        remainingStyle: NestedStyleObject | undefined;
      }
    >();
    const convertedEntries: NonNullable<ElementNode["conditionalAttributes"]> =
      [];
    for (const extension of stylingExtensions) {
      const classes = extension.contributeClasses(element, context);
      assertNotTaken(extension, classes);
      contributed.push(...classes);
      recordClasses(extension, classes);
      if (extension.classKind === "semantic") {
        eligible.push(...classes);
      }
      readerOf(extension);
      const conversion = extension.convertStyleToClasses?.(element, context);
      if (conversion !== undefined) {
        recordClasses(extension, [
          ...conversion.classes,
          ...(conversion.variants ?? []).flatMap(
            (converted) => converted.classes,
          ),
          ...(conversion.conditional ?? []).flatMap((entry) => entry.classes),
        ]);
        contributed.push(...conversion.classes);
        if (extension.classKind === "semantic") {
          eligible.push(...conversion.classes);
        }
        const authoredStyle = element.attributes?.style;
        if (
          authoredStyle !== undefined &&
          !isExpressionBinding(authoredStyle) &&
          !stylesBeforeConversion.has(element)
        ) {
          stylesBeforeConversion.set(element, authoredStyle);
        }
        if (
          element.attributes?.style !== undefined ||
          conversion.remainingStyle !== undefined
        ) {
          const { style: _replaced, ...rest } = element.attributes ?? {};
          element.attributes =
            conversion.remainingStyle === undefined
              ? rest
              : { ...rest, style: conversion.remainingStyle };
        }
        for (const converted of conversion.variants ?? []) {
          const known = convertedArms.get(converted.arm);
          convertedArms.set(converted.arm, {
            classes: [
              ...(known?.classes ?? []),
              ...converted.classes.map((name) => ({ name, extension })),
            ],
            remainingStyle: converted.remainingStyle,
          });
        }
        for (const { condition, classes } of conversion.conditional ?? []) {
          if (classes.length > 0) {
            convertedEntries.push({
              condition,
              attributes: { class: [...classes] },
            });
          }
        }
      }
      const style = extension.contributeStyles?.(element, context);
      if (style !== undefined && Object.keys(style).length > 0) {
        contributedStyles.set(extension, [
          ...(contributedStyles.get(extension) ?? []),
          style,
        ]);
        contributedStyle =
          contributedStyle === undefined
            ? style
            : mergeStyleObjects(contributedStyle, style);
      }
    }

    // A class an extension declares ineligible is passed over as the
    // selector where another class can take its place.
    const eligibleClasses = normalizeClassList(eligible);
    const preferredClasses = eligibleClasses.filter(isSelectorEligible);
    selectorClasses.set(
      element,
      preferredClasses.length === 0
        ? eligibleClasses
        : [
            ...preferredClasses,
            ...eligibleClasses.filter(
              (className) => !isSelectorEligible(className),
            ),
          ],
    );
    const readers = elementReaders();
    if (readers.length > 0) {
      selfCompoundClasses.set(element, readers);
    }
    if (legacyVocabularies.length > 0) {
      collapseVocabulary.set(element, legacyVocabularies);
    }

    // Each arm resolves to its classes and at most one rule. The rule hangs
    // on the arm's first literal class, else on the first class a semantic
    // extension gives it.
    const unconditionalClasses = new Set(
      normalizeClassList([...staticClasses, ...contributed]),
    );
    const resolvedArms = new Map<
      VariantArm,
      { selectorClass: string | undefined }
    >();
    // Where each literal or semantic class of an arm comes from, and the
    // style that arm keys on it, to tell one class given two rules.
    const armClassSources = new Map<
      string,
      { path: string; literal: boolean; rule: string | undefined }[]
    >();
    // The first arm whose modifier a semantic extension writes as each
    // class, to tell one class written for the modifiers of two variants.
    const modifierClassSources = new Map<
      string,
      { variant: string; path: string; arm: VariantArm }
    >();
    const nestedArmStyles: [string, NestedStyleObject][] = [];
    const armEntries: NonNullable<ElementNode["conditionalAttributes"]> = [];
    for (const { arm, path: armPath } of expandedArms) {
      const armNodePath = `${nodePath}.${armPath}`;
      const semanticClasses: string[] = [];
      const utilityClasses: string[] = [];
      let armStyle: NestedStyleObject | undefined;
      const converted = convertedArms.get(arm);
      const authoredStyle =
        converted === undefined ? arm.style : converted.remainingStyle;
      for (const extension of stylingExtensions) {
        const classes = [
          ...armClassesOf(extension, arm),
          ...(converted?.classes ?? [])
            .filter((entry) => entry.extension === extension)
            .map((entry) => entry.name),
        ];
        recordClasses(extension, classes);
        assertNotTaken(extension, classes);
        (extension.classKind === "semantic"
          ? semanticClasses
          : utilityClasses
        ).push(...classes);
        const style = extension.contributeVariantStyles?.(
          element,
          arm,
          context,
        );
        if (style !== undefined && Object.keys(style).length > 0) {
          contributedStyles.set(extension, [
            ...(contributedStyles.get(extension) ?? []),
            style,
          ]);
          armStyle =
            armStyle === undefined ? style : mergeStyleObjects(armStyle, style);
        }
      }
      if (authoredStyle !== undefined) {
        armStyle =
          armStyle === undefined
            ? authoredStyle
            : layerStyleObjects(armStyle, authoredStyle);
      }
      arm.classes.forEach((className) => otherClasses.add(className));
      const allClasses = normalizeClassList([
        ...arm.classes,
        ...semanticClasses,
        ...utilityClasses,
      ]);
      const selectorClass = arm.classes[0] ?? semanticClasses[0];
      resolvedArms.set(arm, { selectorClass });

      // A class the node always carries is no arm's to turn on, and a rule
      // keyed on it would always apply: the arm gives neither.
      const classes = allClasses.filter(
        (className) => !unconditionalClasses.has(className),
      );
      const alwaysCarried =
        selectorClass !== undefined && unconditionalClasses.has(selectorClass);
      if (allClasses.length > 0 && classes.length === 0) {
        warnings.push({
          message: `The variant arm for '${arm.condition}' can never change anything: the node always carries ${allClasses.map((className) => `'${className}'`).join(", ")}, so the arm renders nothing`,
          nodePath: armNodePath,
        });
        armStyle = alwaysCarried ? undefined : armStyle;
      } else if (alwaysCarried && armStyle !== undefined) {
        warnings.push({
          message: `The node always carries '${selectorClass}', the class the style of the variant arm for '${arm.condition}' would be the rule of, so the style would always apply and is left out`,
          nodePath: armNodePath,
        });
      }
      if (alwaysCarried) {
        armStyle = undefined;
      }
      const complementClass =
        arm.complementOf === undefined
          ? undefined
          : resolvedArms.get(arm.complementOf)?.selectorClass;
      if (
        selectorClass === undefined &&
        complementClass !== undefined &&
        unconditionalClasses.has(complementClass)
      ) {
        // The node always carries the class this rule excludes.
        armStyle = undefined;
      }

      // Where a style of the arm is written, whether or not it has one.
      const nodeSelector = selectorClasses.get(element)?.[0];
      const sharesClass =
        selectorClass !== undefined &&
        arm.classes.length === 0 &&
        stylingExtensions
          .find(
            (extension) =>
              extension.classKind === "semantic" &&
              armClassesOf(extension, arm).length > 0,
          )
          ?.sharesVariantClass?.(element, arm, context) === true;
      let address: RuleAddress | undefined;
      if (selectorClass !== undefined) {
        if (alwaysCarried) {
          // The class is no arm's to turn on, so it carries no arm's rule.
        } else if (!sharesClass) {
          address = classRuleAddress(selectorClass);
        } else if (nodeSelector !== undefined) {
          address = {
            selector: `:where(.${nodeSelector}).${selectorClass}`,
            parts: [`:where(.${nodeSelector})`, `.${selectorClass}`],
            classes: [nodeSelector, selectorClass],
          };
        }
      } else if (
        complementClass !== undefined &&
        !unconditionalClasses.has(complementClass) &&
        nodeSelector !== undefined
      ) {
        address = {
          selector: `.${nodeSelector}:where(:not(.${complementClass}))`,
          parts: [`.${nodeSelector}`, `:where(:not(.${complementClass}))`],
          classes: [nodeSelector, complementClass],
        };
      }
      armReports.push({
        arm,
        classes: allClasses,
        selectorClasses: normalizeClassList([
          ...arm.classes,
          ...semanticClasses,
        ]),
        ...(address === undefined ? {} : { rule: address }),
      });

      // Two variants whose modifiers the build writes as one class would
      // carry it under either condition, with one rule for both. Without a
      // semantic extension writing the modifiers there is no such class.
      const sharedModifierClasses = new Set<string>();
      if (arm.modifier !== undefined) {
        const variant = /^variants\[\d+\]/.exec(armPath)?.[0] ?? armPath;
        const modifierClasses = stylingExtensions
          .filter((extension) => extension.classKind === "semantic")
          .flatMap((extension) => armClassesOf(extension, arm))
          .filter((name) => !arm.classes.includes(name));
        for (const className of new Set(modifierClasses)) {
          const first = modifierClassSources.get(className);
          if (first === undefined) {
            modifierClassSources.set(className, {
              variant,
              path: armNodePath,
              arm,
            });
          } else if (first.variant !== variant) {
            sharedModifierClasses.add(className);
            errors.push({
              message: sharedModifierMessage(className, arm, first),
              nodePath: armNodePath,
            });
          }
        }
      }

      // One class from two arms has one rule: both arms keying different
      // styles on it, or one arm styling a class the other writes another
      // way (a literal class against a modifier or state), is an error.
      const rule =
        armStyle !== undefined && selectorClass !== undefined
          ? JSON.stringify(armStyle)
          : undefined;
      const sources: [string, boolean][] = [
        ...arm.classes.map((name): [string, boolean] => [name, true]),
        ...semanticClasses
          .filter((name) => !arm.classes.includes(name))
          .map((name): [string, boolean] => [name, false]),
      ];
      for (const [className, literal] of sources) {
        const own = {
          path: armNodePath,
          literal,
          rule: className === selectorClass ? rule : undefined,
        };
        const earlier = armClassSources.get(className) ?? [];
        const clash = sharedModifierClasses.has(className)
          ? undefined
          : earlier.find((other) =>
              own.rule !== undefined && other.rule !== undefined
                ? own.rule !== other.rule
                : other.literal !== literal && own.rule !== other.rule,
            );
        if (clash !== undefined) {
          errors.push({
            message:
              own.rule !== undefined && clash.rule !== undefined
                ? `The class '${className}' is given two styles by two variant arms, here and at ${clash.path}, and a class has one rule; give both arms the same style, or one of them a class of its own` +
                  (literal || clash.literal
                    ? ""
                    : ". Where the two arms name different modifiers or states, the casing of the build's naming convention (its 'casing' option) writes both as this class")
                : `The class '${className}' comes from two variant arms, here and at ${clash.path}, one writing it as a literal class and the other as its modifier or state, and only one of them styles it, so that style would apply under both conditions; rename the literal class, or give both arms the same style`,
            nodePath: armNodePath,
          });
        }
        armClassSources.set(className, [...earlier, own]);
      }

      let entryStyle: NestedStyleObject | undefined;
      // The selector of the entry's rule, where it is not its first class.
      let entrySelector: string | undefined;
      // The marker carrying the arm's rule, where no class of it can.
      let armMarker: ReturnType<typeof conditionalMarker> | undefined;
      if (armStyle !== undefined) {
        if (selectorClass !== undefined) {
          entryStyle = armStyle;
          if (nodeSelector !== undefined && sharesClass) {
            entrySelector = `:where(.${nodeSelector}).${selectorClass}`;
          }
        } else if (complementClass !== undefined) {
          nestedArmStyles.push([
            `&:where(:not(.${complementClass}))`,
            armStyle,
          ]);
        } else {
          // No class of the arm carries its rule: a marker the arm's entry
          // sets under its condition carries it.
          armMarker = nextConditionalMarker();
          entryStyle = armStyle;
          entrySelector = armMarker.selector;
        }
      }
      if (classes.length > 0 || armMarker !== undefined) {
        const entry = {
          condition: arm.condition,
          attributes: {
            ...(classes.length > 0 ? { class: classes } : {}),
            ...(armMarker === undefined
              ? {}
              : { [armMarker.attribute]: armMarker.value }),
            ...(entryStyle === undefined ? {} : { style: entryStyle }),
          },
        };
        armEntries.push(entry);
        if (entryStyle !== undefined && entrySelector !== undefined) {
          conditionalRuleSelectors.set(entry, entrySelector);
        }
      }
    }
    if (element.variants !== undefined) {
      delete element.variants;
    }
    const ownReaders = selfCompoundClasses.get(element);
    elementClasses.push({
      element,
      classes: normalizeClassList([...staticClasses, ...contributed]),
      selectorClasses: selectorClasses.get(element) ?? [],
      arms: armReports,
      conditional: authoredEntries,
      ...(ownReaders === undefined ? {} : { selfCompoundClasses: ownReaders }),
    });
    if (convertedEntries.length > 0 || armEntries.length > 0) {
      element.conditionalAttributes = [
        ...(element.conditionalAttributes ?? []),
        ...convertedEntries,
        ...armEntries,
      ];
    }

    const runtimeCall = runtimeExtension?.runtime?.call(element, context);
    if (runtimeCall !== undefined) {
      if (runtimeCall.declaresBlock) {
        if (componentBlock === undefined) {
          componentBlock = runtimeCall.block;
        } else if (componentBlock !== runtimeCall.block) {
          context.fail(
            `BEM runtime mode supports one block per component, but a second ` +
              `block "${runtimeCall.block}" is declared (the component block ` +
              `is "${componentBlock}")`,
          );
        }
      }
      classRuntimeCalls.set(element, runtimeCall);
    }
    if (contributed.length > 0) {
      contributedClasses.set(element, normalizeClassList(contributed));
      // Expression entries render after every literal class source. The
      // class leads the attributes, where hand-written markup puts it, unless
      // the author placed a literal class elsewhere, which keeps its place.
      const expressions = classExpressions(element.attributes?.class);
      const classes = [
        ...normalizeClassList([...staticClasses, ...contributed]),
        ...expressions.map((expression) => ({ $expression: expression })),
      ];
      element.attributes = { class: classes, ...element.attributes };
      element.attributes.class = classes;
    }

    // The element takes the class list function of the one extension whose
    // classes it carries. A class something else gives the element too is
    // not that extension's alone, and stays outside the call.
    const declaring = [...functionClasses].filter(
      ([, classes]) => classes.size > 0,
    );
    if (declaring.length > 1) {
      context.fail(
        `The element carries classes of ${declaring
          .map(([extension]) => `'${extension.key}'`)
          .join(
            " and ",
          )}, which each declare a function class lists pass through, and one class list takes one function; leave the function out of all but one of them`,
      );
    }
    for (const [extension, classes] of declaring) {
      const declared = extension.classListFunction!;
      const sameName = [...classListFunctions.values()].find(
        (known) =>
          known.name === declared.name &&
          known.importSource !== declared.importSource,
      );
      if (sameName !== undefined) {
        context.fail(
          `The component's class lists pass through '${declared.name}' of '${sameName.importSource}' and '${declared.name}' of '${declared.importSource}', and the component imports each under its name; give one of the two functions another name`,
        );
      }
      const own = new Set(
        [...classes].filter((className) => !otherClasses.has(className)),
      );
      if (own.size > 0) {
        classListFunctions.set(element, {
          importSource: declared.importSource,
          name: declared.name,
          classes: own,
        });
      }
    }

    if (contributedStyle !== undefined) {
      const authoredStyle = element.attributes?.style;
      // A *pure* whole-object expression has no static object to merge
      // contributed styles into. A mixed node (whole-object expression beside
      // static / nested keys) does: `layerStyleObjects` carries the
      // `$expression` key through untouched while resolving the static part.
      if (
        authoredStyle !== undefined &&
        isExpressionBinding(authoredStyle) &&
        Object.keys(authoredStyle).length === 1
      ) {
        context.fail(
          "Extension-contributed styles cannot merge into a whole-object " +
            "expression 'style' - there is no authored object to resolve " +
            "property conflicts against",
        );
      }
      element.attributes = {
        ...element.attributes,
        style:
          authoredStyle === undefined
            ? contributedStyle
            : layerStyleObjects(contributedStyle, authoredStyle),
      };
    }

    // An `otherwise` rule is a compound of the element's
    // own selector, so they follow the element's rules as nested blocks.
    if (nestedArmStyles.length > 0) {
      let style: NestedStyleObject = { ...(element.attributes?.style ?? {}) };
      for (const [key, block] of nestedArmStyles) {
        style = mergeStyleObjects(style, {
          [key]: block as NestedSelectorBlock,
        });
      }
      element.attributes = { ...element.attributes, style };
    }
  }

  function applyToNodes(
    nodes: TemplateNode[],
    path: string,
    ancestorElements: readonly ElementNode[],
  ): void {
    nodes.forEach((node, index) => {
      const nodePath = `${path}[${index}]`;
      switch (node.type) {
        case "element":
          applyToElement(node, nodePath, ancestorElements);
          if (node.children) {
            applyToNodes(node.children, `${nodePath}.children`, [
              ...ancestorElements,
              node,
            ]);
          }
          for (const named of normalizeNamedSlots(node.slots)) {
            applyToNodes(named.content, `${nodePath}.slots.${named.name}`, [
              ...ancestorElements,
              node,
            ]);
          }
          break;
        case "fragment":
          applyToNodes(node.children, `${nodePath}.children`, ancestorElements);
          break;
        case "slot":
          if (node.fallback) {
            applyToNodes(
              node.fallback,
              `${nodePath}.fallback`,
              ancestorElements,
            );
          }
          break;
        case "conditional":
          node.conditions.forEach((branch, branchIndex) => {
            applyToNodes(
              branch.children,
              `${nodePath}.conditions[${branchIndex}].children`,
              ancestorElements,
            );
          });
          break;
        case "iteration":
          applyToNodes(node.children, `${nodePath}.children`, ancestorElements);
          break;
        default:
          break;
      }
    });
  }

  applyToNodes(children, "children", []);
  if (errors.length > 0) {
    throwTemplateErrors(errors, "styling");
  }

  const contributedCss = stylingExtensions
    .map((extension) =>
      extension.contributeComponentCss?.(
        contributedStyles.get(extension) ?? [],
        {
          ...(build === undefined ? {} : { build }),
          warn: (message) => warnings.push({ message }),
          note: (message) => warnings.push({ message, kind: "note" }),
        },
      ),
    )
    .filter((css): css is string => css !== undefined && css.trim() !== "")
    .map((css) => css.trim());

  const normalizedComponent: NormalizedComponent = {
    ...component,
    children,
    selectorClasses,
    selfCompoundClasses,
    collapseVocabulary,
    ...(namingTokens.size > 0 ? { namingTokens } : {}),
    ...(componentNamingTokens === undefined ? {} : { componentNamingTokens }),
    ...(contributedCss.length > 0
      ? { contributedCss: contributedCss.join("\n\n") }
      : {}),
    ...(stylesBeforeConversion.size > 0 ? { stylesBeforeConversion } : {}),
    ...(conditionalRuleSelectors.size > 0 ? { conditionalRuleSelectors } : {}),
  };
  if (
    runtimeExtension?.runtime !== undefined &&
    componentBlock !== undefined &&
    classRuntimeCalls.size > 0
  ) {
    const { runtime } = runtimeExtension;
    const binding = {
      block: componentBlock,
      elementSeparator: runtime.elementSeparator,
      modifierSeparator: runtime.modifierSeparator,
      importSource: runtime.importSource,
    };
    // Both pairs of names are set, and marked as core's own, so a later
    // change under either pair can be told from what was set here.
    normalizedComponent.classRuntime = setByCore(
      runtime.helper === undefined
        ? { ...binding }
        : { ...binding, helper: runtime.helper },
    );
    normalizedComponent.bemRuntime = setByCore(binding);
    normalizedComponent.classRuntimeCalls = setByCore(classRuntimeCalls);
    normalizedComponent.bemRuntimeCalls = classRuntimeCalls;
  }
  if (classListFunctions.size > 0) {
    normalizedComponent.classListFunctions = classListFunctions;
  }

  return {
    component: normalizedComponent,
    warnings,
    ...(contributedClasses.size > 0 ? { contributedClasses } : {}),
    elementClasses,
  };
}
