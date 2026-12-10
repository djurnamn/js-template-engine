import type postcss from "postcss";
import postcssScss from "postcss-scss";
import {
  namingTokensOf,
  normalizeTemplate,
  TemplateError,
  validateTemplate,
} from "@js-template-engine/core";
import type {
  ComponentNode,
  Extension,
  Template,
} from "@js-template-engine/types";

import {
  compileSource,
  readStylesheetSource,
  type CompileStylesheetSourceOptions,
  type ReadStylesheetSource,
  type StylesheetSourceText,
} from "./compile-stylesheet-source";
import {
  readComponentElements,
  withoutStyles,
  type ComponentElement,
  type StyleBlock,
} from "./component-classes";
import {
  keepNamingTokens,
  matchReachingRule,
  matchRule,
  type RuleMatch,
} from "./match-rule";
import {
  addSpelling,
  classesOfSelector,
  describeRule,
  emptySpelling,
  keepsItsName,
  respellSelector,
  spellingError,
  spellingKind,
  spellingOf,
  type Spelling,
} from "./respell-stylesheet";
import {
  lineSuffix,
  parseStylesheet,
  writeItem,
  type ParseStylesheetOptions,
  type ParsedStylesheet,
  type StylesheetDeclaration,
  type StylesheetPassage,
  type StylesheetRule,
} from "./parse-stylesheet";
import {
  holdsNamingToken,
  holdsNestingSelector,
  resolveNestedSelector,
  sameSpecificity,
  specificityOf,
  splitAtCompound,
  splitAtReach,
  splitSubject,
  type Specificity,
  type SubjectSelector,
} from "./selectors";
import { StylesheetError } from "./stylesheet-error";
import { verifyAttachment, writtenStylesheet } from "./verify-attachment";

/** What {@link attachStylesheet} reads beside the template and stylesheet. */
export interface AttachStylesheetOptions {
  /**
   * The extensions of the build the template is processed with. The
   * styling extensions among them say which class each node, modifier,
   * state and variant arm gets; a template with literal classes needs none.
   */
  extensions?: Extension[];
  /**
   * The component's name, for a template without a component node. Such a
   * template needs it when the stylesheet holds rules that belong to the
   * component as a whole, which the returned template keeps in a component
   * node of that name.
   */
  componentName?: string;
  /**
   * Whether the build wraps the component's rules in a cascade layer
   * (`styling.layer`). A stylesheet that orders layers of its own cannot
   * be kept inside one, and is refused.
   */
  layered?: boolean;
  /**
   * The extensions whose classes the stylesheet names: the styling it is
   * written for, when that is not the build's. The loader pairs each class
   * those extensions give the component with the class the build's give
   * the same place, re-spells every selector, and attaches the result as a
   * stylesheet written for the build. Left out, the stylesheet names the
   * build's own classes.
   */
  writtenFor?: Extension[];
  /**
   * The other components whose classes the stylesheet may name, by name:
   * a rule for what a slot receives, such as `.card :is(.button)`, is
   * re-spelled through that component's classes. Read with `writtenFor`.
   */
  otherComponents?: Readonly<Record<string, Template>>;
}

/** One rule of the stylesheet with where it went. */
export interface PlacedRule {
  rule: StylesheetRule;
  /**
   * Where the rule is attached, once per element; empty for a rule kept in
   * the component-level style.
   */
  matches: RuleMatch[];
  /**
   * The elements carrying a class of the rule's subject, by index: the
   * elements the rule could match. Absent for a component-level rule, which
   * could match any.
   */
  candidates?: number[];
  /**
   * The rule's selector with its naming tokens written as classes, the
   * selector the build writes; absent for a rule without tokens.
   */
  resolved?: string;
}

function childBlock(block: StyleBlock, key: string): StyleBlock {
  const existing = block[key];
  if (isBlock(existing)) {
    return existing;
  }
  const created: StyleBlock = {};
  block[key] = created;
  return created;
}

function isBlock(value: unknown): value is StyleBlock {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The innermost `&` block of a block, or the block itself. */
function lastLayer(block: StyleBlock): StyleBlock {
  let current = block;
  let nested = current["&"];
  while (isBlock(nested)) {
    current = nested;
    nested = current["&"];
  }
  return current;
}

/**
 * Adds a rule's declarations to a style block, keeping the stylesheet's
 * order where it decides the cascade. The build writes a block's own
 * declarations ahead of its nested blocks, so declarations arriving after
 * the block has gained an at-rule block (the same selector under `@media`,
 * of the same specificity), or a nested block whose selector ties with the
 * rule's (`'& > *'`), go into a nested `&` block: a second rule of the same
 * selector, written after it. A property the block already sets does the
 * same, so both values reach the stylesheet in their order and a fallback
 * pair (`background: red; background: linear-gradient(...)`) survives.
 *
 * @param block - The style block the rule's declarations belong in.
 * @param declarations - The rule's declarations.
 * @param ties - Whether a nested key of the block has a selector of the
 *   rule's specificity.
 */
function addDeclarations(
  block: StyleBlock,
  declarations: readonly StylesheetDeclaration[],
  ties: (key: string) => boolean = () => false,
): void {
  let current = lastLayer(block);
  if (
    Object.entries(current).some(
      ([key, value]) =>
        isBlock(value) && key !== "&" && (key.startsWith("@") || ties(key)),
    )
  ) {
    current = childBlock(current, "&");
  }
  for (const { property, value, include } of declarations) {
    if (current[property] !== undefined) {
      current = childBlock(current, "&");
    }
    current[property] = include ?? value;
  }
}

function classesOf(elements: readonly ComponentElement[]): string[] {
  return [...new Set(elements.flatMap((element) => [...element.carried]))];
}

/**
 * Whether the build cannot write a class into a selector: it writes a class
 * name as it stands, and this one is no CSS identifier (`md:flex`, `w-1/2`,
 * `1abc`), so the selector would be invalid or name something else.
 */
function needsEscaping(className: string): boolean {
  return !/^-?[_a-zA-Z\u00a0-\uffff][-\w\u00a0-\uffff]*$/.test(className);
}

/** What attaching a stylesheet to a copy of a template gives. */
interface Attachment {
  template: Template;
  placed: PlacedRule[];
  passages: StylesheetPassage[];
  errors: string[];
}

/**
 * Attaches a stylesheet to a copy of the template. A rule that cannot be
 * attached is reported in `errors` and left out, so the rest can still be
 * checked; with `keepUnmatched`, it is placed under its own selector, as
 * the stylesheet a compiled source gives is read for its check, where such
 * a rule comes from an include the template carries.
 */
function attach(
  template: Template,
  stylesheet: ParsedStylesheet,
  options: AttachStylesheetOptions,
  refuseInlineStyles: boolean,
  keepUnmatched = false,
): Attachment {
  let copy = structuredClone(template);
  const elements = readComponentElements(
    copy,
    options.extensions ?? [],
    options.componentName ?? "Component",
  );
  // The classes the source's naming tokens stand for: a rule is matched by
  // them, and its key keeps the tokens.
  const namingTokens = namingTokensOf(
    normalizeTemplate(copy, options.componentName ?? "Component"),
    options.extensions ?? [],
  );
  const resolveTokens = namingTokens?.resolverOf();
  // The root a top-level `&` stands for: the one element at the top of the
  // component, by the class the build writes its rules under.
  const roots = elements.filter(({ path }) =>
    /^(?:children)?\[\d+\]$/.test(path),
  );
  const rootClass = roots.length === 1 ? roots[0].selectorClass : undefined;
  const rootProblem =
    roots.length === 0
      ? "the component has no element at its top for '&' to name"
      : roots.length > 1
        ? `the component has ${roots.length} elements at its top, so '&' names no one node`
        : "the root has no class in this build to write the rule under";
  const errors: string[] = [];
  const placed: PlacedRule[] = [];
  const passages: StylesheetPassage[] = [];
  const componentRules = new Set<StylesheetRule>();
  const refused = new Set<ComponentElement>();
  const specificities = new Map<string, Specificity>();
  const specificity = (selector: string): Specificity => {
    let found = specificities.get(selector);
    if (found === undefined) {
      found = specificityOf(selector);
      specificities.set(selector, found);
    }
    return found;
  };

  for (const item of stylesheet.items) {
    if (item.kind === "passage") {
      passages.push(item);
      continue;
    }
    // A top-level `&` is the component's root: the rule is read as if it
    // were written under the root's class.
    let source = item.selector;
    if (holdsNestingSelector(source)) {
      if (rootClass === undefined) {
        if (keepUnmatched) {
          placed.push({ rule: item, matches: [] });
        } else {
          errors.push(
            `The rule ${describeRule(item)} names the component's root with '&', and ${rootProblem}. Write the rule under a class of the node it styles`,
          );
        }
        continue;
      }
      source = resolveNestedSelector([`.${rootClass}`], source)[0];
    }
    let resolved = source;
    if (holdsNamingToken(source)) {
      if (keepUnmatched) {
        // A rule the source's own reading refuses is left out here too.
        if (
          !namingTokens ||
          resolveTokens === undefined ||
          namingTokens.problemsOf(source).length > 0
        ) {
          continue;
        }
        resolved = resolveTokens(source);
      } else {
        const problems =
          namingTokens === undefined
            ? [
                "holds a naming token, and the build has no naming extension to write it as a class; add a naming extension, or write the class itself",
              ]
            : namingTokens === null
              ? [
                  "holds a naming token, and the build has more than one naming extension, so nothing says which convention's class the token is; write the class itself, or build with one naming extension",
                ]
              : namingTokens.problemsOf(source).map(
                  (problem) =>
                    // Core's message is a sentence of its own ("The
                    // naming token ':--part(x)' ..."), continued here.
                    `holds a naming token that cannot be written: ${problem.replace(/^The /, "the ")}`,
                );
        if (problems.length > 0 || resolveTokens === undefined) {
          for (const problem of new Set(problems)) {
            errors.push(`The rule ${describeRule(item)} ${problem}`);
          }
          continue;
        }
        resolved = resolveTokens(source);
      }
    }
    const tokens = resolved === item.selector ? undefined : { resolved };
    let selector: SubjectSelector;
    try {
      selector = splitSubject(resolved);
    } catch (error) {
      if (keepUnmatched) {
        placed.push({ rule: item, matches: [], ...tokens });
        continue;
      }
      errors.push(
        `The selector of the rule ${describeRule(item)} does not parse: ${error instanceof Error ? error.message : String(error)}`,
      );
      continue;
    }
    let matches = matchRule(selector, elements);
    let following = 0;
    if (matches === "component") {
      // A rule reaching past a node's class to what it holds sits on that
      // node, in its order among the node's rules.
      const reaching = splitAtReach(resolved);
      const reached =
        reaching === undefined ? [] : matchReachingRule(reaching, elements);
      if (reaching !== undefined && reached.length > 0) {
        matches = reached;
        following = reaching.following;
      }
    }
    if (matches === "component") {
      componentRules.add(item);
      placed.push({ rule: item, matches: [], ...tokens });
      continue;
    }
    if (holdsNamingToken(source) && namingTokens) {
      const written = splitAtCompound(source, following);
      if (written !== undefined) {
        matches = matches.map((match) =>
          keepNamingTokens(
            match,
            written,
            resolved,
            namingTokens.resolverOf(match.element.element),
          ),
        );
      }
    }
    const unwritable = matches
      .flatMap((match) => match.carrier.classes)
      .find(needsEscaping);
    if (keepUnmatched && (matches.length === 0 || unwritable !== undefined)) {
      placed.push({ rule: item, matches: [], ...tokens });
      continue;
    }
    if (matches.length === 0) {
      const classes = classesOf(elements);
      errors.push(
        `No node of the component carries a class of the rule ${describeRule(item)}. ` +
          (classes.length === 0
            ? "The component has no classes in this build. "
            : `The component's classes in this build are ${classes.map((name) => `.${name}`).join(", ")}. `) +
          `A rule for content the component does not render itself, such as what a slot receives, is written with that class inside :is(), '.card :is(.icon)', which keeps it with the component's own CSS`,
      );
      continue;
    }
    if (unwritable !== undefined) {
      errors.push(
        `The rule ${describeRule(item)} belongs to the class '${unwritable}', which the build cannot write into a selector: it writes a class name as it stands, and this one needs escaping there. A class with such a name, as utility classes have, cannot carry stylesheet rules; give the node a class that is a plain identifier`,
      );
      continue;
    }
    const subjectClasses = selector.subject.flatMap((part) =>
      part.kind === "class" ? [part.name ?? ""] : [],
    );
    const candidates = elements
      .filter((element) =>
        subjectClasses.some((name) => element.carried.has(name)),
      )
      .map((element) => element.index);
    const kept: RuleMatch[] = [];
    for (const match of matches) {
      if (refuseInlineStyles && match.element.styledInline) {
        if (!refused.has(match.element)) {
          refused.add(match.element);
          errors.push(
            `The node at ${match.element.path} has styles in the template, and the stylesheet styles it too with the rule ${describeRule(item)}. A node takes its styles from one source: move the node's styles into the stylesheet, or its rules into the template`,
          );
        }
        continue;
      }
      const style: StyleBlock = match.carrier.read() ?? {};
      match.carrier.write(style);
      // The build writes a carrier's `&` blocks in place, among its other
      // nested blocks. A rule whose selector has the carrier's specificity
      // can be overridden by one, so it goes into the last `&` block, after
      // everything written there; any other rule wins or loses by its
      // specificity wherever it stands, and stays outside.
      const level = sameSpecificity(
        specificity(match.selector),
        specificity(match.carrier.selector),
      );
      let block = level ? lastLayer(style) : style;
      for (const atRule of item.atRules) {
        block = childBlock(block, atRule);
        block = level ? lastLayer(block) : block;
      }
      if (match.key !== undefined) {
        block = childBlock(block, match.key);
      }
      const ruleSpecificity = specificity(match.selector);
      addDeclarations(block, item.declarations, (key) => {
        try {
          return resolveNestedSelector([match.selector], key).some((nested) =>
            sameSpecificity(specificity(nested), ruleSpecificity),
          );
        } catch {
          return false;
        }
      });
      kept.push(match);
    }
    if (kept.length > 0) {
      // A rule reaching what a node holds could match any element.
      placed.push({
        rule: item,
        matches: kept,
        ...(subjectClasses.length === 0 ? {} : { candidates }),
        ...tokens,
      });
    }
  }

  // A stylesheet naming several layers, or stating their order, has that
  // order stated first, since the build writes the rules in its own order.
  const { layers } = stylesheet;
  const layerOrder =
    layers.length > 1 || (stylesheet.statesLayerOrder && layers.length > 0)
      ? `@layer ${layers.join(", ")};`
      : undefined;
  if (layerOrder !== undefined && options.layered === true) {
    errors.push(
      `The stylesheet orders cascade layers (${layers.join(", ")}), and the build wraps the component's rules in a layer of its own, inside which that order would name other layers. Write the stylesheet without layers, since the build puts its rules in the build's layer, or build without a styling layer`,
    );
  }
  // `@import` and `@namespace` come first in a stylesheet, then the layer
  // order; rules and the other passages keep their order among themselves.
  const leads = (item: StylesheetPassage): boolean =>
    item.atRules.length === 0 &&
    (item.name === "import" || item.name === "namespace");
  const written = [
    ...passages.filter((item) => item.name === "import" && leads(item)),
    ...passages.filter((item) => item.name === "namespace" && leads(item)),
  ].map(writeItem);
  if (layerOrder !== undefined) {
    written.push(layerOrder);
  }
  const ordered = stylesheet.items
    .filter((item) =>
      item.kind === "passage" ? !leads(item) : componentRules.has(item),
    )
    .map(writeItem);
  if (written.length > 0 || ordered.length > 0) {
    if (Array.isArray(copy)) {
      if (options.componentName === undefined && refuseInlineStyles) {
        errors.push(
          "The stylesheet holds rules that belong to the component as a whole, and the template has no component node to keep them; pass a componentName, or wrap the template in a component node",
        );
      }
      copy = {
        type: "component",
        name: options.componentName ?? "Component",
        children: copy,
      };
    }
    copy.style = [...written, copy.style?.trim() ?? "", ...ordered]
      .filter((style) => style !== "")
      .join("\n\n");
  }
  return { template: copy, placed, passages, errors };
}

/**
 * Reads a stylesheet into a template's styles. Each rule is attached to
 * the node its selector names, by a class the build gives that node, and
 * the returned template processes, with the same extensions, to a
 * stylesheet equivalent to the one given: the same declarations for each
 * selector inside the same at-rules, in an order that gives the same
 * cascade.
 *
 * A rule's subject, its rightmost compound, picks the node. The rule
 * becomes the node's `attributes.style`, the `style` of the variant arm
 * that adds the subject's modifier or state class, or the `style` of the
 * `conditionalAttributes` entry that adds it. What the subject holds beyond
 * that class becomes a nested key (`:hover`, `&[aria-invalid="true"]`,
 * `&.is-open`), what precedes the subject a parent key (`.card--large &`),
 * and the at-rules around the rule nested at-rule keys, outermost first. A
 * rule whose subject holds no class, after a combinator from a compound
 * naming a node's class (`.list > :first-child`), sits on that node as a
 * nested key (`'& > :first-child'`). A top-level `&` is the component's
 * root, the one element at the top of the template, read as the root's
 * class (`&:hover` is `.card:hover`). Any other rule whose subject holds no
 * class (`a`, `:root`), and anything that is not a rule (`@font-face`,
 * `@keyframes`), joins the component-level `style`.
 *
 * The template is not changed; a copy is returned.
 *
 * @param template - The template to style.
 * @param stylesheet - The stylesheet, as CSS. Native CSS nesting is read;
 *   read SCSS or Less with `attachStylesheetSource`.
 * A stylesheet written for another styling than the build's, named with
 * `writtenFor`, is read in that styling's classes: each class is paired
 * with the class the build gives the same place, the selectors are
 * re-spelled, and the result is attached as above. For a build whose
 * styling names no node (utility classes alone), each rule goes to the
 * place the stylesheet's styling gives it, by position.
 *
 * @param options - The build's extensions, the component's name, and the
 *   styling the stylesheet is written for.
 * @returns A copy of the template carrying the stylesheet's rules.
 * @throws {TemplateError} When the template itself is not valid.
 * @throws {StylesheetError} With every problem found: a rule naming a class
 *   no node carries, or a node class the build cannot write into a
 *   selector; a top-level `&` in a component without one root element, or
 *   whose root has no class in the build; a node the stylesheet styles that has styles in the template
 *   already; a rule the build does not write back as authored; two rules
 *   the build would write in an order that could change which one wins;
 *   layers the build cannot keep in the stylesheet's order; with
 *   `writtenFor`, a class of the stylesheet's styling the build gives no
 *   class for, or names apart at the places it stands.
 *
 * @example
 * const styled = attachStylesheet(
 *   { type: 'element', tag: 'article', naming: { component: 'Card' } },
 *   '.card { padding: 1rem } .card:hover { outline: 1px solid }',
 *   { extensions: [bem()] }
 * );
 * // attributes.style: { padding: '1rem', ':hover': { outline: '1px solid' } }
 */
export function attachStylesheet(
  template: Template,
  stylesheet: string,
  options: AttachStylesheetOptions = {},
): Template {
  return attachCss(template, stylesheet, options);
}

/**
 * Attaches CSS. Read from a source, each rule names the source file and
 * its line there: a CSS file's own line, or, for a compiled source, the
 * line its source map gives.
 */
function attachCss(
  template: Template,
  stylesheet: string,
  options: AttachStylesheetOptions,
  readFrom?: ReadStylesheetSource,
): Template {
  validateTemplate(template, { extensions: options.extensions ?? [] });
  return withAttachmentErrors(() => {
    const parsed = parseStylesheet(stylesheet, sourceOf(readFrom));
    return options.writtenFor === undefined
      ? attachVerified(template, parsed, options).template
      : attachWrittenFor(template, parsed, options, options.writtenFor);
  });
}

/**
 * How the lines of a source are named: by its label, the path as given,
 * and its absolute path, which a compiled source's map gives.
 */
function sourceOf(
  read: ReadStylesheetSource | undefined,
): Pick<ParseStylesheetOptions, "file" | "filePath"> {
  return {
    ...(read?.label === undefined ? {} : { file: read.label }),
    ...(read?.filePath === undefined ? {} : { filePath: read.filePath }),
  };
}

/**
 * Runs an attachment, synchronous or not, reporting a failure of its own as
 * a stylesheet error.
 */
function withAttachmentErrors<Result>(run: () => Result): Result {
  const rethrow = (error: unknown): never => {
    if (error instanceof StylesheetError || error instanceof TemplateError) {
      throw error;
    }
    throw new StylesheetError([
      `The stylesheet cannot be attached: ${error instanceof Error ? error.message : String(error)}`,
    ]);
  };
  try {
    const result = run();
    return result instanceof Promise
      ? (result.catch(rethrow) as Result)
      : result;
  } catch (error) {
    return rethrow(error);
  }
}

/** What {@link attachStylesheetSource} reads beside the template and source. */
export interface AttachStylesheetSourceOptions
  extends AttachStylesheetOptions,
    CompileStylesheetSourceOptions {
  /**
   * The language the build writes the component's stylesheet in. Under
   * `'scss'` an SCSS source is read as SCSS, not compiled first, so the SCSS
   * the build writes keeps the source's includes, functions and `@use`
   * lines for the consumer's own Sass build. Under any other language, or
   * left out, a source in another language than CSS is compiled first.
   */
  stylesheetLanguage?: string;
  /**
   * Called with each warning about the source, such as one in a language
   * that is compiled first where SCSS is kept. Left out, warnings go to
   * `console.warn`.
   */
  onWarning?: (message: string) => void;
}

/**
 * Reads a stylesheet source into a template's styles: what
 * {@link attachStylesheet} does for CSS, from a CSS, SCSS or Less file or
 * text. Errors give the line in the source a rule was written on, and the
 * file, where the source is one.
 *
 * Under a build that writes SCSS, an SCSS source is read as SCSS, as it is
 * written: its nested rules become nested keys, an `@include` becomes an
 * `@include` key (`true`, or its content block as an object), its `@use`
 * and `@forward` lines and top-level variables become the component's Sass
 * preamble (`extensions.sass.preamble`), and Sass values are kept as
 * written. The source and the SCSS the build writes are both compiled with
 * the load paths alone, as the SCSS is where it is delivered, and compared
 * as {@link attachStylesheet} compares CSS; a `@use`, `@forward` or
 * `@import` that resolves only beside the source file is an error. A
 * source written for another styling (`writtenFor`) is compiled first, and
 * so is one in Sass's indented syntax (`.sass`), with a warning.
 *
 * Under any other build a source in another language than CSS is compiled
 * first, with the compiler for its language, its imports resolving beside
 * the source file and through the load paths, and the CSS attached.
 *
 * @param template - The template to style.
 * @param source - The path of a stylesheet file, whose extension names its
 *   language, or the source text with its language.
 * @param options - The build's extensions and stylesheet language, the
 *   compilers and load paths, and what {@link attachStylesheet} reads.
 * @returns A copy of the template carrying the source's rules.
 * @throws {TemplateError} When the template itself is not valid.
 * @throws {StylesheetError} With every problem found: what
 *   {@link attachStylesheet} refuses, a source that cannot be read or does
 *   not compile, and, read as SCSS, every construct a template cannot hold
 *   (a mixin or function definition, control flow, `@extend`, a
 *   placeholder selector, interpolation in a selector, nested properties, a
 *   variable set inside a rule, a top-level variable set again after rules)
 *   and every import that does not resolve through the load paths, each
 *   with its line.
 *
 * @example
 * const styled = await attachStylesheetSource(template, 'src/card.styles.scss', {
 *   extensions: [bem()],
 *   stylesheetLanguage: 'scss',
 *   loadPaths: ['src/styles'],
 *   compilers: { ...sassSourceCompilers() },
 * });
 */
export async function attachStylesheetSource(
  template: Template,
  source: string | StylesheetSourceText,
  options: AttachStylesheetSourceOptions = {},
): Promise<Template> {
  const read = readStylesheetSource(source, options);
  if (
    read.language === "scss" &&
    options.stylesheetLanguage === "scss" &&
    options.writtenFor === undefined
  ) {
    validateTemplate(template, { extensions: options.extensions ?? [] });
    return withAttachmentErrors(() => attachScss(template, read, options));
  }
  if (read.language === "css") {
    return attachCss(template, read.text, options, read);
  }
  if (
    read.language === "sass" &&
    options.stylesheetLanguage === "scss" &&
    options.writtenFor === undefined
  ) {
    (options.onWarning ?? console.warn)(
      `${read.label ?? "The Sass source"} is written in Sass's indented syntax, so it is compiled first: the SCSS the build writes holds its compiled rules, its includes expanded and its @use lines gone. Only a .scss source is read as SCSS, keeping them; write the source as .scss to keep them`,
    );
  }
  const css = await compileSource(read, options, { sourceMap: true });
  return attachCss(template, css, options, read);
}

/**
 * Attaches an SCSS source read as SCSS, and checks it by compiling the
 * source and the SCSS the build writes.
 */
async function attachScss(
  template: Template,
  read: ReadStylesheetSource,
  options: AttachStylesheetSourceOptions,
): Promise<Template> {
  const parsed = parseStylesheet(read.text, {
    syntax: "scss",
    ...(read.label === undefined ? {} : { file: read.label }),
  });
  const preamble = parsed.preamble ?? [];
  const result = attach(template, parsed, options, true);
  // The check runs on the source's rules alone, as for CSS.
  const bare = withoutStyles(template);
  const alone = withPreamble(
    attach(bare, parsed, options, false).template,
    preamble,
    options,
  );
  const compiled = parseStylesheet(
    await compileThroughLoadPaths(read, parsed, options),
    sourceOf(read),
  );
  const written = await compileSource(
    { ...read, text: writtenStylesheet(alone, options, "scss") },
    options,
    {
      label: `The SCSS the build writes from ${read.label ?? "the source"}`,
      loadPathsOnly: true,
    },
  );
  const errors = [
    ...result.errors,
    ...verifyAttachment(
      alone,
      attach(bare, compiled, options, false, true),
      compiled,
      options,
      written,
    ),
  ];
  if (errors.length > 0) {
    throw new StylesheetError(errors);
  }
  return withPreamble(result.template, preamble, options);
}

/**
 * Compiles an SCSS source read as SCSS with the load paths alone: its
 * `@use`, `@forward` and `@import` lines move into the SCSS the build
 * writes, which is compiled where it is delivered, not beside the source.
 * When that fails, each such line that does not resolve that way is named.
 */
async function compileThroughLoadPaths(
  read: ReadStylesheetSource,
  parsed: ParsedStylesheet,
  options: AttachStylesheetSourceOptions,
): Promise<string> {
  try {
    return await compileSource(read, options, {
      sourceMap: true,
      loadPathsOnly: true,
    });
  } catch (error) {
    const unresolved: string[] = [];
    for (const load of parsed.loads ?? []) {
      try {
        await compileSource(
          { text: load.statement, language: read.language },
          options,
          {
            loadPathsOnly: true,
          },
        );
      } catch {
        unresolved.push(
          `The SCSS source loads a stylesheet with '${load.statement}'${lineSuffix(load.line === undefined ? undefined : { ...load, line: load.line })} that does not resolve through the load paths. The build writes this line into the component's SCSS, which is compiled with the load paths alone, not beside the source file; make the stylesheet reachable through the load paths`,
        );
      }
    }
    if (unresolved.length > 0) {
      throw new StylesheetError(unresolved);
    }
    throw error;
  }
}

/**
 * The statements of a Sass preamble that are none of the given ones,
 * compared with their whitespace collapsed, each as written. A preamble
 * that does not parse is kept whole unless it is exactly those statements.
 */
function statementsOtherThan(
  text: string,
  statements: readonly string[],
): string[] {
  const collapse = (statement: string): string =>
    statement.replace(/\s+/g, " ").trim().replace(/;$/, "");
  const known = new Set(statements.map(collapse));
  let root: postcss.Root;
  try {
    root = postcssScss.parse(text, { from: undefined });
  } catch {
    return text.trim() === "" || known.has(collapse(text)) ? [] : [text.trim()];
  }
  const kept: string[] = [];
  root.each((node) => {
    const written = node.toString().trim();
    const statement =
      node.type === "decl" ||
      (node.type === "atrule" && node.nodes === undefined)
        ? `${written.replace(/;$/, "")};`
        : written;
    if (!known.has(collapse(statement))) {
      kept.push(statement);
    }
  });
  return kept;
}

/**
 * Adds an SCSS source's preamble to the component's Sass preamble
 * (`extensions.sass.preamble`), ahead of what the template has there.
 */
function withPreamble(
  template: Template,
  preamble: readonly string[],
  options: AttachStylesheetOptions,
): Template {
  if (preamble.length === 0) {
    return template;
  }
  const component: ComponentNode = Array.isArray(template)
    ? {
        type: "component",
        name: options.componentName ?? "Component",
        children: template,
      }
    : template;
  const blocks = component.extensions ?? {};
  const sass = (blocks.sass ?? {}) as Record<string, unknown>;
  // The source's statements stay as written, in order; a statement of the
  // template's own preamble that the source has already is left out, a
  // statement over several lines (`@use 'x' with (...)`) as a whole.
  const own =
    typeof sass.preamble === "string"
      ? statementsOtherThan(sass.preamble, preamble)
      : [];
  return {
    ...component,
    extensions: {
      ...blocks,
      sass: { ...sass, preamble: [...preamble, ...own].join("\n") },
    },
  };
}

/**
 * Attaches a stylesheet and checks the result against it.
 *
 * @throws {StylesheetError} With every problem found.
 */
function attachVerified(
  template: Template,
  parsed: ParsedStylesheet,
  options: AttachStylesheetOptions,
): Attachment {
  const result = attach(template, parsed, options, true);
  // The check runs on the stylesheet's rules alone, so a style the template
  // has on a node the stylesheet leaves alone takes no part in it.
  const alone = attach(withoutStyles(template), parsed, options, false);
  const errors = [
    ...result.errors,
    ...verifyAttachment(alone.template, alone, parsed, options),
  ];
  if (errors.length > 0) {
    throw new StylesheetError(errors);
  }
  return result;
}

/**
 * Attaches a stylesheet written for another styling than the build's: its
 * selectors re-spelled into the build's classes, or, for a build that gives
 * the component no class names of its own, its rules attached to the nodes
 * the stylesheet's styling names, by position.
 */
function attachWrittenFor(
  template: Template,
  parsed: ParsedStylesheet,
  options: AttachStylesheetOptions,
  writtenFor: Extension[],
): Template {
  const extensions = options.extensions ?? [];
  const own = emptySpelling();
  addSpelling(
    own,
    template,
    options.componentName ?? "Component",
    writtenFor,
    extensions,
  );
  const ownName = Array.isArray(template)
    ? (options.componentName ?? "Component")
    : template.name;
  // The other components' classes are read only for a stylesheet naming a
  // class this one does not carry.
  let others: Spelling | undefined;
  const lookup = (className: string) => {
    const found = own.classes.get(className);
    if (found !== undefined || options.otherComponents === undefined) {
      return found;
    }
    if (others === undefined) {
      others = emptySpelling();
      for (const [name, other] of Object.entries(options.otherComponents)) {
        if (name !== ownName) {
          addSpelling(others, other, name, writtenFor, extensions, true);
        }
      }
    }
    return others.classes.get(className);
  };
  const rules = parsed.items.filter(
    (item): item is StylesheetRule => item.kind === "rule",
  );
  const errors: string[] = [];

  // Each selector re-spelled with the pairs a lookup gives; the stylesheet
  // as it is when nothing changes.
  const respell = (
    find: Parameters<typeof respellSelector>[1],
    compounds: Parameters<typeof respellSelector>[2],
  ): ParsedStylesheet => {
    const respelledRules = new Map<StylesheetRule, StylesheetRule>();
    for (const rule of rules) {
      const { selector, problems } = respellSelector(
        rule.selector,
        find,
        compounds,
      );
      for (const problem of problems) {
        errors.push(spellingError(rule, problem, writtenFor, extensions));
      }
      if (selector !== rule.selector) {
        respelledRules.set(rule, { ...rule, selector });
      }
    }
    if (errors.length > 0) {
      throw new StylesheetError(errors);
    }
    return respelledRules.size === 0
      ? parsed
      : {
          ...parsed,
          items: parsed.items.map((item) =>
            item.kind === "rule" ? (respelledRules.get(item) ?? item) : item,
          ),
        };
  };

  if (spellingKind(own) === "unnamed") {
    // The build names nothing the stylesheet's styling names, so each rule
    // takes the place it has there: a node's own class is the node, written
    // under its first literal class where it has one. A rule needing any
    // other class of that styling cannot be written.
    const positioned = respell((className) => {
      const target = own.positional.get(className);
      return target === undefined
        ? undefined
        : { component: ownName, targets: [target] };
    }, []);
    const attached = attachVerified(template, positioned, {
      ...options,
      extensions: writtenFor,
    });
    for (const { rule, matches } of attached.placed) {
      const placed = new Set(
        matches
          .filter(({ carrier }) => carrier.kind === "node")
          .flatMap(({ carrier }) => carrier.classes),
      );
      for (const className of new Set(classesOfSelector(rule.selector))) {
        const spelled = placed.has(className) ? undefined : lookup(className);
        if (spelled === undefined || keepsItsName(spelled, className)) {
          continue;
        }
        const result = spellingOf(className, spelled);
        errors.push(
          spellingError(
            rule,
            typeof result === "string"
              ? {
                  written: `.${className}`,
                  component: spelled.component,
                  targets: [],
                  missing: true,
                }
              : result,
            writtenFor,
            extensions,
          ),
        );
      }
    }
    if (errors.length > 0) {
      throw new StylesheetError(errors);
    }
    return attached.template;
  }

  // Each selector re-spelled into the build's classes; a stylesheet whose
  // classes are the build's own is attached as it is.
  for (const rule of rules) {
    classesOfSelector(rule.selector).forEach(lookup);
  }
  const respelled = respell(lookup, [
    ...own.compounds,
    ...(others?.compounds ?? []),
  ]);
  return attachVerified(template, respelled, options).template;
}
