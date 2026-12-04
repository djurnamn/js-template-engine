import type {
  Attributes,
  ClassScope,
  ClassScopeExtension,
  ClassScopeLink,
  Extension,
  ScopedStylesheet,
  StylesheetLanguageExtension,
  StylesheetNames,
  StylesheetSourceSyntax,
  StylesheetWriter,
  UncertainSelector,
  TargetStylesheetLinks,
  Warning,
} from "@js-template-engine/types";

import { classStringLiteral } from "../class-list";
import { conditionsAreExclusive } from "../condition-exclusivity";
import type { ResolvedClassScope, ResolvedClassScopeLink } from "../extension";
import type { NormalizedComponent } from "../normalize";
import { classExpressions, normalizeClassList } from "../normalize";
import { visitElements, visitNodes } from "../traverse";
import { stylesheetOf } from "./styles";
import { stylesheetToolsFor } from "./stylesheet-tools";
import { planTargets, type TargetPlan } from "./targeting";
import { CSS_WRITER } from "./writers/css";
import {
  splitSelectorList,
  hasAmpersand,
  replaceAmpersands,
} from "./writers/style-keys";
import { stylesheetWriterFor } from "./writers/stylesheet-writer";

/** The scope that leaves every class a page-global name. */
export const GLOBAL_CLASS_SCOPE: ClassScope = {
  name: "global",
  links: [],
  stylesheetFileName: (name, fileExtension) => `${name}.${fileExtension}`,
  importSpecifier: (name, fileExtension) => `./${name}.${fileExtension}`,
  lookup: (_binding, className) => classStringLiteral(className),
  scopedClasses: () => new Set(),
};

/** The global scope as a build resolves it: a plain stylesheet link. */
export const GLOBAL_RESOLVED_CLASS_SCOPE: ResolvedClassScope = {
  scope: GLOBAL_CLASS_SCOPE,
  link: { kind: "stylesheet" },
};

/**
 * Returns true when an extension is a class scope extension: one whose
 * `kind` is `'class-scope'` and that carries a class scope.
 *
 * @param extension - The extension to check.
 * @returns Whether the extension is a class scope extension.
 */
export function isClassScopeExtension(
  extension: Extension,
): extension is ClassScopeExtension {
  const candidate = extension as Partial<ClassScopeExtension>;
  return (
    candidate.kind === "class-scope" &&
    typeof candidate.classScope === "object" &&
    candidate.classScope !== null
  );
}

/**
 * The link a class scope is read through in one target: the first of the
 * scope's links the target declares, with what the target says of it. A
 * scope with no links, and a build with no scope, is linked as a plain
 * stylesheet.
 *
 * @param scope - The class scope.
 * @param target - The links the build's target declares; none for the html
 *   target.
 * @returns The link, or `undefined` when the target declares none of the
 *   scope's.
 *
 * @example
 * classScopeLinkFor(scope, { binding: ['separate-file'] });
 * // { kind: 'binding', form: 'default', name: 'styles' }
 */
export function classScopeLinkFor(
  scope: ClassScope,
  target: TargetStylesheetLinks | undefined,
): ResolvedClassScopeLink | undefined {
  if (scope.links.length === 0) {
    return { kind: "stylesheet" };
  }
  for (const link of scope.links) {
    if (link.kind === "binding") {
      if (target?.binding !== undefined && target.binding.length > 0) {
        return link;
      }
    } else {
      const block = target?.scopedBlocks?.[link.block];
      if (block !== undefined && block.placements.length > 0) {
        return {
          kind: "scoped-block",
          attribute: block.attribute,
          binding: block.binding,
        };
      }
    }
  }
  return undefined;
}

/**
 * The placements under which a target writes one of a class scope's links.
 *
 * @param link - The scope's link.
 * @param target - The links the build's target declares.
 * @returns The placements; none when the target does not declare the link.
 */
export function classScopeLinkPlacements(
  link: ClassScopeLink,
  target: TargetStylesheetLinks | undefined,
): readonly string[] {
  return link.kind === "binding"
    ? (target?.binding ?? [])
    : (target?.scopedBlocks?.[link.block]?.placements ?? []);
}

/**
 * A class scope as a build with no target declarations resolves it: read
 * through its first binding link, or its first link of any kind written
 * under the names it gives. For a caller that holds a scope and no target,
 * such as a tool describing a kit.
 *
 * @param extension - The class scope extension, or the stylesheet language
 *   extension that brings a scope; `undefined` for the global scope.
 * @returns The resolved scope.
 *
 * @example
 * resolvedClassScopeOf(undefined).link; // { kind: 'stylesheet' }
 */
export function resolvedClassScopeOf(
  extension: ClassScopeExtension | StylesheetLanguageExtension | undefined,
): ResolvedClassScope {
  const scope = extension?.classScope;
  if (scope === undefined) {
    return GLOBAL_RESOLVED_CLASS_SCOPE;
  }
  const binding = scope.links.find((link) => link.kind === "binding");
  return {
    scope,
    link: binding ?? { kind: "stylesheet" },
    ...(extension !== undefined && "writer" in extension
      ? { language: extension.writer.language }
      : {}),
  };
}

/**
 * The classes a stylesheet's rules name, in the stylesheet's order: the
 * classes a class scope makes local.
 *
 * @param css - The stylesheet.
 * @returns The class names, unescaped.
 *
 * @example
 * [...stylesheetClassNames('.card { color: red; } .card.is-open { color: blue; }')];
 * // ['card', 'is-open']
 */
export function stylesheetClassNames(css: string): ReadonlySet<string> {
  return readStylesheetNames(css).classes;
}

/**
 * The name of a component's separate stylesheet file, as the class scope
 * names it in the language's extension.
 *
 * @param name - The component's name.
 * @param styling - The build's resolved `styling` options; or its language
 *   by name and its class scope.
 * @returns The file name, without a directory.
 *
 * @example
 * stylesheetFileName('Button', options.styling); // 'Button.module.css'
 * stylesheetFileName('Button', {}); // 'Button.css'
 */
export function stylesheetFileName(
  name: string,
  styling: {
    writer?: StylesheetWriter;
    language?: string | StylesheetWriter;
    classScope?: ResolvedClassScope;
  },
): string {
  const { fileExtension } = stylesheetWriterFor(
    styling.writer ?? styling.language,
  );
  return (styling.classScope?.scope ?? GLOBAL_CLASS_SCOPE).stylesheetFileName(
    name,
    fileExtension,
  );
}

/**
 * How a class name is written in a component: the JavaScript expression that
 * reads it from its scope, or `undefined` for a class written as the plain
 * string it is.
 */
export type ClassReference = (className: string) => string | undefined;

/** A class reference under which every class is a plain string. */
export const PLAIN_CLASS_REFERENCE: ClassReference = () => undefined;

/** One component's class scope: the scope and what it makes of the component. */
export interface ComponentClassScope {
  /** The build's class scope. */
  readonly scope: ClassScope;
  /** The component's separate stylesheet file name, `Button.module.css`. */
  readonly stylesheetFile: string;
  /** The specifier the component links that file by, `./Button.module.css`. */
  readonly importSpecifier: string;
  /**
   * What links the component to its stylesheet: `'stylesheet'`, the plain
   * link each target writes; `'binding'`, an import in the script that
   * binds a name; or `'scoped-block'`, a style block with a scope
   * attribute.
   */
  readonly link: ResolvedClassScopeLink["kind"];
  /** The binding the script imports its classes as, under a binding link. */
  readonly binding:
    | Extract<ResolvedClassScopeLink, { kind: "binding" }>
    | undefined;
  /** The style block's scope attribute and binding, under a scoped block. */
  readonly styleBlock:
    | Extract<ResolvedClassScopeLink, { kind: "scoped-block" }>
    | undefined;
  /**
   * The classes the component's own stylesheet defines and the scope makes
   * local. Every other class - a utility, a class with no rule, a consumer's
   * class, the value of a class expression - is a plain string.
   */
  readonly scopedClasses: ReadonlySet<string>;
  /**
   * The expression reading a scoped class from the binding, or `undefined`
   * for a class that stays a plain string.
   *
   * @param className - The class name.
   * @param binding - The binding the classes are read from; the link's own
   *   when omitted.
   * @returns `styles['button']`, or `undefined`.
   */
  reference(className: string, binding?: string): string | undefined;
  /**
   * The statement a script links the file with.
   *
   * @param usesBinding - Whether the component reads a class from the
   *   binding; when it reads none, the file is imported for its side effect.
   * @returns `import styles from './Button.module.css';`, `import * as
   *   styles from './Button.css';` or `import './Button.css';`.
   */
  importStatement(usesBinding: boolean): string;
}

/**
 * Resolves a component's class scope: which of its classes its own
 * stylesheet defines, and so which the scope makes local. The classes are
 * read from the stylesheet the component emits - each node's rules under
 * its selector, its nested keys (`&.is-open`, `.card--large &`), the rules
 * of its conditional attributes, the component-level style and the CSS its
 * styling extensions add - never from the node's class list.
 *
 * @param component - The normalized component, styling extensions applied.
 * @param plan - The component's selector targets.
 * @param styling - The build's resolved `styling` options: its placement,
 *   writer and class scope.
 * @returns The component's class scope.
 *
 * @example
 * const scope = resolveClassScope(component, plan, options.styling);
 * scope.stylesheetFile; // 'Button.module.css'
 * scope.reference('button--large'); // "styles['button--large']"
 * scope.reference('p-4'); // undefined
 * scope.importStatement(true); // "import styles from './Button.module.css';"
 */
export function resolveClassScope(
  component: NormalizedComponent,
  plan: TargetPlan,
  styling: ClassScopeStyling,
): ComponentClassScope {
  const { scope, link } = styling.classScope ?? GLOBAL_RESOLVED_CLASS_SCOPE;
  const { fileExtension } = stylesheetWriterFor(
    styling.writer ?? styling.language,
  );
  const scopedClasses =
    link.kind === "stylesheet"
      ? new Set<string>()
      : scope.scopedClasses(scopedStylesheet(component, plan, styling));
  const importSpecifier = scope.importSpecifier(component.name, fileExtension);
  const binding = link.kind === "binding" ? link : undefined;
  const bindingName =
    link.kind === "binding"
      ? link.name
      : link.kind === "scoped-block"
        ? link.binding
        : undefined;
  return {
    scope,
    stylesheetFile: scope.stylesheetFileName(component.name, fileExtension),
    importSpecifier,
    link: link.kind,
    binding,
    styleBlock: link.kind === "scoped-block" ? link : undefined,
    scopedClasses,
    reference: (className, name = bindingName) =>
      name !== undefined && scopedClasses.has(className)
        ? scope.lookup(name, className, scopedClasses)
        : undefined,
    importStatement: (usesBinding) =>
      binding === undefined || !usesBinding
        ? `import '${importSpecifier}';`
        : binding.form === "default"
          ? `import ${binding.name} from '${importSpecifier}';`
          : `import * as ${binding.name} from '${importSpecifier}';`,
  };
}

/** The styling options a component's class scope is resolved from. */
export interface ClassScopeStyling {
  /** The stylesheet placement. */
  placement: string;
  /** The stylesheet writer; read ahead of `language`. */
  writer?: StylesheetWriter;
  /**
   * The stylesheet language's name, for a caller that holds no writer;
   * `'css'` when both are omitted.
   */
  language?: string | StylesheetWriter;
  /** The class scope, as the build resolved it; the global one when omitted. */
  classScope?: ResolvedClassScope;
}

/**
 * The stylesheet a component's scoped classes are read from. Where the
 * writer's stylesheet is source its language's own build still expands
 * (its `unresolvedSource`), that is the stylesheet as the writer emits it,
 * read in that source's syntax. Otherwise it is the flat CSS, which every
 * other writer's output compiles to rule for rule.
 */
function scopedStylesheet(
  component: NormalizedComponent,
  plan: TargetPlan,
  styling: ClassScopeStyling,
): ScopedStylesheet {
  const writer = stylesheetWriterFor(styling.writer ?? styling.language);
  const syntax = writer.unresolvedSource;
  const stylesheet = stylesheetOf(component, plan, styling.placement, {
    classScope: styling.classScope,
  });
  const emitting = syntax === undefined ? CSS_WRITER : writer;
  const source = emitting.write(
    stylesheet,
    stylesheetToolsFor(stylesheet.resolvedAtRules, emitting.passesThrough),
  );
  let names: StylesheetNames | undefined;
  return {
    source,
    resolved: syntax === undefined,
    names: () => {
      names ??= readStylesheetNames(source, syntax);
      return names;
    },
  };
}

/**
 * A run of a class list: consecutive plain classes joined with spaces, or
 * one class read through its reference.
 */
export type ClassRun =
  | { readonly kind: "plain"; readonly text: string }
  | { readonly kind: "reference"; readonly expression: string };

/**
 * Splits a class list into runs, in order: each referenced class on its
 * own, the plain classes between them joined with spaces.
 *
 * @param classes - The class names.
 * @param reference - How each class is written.
 * @returns The runs.
 *
 * @example
 * classRuns(['button', 'p-4', 'm-2'], (name) => name === 'button' ? 'styles.button' : undefined);
 * // [{ kind: 'reference', expression: 'styles.button' }, { kind: 'plain', text: 'p-4 m-2' }]
 */
export function classRuns(
  classes: readonly string[],
  reference: ClassReference,
): ClassRun[] {
  const runs: ClassRun[] = [];
  for (const className of classes) {
    const expression = reference(className);
    const last = runs[runs.length - 1];
    if (expression !== undefined) {
      runs.push({ kind: "reference", expression });
    } else if (last?.kind === "plain") {
      runs[runs.length - 1] = {
        kind: "plain",
        text: `${last.text} ${className}`,
      };
    } else {
      runs.push({ kind: "plain", text: className });
    }
  }
  return runs;
}

/**
 * Whether any class of a list is read through its reference.
 *
 * @param classes - The class names.
 * @param reference - How each class is written.
 * @returns `true` when at least one class is not a plain string.
 */
export function referencesClass(
  classes: readonly string[],
  reference: ClassReference,
): boolean {
  return classes.some((className) => reference(className) !== undefined);
}

/**
 * A class list as one JavaScript string expression: a string literal when
 * every class is plain, otherwise the referenced classes and the plain text
 * between them joined with `+`, the separating spaces kept in the literals.
 *
 * @param classes - The class names, at least one.
 * @param reference - How each class is written.
 * @param options - `leadingSpace` starts the value with a space, for a list
 *   joined after another; `allowDoubleQuote` (default `true`) permits a
 *   double-quoted literal.
 * @returns The expression.
 *
 * @example
 * classListExpression(['button', 'p-4'], reference); // "styles.button + ' p-4'"
 * classListExpression(['button--large'], reference, { leadingSpace: true });
 * // "' ' + styles['button--large']"
 * classListExpression(['p-4', 'm-2'], reference); // "'p-4 m-2'"
 */
export function classListExpression(
  classes: readonly string[],
  reference: ClassReference,
  options: { leadingSpace?: boolean; allowDoubleQuote?: boolean } = {},
): string {
  const literal = (text: string): string =>
    classStringLiteral(text, { allowDoubleQuote: options.allowDoubleQuote });
  const terms: string[] = [];
  let pending = options.leadingSpace === true ? " " : "";
  classRuns(classes, reference).forEach((run, index) => {
    if (index > 0) {
      pending += " ";
    }
    if (run.kind === "plain") {
      pending += run.text;
      return;
    }
    if (pending !== "") {
      terms.push(literal(pending));
      pending = "";
    }
    terms.push(run.expression);
  });
  if (pending !== "" || terms.length === 0) {
    terms.push(literal(pending));
  }
  return terms.join(" + ");
}

/**
 * The names a stylesheet's rules use that a class scope makes local: the
 * classes and ids of its selectors, its `@keyframes`, the animation names
 * its declarations read, and the selectors whose classes cannot be read
 * ahead of the stylesheet's build.
 *
 * @param css - The stylesheet.
 * @param syntax - What the stylesheet's language adds to CSS; plain CSS
 *   when omitted.
 * @returns The names.
 *
 * @example
 * stylesheetNames('.card { animation: spin 1s; }').animations; // Set { 'spin' }
 */
export function stylesheetNames(
  css: string,
  syntax?: StylesheetSourceSyntax,
): StylesheetNames {
  return readStylesheetNames(css, syntax);
}

/** The at-rules whose blocks hold no style rules to read classes from. */
const RULELESS_AT_RULE =
  /^@(?:[\w-]*keyframes|font-face|property|counter-style|font-feature-values|font-palette-values|page|position-try|view-transition)\b/;

/**
 * The statement at-rules of CSS that write nothing into the rule they
 * stand in.
 */
const SILENT_STATEMENT = /^@(?:import|charset|namespace)\b/;

/** What a stylesheet's names are collected into. */
interface CollectedNames extends StylesheetNames {
  classes: Set<string>;
  ids: Set<string>;
  keyframes: Set<string>;
  animations: Set<string>;
  uncertain: UncertainSelector[];
}

/**
 * Reads the names a stylesheet's rules use: the classes and ids of its
 * selectors, its `@keyframes` and the animation names its declarations
 * read. Nested rules are resolved against their parent as text (`&--large`
 * under `.button` names `button--large`; a rule with no `&` is a
 * descendant), and a rule's own classes count once the rule holds a
 * declaration or a statement a build expands in it (`@include`, `@apply`),
 * since a rule holding only other rules builds to none of its own. The classes of a `@scope` prelude count too.
 *
 * A class inside `:global(...)` or after a bare `:global`, an attribute
 * selector or a string names nothing, and neither does anything inside
 * `@keyframes` and the other at-rules that hold no style rules.
 *
 * The stylesheet is read as CSS, with what its language's `syntax` adds: a
 * selector holding the language's interpolation, or lying inside a block
 * the language writes only where something else decides, is not certain to
 * be built under the name read, so its classes are left out and the
 * selector is listed as `uncertain`. The reading is tolerant: text it
 * cannot place is skipped, never an error.
 */
function readStylesheetNames(
  css: string,
  syntax: StylesheetSourceSyntax = {},
): StylesheetNames {
  const names: CollectedNames = {
    classes: new Set(),
    ids: new Set(),
    keyframes: new Set(),
    animations: new Set(),
    uncertain: [],
  };
  // The open blocks: for a rule the selectors `&` denotes inside it, whether
  // the block holds style rules at all, whether it is certain to be built,
  // and whether the rule's own names are counted already.
  interface Block {
    selectors?: string[];
    rules: boolean;
    certain: boolean;
    counted: boolean;
  }
  const blocks: Block[] = [];
  const parentsOf = (): string[] => {
    for (let index = blocks.length - 1; index >= 0; index -= 1) {
      const selectors = blocks[index].selectors;
      if (selectors !== undefined) return selectors;
    }
    return [];
  };
  const count = (selectors: readonly string[]): void => {
    for (const selector of selectors) {
      const text = localPart(selector).replace(/\[[^\]]*\]/g, "[]");
      for (const className of namesAfter(".", text)) {
        names.classes.add(className);
      }
      for (const id of namesAfter("#", text)) {
        names.ids.add(id);
      }
    }
  };
  // Something the nearest enclosing rule builds to: its names count.
  const content = (): void => {
    for (let index = blocks.length - 1; index >= 0; index -= 1) {
      const block = blocks[index];
      if (!block.rules || !block.certain) return;
      if (block.selectors === undefined) continue;
      if (block.certain && !block.counted) {
        block.counted = true;
        count(block.selectors);
      }
      return;
    }
  };
  const statement = (text: string): void => {
    const trimmed = text.trim();
    if (trimmed === "" || blocks.length === 0) {
      return;
    }
    if (trimmed.startsWith("@")) {
      // A statement a build expands in the rule (`@apply`) is something
      // the rule builds to; one that writes nothing is not.
      if (
        !SILENT_STATEMENT.test(trimmed) &&
        syntax.silentStatements?.test(trimmed) !== true
      ) {
        content();
      }
      return;
    }
    if (syntax.variableDeclaration?.test(trimmed) === true) {
      return;
    }
    content();
    const match = /^(animation(?:-name)?)\s*:([\s\S]*)$/i.exec(trimmed);
    if (match !== null) {
      for (const name of animationNamesOf(match[2])) {
        names.animations.add(name);
      }
    }
  };
  let buffer = "";
  let depth = 0;
  let index = 0;
  while (index < css.length) {
    const character = css[index];
    const next = css[index + 1];
    if (character === "/" && next === "*") {
      const end = css.indexOf("*/", index + 2);
      index = end === -1 ? css.length : end + 2;
      continue;
    }
    if (
      syntax.lineComments === true &&
      character === "/" &&
      next === "/" &&
      depth === 0
    ) {
      const end = css.indexOf("\n", index);
      index = end === -1 ? css.length : end;
      continue;
    }
    if (character === '"' || character === "'") {
      let end = index + 1;
      while (end < css.length && css[end] !== character) {
        end += css[end] === "\\" ? 2 : 1;
      }
      // A string names no class; a placeholder keeps the selector's shape.
      buffer += '""';
      index = end + 1;
      continue;
    }
    if (character === "\\") {
      buffer += css.slice(index, index + 2);
      index += 2;
      continue;
    }
    if (
      syntax.interpolation !== undefined &&
      css.startsWith(syntax.interpolation.open, index)
    ) {
      // Interpolation: kept as a marker, its value unknown.
      const end = css.indexOf(syntax.interpolation.close, index);
      buffer += INTERPOLATION;
      index = end === -1 ? css.length : end + syntax.interpolation.close.length;
      continue;
    }
    index += 1;
    if (character === "(" || character === "[") depth += 1;
    else if (character === ")" || character === "]") depth -= 1;
    if (depth > 0) {
      buffer += character;
      continue;
    }
    if (character === "{") {
      const prelude = buffer.trim();
      buffer = "";
      const parent = blocks[blocks.length - 1];
      const certain = parent?.certain ?? true;
      const keyframes = /^@(?:-[a-z]+-)?keyframes\s+([^\s{]+)/.exec(prelude);
      if (keyframes !== null) {
        names.keyframes.add(keyframes[1]);
      }
      if (parent !== undefined && !parent.rules) {
        blocks.push({ rules: false, certain, counted: true });
      } else if (prelude.startsWith("@")) {
        if (syntax.expandedAtRules?.test(prelude) === true) {
          content();
        }
        if (certain && /^@scope\b/.test(prelude)) {
          count(
            prelude.includes(INTERPOLATION)
              ? []
              : [prelude.slice("@scope".length)],
          );
        }
        blocks.push({
          rules:
            !RULELESS_AT_RULE.test(prelude) &&
            syntax.rulelessAtRules?.test(prelude) !== true,
          certain:
            certain &&
            syntax.conditionalAtRules?.pattern.test(prelude) !== true,
          counted: true,
        });
      } else {
        const selectors = resolveSelectors(prelude, parentsOf());
        const interpolated = selectors.some((selector) =>
          selector.includes(INTERPOLATION),
        );
        if (interpolated || !certain) {
          for (const selector of selectors) {
            names.uncertain.push(
              uncertainSelector(
                selector,
                (selector.includes(INTERPOLATION)
                  ? syntax.interpolation?.description
                  : syntax.conditionalAtRules?.description) ?? "",
                syntax,
              ),
            );
          }
        }
        blocks.push({
          selectors,
          rules: true,
          certain: certain && !interpolated,
          counted: false,
        });
      }
    } else if (character === "}") {
      statement(buffer);
      blocks.pop();
      buffer = "";
    } else if (character === ";") {
      statement(buffer);
      buffer = "";
    } else {
      buffer += character;
    }
  }
  return names;
}

/**
 * What a language's interpolation is read as inside a selector: one
 * character no stylesheet writes, which stands where a name's unknown part
 * is.
 */
const INTERPOLATION = "\uE000";

/**
 * A rule's selectors resolved against its parent rule's as text: each `&`
 * replaced by each parent selector, and a selector with no `&` written as
 * the parent's descendant.
 */
function resolveSelectors(prelude: string, parents: string[]): string[] {
  return splitSelectorList(prelude).flatMap((selector) =>
    parents.length === 0
      ? [selector]
      : parents.map((parent) =>
          hasAmpersand(selector)
            ? replaceAmpersands(selector, parent)
            : `${parent} ${selector}`,
        ),
  );
}

/** Describes a selector whose built class names the engine cannot read. */
function uncertainSelector(
  selector: string,
  description: string,
  syntax: StylesheetSourceSyntax,
): UncertainSelector {
  const text = localPart(selector).replace(/\[[^\]]*\]/g, "[]");
  const patterns = [...text.matchAll(/\.((?:\\.|[\w\u0080-￿-])+)/g)]
    .map((match) => match[1])
    .map(
      (name) =>
        new RegExp(
          `^${name
            .split(INTERPOLATION)
            .map((part) =>
              part
                .replace(/\\(.)/g, "$1")
                .replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
            )
            .join(".+")}$`,
        ),
    );
  return {
    // The selector as its source writes it, the interpolation elided.
    selector: selector
      .split(INTERPOLATION)
      .join(
        `${syntax.interpolation?.open ?? ""}...${syntax.interpolation?.close ?? ""}`,
      ),
    description,
    matches: (className) => patterns.some((pattern) => pattern.test(className)),
  };
}

/**
 * The names a selector writes after a marker: its classes after `.`, its
 * ids after `#`, unescaped. A name holding interpolation is left out.
 */
function namesAfter(marker: "." | "#", selector: string): string[] {
  const pattern = new RegExp(
    `\\${marker}((?:\\\\[0-9a-fA-F]{1,6}\\s?|\\\\.|[\\w\\u0080-\\uffff-])+)`,
    "g",
  );
  return [...selector.matchAll(pattern)]
    .filter(
      (match) =>
        !/^(?:\d|-\d)/.test(match[1]) && !match[1].includes(INTERPOLATION),
    )
    .map((match) => unescapeCssIdentifier(match[1]));
}

/**
 * A CSS identifier as the name it stands for: a hexadecimal escape
 * (`\31 0` is `10`, the space ending the escape) as its character, and any
 * other escaped character as itself (`sm\:p-4` is `sm:p-4`).
 *
 * @param identifier - The identifier as a stylesheet writes it.
 * @returns The name.
 *
 * @example
 * unescapeCssIdentifier('sm\\:p-4'); // 'sm:p-4'
 * unescapeCssIdentifier('\\31 0'); // '10'
 */
export function unescapeCssIdentifier(identifier: string): string {
  return identifier.replace(
    /\\(?:([0-9a-fA-F]{1,6})\s?|([\s\S]))/g,
    (_match, hexadecimal: string | undefined, character: string) =>
      hexadecimal === undefined
        ? character
        : String.fromCodePoint(Number.parseInt(hexadecimal, 16)),
  );
}

/** The words of an `animation` value that are not the animation's name. */
const ANIMATION_KEYWORDS = new Set([
  "none",
  "initial",
  "inherit",
  "unset",
  "revert",
  "revert-layer",
  "linear",
  "ease",
  "ease-in",
  "ease-out",
  "ease-in-out",
  "step-start",
  "step-end",
  "infinite",
  "normal",
  "reverse",
  "alternate",
  "alternate-reverse",
  "forwards",
  "backwards",
  "both",
  "running",
  "paused",
  "auto",
  "!important",
]);

/**
 * The animation names an `animation` or `animation-name` value reads: of
 * each comma-separated animation, the first word that is no keyword, number,
 * duration or function. An animation holding a function or a variable whose
 * value could be the name gives none.
 */
function animationNamesOf(value: string): string[] {
  const names: string[] = [];
  for (const animation of splitSelectorList(value)) {
    if (/\bvar\(|[$@#"]/.test(animation)) {
      continue;
    }
    const name = animation
      .replace(/[\w-]+\([^)]*\)/g, " ")
      .split(/\s+/)
      .find(
        (word) =>
          word !== "" &&
          !/^[\d.+-]/.test(word) &&
          !ANIMATION_KEYWORDS.has(word.toLowerCase()),
      );
    if (name !== undefined) {
      names.push(name);
    }
  }
  return names;
}

/**
 * The part of a selector whose classes are local: without each
 * `:global(...)`, without what follows a bare `:global` up to a bare
 * `:local` (the form that switches the rest of the selector), and with a
 * `:local(...)` read as its content.
 */
function localPart(selector: string): string {
  let result = "";
  let local = true;
  let index = 0;
  while (index < selector.length) {
    const scoped = /^:(global|local)\b/.exec(selector.slice(index));
    if (scoped === null) {
      if (local) result += selector[index];
      index += 1;
      continue;
    }
    index += scoped[0].length;
    if (selector[index] !== "(") {
      local = scoped[1] === "local";
      continue;
    }
    const start = index + 1;
    let depth = 0;
    do {
      if (selector[index] === "(") depth += 1;
      else if (selector[index] === ")") depth -= 1;
      index += 1;
    } while (depth > 0 && index < selector.length);
    if (scoped[1] === "local" && local) {
      result += selector.slice(start, index - 1);
    }
  }
  return result;
}

/**
 * Tells which classes one element of a component can carry at once: some
 * node carries both, and not as two arms whose conditions exclude each
 * other. Read from each node's static classes, the classes its selector
 * gives it and the classes of its conditional attributes.
 *
 * @param component - The normalized component, styling extensions applied.
 * @returns A function answering for two class names; `false` only when
 *   nodes carry both and none carries the two together.
 *
 * @example
 * const together = classesCarriedTogether(component);
 * together('button', 'button--large'); // true
 * together('button--small', 'button--large'); // false: two values of one prop
 *
 * Two conditions exclude each other only where
 * {@link conditionsAreExclusive} can prove it.
 */
export function classesCarriedTogether(
  component: NormalizedComponent,
): (first: string, second: string) => boolean {
  const carriers: Map<string, (string | undefined)[]>[] = [];
  visitElements(component.children, (element) => {
    const own = new Map<string, (string | undefined)[]>();
    const carry = (className: string, condition?: string): void => {
      own.set(className, [...(own.get(className) ?? []), condition]);
    };
    for (const list of classValuesOf(element.attributes?.class, {
      extensions: element.extensions,
    })) {
      normalizeClassList(list).forEach((className) => carry(className));
    }
    for (const conditional of element.conditionalAttributes ?? []) {
      for (const list of classValuesOf(conditional.attributes.class, {})) {
        normalizeClassList(list).forEach((className) =>
          carry(className, conditional.condition),
        );
      }
    }
    for (const className of component.selectorClasses?.get(element) ?? []) {
      carry(className);
    }
    carriers.push(own);
  });
  // A class no node carries is set from outside the component (an ancestor's
  // class, a state a script toggles), so it can meet any other.
  const carried = (className: string): boolean =>
    carriers.some((own) => own.has(className));
  return (first, second) =>
    first === second ||
    !carried(first) ||
    !carried(second) ||
    carriers.some((own) =>
      (own.get(first) ?? []).some((firstCondition) =>
        (own.get(second) ?? []).some(
          (secondCondition) =>
            firstCondition === undefined ||
            secondCondition === undefined ||
            !conditionsAreExclusive(firstCondition, secondCondition),
        ),
      ),
    );
}

/**
 * Warns about what a component's class scope cannot keep working: the
 * scope's own warnings ({@link ClassScope.warnings}), and a string literal
 * inside a class expression that names a scoped class, which the expression
 * yields as plain text while the stylesheet's rule goes by the scope's name
 * for it.
 *
 * @param component - The normalized component, styling extensions applied.
 * @param styling - The build's resolved `styling` options: its placement,
 *   writer and class scope.
 * @param rootPath - The path of the component's children: `children`, or
 *   `''` for a node-array template.
 * @returns The warnings; none under a scope that leaves names global.
 *
 * @example
 * collectClassScopeWarnings(component, options.styling);
 * // [{ message: "The class 'theme-dark' is named by the stylesheet of 'Card' ..." }]
 */
export function collectClassScopeWarnings(
  component: NormalizedComponent,
  styling: ClassScopeStyling,
  rootPath = "children",
): Warning[] {
  const resolved = styling.classScope ?? GLOBAL_RESOLVED_CLASS_SCOPE;
  const { scope } = resolved;
  if (resolved.link.kind === "stylesheet") {
    return [];
  }
  const plan = planTargets(
    component.children,
    styling.placement,
    undefined,
    component.selectorClasses,
    component.name,
  );
  const stylesheet = scopedStylesheet(component, plan, styling);
  const scoped = scope.scopedClasses(stylesheet);
  const carried = new Set<string>();
  const warnings: Warning[] = [];
  visitElements(component.children, (element) => {
    for (const list of classValuesOf(element.attributes?.class, element)) {
      for (const className of normalizeClassList(list)) {
        carried.add(className);
      }
    }
    for (const className of component.selectorClasses?.get(element) ?? []) {
      carried.add(className);
    }
  });
  visitNodes(component.children, rootPath, (node, path) => {
    if (node.type !== "element") {
      return;
    }
    const literals = new Set<string>();
    for (const list of classValuesOf(node.attributes?.class, node)) {
      for (const expression of classExpressions(list)) {
        for (const className of stringLiteralWords(expression)) {
          if (scoped.has(className)) literals.add(className);
        }
      }
    }
    for (const className of literals) {
      warnings.push({
        message:
          `A class expression here yields '${className}' as plain text, and the stylesheet of '${component.name}' defines that class, ` +
          `which the ${describeClassScope(resolved)} makes local, so the expression's value does not match its rule. ` +
          `Carry the class as a conditional class (conditionalAttributes), which is read from the stylesheet, or keep it global by writing ':global(.${className})' in the style key`,
        nodePath: `${path}.attributes.class`,
      });
    }
  });
  return [
    ...(scope.warnings?.({
      componentName: component.name,
      stylesheet,
      carriedClasses: carried,
    }) ?? []),
    ...warnings,
  ];
}

/**
 * How a message names a build's class scope: by the stylesheet language
 * that brings it, otherwise by its own name.
 *
 * @param classScope - The class scope, as the build resolved it.
 * @returns `'module' class scope`, or `'vanilla-extract' styling language`.
 */
export function describeClassScope(classScope: ResolvedClassScope): string {
  return classScope.language === undefined
    ? `'${classScope.scope.name}' class scope`
    : `'${classScope.language}' styling language`;
}

/**
 * Every `class` value an element carries: its own, its conditional
 * attributes' and each extension override's.
 */
function classValuesOf(
  own: Attributes["class"] | undefined,
  element: {
    conditionalAttributes?: readonly { attributes: Attributes }[];
    extensions?: Readonly<Record<string, unknown>>;
  },
): Attributes["class"][] {
  const values: unknown[] = [
    own,
    ...(element.conditionalAttributes ?? []).map(
      (conditional) => conditional.attributes.class,
    ),
    ...Object.values(element.extensions ?? {}).map(
      (override) =>
        (override as { attributes?: { class?: unknown } } | undefined)
          ?.attributes?.class,
    ),
  ];
  return values.filter(
    (value): value is Attributes["class"] =>
      typeof value === "string" ||
      Array.isArray(value) ||
      (typeof value === "object" && value !== null),
  );
}

/** The whitespace-separated words of an expression's string literals. */
function stringLiteralWords(expression: string): string[] {
  const words: string[] = [];
  const literal =
    /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\$]|\\.)*)`/g;
  for (const match of expression.matchAll(literal)) {
    words.push(
      ...(match[1] ?? match[2] ?? match[3] ?? "").split(/\s+/).filter(Boolean),
    );
  }
  return words;
}
