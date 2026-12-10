import type {
  ConditionalAttributes,
  ElementNode,
  NestedSelectorBlock,
  NestedStyleObject,
  OutputFile,
  StyleLayer,
  Stylesheet,
  StylesheetRule,
  StylesheetWriter,
  Warning,
} from "@js-template-engine/types";

import { staticTagOf } from "../dynamic-tag";
import { isExpressionBinding } from "../expression-binding";
import type { ResolvedClassScope } from "../extension";
import type { NormalizedComponent } from "../normalize";
import { normalizeClassList } from "../normalize";
import { resolveStylesheetTokens } from "../naming-tokens";
import { selfCompoundClassesOf } from "../self-compound-class";
import {
  deprecatedStatementAtRule,
  transitionResolvedAtRules,
} from "../sass-transition";
import { visitElements, visitNodes } from "../traverse";
import {
  classesCarriedTogether,
  stylesheetClassNames,
  stylesheetFileName,
} from "./class-scope";
import {
  canonicalDeclarations,
  ruleEntries,
  stylesheetToolsFor,
  type RuleEntry,
} from "./stylesheet-tools";
import {
  hasClaimedKeys,
  hasNestedSelectors,
  hasStatements,
  planTargets,
  type TargetPlan,
} from "./targeting";
import { CSS_WRITER, serializeRules } from "./writers/css";
import { splitSelectorList, toKebabCaseProperty } from "./writers/style-keys";
import { stylesheetWriterFor } from "./writers/stylesheet-writer";

export { serializeRules } from "./writers/css";
export {
  LAYER_ORDER_MODULE_FILE,
  serializeRulesScss,
} from "../sass-transition";
export { isSelfKey, toKebabCaseProperty } from "./writers/style-keys";

/**
 * What a component's stylesheet is collected for: the writer of the build's
 * stylesheet language, its cascade layer and its class scope. A build's
 * resolved `styling` options are one.
 */
export interface StylesheetBuild {
  /** The stylesheet writer. */
  readonly writer: StylesheetWriter;
  /** The cascade layer the rules are wrapped in. */
  readonly layer?: StyleLayer;
  /** The class scope, as the build resolved it. */
  readonly classScope?: ResolvedClassScope;
}

/** Whether a `collectCss` argument is a {@link StylesheetBuild}. */
function isStylesheetBuild(
  value: string | StylesheetWriter | StylesheetBuild | undefined,
): value is StylesheetBuild {
  return typeof value === "object" && "writer" in value;
}

/**
 * Collects a component's stylesheet and writes it in the build's language:
 * the component-level style first, then element style rules in document
 * order, then rules carried by conditional attributes (hung on their first
 * conditional class). Returns an empty string when there is nothing to
 * emit.
 *
 * Under the `inline` stylesheet placement, element styles consisting solely of
 * plain properties render as `style` attributes instead and are skipped
 * here; styles with nested selectors always require a stylesheet.
 *
 * Two nodes sharing a selector class (one BEM element on two nodes) with
 * the same style give identical rules, and each rule is emitted once, at
 * its last node's place, where the cascade reads it; declarations in
 * another order count as the same rule. A rule inside `@layer` is never
 * merged. Nodes giving one selector different declarations keep their own
 * rules, and {@link collectSharedSelectorWarnings} warns about them.
 *
 * The rules are handed to the build's stylesheet writer as a list (see
 * {@link stylesheetOf}), which writes the file's content from it.
 *
 * A `layer` wraps the collected rules in `@layer <name> { ... }` (and
 * declares the layer order ahead of it), so every target's stylesheet holds
 * the same cascade position. The CSS that styling extensions add once per
 * component (`contributedCss`) comes last, outside the layer, and is left
 * out under the `inline` placement, which must not gain a stylesheet for
 * it.
 *
 * @param component - The normalized component, styling extensions applied.
 * @param plan - The component's selector targets.
 * @param placement - The stylesheet placement.
 * @param build - The build's resolved `styling` options, which carry its
 *   writer, layer and class scope; or a writer, or the name of a language
 *   (`'css'` when omitted).
 * @param layer - The cascade layer, beside a writer or a language's name.
 * @returns The stylesheet's content.
 *
 * @example
 * collectCss(component, plan, options.styling.placement, options.styling);
 */
export function collectCss(
  component: NormalizedComponent,
  plan: TargetPlan,
  placement: string,
  build: string | StylesheetWriter | StylesheetBuild = "css",
  layer?: StyleLayer,
): string {
  const resolved: StylesheetBuild = isStylesheetBuild(build)
    ? build
    : { writer: stylesheetWriterFor(build), layer };
  const stylesheet = stylesheetOf(component, plan, placement, resolved);
  return resolved.writer.write(
    stylesheet,
    stylesheetToolsFor(
      stylesheet.resolvedAtRules,
      resolved.writer.passesThrough,
    ),
  );
}

/**
 * The selector of the stylesheet rule a conditional attribute entry's style
 * is written to, under every stylesheet placement. The rule is keyed on the
 * entry's first class, unless styling recorded a selector for it: a state's
 * compound, or the marker of an entry no class of which carries the rule.
 *
 * @param component - The normalized component, styling extensions applied.
 * @param conditional - One of an element's conditional attribute entries.
 * @returns The rule's selector, or `undefined` when the entry's style is
 *   written to no rule: it has no style, an expression style, or nothing to
 *   select it by.
 *
 * @example
 * conditionalRuleSelector(component, {
 *   condition: "variant === 'secondary'",
 *   attributes: { class: 'button--secondary', style: { background: '#eee' } },
 * }); // '.button--secondary'
 */
export function conditionalRuleSelector(
  component: Pick<NormalizedComponent, "conditionalRuleSelectors">,
  conditional: ConditionalAttributes,
): string | undefined {
  const conditionalStyle = conditional.attributes.style;
  if (conditionalStyle === undefined || isExpressionBinding(conditionalStyle)) {
    return undefined;
  }
  const conditionalClasses = normalizeClassList(conditional.attributes.class);
  return (
    component.conditionalRuleSelectors?.get(conditional) ??
    (conditionalClasses.length > 0 ? `.${conditionalClasses[0]}` : undefined)
  );
}

/**
 * A component's stylesheet as a rule list, before any language is chosen:
 * what a stylesheet writer writes from.
 *
 * A `:global(...)` or `:local(...)` wrapper in a selector key is unwrapped
 * where nothing reads it: the class scope renames no class and no framework
 * scopes the stylesheet (the component's `stylesheetScoped`). Otherwise it
 * is left for the scope's build or the framework's.
 *
 * @param component - The normalized component, styling extensions applied.
 * @param plan - The component's selector targets.
 * @param placement - The stylesheet placement.
 * @param build - The cascade layer and class scope.
 * @returns The stylesheet.
 */
export function stylesheetOf(
  component: NormalizedComponent,
  plan: TargetPlan,
  placement: string,
  build: Pick<StylesheetBuild, "layer" | "classScope"> = {},
): Stylesheet {
  // A scope wrapper keeps its place where something downstream reads it: a
  // class scope that renames classes, or a framework that scopes the
  // stylesheet the target writes.
  const readsScopeWrappers =
    (build.classScope !== undefined &&
      build.classScope.link.kind !== "stylesheet") ||
    component.stylesheetScoped === true;
  const styleOf = (style: NestedStyleObject): NestedStyleObject =>
    readsScopeWrappers ? style : withoutScopeWrappers(style);
  const rules: StylesheetRule[] = [];
  const resolvedAtRules =
    component.resolvedAtRules ?? transitionResolvedAtRules();
  let together: ((first: string, second: string) => boolean) | undefined;
  visitElements(component.children, (element) => {
    const style = element.attributes?.style;
    // A whole-object `$expression` may sit beside static / nested keys; the
    // serializers skip the `$expression` key, so a mixed node still emits
    // its stylesheet rule and a pure whole-object expression emits nothing
    // (it has no selector planned, so `target` is undefined below).
    if (style !== undefined) {
      const stylesheetBound =
        placement !== "inline" ||
        hasNestedSelectors(style) ||
        hasClaimedKeys(style, resolvedAtRules) ||
        hasStatements(style);
      const target = plan.get(element);
      if (stylesheetBound && target) {
        rules.push({
          selector: target.selector,
          style: styleOf(style),
          selfCompoundClasses: selfCompoundClassesOf(component, element),
          namingTokens: component.namingTokens?.get(element),
        });
      }
    }

    for (const conditional of element.conditionalAttributes ?? []) {
      const selector = conditionalRuleSelector(component, conditional);
      if (selector !== undefined) {
        rules.push({
          selector,
          style: styleOf(conditional.attributes.style as NestedStyleObject),
          namingTokens: component.namingTokens?.get(element),
        });
      }
    }
  });

  const stylesheet: Stylesheet = {
    componentName: component.name,
    // The component-level style is the author's own text, written ahead of
    // every node-derived rule.
    ...(component.style !== undefined && component.style.trim() !== ""
      ? {
          componentStyle: resolveStylesheetTokens(
            component.style.trim(),
            component.componentNamingTokens,
          ),
        }
      : {}),
    rules,
    ...(build.layer === undefined ? {} : { layer: build.layer }),
    // Extension-contributed top-level rules (`@property` registrations)
    // follow everything, outside the layer: they take no part in the
    // cascade.
    ...(component.contributedCss === undefined || placement === "inline"
      ? {}
      : { trailingCss: component.contributedCss }),
    resolvedAtRules,
    overrides: component.extensions ?? {},
    classNames: () =>
      stylesheetClassNames(
        CSS_WRITER.write(stylesheet, stylesheetToolsFor(resolvedAtRules)),
      ),
    carriedTogether: (first, second) => {
      together ??= classesCarriedTogether(component);
      return together(first, second);
    },
  };
  return stylesheet;
}

/** A `:global` or `:local` scope wrapper, with or without its parentheses. */
const SCOPE_WRAPPER = /:(?:global|local)\b/;

/**
 * A style object whose selector keys carry no `:global(...)` or
 * `:local(...)` wrapper: each is written as its content, and a bare
 * `:global` or `:local`, which switches the rest of a selector, is left
 * out. At-rule keys and plain properties are kept as they are.
 */
function withoutScopeWrappers(style: NestedStyleObject): NestedStyleObject {
  let changed = false;
  const result: NestedStyleObject = {};
  for (const [key, value] of Object.entries(style)) {
    if (
      typeof value !== "object" ||
      value === null ||
      Array.isArray(value) ||
      isExpressionBinding(value)
    ) {
      result[key] = value;
      continue;
    }
    const inner = withoutScopeWrappers(value as NestedStyleObject);
    const unwrapped =
      key.startsWith("@") || !SCOPE_WRAPPER.test(key)
        ? key
        : unwrapScopeWrappers(key);
    changed ||= inner !== value || unwrapped !== key;
    const existing = result[unwrapped];
    result[unwrapped] = (
      unwrapped !== key &&
      typeof existing === "object" &&
      existing !== null &&
      !Array.isArray(existing)
        ? { ...existing, ...inner }
        : inner
    ) as NestedSelectorBlock;
  }
  return changed ? result : style;
}

/** A selector with each scope wrapper written as its content. */
function unwrapScopeWrappers(selector: string): string {
  let result = "";
  let index = 0;
  while (index < selector.length) {
    const wrapper = /^:(?:global|local)\b/.exec(selector.slice(index));
    if (wrapper === null) {
      result += selector[index];
      index += 1;
      continue;
    }
    index += wrapper[0].length;
    if (selector[index] !== "(") {
      // The bare form switches what follows; the space after it goes too.
      while (selector[index] === " ") index += 1;
      continue;
    }
    const start = index + 1;
    let depth = 0;
    do {
      if (selector[index] === "(") depth += 1;
      else if (selector[index] === ")") depth -= 1;
      index += 1;
    } while (depth > 0 && index < selector.length);
    result += selector.slice(start, depth === 0 ? index - 1 : index);
  }
  return result;
}

/**
 * Warns where a selector class several styled nodes share (one BEM element
 * on two nodes) makes one node's rules style another:
 *
 * - Two nodes give one stylesheet selector different declarations. Both
 *   nodes carry the class, so each node's rule for that selector styles the
 *   other too, the later winning where they set the same property. Rules
 *   are compared one by one, keyed by their resolved selector (inside its
 *   at-rules), with declarations in any order; identical rules are emitted
 *   once by {@link collectCss}. At most one warning per later node.
 * - A rule only one node gives can also match another node sharing the
 *   class: its selector is one compound (no combinator, attribute or id,
 *   no `:not()` or `:has()`) whose every class the other node carries
 *   unconditionally, such as `.table__header:first-child` or
 *   `.table__header:hover`; or it is the shared selector itself inside an
 *   at-rule (`@media` hiding one node), where both nodes style the shared
 *   selector outside at-rules. At most one warning per node giving such
 *   rules. A rule keyed on a class the other node lacks, such as a
 *   modifier only this node carries, matches this node alone and is no
 *   conflict, and a node alone in styling the shared selector at all
 *   shares it silently.
 *
 * Only nodes whose styles reach the stylesheet are compared; a node styling
 * nothing shares the class silently. Each node is named by its start tag,
 * its classes and other literal attributes (see {@link describeNode}), and
 * its path.
 *
 * @param component - The normalized component, styling extensions applied.
 * @param placement - The stylesheet placement; under `inline`, a
 *   style of plain properties renders as a `style` attribute and shares no
 *   selector.
 * @param rootPath - The path of the component's children: `children`, or
 *   `''` for a node-array template.
 * @returns The warnings, each at the `attributes.style` of the node it is
 *   about, naming the selector and the other node.
 *
 * @example
 * // Two <th> nodes, both `table__header`, one with font-weight 600, one 400:
 * collectSharedSelectorWarnings(component, 'separate-file', 'children');
 * // → one warning naming .table__header and both nodes
 */
export function collectSharedSelectorWarnings(
  component: NormalizedComponent,
  placement: string,
  rootPath: string,
): Warning[] {
  // A style a styling extension converted to classes is read as authored:
  // the same template built as a stylesheet shares its rules. The elements
  // carry their authored styles while the check runs, and get back what
  // the conversion left them.
  const converted = component.stylesBeforeConversion;
  const restored = [...(converted ?? [])].map(([element, style]) => {
    const attributes = element.attributes;
    element.attributes = { ...attributes, style };
    return (): void => {
      element.attributes = attributes;
    };
  });
  try {
    return sharedSelectorWarnings(component, placement, rootPath);
  } finally {
    restored.forEach((restore) => restore());
  }
}

/** The warnings of {@link collectSharedSelectorWarnings}, for the styles the elements carry. */
function sharedSelectorWarnings(
  component: NormalizedComponent,
  placement: string,
  rootPath: string,
): Warning[] {
  const converted = component.stylesBeforeConversion;
  const plan = planTargets(
    component.children,
    placement,
    undefined,
    component.selectorClasses,
    component.name,
  );
  const first = new Map<
    string,
    { element: ElementNode; path: string; declarations: string }
  >();
  const styled: {
    element: ElementNode;
    path: string;
    selector: string;
    entries: RuleEntry[];
  }[] = [];
  const warnings: Warning[] = [];
  visitNodes(component.children, rootPath, (node, path) => {
    if (node.type !== "element") {
      return;
    }
    const style = node.attributes?.style;
    const target = plan.get(node);
    if (
      style === undefined ||
      target === undefined ||
      target.generatedNodeValue !== undefined ||
      (placement === "inline" &&
        !hasNestedSelectors(style) &&
        !hasClaimedKeys(style) &&
        !hasStatements(style))
    ) {
      return;
    }
    const entries = serializeRules(
      target.selector,
      style,
      selfCompoundClassesOf(component, node),
      undefined,
      component.namingTokens?.get(node),
    ).flatMap(ruleEntries);
    styled.push({ element: node, path, selector: target.selector, entries });
    let warned = false;
    for (const entry of entries) {
      const declarations = canonicalDeclarations(entry.declarations);
      const earlier = first.get(entry.selector);
      if (earlier === undefined) {
        first.set(entry.selector, { element: node, path, declarations });
        continue;
      }
      if (
        warned ||
        earlier.element === node ||
        earlier.declarations === declarations
      ) {
        continue;
      }
      warned = true;
      warnings.push({
        message:
          `The ${describeNode(earlier.element)} at ${earlier.path} and the ${describeNode(node)} here both style ${entry.selector} and give it different declarations, ` +
          (converted?.has(node) === true ||
          converted?.has(earlier.element) === true
            ? "so in a stylesheet each one's rule styles the other too, while the classes their styles are converted to here stay each node's own, and the two builds differ; "
            : "so each one's rule styles the other too, the later winning where they set the same property; ") +
          "style the class on one node, or give the nodes classes of their own (a BEM modifier on one)",
        nodePath: `${path}.attributes.style`,
      });
    }
  });

  for (const own of styled) {
    const others = styled.filter(
      (other) => other !== own && other.selector === own.selector,
    );
    if (others.length === 0) {
      continue;
    }
    // Whether a node styles the shared selector itself, outside at-rules.
    const stylesBase = (node: { entries: RuleEntry[] }): boolean =>
      node.entries.some(
        (entry) =>
          entry.selector === own.selector && entry.rule === own.selector,
      );
    const leak = own.entries
      .map((entry) => ({
        entry,
        other: others.find((other) => {
          if (
            other.entries.some(
              (otherEntry) => otherEntry.selector === entry.selector,
            )
          ) {
            return false;
          }
          if (entry.rule === own.selector) {
            // The shared selector inside an at-rule (`@media` hiding one
            // node) styles every node with the class there; a node alone in
            // styling the shared selector at all shares it on purpose.
            return (
              entry.selector !== entry.rule &&
              stylesBase(own) &&
              stylesBase(other)
            );
          }
          return compoundMatches(entry.rule, other.element);
        }),
      }))
      .find(({ other }) => other !== undefined);
    if (leak?.other === undefined) {
      continue;
    }
    warnings.push({
      message:
        `The ${describeNode(own.element)} here styles ${leak.entry.selector}, which the ${describeNode(leak.other.element)} at ${leak.other.path} can also match: ` +
        "it carries every class the selector names, so the rule can style both nodes; " +
        "give this node a class of its own (a BEM modifier) and key the rule on it, or style the class on every node",
      nodePath: `${own.path}.attributes.style`,
    });
  }
  return warnings;
}

/**
 * Whether a rule's selector can match an element by the element's
 * unconditional classes alone: one selector of the list is a single
 * compound - no combinator, attribute selector, id or type selector, at its
 * top level or inside a pseudo-class's arguments, and no `:not()` or
 * `:has()` - whose every class the element carries outside its conditional
 * attributes, so a pseudo-class (`:hover`, `:first-child`) is all that
 * narrows it. A selector naming anything else counts as no match, so the
 * check stays silent wherever the rule may well miss the element.
 */
function compoundMatches(rule: string, element: ElementNode): boolean {
  const classes = new Set(normalizeClassList(element.attributes?.class));
  return splitSelectorList(rule).some((selector) => {
    if (
      !/^[.:]/.test(selector) ||
      /:(?:not|has)\(/.test(selector) ||
      /[\s>+~[#]/.test(selector)
    ) {
      return false;
    }
    const named = [...selector.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map(
      (match) => match[1],
    );
    return named.length > 0 && named.every((name) => classes.has(name));
  });
}

/**
 * A short description of an element a human can find in the template: its
 * start tag with its classes and its other literal attributes (`style`, a
 * long value and expression values left out), such as
 * `<th class="table__header" scope="row">`.
 */
function describeNode(element: ElementNode): string {
  const parts = [staticTagOf(element.tag)];
  const classes = normalizeClassList(element.attributes?.class);
  if (classes.length > 0) {
    parts.push(`class="${classes.join(" ").replace(/"/g, "&quot;")}"`);
  }
  for (const [name, value] of Object.entries(element.attributes ?? {})) {
    if (name === "class" || name === "style") {
      continue;
    }
    if (value === true) {
      parts.push(name);
    } else if (
      (typeof value === "string" && value.length <= 40) ||
      typeof value === "number"
    ) {
      parts.push(`${name}="${String(value).replace(/"/g, "&quot;")}"`);
    }
  }
  return `<${parts.join(" ")}>`;
}

/**
 * The files a component's separate stylesheet is written as: the
 * stylesheet, and the files it loads that its writer generates (see
 * {@link layerOrderModuleFiles}).
 *
 * The stylesheet's name is the class scope's for the language's extension,
 * `Chip.module.css` under a scope that names its files so.
 *
 * @param name - The component's name, which names the stylesheet.
 * @param css - The collected CSS, from {@link collectCss}.
 * @param styling - The build's resolved `styling` options; or its language
 *   by name, its layer and its class scope.
 * @returns The stylesheet first, then the files it loads.
 *
 * @example
 * stylesheetFiles('Chip', css, options.styling);
 * // [{ path: 'Chip.css', content: '...' }]
 */
export function stylesheetFiles(
  name: string,
  css: string,
  styling: StylesheetFileStyling,
): OutputFile[] {
  return [
    { path: stylesheetFileName(name, styling), content: `${css}\n` },
    ...layerOrderModuleFiles(css, styling),
  ];
}

/** What names a component's stylesheet files: a build's `styling` options. */
export interface StylesheetFileStyling {
  /** The stylesheet writer; read ahead of `language`. */
  writer?: StylesheetWriter;
  /** The stylesheet language's name, for a caller that holds no writer. */
  language?: string | StylesheetWriter;
  /** The cascade layer. */
  layer?: StyleLayer;
  /** The class scope, as the build resolved it. */
  classScope?: ResolvedClassScope;
}

/**
 * The files the collected styles load that their writer generates (its
 * `companionFiles`): a file stating the cascade layer order, under a
 * language that states it by loading one. A Vue or Svelte component that
 * keeps its styles in its own `<style>` block (the `in-file` and `inline`
 * placements) writes them beside the component file, which the block loads
 * them from.
 *
 * @param css - The collected CSS, from {@link collectCss}.
 * @param styling - The build's resolved `styling` options; or its language
 *   by name and its layer.
 * @returns The files; none when the styles load none.
 *
 * @example
 * layerOrderModuleFiles(css, options.styling);
 * // [{ path: '_layer-order.<extension>', content: '@layer kit.base, kit.components;\n' }]
 */
export function layerOrderModuleFiles(
  css: string,
  styling: Pick<StylesheetFileStyling, "writer" | "language" | "layer">,
): OutputFile[] {
  return (
    stylesheetWriterFor(styling.writer ?? styling.language).companionFiles?.(
      css,
      { layer: styling.layer },
    ) ?? []
  );
}

/**
 * Serializes static plain style properties as an inline `style` attribute
 * value. Nested selector blocks belong to a stylesheet and expression
 * values to the target's dynamic style mechanism; both are ignored here.
 */
export function serializeInlineStyle(style: NestedStyleObject): string {
  const declarations: string[] = [];
  for (const [key, value] of Object.entries(style)) {
    if (key === "$expression" || deprecatedStatementAtRule(key) !== undefined) {
      continue;
    }
    if (typeof value === "string" || typeof value === "number") {
      declarations.push(`${toKebabCaseProperty(key)}: ${value}`);
    }
  }
  return declarations.join("; ");
}
