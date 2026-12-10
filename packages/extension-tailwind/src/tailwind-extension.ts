import {
  classExpressions,
  isExpressionBinding,
  mergeStyleObjects,
  normalizeClassList,
  visitElements,
  VOID_ELEMENTS,
  type LiteralClassClaim,
  type StylingBuild,
  type StylingContext,
  type StylingExtension,
  type VariantArm,
} from "@js-template-engine/core";
import {
  isBindableName,
  propertiesInteract,
} from "@js-template-engine/core/emitter";
import type { ElementNode, NestedStyleObject } from "@js-template-engine/types";

import type { TailwindCompiler } from "./compiler/load-tailwind-compiler";
import {
  customPropertiesIn,
  keyStylesElement,
  resolveComposition,
  type CompositionSource,
} from "./compiler/plain-composition";
import {
  convertUtilityClasses,
  looksLikeUtilityClass,
  tableFailureOf,
} from "./conversion/convert";
import {
  convertConditionalStyles,
  findUtilityDivergences,
} from "./conversion/conditional-styles";
import {
  conditionsExclusive,
  declarationsOf,
  describeDeclaration,
  interactingPair,
  selectsElementItself,
  splitUnconvertedStyle,
  type KeptStyleEntry,
  type StyleDeclaration,
  type StyleSplit,
} from "./conversion/fallbacks";
import {
  holdsNamingToken,
  keptTokenMessage,
  selectorMessage,
} from "./conversion/from-styles";
import { splitCandidate } from "./conversion/parse";
import { plausibleProperties } from "./conversion/unsupported-utilities";
import { registeredPropertyRules } from "./conversion/registered-properties";
import { themeUtilitiesOf } from "./conversion/theme-tokens";
import {
  darkSelectorKey,
  isDarkSelector,
  isGroupMarker,
  type VariantOptions,
} from "./conversion/variants";

/** Options for the Tailwind styling extension. */
export interface TailwindOptions {
  /**
   * What the extension contributes to each element from its
   * `extensions.tailwind.classes` override:
   *
   * - `'classes'` (default) - the utility classes pass through verbatim
   *   into the rendered class list, for processing by Tailwind's own
   *   build.
   * - `'styles'` - the utilities are resolved against the bundled Tailwind
   *   v4 default theme into the element's style object, so the generated
   *   output needs no Tailwind build. The only classes contributed are the
   *   `group` and `peer` markers (`group`, `peer/email`), which the
   *   `group-*` and `peer-*` variants select. A
   *   utility-looking class in the element's `class`, its
   *   `conditionalAttributes` or a class expression is not converted and
   *   gets a warning, unless
   *   `classSource` reads the literal ones.
   *
   * - `'apply'` - the utilities are written as one `@apply` statement in
   *   the rule of the element's own class, for the Tailwind build of the
   *   project the component lands in to resolve. Nothing is converted, so
   *   every utility and theme token of that build works. The stylesheet
   *   ends with a `@reference` to the Tailwind stylesheet it resolves
   *   against (see `reference`). The `group` and `peer` markers stay
   *   classes. It takes a scripted target and a stylesheet a build reads:
   *   the html target, the `inline` placement, and the `in-file` placement
   *   of a target that writes the stylesheet into its script are processing
   *   errors.
   *
   * The utilities of a variant arm, under the arm's
   * `extensions.tailwind.classes`, follow the same option: conditional
   * classes under `'classes'`, the rule of the arm's class under
   * `'styles'` and `'apply'`.
   */
  output?: "classes" | "styles" | "apply";
  /**
   * The stylesheet a component's `@apply` statements resolve against,
   * written once at the end of the component's stylesheet as
   * `@reference "<specifier>";`: a package (`'tailwindcss'`, the default,
   * which holds Tailwind's default theme) or a path as the stylesheet's own
   * location reads it (`'../app.css'`, for a project's theme tokens and
   * custom variants). `false` writes none, for stylesheets a project
   * imports into its Tailwind entry. Read wherever the extension writes an
   * `@apply`: under `output: 'apply'` and under `unconvertible: 'apply'`.
   */
  reference?: string | false;
  /**
   * Under `output: 'styles'`, what happens to a utility the conversion
   * cannot turn into CSS:
   *
   * - `'error'` (default) - a processing error naming the utility.
   * - `'keep-class'` - the utility stays a class of the element, or of the
   *   variant arm it is written on, for a Tailwind build to generate.
   * - `'apply'` - the utility is written in an `@apply` statement at the
   *   start of the rule the converted declarations go to, for a Tailwind
   *   build to resolve (see `reference`).
   *
   * Every utility a fallback takes is listed in a warning, one per
   * component. A fallback utility whose properties are known (its variant
   * is what does not convert) and a converted utility of the same element
   * that can set the same value are a processing error naming both, since
   * nothing orders the two. Ignored under the other outputs.
   */
  unconvertible?: "error" | "keep-class" | "apply";
  /**
   * Under `convertStyles`, what happens to a declaration or nested key of
   * an authored style that has no utility form:
   *
   * - `'error'` (default) - a processing error naming it.
   * - `'keep-style'` - it stays in the element's style, as a rule of the
   *   element's own class, with a warning on the element. Where it can set
   *   the same value as a declaration that converts, the two are a
   *   processing error naming both: a stylesheet rule and a utility have no
   *   order the template controls. A kept rule naming a class of the
   *   component's own that no element of the output carries matches
   *   nothing, and is a warning naming the key and the class.
   */
  unconvertedStyles?: "error" | "keep-style";
  /**
   * Under `output: 'styles'`, the selector `dark:` utilities are written
   * under, in place of the default `@media (prefers-color-scheme: dark)`, so
   * dark mode can follow a class or attribute the page sets. A selector
   * holding `&` composes as Tailwind v4's `@custom-variant dark (...)`
   * does, `&` standing for the element (`':root[data-mode="dark"] &'`). A
   * selector without `&` names a state of the page's root element:
   * `'.dark'` becomes `:where(:root:is(.dark)) &`, adding no specificity; a
   * selector with `&` keeps the specificity it spells. Under `convertStyles`, a
   * nested style key spelling the composed selector converts
   * back to `dark:`, and the `prefers-color-scheme` media query is no
   * longer `dark:`. Otherwise ignored under `output: 'classes'`, where
   * Tailwind's own build reads the variant.
   */
  darkSelector?: string;
  /**
   * When `true`, the inverse of `output: 'styles'`: each element's authored
   * `style` object is converted into Tailwind utility classes - resolved
   * against the same bundled v4 default theme - and no longer emits as CSS.
   * A value that is a theme variable becomes the variable's utility where
   * that utility declares exactly the declaration
   * (`var(--color-zinc-900)` as `bg-zinc-900`); with a `compiler` and
   * `themeShared`, the variables of the kit's theme do too
   * (`var(--color-primary)` as `bg-primary`). Off-scale values become arbitrary values (`p-[3px]`);
   * properties with no utility family become arbitrary properties
   * (`[mask-type:luminance]`).
   * Per-property `$expression` values cannot become static utilities and
   * stay on the element's `style`. Defaults to `false`, leaving authored
   * styles untouched. Independent of `output`, except that it cannot be
   * combined with `output: 'apply'`, which writes utilities back into
   * rules.
   *
   * The style of a variant arm converts to utilities carried under the
   * arm's condition, and so does a key of the element's style naming a
   * class the element carries under a condition (`&.button--large`). A
   * declaration that one of these overrides is carried only while the
   * overriding condition does not hold, since a class list has no cascade.
   */
  convertStyles?: boolean;
  /**
   * Under `output: 'styles'`, a compiler loaded with `loadTailwindCompiler`:
   * the utilities then convert through the installed `tailwindcss` and the
   * theme stylesheet the compiler was loaded with, in place of the built-in
   * table and the bundled default theme. Every utility and variant of that
   * Tailwind converts, theme tokens (`bg-primary`), arbitrary variants
   * (`[&>svg]:size-4`) and composed utilities (`space-x-2`, `transition`)
   * included, and the rules come out in the order of Tailwind's stylesheet,
   * inside one rule too. A `darkSelector` goes to `loadTailwindCompiler`;
   * given here as well, it must be the same one. Under every output,
   * `convertStyles` reads the theme from it: a default variable converts
   * only while the theme leaves its utility declaring it, and with
   * `themeShared` a style's `var(--color-primary)` becomes `bg-primary`.
   * Otherwise ignored under
   * `output: 'classes'`, except by `classSource`.
   */
  compiler?: TailwindCompiler;
  /**
   * Under `convertStyles` with a `compiler`, whether the compiler's theme
   * stylesheet reaches the Tailwind build that generates the converted
   * classes, as a stylesheet the consumer's entry imports. Only then does
   * a variable of that theme convert to its token's utility
   * (`var(--color-primary)` as `bg-primary`): a build that does not load
   * the theme generates no rule for it. Defaults to `false`, which converts
   * the variables of Tailwind's default theme alone and leaves the theme's
   * own an arbitrary value (`bg-[var(--color-primary)]`).
   */
  themeShared?: boolean;
  /**
   * Under `output: 'classes'`, a function the React, Vue and Svelte output
   * passes a node's utilities through, so a later class replaces an earlier
   * one it collides with: a variant arm's `px-2` in place of the node's
   * `px-4`, a consumer's `h-12` in place of the template's `h-9`, where
   * joining the two leaves the outcome to the order of Tailwind's
   * stylesheet. A node calls the function when its class list holds
   * utilities of the extension together with a class decided when the
   * component runs: a utility under a condition (a variant arm's, a
   * converted style's), an expression class, or the consumer's class on a
   * passthrough root. A node with only unconditional utilities keeps its
   * literal class, and the html output, which runs no function, keeps
   * every literal class.
   *
   * The arguments are the extension's utilities and the run-time classes,
   * in rendered order: the node's utilities, each condition-gated group,
   * each expression class, the consumer's class last. Classes that are not
   * the extension's utilities (the author's literal classes, a naming
   * convention's) are joined in front of the call's result and never pass
   * through the function.
   *
   * `importSource` is the module the generated code imports the function
   * from, written as given: a package (`'tailwind-merge'`), or a path or
   * alias the project the component lands in resolves
   * (`'@/lib/class-names'`), for a function of the kit's own. `name` is
   * the name the module exports it under, an identifier that is no
   * reserved word; no prop, slot or declaration of the component may take
   * it. Each argument is a string or a falsy value and the result is a
   * class string, as with `twMerge` of `tailwind-merge`. The generated
   * code then needs that module where it runs.
   *
   * Under `output: 'styles'` and `'apply'` the option is an error: the
   * utilities are rules of the component's stylesheet there, so the class
   * list holds none to replace.
   *
   * @example
   * tailwind({ classMerge: { importSource: 'tailwind-merge', name: 'twMerge' } })
   */
  classMerge?: TailwindClassMerge;
  /**
   * Under `output: 'styles'` with a `compiler`, writes composed utilities
   * as plain declarations where that changes nothing. Tailwind composes
   * `box-shadow`, `transform`, `filter`, gradients and the like through
   * custom properties (`--tw-shadow`, `--tw-ring-shadow`) registered with
   * `@property`, so that a shadow in one rule and a ring in another
   * combine. Where every utility of a node that sets or reads the
   * properties of one composition sits in one rule (the same variants, on
   * the node or on one variant arm), the declaration is written with its
   * value (`box-shadow: 0 0 #0000, ..., 0 1px 2px 0 #0000000d`,
   * `translate: calc(0.25rem * 4) 0`) and the custom properties and their
   * `@property` rules are left out. Where the utilities of one composition
   * are spread over rules of the node (a shadow on the node and a ring
   * under `focus-visible:`, a ring on a variant arm), the node keeps the
   * custom properties, which are what combine the rules. A composition is
   * never resolved in part. Without a `compiler` under `output: 'styles'`
   * the option is an error; under the other outputs it is ignored.
   * Defaults to `false`.
   */
  plainComposition?: boolean;
  /**
   * With a `compiler`, reads the utilities an author wrote in a node's own
   * `class` and in the classes of its `conditionalAttributes` entries: a
   * literal class the compiler recognizes as a utility is treated as one
   * written in `extensions.tailwind.classes`, ahead of the ones written
   * there, and one in a `conditionalAttributes` entry as a utility carried
   * under the entry's condition, as a variant arm's is. Every other class
   * stays the author's own: a class the compiler does not recognize, a
   * `group` or `peer` marker, and a class expression, which is a run-time
   * value and never read.
   *
   * Under `output: 'classes'` the classes stay where they are written, and
   * take part in the `classMerge` function and in the warning about
   * utilities Tailwind would not apply as written. Under `output: 'styles'`
   * and `'apply'` they leave the class list and become the node's rule; the
   * utilities of an entry become the rule of the entry's first remaining
   * class, and of an entry holding only utilities, the rule of a generated
   * `data-jte-<component>-<n>` attribute the entry sets under its condition.
   *
   * What cannot be told apart is an error, never a guess: a recognized
   * utility that a naming extension also gives the node, one a style of the
   * node or of an ancestor names in a selector (`.grid &`), and one in an
   * entry that has a `style` of its own. Without a `compiler` the option is
   * an error when the extension is created. Defaults to `false`.
   *
   * A class of the kit's own that happens to be a utility's name
   * (`container`, `grid`, `hidden`) is kept by naming it:
   * `classSource: { except: ['container'] }` reads every other utility and
   * leaves the listed classes the author's, wherever they are written. A
   * class read as a utility whose name is also a common class name, on a
   * node with no other class of its own, gets a warning naming the option,
   * once per component.
   *
   * @example
   * tailwind({ output: 'styles', compiler, classSource: { except: ['container'] } })
   */
  classSource?: boolean | TailwindClassSource;
}

/** The object form of `tailwind({ classSource })`. */
export interface TailwindClassSource {
  /**
   * The classes that stay the author's although the installed Tailwind
   * recognizes them as utilities.
   */
  except?: readonly string[];
}

/** The function `tailwind({ classMerge })` passes class sources through. */
export interface TailwindClassMerge {
  /** The module the generated code imports the function from. */
  importSource: string;
  /** The name the module exports the function under. */
  name: string;
}

/** The Tailwind styling extension. */
export interface TailwindExtension extends StylingExtension {
  readonly key: "tailwind";
}

/**
 * Creates the Tailwind styling extension.
 *
 * Reads each element node's `extensions.tailwind.classes` override. Under
 * the default `output: 'classes'`, the utility classes are appended after
 * the node's static classes in declared order and pass through verbatim -
 * variants are spelled inline (`md:px-6`, `hover:bg-blue-700`) and the
 * generated markup is meant to be processed by Tailwind's own build.
 *
 * Under `output: 'styles'` the utilities are instead converted into the
 * element's style object: values resolve against the bundled Tailwind v4
 * default theme, variants become nested pseudo-selector and at-rule
 * blocks (`group-*` and `peer-*` a selector reaching the marked ancestor or
 * sibling, whose `group` or `peer` marker class stays), and the result rides the normal styling pipeline (every
 * stylesheet placement, selector targeting, every target), with the
 * element's authored `style` properties winning conflicts. The supported
 * subset is the self-contained one - utilities that resolve to plain
 * declarations on their own node; anything else is a processing error,
 * every unconvertible utility of the run reported together. A class in
 * `class`, `conditionalAttributes` or a class expression is not converted, and
 * one that looks like a utility gets a warning; `classSource` reads the
 * literal classes of `class` and of `conditionalAttributes` with a
 * compiler.
 *
 * Converted utilities that read Tailwind's composed custom properties
 * (shadows, rings, outline widths, numeric variants) bring the `@property`
 * registrations Tailwind emits for them, once in the component's
 * stylesheet, so those properties start at their initial values and do not
 * inherit.
 *
 * With a `compiler` from `loadTailwindCompiler`, `output: 'styles'`
 * converts through the installed `tailwindcss` and the kit's theme
 * stylesheet instead: every utility of that Tailwind converts, a class it
 * does not know is the processing error, and the component's stylesheet
 * gets the `@property` and `@keyframes` rules its utilities bring. A
 * compiler loaded with `preflightReset` also gives every element the part
 * of Tailwind's preflight that applies to it, and `plainComposition`
 * writes composed utilities as plain declarations where they sit in one
 * rule.
 *
 * An arm of an element's `variants` carries utilities under its own
 * `extensions.tailwind.classes`. Under `output: 'classes'` they are classes
 * on the arm's condition, and an arm utility setting a property one of the
 * element's own utilities sets under the same variants gets a warning,
 * since Tailwind's stylesheet, not the class list, decides between the two.
 * Under `output: 'styles'` they convert into the rule of the arm's class,
 * beneath the arm's authored style; an arm with no class for the rule is a
 * processing error. A `group` or `peer` marker of an arm stays a class of
 * the arm.
 *
 * With `convertStyles`, an arm's authored style converts to utilities on
 * the arm's condition, and so does a key of the element's style naming a
 * class the element carries under a condition (`&.button--large`). A
 * declaration one of these overrides is carried only while the overriding
 * condition does not hold; where no class list gives the authored result,
 * the conversion is a processing error naming both declarations.
 *
 * Under `output: 'apply'` nothing is converted: an element's utilities are
 * written as one `@apply` statement at the start of the rule of its own
 * class, an arm's in the rule of the arm's class, and the component's
 * stylesheet ends with a `@reference` to the Tailwind stylesheet they
 * resolve against, so the Tailwind build of the project the component lands
 * in resolves them with its own theme. The html target, the `inline`
 * placement and an `in-file` stylesheet a target writes into its script
 * have no such build and are processing errors.
 *
 * `unconvertible` declares what `output: 'styles'` does with a utility it
 * cannot convert, in place of the error: keep it as a class, or write it as
 * an `@apply` statement. `unconvertedStyles` declares what `convertStyles`
 * does with a declaration or nested key that has no utility form: keep it
 * as a rule of the element's class. Every fallback taken gives a warning,
 * and a fallback that would leave two declarations of one value without an
 * order is still a processing error.
 *
 * Tailwind classes are utilities - shared across nodes by design - so
 * generated CSS never uses them as selectors.
 *
 * @example
 * const result = process(template, { extensions: [react(), tailwind()] });
 * @example
 * // Self-contained CSS instead of utility classes:
 * const result = process(template, {
 *   extensions: [react(), tailwind({ output: 'styles' })],
 * });
 * @example
 * // Semantic classes whose rules apply the utilities, for a Tailwind build:
 * tailwind({ output: 'apply', reference: '../styles/app.css' });
 * @example
 * // dark: follows a data-mode="dark" attribute on the page root:
 * tailwind({ output: 'styles', darkSelector: ':root[data-mode="dark"] &' });
 * @example
 * // Through the installed tailwindcss and the kit's theme:
 * const compiler = await loadTailwindCompiler({ theme: 'src/tokens.css' });
 * tailwind({ output: 'styles', compiler });
 */
export function tailwind(options: TailwindOptions = {}): TailwindExtension {
  const output = oneOf("output", options.output, OUTPUTS) ?? "classes";
  const convertStyles = options.convertStyles ?? false;
  const darkSelector = validateDarkSelector(options.darkSelector);
  const reference = validateReference(options.reference);
  const requestedFallback =
    oneOf("unconvertible", options.unconvertible, UNCONVERTIBLE) ?? "error";
  const unconvertible = output === "styles" ? requestedFallback : "error";
  const keepStyles =
    oneOf(
      "unconvertedStyles",
      options.unconvertedStyles,
      UNCONVERTED_STYLES,
    ) === "keep-style" && convertStyles;
  if (output === "apply" && convertStyles) {
    throw new Error(
      "tailwind({ output: 'apply', convertStyles }) asks for both directions at once: convertStyles turns a style into utility classes, and output: 'apply' writes utilities into the style's rule; leave convertStyles out, since an authored style already is that rule",
    );
  }
  if (options.compiler !== undefined && !isTailwindCompiler(options.compiler)) {
    throw new Error(
      "tailwind({ compiler }) takes the compiler loadTailwindCompiler resolves to; await loadTailwindCompiler(...) and pass its result",
    );
  }
  const classMerge = validateClassMerge(options.classMerge, output);
  const compiler = output === "styles" ? options.compiler : undefined;
  const classSource = validateClassSource(options.classSource);
  if (classSource !== undefined && options.compiler === undefined) {
    throw new Error(
      "tailwind({ classSource }) reads the utilities written in class, and only the installed tailwindcss tells a utility from a class of the same shape; load a compiler with loadTailwindCompiler(...) and pass it as compiler",
    );
  }
  if (output !== "styles" && options.compiler?.resetStyles !== undefined) {
    throw new Error(
      `tailwind({ output: '${output}', compiler }) was given a compiler loaded with preflightReset, which resets the elements of utilities converted to CSS and does nothing under output: '${output}': the project's own Tailwind build brings preflight there. Load the compiler without preflightReset, or build with output: 'styles'`,
    );
  }
  // The compiler that tells a literal class is a utility, under any output.
  const sourceCompiler =
    classSource !== undefined ? options.compiler : undefined;
  if (
    options.plainComposition === true &&
    output === "styles" &&
    compiler === undefined
  ) {
    throw new Error(
      "tailwind({ output: 'styles', plainComposition }) resolves the custom properties the installed tailwindcss composes utilities through, so it takes a compiler; load one with loadTailwindCompiler(...) and pass it as compiler",
    );
  }
  const plainComposition =
    options.plainComposition === true && compiler !== undefined;
  if (
    compiler !== undefined &&
    darkSelector !== undefined &&
    (compiler.darkSelector === undefined ||
      darkSelectorKey(compiler.darkSelector) !== darkSelectorKey(darkSelector))
  ) {
    throw new Error(
      `tailwind({ compiler, darkSelector }) takes the darkSelector the compiler was loaded with; pass darkSelector: ${JSON.stringify(darkSelector)} to loadTailwindCompiler, which received ${JSON.stringify(compiler.darkSelector)}`,
    );
  }
  // The theme whose variables a converted style writes as their named
  // utilities: the compiler's, under any output, else the default theme.
  const themeCompiler = convertStyles ? options.compiler : undefined;
  const themeUtilities =
    typeof themeCompiler?.themeUtility === "function"
      ? themeUtilitiesOf((property, value) =>
          themeCompiler.themeUtility?.(property, value, {
            kitTheme: options.themeShared === true,
          }),
        )
      : undefined;
  const styleOptions = {
    darkSelector,
    ...(themeUtilities === undefined ? {} : { themeUtilities }),
  };
  // The rules each style object converted through the compiler relies on.
  const compiledRules = new WeakMap<NestedStyleObject, readonly string[]>();
  // The contributed style objects that hold an `@apply` statement.
  const appliedStyles = new WeakSet<NestedStyleObject>();
  // What each element's utilities and those of its arms became, under a
  // fallback, read by the class and the style hooks alike.
  const fallbackUtilities = new WeakMap<ElementNode, ElementUtilities>();
  // What the fallbacks took in the component being built, per build, for
  // the component's warnings.
  const componentReports = new WeakMap<StylingBuild, ComponentReport>();
  // The literal classes read as utilities, per element, kept from before
  // the classes left the element.
  const literalUtilities = new WeakMap<ElementNode, LiteralUtilities>();
  // The styles of each element's sources with their compositions resolved.
  const plainStyles = new WeakMap<
    ElementNode,
    Map<SourceKey, CompositionSource>
  >();
  // What the utilities of every element under one root set and read.
  const treeCompositions = new WeakMap<ElementNode, TreeComposition>();
  const reportOf = (build: StylingBuild): ComponentReport => {
    const known = componentReports.get(build) ?? {
      taken: [],
      unchecked: [],
      keptStyles: [],
      ownClasses: {
        literal: new Set(),
        names: new Set(),
        setElsewhere: new Set(),
        writtenAtRunTime: false,
        carriers: [],
      },
      resetByTag: 0,
      resetLeftOut: 0,
      readAsUtilities: [],
    };
    componentReports.set(build, known);
    return known;
  };
  return {
    key: "tailwind",
    kind: "styling",
    overrideKeys: { node: ["classes"], variant: ["classes"] },
    // An `@apply` statement belongs to this extension. It resolves none:
    // every stylesheet writer carries the statement for Tailwind's build.
    atRules: { names: ["apply"] },
    classKind: "utility",
    // A marker is on the element for other elements' `group-*` and `peer-*`
    // rules to select, so it never names the element's own rule.
    isSelectorEligible: (className: string): boolean =>
      !isGroupMarker(className),
    ...(classMerge === undefined
      ? {}
      : {
          classListFunction: {
            ...classMerge,
            description:
              "the function the Tailwind extension's classMerge option names",
          },
        }),
    ...(sourceCompiler === undefined
      ? {}
      : {
          claimLiteralClasses(
            element: ElementNode,
            context: StylingContext,
          ): LiteralClassClaim | undefined {
            treeOf(element, context);
            const literal = literalUtilitiesOf(element, context);
            if (literal.node.length === 0 && literal.entries.size === 0) {
              return undefined;
            }
            const rendered = output === "classes";
            return {
              classes: literal.node,
              conditional: [...literal.entries].map(([index, classes]) => {
                const style = rendered
                  ? undefined
                  : output === "apply"
                    ? applyStatement(classes, context)
                    : sourceStyle(element, context, index, classes);
                return {
                  index,
                  classes,
                  ...(style === undefined ? {} : { style }),
                };
              }),
              rendered,
            };
          },
        }),
    contributeClasses(
      element: ElementNode,
      context: StylingContext,
    ): readonly string[] {
      const classes = normalizeClassList(element.extensions?.tailwind?.classes);
      if (output === "apply") {
        return classes.filter(isGroupMarker);
      }
      if (output === "styles") {
        const kept =
          unconvertible === "keep-class"
            ? utilitiesWithFallback(element, context).node.fallback
            : [];
        return classes.filter(
          (candidate) => isGroupMarker(candidate) || kept.includes(candidate),
        );
      }
      warnDivergingUtilities(
        [...literalUtilitiesOf(element, context).node, ...classes],
        context,
        options.compiler,
        darkSelector,
        classMerge !== undefined,
        entryUtilitiesOf(element, context),
        sourceCompiler === undefined ? undefined : "classes",
      );
      return classes;
    },
    contributeVariantClasses(
      element: ElementNode,
      arm: VariantArm,
      context?: StylingContext,
    ): readonly string[] {
      const classes = normalizeClassList(arm.extensions?.tailwind?.classes);
      if (output === "classes") {
        return classes;
      }
      const kept =
        unconvertible === "keep-class" && context !== undefined
          ? (utilitiesWithFallback(element, context).arms.get(arm)?.fallback ??
            [])
          : [];
      return classes.filter(
        (candidate) => isGroupMarker(candidate) || kept.includes(candidate),
      );
    },
    contributeVariantStyles(
      element: ElementNode,
      arm: VariantArm,
      context: StylingContext,
    ): NestedStyleObject | undefined {
      if (output === "classes") {
        return undefined;
      }
      const classes = normalizeClassList(arm.extensions?.tailwind?.classes);
      if (output === "apply") {
        return applyStatement(utilitiesOf(classes), context);
      }
      if (unconvertible === "error") {
        return convertUtilities(classes, context, element, arm);
      }
      const source = utilitiesWithFallback(element, context).arms.get(arm);
      return source === undefined ? undefined : fallbackStyle(source, context);
    },
    convertStyleToClasses(element: ElementNode, context: StylingContext) {
      const report = (message: string): void =>
        context.error === undefined
          ? context.fail(message)
          : context.error(message);
      const arms = context.variantArms ?? [];
      // Under keep-style, what the element writes and carries, for the
      // component's check of the classes its kept rules name.
      if (keepStyles && context.build !== undefined) {
        recordOwnClasses(reportOf(context.build).ownClasses, element, context);
      }
      // A naming token is written as a class by a naming extension. In a
      // build without one, a token left in a style would reach the
      // stylesheet as it stands.
      const writesNamingTokens =
        Object.keys(context.namingScope?.keyMaps ?? {}).length > 0;
      const conditionalStyles = (element.conditionalAttributes ?? []).map(
        (conditional) => conditional.attributes.style,
      );
      if (!convertStyles) {
        if (!writesNamingTokens) {
          for (const { key } of namingTokenKeysOf([
            element.attributes?.style,
            ...arms.map((arm) => arm.style),
            ...conditionalStyles,
          ])) {
            report(
              `The style selector '${key}' holds a naming token, and the build has no naming extension to write it as a class; add a naming extension, or write the class itself`,
            );
          }
        }
        return undefined;
      }
      // Under keep-style, a token key is what keep-style took out of the
      // style: the message says why it cannot be kept either.
      const reportUnwrittenTokens = (
        styles: readonly unknown[],
        kept = false,
      ): void => {
        if (writesNamingTokens) {
          return;
        }
        for (const { key, keyPath } of namingTokenKeysOf(styles)) {
          report(
            kept
              ? keptTokenMessage(key, keyPath)
              : selectorMessage(key, keyPath),
          );
        }
      };
      reportUnwrittenTokens(conditionalStyles);
      const staticNames = (kind: "modifier" | "state"): readonly unknown[] => {
        const naming = element.naming as Record<string, unknown> | undefined;
        const names =
          typeof naming === "object" && naming !== null
            ? naming[`${kind}s`]
            : undefined;
        return Array.isArray(names) ? names : [];
      };
      const nameConditions = (
        kind: "modifier" | "state",
        name: string,
      ): "always" | readonly string[] | undefined => {
        if (staticNames(kind).includes(name)) {
          return "always";
        }
        const conditions = arms
          .filter((arm) => arm[kind] === name)
          .map((arm) => arm.condition);
        return conditions.length === 0 ? undefined : conditions;
      };
      const classConditions = (className: string) =>
        context.classConditions?.(className);
      const writtenAsSingleClass = (className: string): boolean =>
        context.selfCompoundClass?.(className).form === "single-class";
      // Utilities authored beside the styles stay classes under
      // output: 'classes', so the converted ones are settled against them.
      const authoredUtilities =
        output === "classes"
          ? {
              node: [
                ...literalUtilitiesOf(element, context).node,
                ...utilitiesOf(element.extensions?.tailwind?.classes),
              ],
              arm: (arm: VariantArm) =>
                utilitiesOf(arm.extensions?.tailwind?.classes),
            }
          : undefined;
      // Under `unconvertedStyles: 'keep-style'`, what has no utility form is
      // taken out of each style first and stays a rule.
      const kept = keepStyles
        ? keepUnconvertedStyles({
            style: element.attributes?.style,
            arms,
            classConditions,
            writtenAsSingleClass,
            nameConditions,
            utilities: authoredUtilities,
            options: styleOptions,
            report,
            kept: (entries) => {
              if (context.build === undefined) {
                context.warn(keptStylesWarning(entries));
              } else {
                reportOf(context.build).keptStyles.push(...entries);
              }
            },
          })
        : undefined;
      const style = kept === undefined ? element.attributes?.style : kept.style;
      // The styles of the element's variant arms, and the keys of its own
      // style naming a class it carries under a condition, convert with it.
      const converted = convertConditionalStyles({
        style,
        arms: kept === undefined ? arms : kept.arms,
        classConditions,
        writtenAsSingleClass,
        nameConditions,
        ...(authoredUtilities === undefined
          ? {}
          : { utilities: authoredUtilities }),
        conditionalStyles: (element.conditionalAttributes ?? []).flatMap(
          (conditional) => {
            const entryStyle = conditional.attributes.style;
            return typeof entryStyle === "object" && entryStyle !== null
              ? [
                  {
                    condition: conditional.condition,
                    style: entryStyle as NestedStyleObject,
                  },
                ]
              : [];
          },
        ),
        closedPropValues: (name) => context.closedPropValues?.(name),
        fail: (message) => context.fail(message),
        report,
        options: styleOptions,
      });
      const conversion =
        kept === undefined ? converted : kept.restore(converted);
      reportUnwrittenTokens(
        [
          conversion.remainingStyle,
          ...conversion.variants.map(
            (variant) =>
              (variant as { remainingStyle?: NestedStyleObject })
                .remainingStyle,
          ),
        ],
        kept !== undefined,
      );
      // A style with nothing to lift - none, or a pure whole-object
      // expression - is left as it is.
      if (
        conversion.classes.length === 0 &&
        conversion.variants.every((variant) => variant.classes.length === 0) &&
        conversion.conditional.length === 0 &&
        (kept !== undefined || conversion.variants.length === 0)
      ) {
        return undefined;
      }
      // An element without conditional utilities gets the plain result.
      if (
        conversion.variants.length === 0 &&
        conversion.conditional.length === 0
      ) {
        return {
          classes: conversion.classes,
          remainingStyle: conversion.remainingStyle,
        };
      }
      return conversion;
    },
    contributeComponentCss(
      contributedStyles: readonly NestedStyleObject[],
      component?: {
        build?: StylingBuild;
        warn(message: string): void;
        note?(message: string): void;
      },
    ): string | undefined {
      const gathered =
        component?.build === undefined
          ? undefined
          : componentReports.get(component.build);
      if (component?.build !== undefined && gathered !== undefined) {
        componentReports.delete(component.build);
        if (gathered.taken.length > 0) {
          component.warn(
            fallbackWarning(gathered.taken, gathered.unchecked, unconvertible),
          );
        }
        if (gathered.keptStyles.length > 0) {
          component.warn(keptStylesWarning(gathered.keptStyles));
          const unwritten = unwrittenOwnClasses(
            gathered.keptStyles,
            gathered.ownClasses,
          );
          if (unwritten.length > 0) {
            component.warn(
              unwrittenOwnClassesWarning(
                gathered.ownClasses.componentName,
                unwritten,
              ),
            );
          }
        }
        if (gathered.readAsUtilities.length > 0) {
          component.warn(readAsUtilitiesWarning(gathered.readAsUtilities));
        }
        // A reset by tag is what the option does for such a node, which asks
        // nothing of the author, so it is a note where the build takes one.
        if (gathered.resetByTag > 0) {
          (component.note ?? component.warn)(DYNAMIC_TAG_RESET_NOTE);
        }
        if (gathered.resetLeftOut > 0) {
          component.warn(resetLeftOutWarning(gathered.resetLeftOut));
        }
      }
      if (output === "classes") {
        return undefined;
      }
      const referenceRule =
        reference !== false &&
        contributedStyles.some((style) => appliedStyles.has(style))
          ? [`@reference ${JSON.stringify(reference)};`]
          : [];
      if (output === "apply") {
        return referenceRule[0];
      }
      const rules =
        compiler === undefined
          ? [registeredPropertyRules(contributedStyles)].filter(
              (css): css is string => css !== undefined,
            )
          : [
              ...new Set(
                contributedStyles.flatMap(
                  (style) => compiledRules.get(style) ?? [],
                ),
              ),
            ];
      const css = [...referenceRule, ...rules];
      return css.length === 0 ? undefined : css.join("\n\n");
    },
    contributeStyles(
      element: ElementNode,
      context: StylingContext,
    ): NestedStyleObject | undefined {
      if (output === "classes") {
        return undefined;
      }
      const classes = [
        ...literalUtilitiesOf(element, context).node,
        ...normalizeClassList(element.extensions?.tailwind?.classes),
      ];
      // With utilities read from class, the two outputs are one template's:
      // where they differ, each build says so.
      if (sourceCompiler !== undefined) {
        warnDivergingUtilities(
          classes,
          context,
          options.compiler,
          darkSelector,
          false,
          entryUtilitiesOf(element, context),
          "rules",
        );
      }
      if (output === "apply") {
        warnReorderedUtilities(classes, context, options.compiler);
        return applyStatement(utilitiesOf(classes), context);
      }
      treeOf(element, context);
      warnUnconvertedUtilities(
        element,
        context,
        compiler === undefined
          ? looksLikeUtilityClass
          : (candidate) => compiler.recognizes(candidate),
        sourceCompiler !== undefined,
      );
      return withReset(
        element,
        context,
        unconvertible === "error"
          ? convertUtilities(classes, context, element, "node")
          : fallbackStyle(
              utilitiesWithFallback(element, context).node,
              context,
            ),
      );
    },
  };

  /**
   * The utilities read from each `conditionalAttributes` entry of an
   * element, with the entry's condition.
   */
  function entryUtilitiesOf(
    element: ElementNode,
    context: StylingContext,
  ): Array<{ condition: string; utilities: string[] }> {
    const literal = literalUtilitiesOf(element, context);
    return [...literal.entries].map(([index, utilities]) => ({
      condition: (literal.conditions.get(index) ?? "").trim(),
      utilities,
    }));
  }

  /**
   * The literal classes of an element the compiler recognizes as
   * utilities, read once per element: those of its `class`, and those of
   * each `conditionalAttributes` entry by the entry's index. None without
   * `classSource`. A recognized class that cannot be told from a class of
   * the author's is reported and left where it is.
   */
  function literalUtilitiesOf(
    element: ElementNode,
    context: StylingContext,
  ): LiteralUtilities {
    const known = literalUtilities.get(element);
    if (known !== undefined) {
      return known;
    }
    const literal: LiteralUtilities = {
      node: [],
      entries: new Map(),
      conditions: new Map(),
    };
    literalUtilities.set(element, literal);
    if (sourceCompiler === undefined) {
      return literal;
    }
    const report = (message: string, path?: string): void =>
      context.error === undefined
        ? context.fail(message)
        : context.error(message, path);
    const isUtility = (candidate: string): boolean =>
      !isGroupMarker(candidate) &&
      !classSource?.except.includes(candidate) &&
      sourceCompiler.recognizes(candidate);
    // The classes a style of the element or of an ancestor names in a
    // selector are classes those styles are written for.
    const styled = new Map<string, string>();
    const collect = (value: unknown, owner: string): void => {
      if (typeof value !== "object" || value === null) {
        return;
      }
      for (const [key, nested] of Object.entries(value)) {
        if (typeof nested === "object" && nested !== null) {
          for (const match of key.matchAll(/\.((?:\\.|[\w-])+)/g)) {
            styled.set(
              match[1].replace(/\\(.)/g, "$1"),
              `'${key}' of ${owner}`,
            );
          }
          collect(nested, owner);
        }
      }
    };
    for (const ancestor of context.ancestorElements) {
      collect(ancestor.attributes?.style, "an ancestor's style");
      (ancestor.conditionalAttributes ?? []).forEach((entry) =>
        collect(entry.attributes.style, "an ancestor's style"),
      );
    }
    collect(element.attributes?.style, "the node's style");
    (element.conditionalAttributes ?? []).forEach((entry) =>
      collect(entry.attributes.style, "the node's conditionalAttributes"),
    );
    (context.variantArms ?? []).forEach((arm) =>
      collect(arm.style, `the style of the variant arm for '${arm.condition}'`),
    );
    const unambiguous =
      (path?: string) =>
      (candidate: string): boolean => {
        const selector = styled.get(candidate);
        if (selector === undefined) {
          return true;
        }
        report(
          `Cannot tell whether the class '${candidate}' is a Tailwind utility or a class of the component's own: the installed Tailwind recognizes it as a utility, and the selector ${selector} styles it as a class. If it is the component's own class, list it in classSource.except (classSource: { except: ['${candidate}'] }) and it stays a class; if the utility is meant, give the class that selector styles another name`,
          path,
        );
        return false;
      };
    const classes = normalizeClassList(element.attributes?.class);
    literal.node = classes.filter(isUtility).filter(unambiguous());
    // A utility whose name is also a common class name, on a node with no
    // other class of its own, may be the node's name read as a utility.
    const named =
      element.naming !== undefined ||
      classes.some(
        (candidate) =>
          !literal.node.includes(candidate) && !isGroupMarker(candidate),
      );
    const doubtful = named
      ? []
      : literal.node.filter((candidate) =>
          COMMON_CLASS_NAMES.includes(candidate),
        );
    if (doubtful.length > 0) {
      if (context.build === undefined) {
        context.warn(readAsUtilitiesWarning(doubtful));
      } else {
        const gathered = reportOf(context.build);
        gathered.readAsUtilities = [
          ...new Set([...gathered.readAsUtilities, ...doubtful]),
        ];
      }
    }
    (element.conditionalAttributes ?? []).forEach((entry, index) => {
      const path = `conditionalAttributes[${index}]`;
      const utilities = normalizeClassList(entry.attributes.class)
        .filter(isUtility)
        .filter(unambiguous(path));
      if (utilities.length === 0) {
        return;
      }
      if (entry.attributes.style !== undefined) {
        report(
          `Cannot read the Tailwind ${utilities.length === 1 ? "utility" : "utilities"} ${utilities.map((utility) => `'${utility}'`).join(", ")} of the conditionalAttributes entry for '${entry.condition}' as a style source: the entry has a style of its own, which is the rule of its first class, and nothing orders that rule against the utilities. Write the entry's style as utilities too, or move the condition to an arm of the node's variants, which takes a style and utilities together`,
          path,
        );
        return;
      }
      literal.entries.set(index, utilities);
      literal.conditions.set(index, entry.condition);
    });
    return literal;
  }

  /**
   * What the utilities of every element under an element's root set and
   * read of the custom properties Tailwind composes through, gathered when
   * the root is first seen, before any element is changed. Only read for
   * `plainComposition`.
   */
  function treeOf(
    element: ElementNode,
    context: StylingContext,
  ): TreeComposition | undefined {
    if (!plainComposition || compiler === undefined) {
      return undefined;
    }
    const root = context.ancestorElements[0] ?? element;
    const known = treeCompositions.get(root);
    if (known !== undefined) {
      return known;
    }
    const tree: TreeComposition = { elements: new Map(), authored: "" };
    treeCompositions.set(root, tree);
    const authored: unknown[] = [];
    visitElements([root], (one) => {
      authored.push(one.attributes?.style);
      const utilities = new Set<string>();
      const gather = (value: unknown): void => {
        if (Array.isArray(value)) {
          value.forEach(gather);
        } else if (typeof value === "object" && value !== null) {
          for (const [key, nested] of Object.entries(value)) {
            if (key === "style") {
              authored.push(nested);
            } else if (key === "tailwind") {
              normalizeClassList(
                (nested as { classes?: string | string[] } | undefined)
                  ?.classes,
              ).forEach((utility) => utilities.add(utility));
            } else if (key === "class" && sourceCompiler !== undefined) {
              normalizeClassList(nested as string | string[]).forEach(
                (utility) => utilities.add(utility),
              );
            } else {
              gather(nested);
            }
          }
        }
      };
      gather(one.extensions);
      gather(one.variants);
      gather(one.conditionalAttributes);
      if (sourceCompiler !== undefined) {
        normalizeClassList(one.attributes?.class).forEach((utility) =>
          utilities.add(utility),
        );
      }
      const touched = { own: new Set<string>(), others: new Set<string>() };
      const read = (block: object, stylesElement: boolean): void => {
        for (const [key, value] of Object.entries(block)) {
          if (typeof value === "object" && value !== null) {
            read(value, stylesElement && keyStylesElement(key));
          } else {
            customPropertiesIn(`${key} ${String(value)}`).forEach((name) =>
              (stylesElement ? touched.own : touched.others).add(name),
            );
          }
        }
      };
      for (const utility of utilities) {
        if (!isGroupMarker(utility) && compiler.recognizes(utility)) {
          read(compiler.convertUtilities([utility]).style, true);
        }
      }
      tree.elements.set(one, touched);
    });
    tree.authored = JSON.stringify(authored);
    return tree;
  }

  /**
   * The styles of an element's sources (its own utilities, each variant
   * arm's, each `conditionalAttributes` entry's) with the compositions that
   * sit in one rule resolved to plain declarations, computed once per
   * element.
   */
  function plainStylesOf(
    element: ElementNode,
    context: StylingContext,
  ): Map<SourceKey, CompositionSource> | undefined {
    const tree = treeOf(element, context);
    if (tree === undefined || compiler === undefined) {
      return undefined;
    }
    const known = plainStyles.get(element);
    if (known !== undefined) {
      return known;
    }
    const literal = literalUtilitiesOf(element, context);
    const sources: Array<[SourceKey, readonly string[]]> = [
      [
        "node",
        [
          ...literal.node,
          ...normalizeClassList(element.extensions?.tailwind?.classes),
        ],
      ],
      ...(context.variantArms ?? []).map((arm): [SourceKey, string[]] => [
        arm,
        normalizeClassList(arm.extensions?.tailwind?.classes),
      ]),
      ...[...literal.entries].map(
        ([index, utilities]): [SourceKey, readonly string[]] => [
          index,
          utilities,
        ],
      ),
    ];
    const compiled = sources.map(([, classes]) => {
      const utilities = utilitiesOf([...classes]);
      const { style, rules } = compiler.convertUtilities(utilities);
      return {
        style,
        rules,
        parts: [...new Set(utilities)].map((utility) =>
          compiler.convertUtilities([utility]),
        ),
      };
    });
    const resolved = resolveComposition(compiled, (property, stylesElement) => {
      if (tree.authored.includes(property)) {
        return true;
      }
      for (const [other, touched] of tree.elements) {
        if (
          other !== element &&
          (touched.others.has(property) ||
            (!stylesElement && touched.own.has(property)))
        ) {
          return true;
        }
      }
      return false;
    });
    const plain = new Map(
      sources.map(([key], index): [SourceKey, CompositionSource] => [
        key,
        { style: resolved[index].style, rules: resolved[index].rules },
      ]),
    );
    plainStyles.set(element, plain);
    return plain;
  }

  /**
   * The style the utilities of a `conditionalAttributes` entry convert to:
   * the rule of the entry's first remaining class.
   */
  function sourceStyle(
    element: ElementNode,
    context: StylingContext,
    index: number,
    classes: readonly string[],
  ): NestedStyleObject | undefined {
    return convertUtilities(classes, context, element, index);
  }

  /**
   * Puts the reset of the element under its converted style, with a
   * compiler loaded with `preflightReset`: the preflight rules that apply
   * to the element, in the reset's cascade layer. A declaration the
   * element's own rule always overrides is left out. A
   * node rendering another component takes none, since that component's
   * own nodes carry theirs.
   */
  function withReset(
    element: ElementNode,
    context: StylingContext,
    converted: NestedStyleObject | undefined,
  ): NestedStyleObject | undefined {
    if (compiler?.resetStyles === undefined) {
      return converted;
    }
    const tag = typeof element.tag === "string" ? element.tag : undefined;
    if (tag !== undefined && /^[A-Z]/.test(tag)) {
      return converted;
    }
    const authored = element.attributes?.style;
    if (
      authored !== undefined &&
      isExpressionBinding(authored) &&
      Object.keys(authored).length === 1
    ) {
      // A style that is one run-time value has no rule to put a reset in.
      if (context.build !== undefined) {
        reportOf(context.build).resetLeftOut += 1;
      } else {
        context.warn(resetLeftOutWarning(1));
      }
      return converted;
    }
    if (tag === undefined) {
      if (context.build !== undefined) {
        reportOf(context.build).resetByTag += 1;
      } else {
        // What the option does for such a node asks nothing of the author.
        (context.note ?? context.warn)(DYNAMIC_TAG_RESET_NOTE);
      }
    }
    // The attributes the element can carry are known unless it takes some
    // decided when the component runs: a spread, or a consumer's.
    const attributes = element.attributes ?? {};
    const open =
      "$spread" in attributes ||
      (element.passthrough !== undefined && element.passthrough !== false);
    const reset = compiler.resetStyles({
      ...(tag === undefined ? {} : { tag }),
      ...(open
        ? {}
        : {
            attributes: Object.fromEntries([
              ...Object.entries(attributes).map(([name, value]) => [
                name,
                typeof value === "string" ? value : undefined,
              ]),
              // An attribute a condition sets has no one value.
              ...(element.conditionalAttributes ?? []).flatMap((entry) =>
                Object.keys(entry.attributes).map((name) => [name, undefined]),
              ),
            ]) as Record<string, string | undefined>,
          }),
      // An element with children is no void element, whatever its tag.
      ...(tag === undefined && (element.children ?? []).length > 0
        ? { excludedTags: VOID_ELEMENTS }
        : {}),
    }) as Record<string, Record<string, unknown>>;
    // A declaration the element's own rule sets is never the reset's to
    // decide: the rule is outside the reset's layer and always applies
    // with it.
    for (const [name, layer] of Object.entries(reset)) {
      for (const [key, value] of Object.entries(converted ?? {})) {
        if (
          (typeof value === "string" || typeof value === "number") &&
          typeof layer[key] === "string"
        ) {
          delete layer[key];
        }
      }
      // Where the element's own declarations are those of its
      // pseudo-elements, one rule holds both, as preflight's own does.
      const own = Object.entries(layer).filter(
        ([, value]) => typeof value !== "object",
      );
      const shared = Object.entries(layer).find(
        ([key, value]) =>
          !key.startsWith("@") &&
          typeof value === "object" &&
          value !== null &&
          own.length > 0 &&
          JSON.stringify(value) === JSON.stringify(Object.fromEntries(own)),
      );
      if (shared !== undefined) {
        reset[name] = Object.fromEntries([
          [`&, ${shared[0]}`, shared[1]],
          ...Object.entries(layer).filter(
            ([key, value]) => typeof value === "object" && key !== shared[0],
          ),
        ]);
      }
    }
    if (converted === undefined) {
      return reset as NestedStyleObject;
    }
    const style = mergeStyleObjects(reset as NestedStyleObject, converted);
    const rules = compiledRules.get(converted);
    if (rules !== undefined) {
      compiledRules.set(style, rules);
    }
    if (appliedStyles.has(converted)) {
      appliedStyles.add(style);
    }
    return style;
  }

  /**
   * Converts the utilities of an element or of a variant arm to a style,
   * through the compiler when one is given and the table otherwise, leaving
   * out the `group` and `peer` markers.
   */
  function convertUtilities(
    candidates: readonly string[],
    context: StylingContext,
    element?: ElementNode,
    source?: SourceKey,
  ): NestedStyleObject | undefined {
    const classes = candidates.filter((candidate) => !isGroupMarker(candidate));
    if (classes.length === 0) {
      return undefined;
    }
    const report = (message: string): void =>
      context.error === undefined
        ? context.fail(message)
        : context.error(message);
    if (compiler === undefined) {
      return convertUtilityClasses(classes, report, { darkSelector });
    }
    const { style, unrecognized, rules } = compiler.convertUtilities(classes);
    for (const candidate of unrecognized) {
      report(unrecognizedUtilityMessage(candidate, compiler));
    }
    const plain =
      element === undefined || source === undefined
        ? undefined
        : plainStylesOf(element, context)?.get(source);
    if (plain !== undefined) {
      compiledRules.set(plain.style, plain.rules);
      return plain.style;
    }
    compiledRules.set(style, rules);
    return style;
  }

  /**
   * The style holding one `@apply` statement for a list of utilities, in
   * declared order and each once, or `undefined` for an empty list. Fails
   * when the build has no Tailwind step to resolve the statement, and
   * reports a utility a statement cannot hold.
   */
  function applyStatement(
    utilities: readonly string[],
    context: StylingContext,
  ): NestedStyleObject | undefined {
    if (utilities.length === 0) {
      return undefined;
    }
    assertApplyBuild(context);
    const written = [...new Set(utilities)].filter((utility) => {
      if (!/[;{}]/.test(utility.replace(/'[^']*'|"[^"]*"/g, ""))) {
        return true;
      }
      (context.error ?? context.fail).call(
        context,
        `Cannot write Tailwind utility '${utility}' in an @apply statement: it holds ';', '{' or '}', which would end the statement`,
      );
      return false;
    });
    if (written.length === 0) {
      return undefined;
    }
    const style: NestedStyleObject = { [`@apply ${written.join(" ")}`]: true };
    appliedStyles.add(style);
    return style;
  }

  /**
   * Converts one list of utilities, telling those that convert from those
   * that do not instead of reporting the latter.
   */
  function convertWithFallback(
    candidates: readonly string[],
    label: string,
    condition: string | undefined,
  ): SourceUtilities {
    const classes = utilitiesOf([...candidates]);
    if (compiler !== undefined) {
      const { style, unrecognized, rules } = compiler.convertUtilities(classes);
      return {
        label,
        condition,
        converted: classes.filter(
          (candidate) => !unrecognized.includes(candidate),
        ),
        fallback: classes.filter((candidate) =>
          unrecognized.includes(candidate),
        ),
        style,
        rules,
      };
    }
    const fallback = classes.filter(
      (candidate) => tableFailureOf(candidate, { darkSelector }) !== undefined,
    );
    const converted = classes.filter(
      (candidate) => !fallback.includes(candidate),
    );
    return {
      label,
      condition,
      converted,
      fallback,
      style: convertUtilityClasses(converted, () => undefined, {
        darkSelector,
      }),
      rules: [],
    };
  }

  /** The declarations one utility converts to, none when it does not. */
  function declarationsOfUtility(candidate: string): StyleDeclaration[] {
    return declarationsOf(
      compiler === undefined
        ? convertUtilityClasses([candidate], () => undefined, { darkSelector })
        : compiler.convertUtilities([candidate]).style,
    );
  }

  /**
   * What an element's utilities and those of its arms became under a
   * fallback, converted once per element. The utilities a fallback takes
   * are recorded for the component's warning, and one whose properties are
   * known - its own utility converts, its variants do not - is checked
   * against every converted utility of the element it can meet.
   */
  function utilitiesWithFallback(
    element: ElementNode,
    context: StylingContext,
  ): ElementUtilities {
    const known = fallbackUtilities.get(element);
    if (known !== undefined) {
      return known;
    }
    const utilities: ElementUtilities = {
      node: convertWithFallback(
        [
          ...literalUtilitiesOf(element, context).node,
          ...normalizeClassList(element.extensions?.tailwind?.classes),
        ],
        "the node",
        undefined,
      ),
      arms: new Map(
        (context.variantArms ?? []).map((arm) => [
          arm,
          convertWithFallback(
            normalizeClassList(arm.extensions?.tailwind?.classes),
            `the variant arm for '${arm.condition}'`,
            arm.condition,
          ),
        ]),
      ),
    };
    fallbackUtilities.set(element, utilities);
    const plain = plainStylesOf(element, context);
    if (plain !== undefined) {
      for (const [key, source] of [
        ["node", utilities.node] as const,
        ...utilities.arms,
      ]) {
        const resolved = plain.get(key);
        if (resolved !== undefined) {
          source.style = resolved.style;
          source.rules = resolved.rules;
        }
      }
    }
    const sources = [utilities.node, ...utilities.arms.values()];
    const taken = [...new Set(sources.flatMap((source) => source.fallback))];
    if (taken.length === 0) {
      return utilities;
    }
    const report = (message: string): void =>
      context.error === undefined
        ? context.fail(message)
        : context.error(message);
    // A fallback utility is read through its own utility where that
    // converts, else through the properties its name plausibly sets.
    const unchecked: string[] = [];
    for (const source of sources) {
      for (const utility of new Set(source.fallback)) {
        const base = splitCandidate(utility.replace(/^!|!$/g, "")).base;
        const exact = declarationsOfUtility(base);
        const plausible =
          exact.length > 0 || compiler !== undefined
            ? undefined
            : plausibleProperties(base);
        if (exact.length === 0 && plausible === undefined) {
          unchecked.push(utility);
          continue;
        }
        const own: StyleDeclaration[] =
          exact.length > 0
            ? exact
            : (plausible ?? []).map((property) => ({ keyPath: [], property }));
        for (const other of sources) {
          if (conditionsExclusive(source.condition, other.condition)) {
            continue;
          }
          for (const converted of new Set(other.converted)) {
            const declarations = declarationsOfUtility(converted);
            const pair =
              exact.length > 0
                ? interactingPair(own, declarations)
                : own
                    .flatMap((one) =>
                      declarations
                        .filter((declaration) =>
                          propertiesInteract(
                            one.property,
                            declaration.property,
                          ),
                        )
                        .map((declaration) => [one, declaration] as const),
                    )
                    .at(0);
            if (pair !== undefined) {
              report(
                `Cannot ${unconvertible === "apply" ? "write" : "keep"} Tailwind utility '${utility}' of ${source.label} as ${unconvertible === "apply" ? "an @apply statement" : "a class"}: ${exact.length > 0 ? "it sets" : "by its name it sets"} ${describeDeclaration({ keyPath: [], property: pair[0].property })}, and '${converted}' of ${other.label} converts to a declaration of ${describeDeclaration(pair[1])}, ` +
                  (unconvertible === "apply"
                    ? "and the conversion cannot place a statement Tailwind resolves and a converted declaration in Tailwind's order. "
                    : "and a class Tailwind's build generates and a rule of the component's stylesheet have no order the template controls. ") +
                  "Convert both through a compiler (tailwind({ compiler })), write the converted one in the node's style, or build with output: 'apply'",
              );
            }
          }
        }
      }
    }
    if (context.build === undefined) {
      context.warn(fallbackWarning(taken, unchecked, unconvertible));
    } else {
      const gathered = reportOf(context.build);
      gathered.taken = [...new Set([...gathered.taken, ...taken])];
      gathered.unchecked = [...new Set([...gathered.unchecked, ...unchecked])];
    }
    return utilities;
  }

  /**
   * The style one source contributes under a fallback: its converted
   * declarations, and under `unconvertible: 'apply'` the `@apply` statement
   * for the rest ahead of them.
   */
  function fallbackStyle(
    source: SourceUtilities,
    context: StylingContext,
  ): NestedStyleObject | undefined {
    if (source.contributed !== undefined) {
      return source.contributed;
    }
    const statement =
      unconvertible === "apply"
        ? applyStatement(source.fallback, context)
        : undefined;
    const style =
      statement === undefined
        ? source.style
        : mergeStyleObjects(statement, source.style);
    if (Object.keys(style).length === 0) {
      return undefined;
    }
    if (statement !== undefined) {
      appliedStyles.add(style);
    }
    compiledRules.set(style, source.rules);
    source.contributed = style;
    return style;
  }
}

const OUTPUTS = ["classes", "styles", "apply"] as const;
const UNCONVERTIBLE = ["error", "keep-class", "apply"] as const;
const UNCONVERTED_STYLES = ["error", "keep-style"] as const;

/** The utilities of an element or of one variant arm, under a fallback. */
interface SourceUtilities {
  /** How a message names the source. */
  label: string;
  /** The condition the source's utilities are carried under, an arm's. */
  condition: string | undefined;
  /** The utilities that convert, in declared order. */
  converted: string[];
  /** The utilities that do not, which the fallback takes. */
  fallback: string[];
  /** The style the converted utilities became. */
  style: NestedStyleObject;
  /** The rules the compiler's conversion relies on. */
  rules: readonly string[];
  /** The style contributed for the source, once built. */
  contributed?: NestedStyleObject;
}

/**
 * One source of an element's utilities: the node itself, a variant arm, or
 * a `conditionalAttributes` entry by its index.
 */
type SourceKey = "node" | VariantArm | number;

/** The literal classes of an element read as utilities. */
interface LiteralUtilities {
  /** Those of the element's own `class`, in written order. */
  node: string[];
  /** Those of each `conditionalAttributes` entry, by the entry's index. */
  entries: Map<number, string[]>;
  /** The condition of each of those entries. */
  conditions: Map<number, string>;
}

/** What the utilities under one root element set and read. */
interface TreeComposition {
  /**
   * Per element, the custom properties its utilities name in rules that
   * style the element itself, and in rules that style other elements.
   */
  elements: Map<ElementNode, { own: Set<string>; others: Set<string> }>;
  /** Every authored style under the root, as text. */
  authored: string;
}

/** An element's utilities and those of each of its arms, under a fallback. */
interface ElementUtilities {
  node: SourceUtilities;
  arms: Map<VariantArm, SourceUtilities>;
}

/** Checks an option against the values it takes. */
function oneOf<Value extends string>(
  name: string,
  value: Value | undefined,
  allowed: readonly Value[],
): Value | undefined {
  if (value !== undefined && !allowed.includes(value)) {
    throw new Error(
      `tailwind({ ${name} }) takes ${allowed.map((one) => `'${one}'`).join(", ")}; received ${JSON.stringify(value)}`,
    );
  }
  return value;
}

/**
 * Whether a value is a `classMerge` option: an object of `importSource`, a
 * module specifier a quoted string can hold, and `name`, an identifier that
 * is no reserved word, and nothing else.
 *
 * @param value - The value to test.
 * @returns `true` for a value `tailwind({ classMerge })` takes.
 *
 * @example
 * isClassMerge({ importSource: 'tailwind-merge', name: 'twMerge' }); // true
 * isClassMerge({ importSource: 'tailwind-merge', name: 'class' }); // false
 */
export function isClassMerge(value: unknown): value is TailwindClassMerge {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const { importSource, name, ...unknown } = value as Record<string, unknown>;
  return (
    typeof importSource === "string" &&
    importSource.trim() !== "" &&
    !/['"\\\r\n]/.test(importSource) &&
    typeof name === "string" &&
    isBindableName(name) &&
    Object.keys(unknown).length === 0
  );
}

/**
 * Checks the `classMerge` option ({@link isClassMerge}), under the output
 * that keeps utilities as classes.
 */
function validateClassMerge(
  classMerge: TailwindClassMerge | undefined,
  output: (typeof OUTPUTS)[number],
): TailwindClassMerge | undefined {
  if (classMerge === undefined) {
    return undefined;
  }
  if (!isClassMerge(classMerge)) {
    throw new Error(
      `tailwind({ classMerge }) takes the module a function is imported from and the name it is exported under, an identifier that is no reserved word, such as { importSource: 'tailwind-merge', name: 'twMerge' }; received ${JSON.stringify(classMerge)}`,
    );
  }
  if (output !== "classes") {
    throw new Error(
      `tailwind({ output: '${output}', classMerge }) has no class to merge: under output: '${output}' the utilities are rules of the component's stylesheet, so a consumer's class meets them in the cascade and the function would be imported for nothing; set classMerge only where output is 'classes'`,
    );
  }
  return {
    importSource: classMerge.importSource.trim(),
    name: classMerge.name,
  };
}

/**
 * Checks the `reference` option: `false`, or a specifier a quoted string
 * can hold. Without one the default is the `tailwindcss` package.
 */
function validateReference(
  reference: string | false | undefined,
): string | false {
  if (reference === undefined) {
    return "tailwindcss";
  }
  if (
    reference !== false &&
    (typeof reference !== "string" ||
      reference.trim() === "" ||
      /["\\\r\n]/.test(reference))
  ) {
    throw new Error(
      `tailwind({ reference }) takes the stylesheet @apply statements resolve against, as a package name or a path such as '../app.css', or false; received ${JSON.stringify(reference)}`,
    );
  }
  return reference === false ? false : reference.trim();
}

/**
 * Fails when the build an `@apply` statement is written for has no step in
 * which a Tailwind build resolves it: output no build reads, a stylesheet
 * that carries no statement at-rule, a class scope that renames the
 * stylesheet's classes, the `inline` placement, and the `in-file` placement
 * of a target that does not compile the style blocks of its documents. A
 * context without a build is not checked.
 */
function assertApplyBuild(context: StylingContext): void {
  const build = context.build;
  if (build === undefined) {
    return;
  }
  const lead =
    "The Tailwind extension writes an @apply statement here, which a Tailwind build of the component's stylesheet resolves, and ";
  if (!build.hasTarget) {
    context.fail(
      `${lead}the ${build.names.target} target's output passes through no build; render a scripted target, or use tailwind({ output: 'styles' }) or the default 'classes'`,
    );
  }
  if (!build.stylesheetCarriesStatements) {
    context.fail(
      `${lead}the '${build.names.language}' styling language writes no CSS text for that build to read; use a styling language that does, such as 'css', or tailwind({ output: 'styles' })`,
    );
  }
  if (build.classScopeRenamesClasses) {
    context.fail(
      `${lead}under the '${build.names.classScope}' class scope that build would expand the variants that name another class (group-hover:, peer-checked:, [&_.icon]:) to selectors on '.group', '.peer' and '.icon' inside the scoped stylesheet, whose classes are renamed while the markup keeps the names, so they would never match; use the 'global' class scope, or tailwind({ output: 'styles' })`,
    );
  }
  if (build.placement === "inline") {
    context.fail(
      `${lead}the 'inline' stylesheet placement has no stylesheet a build reads; use the 'separate-file' placement`,
    );
  }
  if (build.placement === "in-file" && !build.compilesInDocumentStyles) {
    context.fail(
      `${lead}the '${build.names.target}' target writes an 'in-file' stylesheet into the component's script, which no Tailwind build reads; use the 'separate-file' placement`,
    );
  }
}

/** The warning listing the utilities a fallback took in one component. */
function fallbackWarning(
  utilities: readonly string[],
  unchecked: readonly string[],
  fallback: "error" | "keep-class" | "apply",
): string {
  const list = (names: readonly string[]): string =>
    names.map((name) => `'${name}'`).join(", ");
  const taken =
    fallback === "apply"
      ? `Tailwind utilities with no CSS conversion are written as @apply statements (unconvertible: 'apply'): ${list(utilities)}. The component's stylesheet needs a Tailwind build that resolves them; every other utility is converted to CSS`
      : `Tailwind utilities with no CSS conversion stay classes (unconvertible: 'keep-class'): ${list(utilities)}. The component needs a Tailwind build that generates them; every other utility is converted to CSS`;
  return unchecked.length === 0
    ? taken
    : `${taken}. Not checked against the converted declarations, since what they set is not known: ${list(unchecked)}; where one of them sets a property a converted utility of its element sets, which of the two applies is not decided by the template`;
}

/** The warning listing what `keep-style` kept in one component. */
function keptStylesWarning(entries: readonly KeptStyleEntry[]): string {
  return `convertStyles keeps as stylesheet rules what has no utility form (unconvertedStyles: 'keep-style'): ${entries
    .map(
      ({ keyPath, key }) =>
        `'${key}'${keyPath.length === 0 ? "" : ` under '${keyPath.join(" ")}'`}`,
    )
    .join(
      ", ",
    )}. They stay rules of their node's own class beside its utilities; the first is kept because: ${entries[0].reason}`;
}

/**
 * What a component's template writes as classes and what its output
 * carries, gathered element by element under `unconvertedStyles:
 * 'keep-style'`.
 */
interface OwnClasses {
  /** The component's name, where the elements belong to a named one. */
  componentName?: string;
  /**
   * The literal classes the template writes: in a class attribute, in a
   * `conditionalAttributes` entry, or on a variant arm.
   */
  literal: Set<string>;
  /**
   * The words of the names the template declares: the component's name,
   * its parts, and the modifiers and states of its nodes and arms. A
   * naming convention spells its classes from them.
   */
  names: Set<string>;
  /**
   * The words of the names `naming.setElsewhere` lists: something other
   * than the template (another template, a script) writes their classes.
   */
  setElsewhere: Set<string>;
  /**
   * Whether an element writes a class at run time, through a class
   * expression of its `class` or of a `conditionalAttributes` entry.
   */
  writtenAtRunTime: boolean;
  /** For each element, whether the output gives it a class. */
  carriers: Array<(className: string) => boolean>;
}

/** The lowercase words of a name or a class: `iconLabel` and `icon-label` are `icon`, `label`. */
function wordsOf(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_-]+/)
    .filter((word) => word !== "")
    .map((word) => word.toLowerCase());
}

/**
 * Records what one element writes as classes and what the output carries
 * on it: its literal classes, the names its naming and its arms declare,
 * and the element's own answer to whether it carries a class.
 */
function recordOwnClasses(
  own: OwnClasses,
  element: ElementNode,
  context: StylingContext,
): void {
  const componentName = context.namingScope?.componentName;
  if (componentName !== undefined) {
    own.componentName ??= componentName;
  }
  const arms = context.variantArms ?? [];
  for (const className of [
    ...normalizeClassList(element.attributes?.class),
    ...(element.conditionalAttributes ?? []).flatMap((entry) =>
      normalizeClassList(entry.attributes.class),
    ),
    ...arms.flatMap((arm) => arm.classes),
  ]) {
    own.literal.add(className);
  }
  if (
    [
      element.attributes?.class,
      ...(element.conditionalAttributes ?? []).map(
        (entry) => entry.attributes.class,
      ),
    ].some((value) => classExpressions(value).length > 0)
  ) {
    own.writtenAtRunTime = true;
  }
  const naming = element.naming === false ? undefined : element.naming;
  const elsewhere = naming?.setElsewhere;
  for (const name of [
    componentName,
    naming?.component,
    naming?.part,
    ...(naming?.modifiers ?? []),
    ...(naming?.states ?? []),
    ...arms.flatMap((arm) => [arm.modifier, arm.state]),
  ]) {
    if (typeof name === "string") {
      wordsOf(name).forEach((word) => own.names.add(word));
    }
  }
  for (const name of [
    ...(elsewhere?.modifiers ?? []),
    ...(elsewhere?.states ?? []),
    ...Object.entries(elsewhere?.parts ?? {}).flatMap(([part, names]) => [
      part,
      ...(names?.modifiers ?? []),
      ...(names?.states ?? []),
    ]),
  ]) {
    wordsOf(name).forEach((word) => own.setElsewhere.add(word));
  }
  own.carriers.push(
    (className) => context.classConditions?.(className) !== undefined,
  );
}

/**
 * Whether a class is one of the component's own: a literal class its
 * template writes, or a class spelled from nothing but the names it
 * declares (`card--large` for a component Card with a `large` modifier,
 * `card__icon` for its part `icon`), an `is` prefix allowed for a state.
 * A class with any other word (`dark`, `theme-blue`) is taken as coming
 * from outside the component.
 */
function isOwnClass(className: string, own: OwnClasses): boolean {
  if (own.literal.has(className)) {
    return true;
  }
  const named = namedWordsOf(className);
  return (
    named.length > 0 &&
    named.every((word) => own.names.has(word) || own.setElsewhere.has(word))
  );
}

/** The words of a class, without the `is` prefix of a state. */
function namedWordsOf(className: string): string[] {
  const words = wordsOf(className);
  return words[0] === "is" && words.length > 1 ? words.slice(1) : words;
}

/**
 * Whether a class of the component's own may be written by something other
 * than the template's markup: a class expression, which can write any class
 * when the component runs, or a script or another template, for a class
 * spelled with a name of `naming.setElsewhere`.
 */
function mayBeWrittenElsewhere(className: string, own: OwnClasses): boolean {
  return (
    own.writtenAtRunTime ||
    (!own.literal.has(className) &&
      namedWordsOf(className).some((word) => own.setElsewhere.has(word)))
  );
}

/** The classes a selector names, outside its quoted strings. */
function classesOfSelector(selector: string): string[] {
  const unquoted = selector.replace(
    /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,
    '""',
  );
  return [...unquoted.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map(
    (match) => match[1],
  );
}

/**
 * The classes of the component's own that its kept rules name and no
 * element of the output carries, each with the key it stands in: a rule
 * naming one matches nothing. A class that may be written when the
 * component runs ({@link mayBeWrittenElsewhere}) is not one of them.
 */
function unwrittenOwnClasses(
  entries: readonly KeptStyleEntry[],
  own: OwnClasses,
): Array<{ key: string; className: string }> {
  const found: Array<{ key: string; className: string }> = [];
  const seen = new Set<string>();
  for (const { keyPath, key } of entries) {
    for (const selector of [...keyPath, key]) {
      if (selector.startsWith("@")) {
        continue;
      }
      for (const className of classesOfSelector(selector)) {
        const identity = `${selector}\u0000${className}`;
        if (
          seen.has(identity) ||
          !isOwnClass(className, own) ||
          mayBeWrittenElsewhere(className, own) ||
          own.carriers.some((carries) => carries(className))
        ) {
          continue;
        }
        seen.add(identity);
        found.push({ key: selector, className });
      }
    }
  }
  return found;
}

/** The warning naming the kept rules that name a class the output never writes. */
function unwrittenOwnClassesWarning(
  componentName: string | undefined,
  unwritten: ReadonlyArray<{ key: string; className: string }>,
): string {
  const component =
    componentName === undefined
      ? "the component"
      : `the component ${componentName}`;
  return `unconvertedStyles: 'keep-style' kept rules naming a class of ${component} that the utility styling writes on no element, so they match nothing: ${unwritten
    .map(({ key, className }) => `'${key}' names '.${className}'`)
    .join(
      ", ",
    )}. Write the style on the element it styles, as a variant of that node, or write the class in the node's class attribute`;
}

/** What the fallbacks took in one component, for its warnings. */
interface ComponentReport {
  /** The utilities the `unconvertible` fallback took. */
  taken: string[];
  /** Those of them whose properties are not known. */
  unchecked: string[];
  /** The entries `unconvertedStyles: 'keep-style'` kept. */
  keptStyles: KeptStyleEntry[];
  /** What the component's elements write and carry, under keep-style. */
  ownClasses: OwnClasses;
  /** The nodes whose reset names its tags, their tag being a run-time value. */
  resetByTag: number;
  /** The nodes left without a reset, their style being one run-time value. */
  resetLeftOut: number;
  /**
   * The classes read as utilities whose names are also common class names,
   * on nodes with no other class of their own.
   */
  readAsUtilities: string[];
}

/**
 * Utility names that are also common names of a component's own classes.
 * One of them read from `class`, on a node with no other class, may be the
 * node's name: the build says that it was read as a utility.
 */
const COMMON_CLASS_NAMES: readonly string[] = [
  "container",
  "grid",
  "table",
  "hidden",
  "static",
  "fixed",
  "block",
  "inline",
  "flex",
  "sticky",
  "collapse",
  "visible",
  "invisible",
  "truncate",
  "outline",
  "ring",
  "shadow",
  "border",
  "rounded",
  "transition",
  "filter",
  "transform",
  "underline",
  "italic",
  "prose",
];

/** The warning listing the common class names one component had read as utilities. */
function readAsUtilitiesWarning(classes: readonly string[]): string {
  return `classSource read ${classes.map((name) => `'${name}'`).join(", ")} as ${classes.length === 1 ? "a Tailwind utility" : "Tailwind utilities"}, on a node with no other class of its own. ${classes.length === 1 ? "The name is" : "The names are"} also common for a component's own class: if ${classes.length === 1 ? "it is" : "one is"} the node's name, list it in classSource.except (classSource: { except: ['${classes[0]}'] }) and it stays a class`;
}

/**
 * Checks the `classSource` option: `true`, or an object whose `except` is a
 * list of class names. `false` and `undefined` turn it off.
 */
function validateClassSource(
  classSource: boolean | TailwindClassSource | undefined,
): { except: readonly string[] } | undefined {
  if (classSource === undefined || classSource === false) {
    return undefined;
  }
  if (classSource === true) {
    return { except: [] };
  }
  if (!isClassSource(classSource)) {
    throw new Error(
      `tailwind({ classSource }) takes true, false or an object with a list of the classes that stay the author's, such as { except: ['container'] }; received ${JSON.stringify(classSource)}`,
    );
  }
  return { except: classSource.except ?? [] };
}

/**
 * Whether a value is a `classSource` option: a boolean, or an object whose
 * only key, `except`, is a list of class names.
 *
 * @param value - The value to test.
 * @returns `true` for a value `tailwind({ classSource })` takes.
 *
 * @example
 * isClassSource({ except: ['container'] }); // true
 * isClassSource({ except: 'container' }); // false
 */
export function isClassSource(
  value: unknown,
): value is boolean | TailwindClassSource {
  if (typeof value === "boolean") {
    return true;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const { except, ...unknown } = value as Record<string, unknown>;
  return (
    Object.keys(unknown).length === 0 &&
    (except === undefined ||
      (Array.isArray(except) &&
        except.every((name) => typeof name === "string" && /^\S+$/.test(name))))
  );
}

/**
 * The note about a node whose tag is decided when the component runs: one
 * text for every component, so a kit build that gathers notes says it once.
 */
const DYNAMIC_TAG_RESET_NOTE =
  "The preflight reset of a node with a tag decided when the component runs holds every element's rule, each matched by its tag (&:is(a)), since the element is not known when the component is built";

/** The warning about the nodes of one component that take no reset. */
function resetLeftOutWarning(leftOut: number): string {
  return `${leftOut} node${leftOut === 1 ? "" : "s"} whose style is one run-time value ${leftOut === 1 ? "takes" : "take"} no preflight reset, having no rule to carry it`;
}

/** Thrown by a conversion tried on part of a style, to read why it fails. */
class StyleProbeFailure extends Error {}

/**
 * Takes what has no utility form out of an element's style and out of the
 * styles of its arms, for `unconvertedStyles: 'keep-style'`.
 *
 * @returns The element's style and its arms with only what converts, and
 *   `restore`, which puts the kept parts back as the remaining styles of a
 *   conversion.
 */
function keepUnconvertedStyles(input: {
  style: NestedStyleObject | undefined;
  arms: readonly VariantArm[];
  classConditions(className: string): "always" | readonly string[] | undefined;
  writtenAsSingleClass(className: string): boolean;
  nameConditions(
    kind: "modifier" | "state",
    name: string,
  ): "always" | readonly string[] | undefined;
  utilities:
    | { node: readonly string[]; arm(arm: VariantArm): readonly string[] }
    | undefined;
  options: VariantOptions;
  report(message: string): void;
  kept(entries: readonly KeptStyleEntry[]): void;
}): {
  style: NestedStyleObject | undefined;
  arms: readonly VariantArm[];
  restore(conversion: ReturnType<typeof convertConditionalStyles>): ReturnType<
    typeof convertConditionalStyles
  > & {
    variants: Array<{
      arm: VariantArm;
      classes: string[];
      remainingStyle?: NestedStyleObject;
    }>;
  };
} {
  const options = input.options;
  const failureWith =
    (
      classConditions: typeof input.classConditions,
      nameConditions: typeof input.nameConditions,
    ) =>
    (probe: NestedStyleObject): string | undefined => {
      const reported: string[] = [];
      try {
        convertConditionalStyles({
          style: probe,
          arms: [],
          classConditions,
          writtenAsSingleClass: input.writtenAsSingleClass,
          nameConditions,
          fail: (message) => {
            throw new StyleProbeFailure(message);
          },
          report: (message) => reported.push(message),
          options,
        });
      } catch (error) {
        if (error instanceof StyleProbeFailure) {
          return error.message;
        }
        throw error;
      }
      return reported[0];
    };
  const node: StyleSplit =
    input.style === undefined
      ? { convertible: undefined, kept: undefined, entries: [] }
      : splitUnconvertedStyle(
          input.style,
          failureWith(input.classConditions, input.nameConditions),
        );
  const armSplits = new Map<
    VariantArm,
    { original: VariantArm; split: StyleSplit }
  >();
  const arms = input.arms.map((arm) => {
    if (arm.style === undefined) {
      return arm;
    }
    const split = splitUnconvertedStyle(
      arm.style,
      failureWith(
        () => undefined,
        () => undefined,
      ),
    );
    if (split.kept === undefined) {
      return arm;
    }
    const { style: _style, ...rest } = arm;
    const convertible: VariantArm =
      split.convertible === undefined
        ? rest
        : { ...rest, style: split.convertible };
    armSplits.set(convertible, { original: arm, split });
    return convertible;
  });

  // What stays a rule and what becomes a utility must not set one value.
  const sides = [
    {
      label: "the node's style",
      condition: undefined as string | undefined,
      kept: node.kept,
      convertible: node.convertible,
      utilities: input.utilities?.node ?? [],
    },
    ...arms.map((arm) => ({
      label: `the style of the variant arm for '${arm.condition}'`,
      condition: arm.condition as string | undefined,
      kept: armSplits.get(arm)?.split.kept,
      convertible: arm.style,
      utilities: input.utilities?.arm(arm) ?? [],
    })),
  ];
  const keptEntries: KeptStyleEntry[] = [
    ...node.entries,
    ...[...armSplits.values()].flatMap(({ split }) => split.entries),
  ];
  for (const keeping of sides) {
    if (keeping.kept === undefined) {
      continue;
    }
    // A kept rule that styles another element (`& > .icon`) sets nothing
    // on this one.
    const keptDeclarations = declarationsOf(keeping.kept).filter(
      (declaration) => selectsElementItself(declaration.keyPath),
    );
    for (const converting of sides) {
      if (conditionsExclusive(keeping.condition, converting.condition)) {
        continue;
      }
      const styled = interactingPair(
        keptDeclarations,
        converting.convertible === undefined
          ? []
          : declarationsOf(converting.convertible),
      );
      if (styled !== undefined) {
        input.report(
          `Cannot keep ${describeDeclaration(styled[0])} of ${keeping.label} as a stylesheet rule: it has no utility form, and ${describeDeclaration(styled[1])} of ${converting.label} converts to a utility that can set the same value. A rule of the component's stylesheet and a utility have no order the template controls; write the two so that both convert or neither does`,
        );
        continue;
      }
      for (const utility of converting.utilities) {
        const authored = interactingPair(
          keptDeclarations,
          declarationsOf(
            convertUtilityClasses(
              [splitCandidate(utility.replace(/^!|!$/g, "")).base],
              () => undefined,
              options,
            ),
          ),
        );
        if (authored !== undefined) {
          input.report(
            `Cannot keep ${describeDeclaration(authored[0])} of ${keeping.label} as a stylesheet rule: it has no utility form, and the utility '${utility}' authored on ${converting.label.replace(/^the style of |^the node's style$/, "") || "the node"} sets ${describeDeclaration({ keyPath: [], property: authored[1].property })}. A rule of the component's stylesheet and a utility have no order the template controls; write the two so that both are utilities or both are styles`,
          );
          break;
        }
      }
    }
  }
  if (keptEntries.length > 0) {
    input.kept(keptEntries);
  }

  return {
    style: node.convertible,
    arms,
    restore(conversion) {
      const variants = conversion.variants.map((variant) => {
        const split = armSplits.get(variant.arm);
        return split === undefined
          ? variant
          : {
              arm: split.original,
              classes: variant.classes,
              remainingStyle: split.split.kept,
            };
      });
      for (const { original, split } of armSplits.values()) {
        if (!variants.some((variant) => variant.arm === original)) {
          variants.push({
            arm: original,
            classes: [],
            remainingStyle: split.kept,
          });
        }
      }
      const remainingStyle =
        node.kept === undefined
          ? conversion.remainingStyle
          : mergeStyleObjects(node.kept, conversion.remainingStyle ?? {});
      return {
        ...conversion,
        ...(remainingStyle === undefined ? {} : { remainingStyle }),
        variants,
      };
    },
  };
}

/**
 * The keys of styles that hold a naming token, at any depth, each with the
 * keys it is nested under.
 */
function namingTokenKeysOf(
  styles: readonly unknown[],
): Array<{ key: string; keyPath: readonly string[] }> {
  const found: Array<{ key: string; keyPath: readonly string[] }> = [];
  const walk = (style: unknown, keyPath: readonly string[]): void => {
    if (typeof style !== "object" || style === null || Array.isArray(style)) {
      return;
    }
    for (const [key, value] of Object.entries(style)) {
      if (holdsNamingToken(key)) {
        found.push({ key, keyPath });
      }
      walk(value, [...keyPath, key]);
    }
  };
  styles.forEach((style) => walk(style, []));
  return found;
}

/**
 * Checks the `darkSelector` option with {@link isDarkSelector}.
 */
function validateDarkSelector(
  darkSelector: string | undefined,
): string | undefined {
  if (darkSelector === undefined) {
    return undefined;
  }
  if (!isDarkSelector(darkSelector)) {
    throw new Error(
      `tailwind({ darkSelector }) takes a selector, such as '[data-mode="dark"]' or ':root[data-mode="dark"] &', with & in every member of a list or in none; received ${JSON.stringify(darkSelector)}`,
    );
  }
  return darkSelector.trim();
}

/** Whether a value has the functions of a loaded compiler. */
function isTailwindCompiler(value: unknown): value is TailwindCompiler {
  const candidate = value as Partial<TailwindCompiler> | null;
  return (
    typeof candidate === "object" &&
    candidate !== null &&
    typeof candidate.convertUtilities === "function" &&
    typeof candidate.recognizes === "function" &&
    typeof candidate.themeCss === "function"
  );
}

/**
 * The processing error for a class the compiler does not recognize: the
 * first of its variants the compiler does not know, named as unknown; else
 * the built-in table's reason when it has one that holds for the compiler
 * too (a malformed attribute or name); for a root the table knows with a
 * value the compiler does not, that neither theme has the value; otherwise
 * that the class is no utility of the installed Tailwind or the kit's
 * theme.
 */
function unrecognizedUtilityMessage(
  candidate: string,
  compiler: TailwindCompiler,
): string {
  const plain = `Cannot convert Tailwind utility '${candidate}': not a utility of the installed Tailwind or the kit's theme`;
  const variants = splitCandidate(candidate.replace(/^!/, "")).variants;
  const unknown = variants.find(
    (variant) => !compiler.recognizes(`${variant}:flex`),
  );
  if (unknown !== undefined) {
    const table = tableFailureOf(`${unknown}:flex`);
    return table !== undefined &&
      !table.message.includes("supported conversion subset") &&
      !/unknown variant/.test(table.message)
      ? table.message.replace(`'${unknown}:flex'`, `'${candidate}'`)
      : `Cannot convert Tailwind utility '${candidate}': unknown variant '${unknown}'`;
  }
  const table = tableFailureOf(candidate);
  if (
    table === undefined ||
    table.failure === "unknown-utility" ||
    table.failure === "unsupported-utility" ||
    table.message.includes("supported conversion subset")
  ) {
    return plain;
  }
  // A root the table knows with a value the compiler does not: a
  // misspelling, or a token the theme it was loaded with lacks.
  if (table.failure === "unsupported-value") {
    return unknownValueMessage(candidate, compiler);
  }
  // Every variant is one the compiler knows, whatever the table says of it.
  return /variant/.test(table.message) ? plain : table.message;
}

/**
 * The processing error for a utility of a known root whose value is in
 * neither Tailwind's default theme nor the theme the compiler was loaded
 * with, naming that theme's file.
 */
function unknownValueMessage(
  candidate: string,
  compiler: TailwindCompiler,
): string {
  const prefix = `Cannot convert Tailwind utility '${candidate}':`;
  if (compiler.theme === undefined) {
    return `${prefix} its value is not in the installed Tailwind's default theme, and the compiler was loaded with no theme of the kit's; check its spelling, or load the compiler with the theme that defines it`;
  }
  const theme =
    compiler.theme.path === undefined
      ? "the theme the compiler was loaded with"
      : `the kit's theme, ${compiler.theme.path}`;
  return `${prefix} its value is in neither the installed Tailwind's default theme nor ${theme}; check its spelling, or add the token to that theme`;
}

/**
 * Warns about the utility-looking classes `output: 'styles'` leaves
 * unconverted on an element: those of its static `class`, those in its
 * `conditionalAttributes`, and those in the string literals of its class
 * expressions. `isUtility` tells whether a class reads as a utility;
 * `literalAreRead` says the static and conditional classes are converted,
 * as `classSource` does, which leaves the class expressions.
 */
function warnUnconvertedUtilities(
  element: ElementNode,
  context: StylingContext,
  isUtility: (candidate: string) => boolean,
  literalAreRead = false,
): void {
  const staticClasses = normalizeClassList(element.attributes?.class).filter(
    (candidate) => !isGroupMarker(candidate),
  );
  const conditionalClasses = (element.conditionalAttributes ?? []).flatMap(
    (conditional) => normalizeClassList(conditional.attributes.class),
  );
  const expressionClasses = [
    element.attributes?.class,
    ...(element.conditionalAttributes ?? []).map(
      (conditional) => conditional.attributes.class,
    ),
  ]
    .flatMap((value) => classExpressions(value))
    .flatMap(stringLiteralContents);
  const variantsAdvice =
    "Write a condition's utilities as an arm of the node's variants instead, under the " +
    "arm's extensions.tailwind.classes: on a node with a naming, in a build with a " +
    "naming extension, they become the rule of the arm's class";
  const report = (
    source: string,
    candidates: readonly string[],
    advice: string,
  ) => {
    const utilities = [
      ...new Set(
        candidates
          .flatMap((candidate) => candidate.split(/\s+/))
          .filter((candidate) => candidate !== "")
          .filter(isUtility),
      ),
    ];
    if (utilities.length > 0) {
      context.warn(
        `Tailwind utilities in ${source} are not converted under output: 'styles' ` +
          `and stay class names with no CSS behind them: ` +
          `${utilities.map((utility) => `'${utility}'`).join(", ")}. ${advice}`,
      );
    }
  };
  if (!literalAreRead) {
    report(
      "class",
      staticClasses,
      "Move them to the node's extensions.tailwind.classes, which are converted, or have " +
        "the utilities written in class read where they are: load a compiler with " +
        "loadTailwindCompiler() and pass it with classSource: true",
    );
    report("conditionalAttributes", conditionalClasses, variantsAdvice);
  }
  report("a class expression", expressionClasses, variantsAdvice);
}

/** The utilities of an override's `classes`, without the `group` and `peer` markers. */
function utilitiesOf(classes: string | string[] | undefined): string[] {
  return normalizeClassList(classes).filter(
    (candidate) => !isGroupMarker(candidate),
  );
}

/**
 * Warns, once for an element, about the utilities of its `@apply` statement
 * that Tailwind does not apply as declared: within one statement Tailwind
 * orders utilities of the same variants by property, as it does in a class
 * list, so a later utility does not override an earlier one that Tailwind
 * writes after it. With a compiler, the order is the installed Tailwind's.
 */
function warnReorderedUtilities(
  classes: readonly string[],
  context: StylingContext,
  compiler: TailwindCompiler | undefined,
): void {
  const reordered = findUtilityDivergences({
    node: utilitiesOf([...classes]),
    arms: [],
    arm: () => [],
    withinSource: true,
    ...(typeof compiler?.classOrder === "function"
      ? {
          order: (first: string, second: string) => {
            const ordered = compiler.classOrder([first, second]);
            return ordered.length === 2
              ? ordered[0] === first
                ? -1
                : 1
              : undefined;
          },
        }
      : {}),
  }).filter(({ outcome }) => outcome === "order");
  if (reordered.length === 0) {
    return;
  }
  context.warn(
    `Tailwind orders the utilities of an @apply statement by property, as it orders a class list, not as they are declared: ` +
      `${reordered
        .map(
          ({ winner, loser, property }) =>
            `'${winner}' is declared after '${loser}' (${property}), and Tailwind writes '${loser}' after it, so '${loser}' applies`,
        )
        .join("; ")}. ` +
      "Remove the utility that is meant to be overridden; output: 'styles' without a compiler applies the later one instead",
  );
}

/**
 * Warns, once for an element, about the utilities of the element and of its
 * variant arms that Tailwind's stylesheet would not apply as the variants
 * say: an arm's utility is meant to override the node's, and a later arm's
 * an earlier one's, while Tailwind orders utilities by variant and by
 * property. Arms whose conditions cannot hold together are not compared.
 * With a compiler, the order of two utilities of the same variants is the
 * installed Tailwind's. With a class merge function the scripted output
 * drops the overridden utility, so the warning is about the html output,
 * which carries both.
 */
function warnDivergingUtilities(
  nodeClasses: readonly string[],
  context: StylingContext,
  compiler: TailwindCompiler | undefined,
  darkSelector: string | undefined,
  merges: boolean,
  conditional: ReadonlyArray<{ condition: string; utilities: string[] }> = [],
  built?: "classes" | "rules",
): void {
  // The utilities of a conditionalAttributes entry are carried under its
  // condition, as an arm's are, ahead of the arms.
  const entryUtilities = new Map<VariantArm, string[]>(
    conditional.map(({ condition, utilities }) => [
      { condition, classes: [] },
      utilities,
    ]),
  );
  const arms = [...entryUtilities.keys(), ...(context.variantArms ?? [])];
  if (arms.length === 0) {
    return;
  }
  // A source is named as the author wrote it: an entry, or an arm.
  const entryLabels = new Map(
    [...entryUtilities.keys()].map((entry) => [
      `the variant arm for '${entry.condition}'`,
      `the conditionalAttributes entry for '${entry.condition}'`,
    ]),
  );
  const divergences = findUtilityDivergences({
    node: utilitiesOf([...nodeClasses]),
    arms,
    arm: (arm) =>
      entryUtilities.get(arm) ?? utilitiesOf(arm.extensions?.tailwind?.classes),
    ...(typeof compiler?.classOrder === "function"
      ? {
          order: (first: string, second: string) => {
            const ordered = compiler.classOrder([first, second]);
            return ordered.length === 2
              ? ordered[0] === first
                ? -1
                : 1
              : undefined;
          },
        }
      : {}),
    options: { darkSelector },
  }).map((divergence) => ({
    ...divergence,
    winnerSource:
      entryLabels.get(divergence.winnerSource) ?? divergence.winnerSource,
    loserSource:
      entryLabels.get(divergence.loserSource) ?? divergence.loserSource,
  }));
  if (divergences.length === 0) {
    return;
  }
  // With utilities read from class one template builds as classes and as
  // rules, and the two builds differ here: each says which utility applies
  // in which.
  if (built !== undefined) {
    const described = divergences.map(
      ({ winner, winnerSource, loser, loserSource, property, outcome }) =>
        `'${winner}' of ${winnerSource} and '${loser}' of ${loserSource} (${property}): as rules '${winner}' applies, its rule following the other's; as classes ` +
        (outcome === "order"
          ? `'${loser}' applies, which Tailwind's stylesheet writes after it`
          : outcome === "variants"
            ? `'${loser}' applies, which outranks it by its variants`
            : `Tailwind's stylesheet may write '${loser}' after it, and then '${loser}' applies`),
    );
    context.warn(
      `This build writes the utilities as ${built === "classes" ? "classes (output: 'classes')" : "rules (output: 'styles' or 'apply')"}, and the same template built as ${built === "classes" ? "rules (output: 'styles' or 'apply')" : "classes (output: 'classes')"} renders differently, since a class list has no cascade and Tailwind orders utilities by variant and by property, not by condition: ` +
        `${described.join("; ")}. ` +
        (merges && built === "classes"
          ? "The React, Vue and Svelte output passes the utilities through the classMerge function, which keeps the later class as the rules do; the html output carries both classes. "
          : "") +
        "For one result in every build, take the overridden utility off the node and write it under the conditions it is meant for",
    );
    return;
  }
  const described = divergences.map(
    ({ winner, winnerSource, loser, loserSource, property, outcome }) =>
      `'${winner}' of ${winnerSource} is meant to override '${loser}' of ${loserSource} (${property}), ` +
      (outcome === "order"
        ? `and Tailwind's stylesheet writes '${loser}' after it, so '${loser}' applies`
        : outcome === "variants"
          ? `and '${loser}' outranks it by its variants, so '${loser}' applies`
          : `and Tailwind's stylesheet may write '${loser}' after it`),
  );
  if (merges) {
    context.warn(
      `In the html output a variant arm's utility may never apply, since Tailwind orders utilities by variant and by property, not by condition: ` +
        `${described.join("; ")}. The React, Vue and Svelte output passes the element's utilities through the classMerge function, which keeps the later class, so the arm's utility applies there; ` +
        "the html output runs no function and carries both classes while both apply. " +
        "For the html output, move the overridden utility into the variant's other arms or an 'otherwise'",
    );
    return;
  }
  context.warn(
    `Tailwind orders utilities by variant and by property, not by condition, so a variant arm's utility may never apply: ` +
      `${described.join("; ")}. Both classes are on the element while both apply. ` +
      "Move the overridden utility into the variant's other arms or an 'otherwise', or build with output: 'styles', " +
      "where an arm's rule follows the node's",
  );
}

/**
 * The text of each string literal in an expression that can become part of
 * the class - quoted strings and the static parts of template literals -
 * leaving out an operand of a comparison (`variant === 'primary'`), which
 * is never a class.
 */
function stringLiteralContents(expression: string): string[] {
  const contents: string[] = [];
  const literal =
    /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
  const comparison = /^(?:===?|!==?)/;
  for (const match of expression.matchAll(literal)) {
    const before = expression.slice(0, match.index).trimEnd();
    const after = expression.slice(match.index + match[0].length).trimStart();
    if (/(?:===?|!==?)$/.test(before) || comparison.test(after)) {
      continue;
    }
    contents.push(
      match[1] ?? match[2] ?? match[3].replace(/\$\{[^}]*\}/g, " "),
    );
  }
  return contents;
}
