import type {
  Extension,
  OutputFile,
  StyleLayer,
  StylesheetPlacement,
  Warning,
} from "./processing";
import type { NestedStyleObject } from "./styles";

/*
 * What a stylesheet language and a class scope are to the engine: the
 * contracts an extension implements to write a component's stylesheet in a
 * language, to decide how a component reads its classes, or to give an
 * at-rule key of a style object its meaning.
 */

/**
 * What a naming extension makes of a class a key of a node's style
 * compounds with `&` (`&.card--large`):
 *
 * - `'single-class'`: the class is a modifier or state class of the node's
 *   own class `ownerClass`, and names the node by itself, so a rule keyed
 *   on it is written under `className` alone and weighs one class, as a
 *   hand-written stylesheet would have it.
 * - `'dropped'`: the class belongs to another node, and the node whose
 *   class is `ownerClass` can never carry it, so the rule matches nothing
 *   and is left out.
 * - `'as-written'`: the extension has nothing to say, and the compound
 *   selector stands.
 *
 * The extension says only what the class is. The engine applies the answer
 * where `&` denotes exactly `.ownerClass` and nowhere else, so a key under
 * a pseudo-class or another nested key keeps the selector around it.
 */
export type SelfCompoundClassAnswer =
  | {
      readonly form: "single-class";
      readonly ownerClass: string;
      readonly className: string;
    }
  | { readonly form: "dropped"; readonly ownerClass: string }
  | { readonly form: "as-written" };

/**
 * Answers for one node what a class compounded with its selector is.
 *
 * @param className - The class the key compounds with `&`, `'card--large'`.
 * @returns What the class is.
 */
export type SelfCompoundClassReader = (
  className: string,
) => SelfCompoundClassAnswer;

/**
 * Writes the naming tokens of one selector (`:--part(name)`,
 * `:--modifier(name)`, `:--state(name)`) as the classes the build's naming
 * convention gives them on one node. A modifier or a state in a compound
 * holding `&` is the node's own, one in any other compound the component's.
 * A selector without tokens comes back unchanged.
 *
 * Where `&` denotes exactly the node's base class, the node's classes are
 * written in its place, and an `&` no token is written from stays. So it is
 * where `&` denotes the class of a part of the node's component, inside
 * that part's own rule: the tokens are then that part's. Anywhere else `&`
 * stays and the node's classes stand right after it.
 *
 * @param selector - One selector of a style key, or an at-rule's prelude.
 * @param ampersandSelector - The selector `&` denotes where the selector
 *   stands. Left out, `&` is taken to denote more than the node.
 * @returns The selector with every token written as a class.
 *
 * @example
 * resolve('&:--modifier(dense):not(:--modifier(bare)) > :--part(input)', '.switch');
 * // '.switch--dense:not(.switch--bare) > .switch__input'
 * resolve('&:--modifier(dense)', '.switch:hover');
 * // '&.switch--dense'
 */
export type NamingTokenResolver = (
  selector: string,
  ampersandSelector?: string,
) => string;

/** One rule of a component's stylesheet: a node's style under its selector. */
export interface StylesheetRule {
  /** The selector the rule's node is addressed by, `.card`. */
  readonly selector: string;
  /**
   * The node's style object. Its plain properties are the rule's
   * declarations, and its nested keys (pseudo-selectors, `&` selectors,
   * at-rules) the rules and at-rule blocks under it.
   */
  readonly style: NestedStyleObject;
  /**
   * What each of the build's naming extensions makes of a class a key of
   * the style compounds with `&`, in extension order, when any of them has
   * names for the node.
   */
  readonly selfCompoundClasses?: readonly SelfCompoundClassReader[];
  /**
   * Writes the naming tokens in the style's keys as the classes of the
   * build's naming convention, when the build has one. Without it a token
   * is written as it stands.
   */
  readonly namingTokens?: NamingTokenResolver;
}

/**
 * A component's stylesheet as the engine holds it, before any language is
 * chosen: what a {@link StylesheetWriter} writes the file from.
 */
export interface Stylesheet {
  /** The component's name. */
  readonly componentName: string;
  /**
   * The component-level style, trimmed: text the template's author wrote,
   * placed ahead of every rule. Absent when the component has none.
   */
  readonly componentStyle?: string;
  /**
   * The rules of the component's nodes, in document order, each node's
   * conditional rules after its own.
   */
  readonly rules: readonly StylesheetRule[];
  /** The cascade layer the rules are wrapped in, when one is configured. */
  readonly layer?: StyleLayer;
  /**
   * CSS that styling extensions add once per component (`@property`
   * registrations), written after everything else and outside the layer.
   */
  readonly trailingCss?: string;
  /**
   * The at-rule names, without the `@`, that an extension of the build
   * resolves (see {@link AtRuleClaim.resolve}). A key under one of them is
   * written only by a writer that lists the name in
   * {@link StylesheetWriter.passesThrough}; every other writer leaves it
   * out, since it was resolved before the stylesheet was collected.
   */
  readonly resolvedAtRules: readonly string[];
  /**
   * The component's `extensions` blocks, by extension key, as the
   * template's author wrote them. An extension reads its own.
   */
  readonly overrides: Readonly<Record<string, unknown>>;
  /**
   * The classes the stylesheet's rules name, in the stylesheet's order: the
   * names a stylesheet that is a module exports.
   *
   * @returns The class names, unescaped.
   */
  classNames(): ReadonlySet<string>;
  /**
   * Whether one element of the component can carry two classes at once.
   *
   * @param first - A class name.
   * @param second - Another class name.
   * @returns `false` only when nodes carry both and none carries the two
   *   together.
   */
  carriedTogether(first: string, second: string): boolean;
}

/** What one nesting stylesheet language makes of a style object. */
export interface NestingDialect {
  /**
   * How a selector the nesting cannot spell is written: a vocabulary
   * collapse (`&.card--featured` on the `card` node) or a selector that
   * extends `&` with a name (`&--featured`).
   *
   * - `'suffix'`: nested, `&` joined to the suffix (`&--featured`), which a
   *   preprocessor resolves textually.
   * - `'top-level'`: as a rule of its own at the top level, under its
   *   resolved selector (`.card--featured`), inside the at-rules that wrap
   *   it. The node's block is closed before it and opened again after it,
   *   so the rules keep the order the flat output gives them.
   */
  readonly unspellable: "suffix" | "top-level";
  /** Writes a declaration's value; the value as it stands when absent. */
  readonly value?: (value: string, property: string) => string;
  /** Checks a selector or at-rule prelude before it is written. */
  readonly checkPrelude?: (prelude: string) => void;
  /**
   * Writes a statement at-rule (`@apply px-4`), without its closing `;`;
   * the statement as it stands when absent.
   */
  readonly statement?: (statement: string) => string;
  /**
   * Whether a nested block may sit under a parent whose selector is more
   * than one compound selector (a list, a combinator, a pseudo-element).
   * Native CSS nesting reads `&` as `:is(<parent>)`, which takes a list's
   * highest specificity, matches wider across a combinator and matches no
   * pseudo-element, so under such a parent it is `false`, and each nested
   * key is written as a rule of its own at the top level under its flat
   * selector. A preprocessor that joins `&` textually nests anywhere.
   */
  readonly nestsUnderComplexParent: boolean;
  /**
   * Whether an at-rule nests inside a style block. An at-rule that does not
   * is written at the top level around the block's selector, as the flat
   * output writes it. Every at-rule nests when absent.
   */
  readonly nestsAtRule?: (atRule: string) => boolean;
  /**
   * How an at-rule's prelude is written: the header the block opens with,
   * and a line that must precede it in the same block, if any. The at-rule
   * as it stands when absent.
   */
  readonly atRuleHeader?: (atRule: string) => {
    readonly header: string;
    readonly definition?: string;
  };
}

/** How a writer of stylesheet text writes the parts of a {@link Stylesheet}. */
export interface TextStylesheetFormat {
  /**
   * Writes one rule.
   *
   * @param rule - The rule.
   * @returns Its blocks, in order; none for a style with nothing to write.
   */
  rule(rule: StylesheetRule): string[];
  /**
   * Writes the component-level style in the language; written as it stands
   * when absent.
   */
  componentStyle?(style: string): string;
  /**
   * The statements that must lead the file, matched against a line's
   * start. A cascade layer leaves a leading run of them above its wrapper.
   */
  readonly leadingStatements?: RegExp;
  /**
   * A statement that loads a file stating the cascade layer order, written
   * first of the leading statements in place of the `@layer` order
   * statement, for a language that states the order by loading it.
   */
  readonly layerOrderLoad?: string;
}

/**
 * The engine's own serializers, handed to every stylesheet hook, so an
 * extension writes a language or resolves a style without importing the
 * engine. They are bound to the build: each knows which at-rule names are
 * resolved.
 */
export interface StylesheetTools {
  /**
   * Assembles a stylesheet of text: the component-level style, each rule's
   * blocks with a rule several nodes give written once, the cascade layer
   * around them with its order stated ahead, and the trailing CSS.
   *
   * @param stylesheet - The stylesheet.
   * @param format - How the language writes each part.
   * @returns The stylesheet's text; empty when there is nothing to write.
   */
  textStylesheet(stylesheet: Stylesheet, format: TextStylesheetFormat): string;
  /**
   * Writes one rule as flat CSS: each nested key a rule of its own under
   * its resolved selector, at-rules wrapping outermost.
   *
   * @param rule - The rule.
   * @returns The rule blocks, in order.
   */
  flatRules(rule: StylesheetRule): string[];
  /**
   * Writes one rule as nested blocks. A key under an at-rule the caller
   * passes through - the writer's `passesThrough` while it writes, a
   * claim's own names while it resolves - is written where it stands among
   * the declarations, a statement when it has no content and a block when
   * it has.
   *
   * @param rule - The rule.
   * @param dialect - What the language makes of a style object.
   * @returns The top-level blocks, in order.
   */
  nestedRules(rule: StylesheetRule, dialect: NestingDialect): string[];
  /**
   * Fails processing with the engine's own error.
   *
   * @param message - What cannot be done, and what to do instead.
   */
  fail(message: string): never;
}

/**
 * A stylesheet language: how a component's stylesheet is written, and what
 * the file and the style block holding it look like. The engine and the
 * target extensions read its properties and never name a language.
 */
export interface StylesheetWriter {
  /** The language's name, `'css'`. */
  readonly language: string;
  /** The stylesheet file's extension, without the dot. */
  readonly fileExtension: string;
  /**
   * The `lang` attribute an in-document style block takes, or `undefined`
   * when the block is plain CSS.
   */
  readonly styleBlockLanguage?: string;
  /**
   * Whether the output needs a compile step before a browser reads it. A
   * target that does not compile its in-document style blocks supports
   * such a language only with the `separate-file` placement; one that
   * declares `compilesInDocumentStyles` compiles the block in the language
   * its `lang` attribute names.
   */
  readonly needsCompilation: boolean;
  /**
   * Whether a statement at-rule of a style object (`'@apply px-4': true`)
   * stands in the stylesheet as written, so a build step that reads the
   * stylesheet after the engine can expand it: true of a stylesheet that is
   * CSS text or compiles to it. Left out by a writer whose output is not
   * such text, under which an extension that relies on a later build step
   * has to produce plain declarations.
   */
  readonly carriesStatements?: boolean;
  /**
   * The at-rule names, without the `@`, the writer writes as they stand,
   * for the language's own build to expand. Styles under a claim the writer
   * does not pass through are resolved to CSS before it writes.
   */
  readonly passesThrough?: readonly string[];
  /**
   * Declared by a writer whose stylesheet is source its language's own
   * build still expands (mixins, variables, loaded modules), so it may
   * define rules and names the engine does not write: what that source's
   * syntax adds to CSS, for reading the names it defines. A class scope
   * reads such a stylesheet as it is emitted. Left out by a writer whose
   * every rule the engine wrote.
   */
  readonly unresolvedSource?: StylesheetSourceSyntax;
  /**
   * The files the stylesheet loads that the writer generates, written
   * beside it, or beside the component whose style block holds it: a file
   * stating the cascade layer order, for a language that must load it
   * ahead of everything else. Left out by a writer with none.
   *
   * @param css - The stylesheet the writer wrote.
   * @param context - The build's cascade layer.
   * @returns The files; none when the stylesheet loads none.
   */
  companionFiles?(
    css: string,
    context: { readonly layer?: StyleLayer },
  ): OutputFile[];
  /**
   * Writes a component's stylesheet.
   *
   * @param stylesheet - The component's rules, component-level style and
   *   cascade layer.
   * @param tools - The engine's serializers.
   * @returns The stylesheet file's content; empty when there is nothing to
   *   write.
   */
  write(stylesheet: Stylesheet, tools: StylesheetTools): string;
}

/** The styles of one component an at-rule claim resolves. */
export interface ClaimedStyles {
  /**
   * The name of the language the build writes, for a message that names it
   * back to the user. Text only: a claim does not decide by it.
   */
  readonly language: string;
  /** The component-level style, trimmed; empty when it has none. */
  readonly componentStyle: string;
  /**
   * The component's `extensions` blocks, by extension key. An extension
   * reads its own.
   */
  readonly overrides: Readonly<Record<string, unknown>>;
  /**
   * Every style object of the component, in document order: each node's
   * own, then its conditional attributes', then its variant arms'.
   */
  readonly styles: readonly NestedStyleObject[];
}

/** A component's styles as plain CSS, from {@link AtRuleClaim.resolve}. */
export interface ResolvedStyles {
  /** The component-level style; `undefined` when nothing is left of it. */
  readonly componentStyle: string | undefined;
  /** Each style object of {@link ClaimedStyles.styles}, in the same order. */
  readonly styles: readonly NestedStyleObject[];
}

/**
 * The at-rule keys of a style object an extension owns. The engine carries
 * any at-rule key without knowing it: a block when its value is an object,
 * a statement when its value is `true`. An extension that claims a name
 * says what a key under it means.
 */
export interface AtRuleClaim {
  /** The at-rule names, without the `@`: `['include']`. */
  readonly names: readonly string[];
  /**
   * Resolves the claimed keys of a component's styles to plain CSS, for a
   * build whose writer does not pass them through. Left out, every writer
   * carries the keys as written. A claim that cannot be written in the
   * build's language fails through `tools.fail`.
   *
   * @param styles - The component's styles.
   * @param tools - The engine's serializers.
   * @returns The styles as CSS, or `undefined` to leave them as they are.
   */
  resolve?(
    styles: ClaimedStyles,
    tools: StylesheetTools,
  ): ResolvedStyles | undefined;
  /**
   * The warning for a style key that reaches a stylesheet unresolved, in a
   * build whose writer does not pass the claim through.
   *
   * @param key - A selector or at-rule key of a style object.
   * @param context - Whether the key's node has a class to build on.
   * @returns The warning's message, or `undefined` when the key is fine.
   */
  unresolvedKeyWarning?(
    key: string,
    context: { readonly hasClass: boolean },
  ): string | undefined;
  /**
   * Checks the value of a claimed key when a template is validated. An
   * object value that passes is then validated as a block of styles.
   *
   * @param key - The at-rule key.
   * @param value - Its value.
   * @returns What is wrong with the value, or `undefined` when it is one
   *   the claim takes.
   */
  validateValue?(key: string, value: unknown): string | undefined;
}

/**
 * What a stylesheet language's source adds to CSS that matters when the
 * names a stylesheet defines are read from it.
 */
export interface StylesheetSourceSyntax {
  /** Whether `//` starts a comment that runs to the end of the line. */
  readonly lineComments?: boolean;
  /**
   * Interpolation, whose value is unknown until the language's build: the
   * text that opens and closes it, and how a message describes a selector
   * that holds it.
   */
  readonly interpolation?: {
    readonly open: string;
    readonly close: string;
    readonly description: string;
  };
  /** A statement that declares a variable and writes nothing, by its start. */
  readonly variableDeclaration?: RegExp;
  /** At-rule statements that write nothing into the rule they stand in. */
  readonly silentStatements?: RegExp;
  /** At-rules whose blocks hold no style rules. */
  readonly rulelessAtRules?: RegExp;
  /** At-rule blocks a build expands in the rule that holds them. */
  readonly expandedAtRules?: RegExp;
  /**
   * At-rules whose blocks are written only where something else decides,
   * so a rule inside one is not certain to be built, and how a message
   * describes a selector inside one.
   */
  readonly conditionalAtRules?: {
    readonly pattern: RegExp;
    readonly description: string;
  };
}

/** A selector whose built class names cannot be read ahead of a build. */
export interface UncertainSelector {
  /** The selector, as written and resolved against its parent. */
  readonly selector: string;
  /** Why its classes are unknown, as the language's syntax describes it. */
  readonly description: string;
  /**
   * Tests whether a class name could be one the selector defines.
   *
   * @param className - A class name.
   * @returns Whether the selector could define it.
   */
  matches(className: string): boolean;
}

/** The names a stylesheet's rules use that a class scope makes local. */
export interface StylesheetNames {
  /** The classes named by a selector that is certain to be built. */
  readonly classes: ReadonlySet<string>;
  /** The ids named by such a selector. */
  readonly ids: ReadonlySet<string>;
  /** The names of the stylesheet's `@keyframes`. */
  readonly keyframes: ReadonlySet<string>;
  /** The animation names its `animation` and `animation-name` values read. */
  readonly animations: ReadonlySet<string>;
  /** The selectors whose classes cannot be read. */
  readonly uncertain: readonly UncertainSelector[];
}

/** How a component links the stylesheet a class scope reads its classes from. */
export type ClassScopeLink =
  | {
      /** An import in the component's script that binds a name. */
      readonly kind: "binding";
      /**
       * `'default'` binds the module's default export
       * (`import styles from '...'`), `'namespace'` its named exports as
       * one object (`import * as styles from '...'`).
       */
      readonly form: "default" | "namespace";
      /** The binding's name, `styles`. */
      readonly name: string;
    }
  | {
      /**
       * A style block in the component's own document that takes a scope
       * attribute, for a target that declares one.
       */
      readonly kind: "scoped-block";
      /**
       * The name of the scoped block, which a target lists under
       * {@link TargetStylesheetLinks.scopedBlocks}.
       */
      readonly block: string;
    };

/** The stylesheet a class scope reads a component's scoped classes from. */
export interface ScopedStylesheet {
  /**
   * The component's stylesheet: as it is emitted where the writer passes
   * claimed at-rules through to its own build, otherwise as the flat CSS
   * the emitted stylesheet compiles to.
   */
  readonly source: string;
  /**
   * Whether `source` is CSS the engine wrote every rule of. `false` for a
   * stylesheet whose language a later build still expands, which may define
   * names the engine cannot read.
   */
  readonly resolved: boolean;
  /**
   * The names the stylesheet's rules use, read from `source` in its
   * language's syntax.
   *
   * @returns The classes, ids, keyframes and animation names, and the
   *   selectors whose classes cannot be read.
   */
  names(): StylesheetNames;
}

/** What a class scope's own warnings are computed from. */
export interface ClassScopeWarningContext {
  /** The component's name. */
  readonly componentName: string;
  /** The stylesheet the scoped classes are read from. */
  readonly stylesheet: ScopedStylesheet;
  /**
   * The classes the component's nodes carry as literals: static classes,
   * conditional classes, the styling extensions' classes and the classes of
   * each target's attribute override.
   */
  readonly carriedClasses: ReadonlySet<string>;
}

/**
 * A class scope: whether the classes a component's stylesheet defines are
 * page-global names or names local to the stylesheet, and in the second
 * case what the stylesheet file is called, how a component links it and how
 * it reads a class from it.
 */
export interface ClassScope {
  /** The scope's name, as an error names it: `'module'`. */
  readonly name: string;
  /**
   * The links the scope's classes can be read through, in order of
   * preference. The first one the build's target declares is used. A scope
   * with none leaves every class the string it is.
   */
  readonly links: readonly ClassScopeLink[];
  /**
   * The name of a component's separate stylesheet file.
   *
   * @param name - The component's name.
   * @param fileExtension - The stylesheet language's extension, no dot.
   * @returns `Button.module.css`.
   */
  stylesheetFileName(name: string, fileExtension: string): string;
  /**
   * The specifier a component links that file by, from beside it.
   *
   * @param name - The component's name.
   * @param fileExtension - The stylesheet language's extension, no dot.
   * @returns `./Button.module.css`.
   */
  importSpecifier(name: string, fileExtension: string): string;
  /**
   * The expression reading one scoped class from a binding.
   *
   * @param binding - The binding's name.
   * @param className - The class name.
   * @param scopedClasses - The classes the stylesheet makes local, in its
   *   order, for a scope under which a class's name depends on the others.
   * @returns The lookup, such as `styles['button--large']`.
   */
  lookup(
    binding: string,
    className: string,
    scopedClasses?: ReadonlySet<string>,
  ): string;
  /**
   * The classes the stylesheet makes local, read from its rules. Only a
   * class whose rule is certain to be in the built stylesheet is returned,
   * so a lookup of one never reads a name the stylesheet does not export.
   *
   * @param stylesheet - The component's stylesheet.
   * @returns The class names, unescaped.
   */
  scopedClasses(stylesheet: ScopedStylesheet): ReadonlySet<string>;
  /**
   * The warnings particular to the scope: what its build renames or cannot
   * see. Omitted by a scope with none.
   */
  warnings?(context: ClassScopeWarningContext): Warning[];
}

/** A style block a target writes with a scope attribute. */
export interface ScopedBlock {
  /** The placements under which the target writes the block. */
  readonly placements: readonly StylesheetPlacement[];
  /** The attribute the style block takes: `module`. */
  readonly attribute: string;
  /** The name the block's classes are read from in the document: `$style`. */
  readonly binding: string;
}

/**
 * The links to a stylesheet a target can write beside the plain one every
 * target writes, each with the placements it writes it under.
 */
export interface TargetStylesheetLinks {
  /**
   * The placements under which the target imports a stylesheet in its
   * script and binds a name to it.
   */
  readonly binding?: readonly StylesheetPlacement[];
  /** The scoped style blocks the target writes, by name. */
  readonly scopedBlocks?: Readonly<Record<string, ScopedBlock>>;
}

/**
 * A stylesheet language extension: a stylesheet language beside the
 * engine's own `css`, passed in `extensions` like every other extension. It
 * supplies the language's writer and, for a language whose stylesheet
 * decides how a component reads its classes, the class scope it brings.
 *
 * Passing one selects its language. At most one may be passed per
 * `process()` call.
 */
export interface StylesheetLanguageExtension extends Extension {
  /** `'stylesheet-language'`. */
  readonly kind: "stylesheet-language";
  /** The language's stylesheet writer. */
  readonly writer: StylesheetWriter;
  /** The class scope the language brings, when its stylesheet decides it. */
  readonly classScope?: ClassScope;
}

/**
 * A class scope extension: a class scope passed on its own, beside
 * whichever stylesheet language the build writes. At most one may be passed
 * per `process()` call, and none beside a language that brings its own.
 */
export interface ClassScopeExtension extends Extension {
  /** `'class-scope'`. */
  readonly kind: "class-scope";
  /** The class scope. */
  readonly classScope: ClassScope;
}
