import { relative, resolve } from "node:path";

import postcss, {
  type AtRule,
  type ChildNode,
  type Container,
  type Declaration,
  type Node,
  type Rule,
} from "postcss";
import postcssScss from "postcss-scss";

import { resolveNestedSelector, resolveSassSelector } from "./selectors";
import { StylesheetError } from "./stylesheet-error";

/**
 * The content block of a Sass include, as a style object: declarations,
 * nested blocks and includes, in the order written.
 */
export interface IncludeContent {
  [key: string]: string | true | IncludeContent;
}

/** One declaration of a rule. */
export interface StylesheetDeclaration {
  /**
   * The property, lower case unless it is a custom property; for a Sass
   * include, the include statement (`'@include typography(title)'`).
   */
  property: string;
  /** The value as written, `!important` included; empty for an include. */
  value: string;
  /** Whether the declaration is `!important`. */
  important: boolean;
  /**
   * For a Sass include, what its style key takes: `true` without a content
   * block, the content block's style object with one.
   */
  include?: true | IncludeContent;
  /** For a Sass include, the statement as written in the source. */
  text?: string;
}

/**
 * One rule of a stylesheet, flattened: one selector, the at-rules around it
 * and its declarations.
 */
export interface StylesheetRule {
  kind: "rule";
  /** The rule's place among the stylesheet's flattened rules. */
  index: number;
  /** The at-rules around the rule, outermost first: `'@media (width > 40rem)'`. */
  atRules: string[];
  /** The cascade layer the rule is in, `'base.reset'`, or `''` for none. */
  layer: string;
  /** One complex selector, nesting resolved. */
  selector: string;
  declarations: StylesheetDeclaration[];
  /** The line the rule starts on in its source, when known. */
  line?: number;
  /**
   * The file that line is in, when the stylesheet was compiled from a
   * source file: the source itself, or a module it loads.
   */
  file?: string;
}

/** A part of a stylesheet that holds no rule to attach, kept as written. */
export interface StylesheetPassage {
  kind: "passage";
  /** The at-rule's name, lower case: `'import'`, `'keyframes'`. */
  name: string;
  /** The at-rules around it, outermost first. */
  atRules: string[];
  /** The CSS as written, a statement with its semicolon. */
  css: string;
}

/** A stylesheet's content in order. */
export type StylesheetItem = StylesheetRule | StylesheetPassage;

/** A stylesheet as the loader reads it. */
export interface ParsedStylesheet {
  /** The rules and passages in stylesheet order. */
  items: StylesheetItem[];
  /**
   * The cascade layers the stylesheet names, in the order it first names
   * them, by a layer block or a layer statement: the order they take in
   * the cascade. A layer inside another is named with its parents,
   * `'base.reset'`, and a dotted name is one layer.
   */
  layers: string[];
  /** Whether the stylesheet states a layer order (`@layer a, b;`). */
  statesLayerOrder: boolean;
  /**
   * For an SCSS source, its `@use` and `@forward` statements and the
   * variables it sets at the top level, in order, each as written: the
   * component's Sass preamble.
   */
  preamble?: string[];
  /**
   * For an SCSS source, the statements that load another stylesheet (its
   * `@use`, `@forward` and top-level `@import` lines), each with its line.
   */
  loads?: StylesheetLoad[];
}

/** A statement of an SCSS source that loads another stylesheet. */
export interface StylesheetLoad {
  /** The statement as written, with its semicolon. */
  statement: string;
  /** The line it stands on, when known. */
  line?: number;
  /** The file that line is in, when known. */
  file?: string;
}

/** How {@link parseStylesheet} reads a stylesheet. */
export interface ParseStylesheetOptions {
  /**
   * `'scss'` reads the text as SCSS, as it is written, without compiling
   * it; `'css'`, the default, reads CSS.
   */
  syntax?: "css" | "scss";
  /** The source file the text is, named in the lines errors give. */
  file?: string;
  /**
   * The source file's absolute path, for CSS compiled from it: the source
   * map's relative paths resolve against its directory, and a line in the
   * source itself is named as `file` names it.
   */
  filePath?: string;
}

/**
 * The at-rules that group rules under a condition or a layer. Their rules
 * are read one by one, each keeping the at-rules around it.
 */
const GROUPING_AT_RULES = new Set([
  "media",
  "supports",
  "container",
  "layer",
  "starting-style",
]);

/** The Sass at-rules a template cannot hold, with what each is. */
const UNHELD_SASS_AT_RULES: Readonly<Record<string, string>> = {
  mixin: "a mixin definition",
  function: "a function definition",
  if: "control flow",
  else: "control flow",
  each: "control flow",
  for: "control flow",
  while: "control flow",
  extend: "an @extend",
  "at-root": "an @at-root",
  content: "a @content",
  return: "a @return",
  debug: "a @debug",
  warn: "a @warn",
  error: "an @error",
};

function atRuleHeader(atRule: AtRule): string {
  const parameters = atRule.params.replace(/\s+/g, " ").trim();
  return parameters === ""
    ? `@${atRule.name.toLowerCase()}`
    : `@${atRule.name.toLowerCase()} ${parameters}`;
}

/** A declaration's value as the loader keeps it. */
function valueOf(node: Declaration): string {
  // A value keeps its spelling; a line break inside it reads as a space.
  const value = node.value.replace(/\s*\n\s*/g, " ").trim();
  return node.important ? `${value} !important` : value;
}

function propertyOf(node: Declaration): string {
  return node.prop.startsWith("--") || node.prop.startsWith("$")
    ? node.prop
    : node.prop.toLowerCase();
}

/**
 * Whether a Sass selector is a placeholder selector: it holds `%name`
 * outside a string, an attribute selector and an interpolation, so
 * `[data-width="50%"]` is none.
 */
function holdsPlaceholder(selector: string): boolean {
  let quote: string | undefined;
  let brackets = 0;
  let interpolations = 0;
  for (let i = 0; i < selector.length; i += 1) {
    const character = selector[i];
    if (quote !== undefined) {
      if (character === "\\") {
        i += 1;
      } else if (character === quote) {
        quote = undefined;
      }
      continue;
    }
    if (character === "\\") {
      i += 1;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "[") {
      brackets += 1;
    } else if (character === "]") {
      brackets = Math.max(0, brackets - 1);
    } else if (character === "#" && selector[i + 1] === "{") {
      interpolations += 1;
      i += 1;
    } else if (character === "}" && interpolations > 0) {
      interpolations -= 1;
    } else if (
      character === "%" &&
      brackets === 0 &&
      interpolations === 0 &&
      /[-_a-zA-Z\u00a0-\uffff]/.test(selector[i + 1] ?? "")
    ) {
      return true;
    }
  }
  return false;
}

/** How a selector reads, for an error. */
function selectorAsWritten(selector: string): string {
  return selector.replace(/\s+/g, " ").trim();
}

/**
 * Reads a stylesheet into flat rules: a selector list gives one rule per
 * selector, a nested rule is resolved against its parent by the CSS Nesting
 * rules, and `@media`, `@supports`, `@container`, `@layer` and
 * `@starting-style` blocks give their rules with the at-rule recorded on
 * each. Declarations written after a nested rule form a rule of their own
 * at that place, as a browser reads them. Everything else at the top level
 * or inside those blocks (`@font-face`, `@keyframes`, `@property`,
 * `@import`) is kept as a passage, as written, a statement with its
 * semicolon. A layer order statement (`@layer a, b;`) is read into the
 * layer order and is no passage, and `@charset` is left out: it means
 * something only as the first bytes of a stylesheet file.
 *
 * A stylesheet carrying an inline source map, as a compiled source does,
 * gives each rule the line it was written on in the source.
 *
 * Read as SCSS, a nested selector is resolved as Sass resolves it, `&`
 * standing for the parent selector as written (`&__title`), and an
 * `@include` in a rule is kept among the rule's declarations, with its
 * content block as a style object. A layer holding only other layers is
 * no layer of its own: `@layer a { @layer b { } }` names the one layer
 * `a.b`. The `@use` and `@forward` statements
 * and the variables set at the top level are the preamble, and an
 * `@include` at the top level is a passage. Sass values are kept as they
 * are written.
 *
 * @param css - The stylesheet text.
 * @param options - Whether the text is SCSS, and the file it is.
 * @returns The rules and passages in stylesheet order, and the layer order.
 * @throws {StylesheetError} When the text does not parse, holds an at-rule
 *   inside a rule that is not one of the grouping at-rules, or holds a
 *   layer without a name; read as SCSS, with every construct a template
 *   cannot hold, each with its line: a mixin or function definition,
 *   control flow, `@extend`, a placeholder selector, interpolation in a
 *   selector, nested properties, a variable set inside a rule or an
 *   at-rule, or a top-level variable set again after rules.
 *
 * @example
 * parseStylesheet('.card { color: red; &:hover { color: blue } }').items;
 * // rules '.card' and '.card:hover'
 */
export function parseStylesheet(
  css: string,
  options: ParseStylesheetOptions = {},
): ParsedStylesheet {
  const scss = options.syntax === "scss";
  let root: postcss.Root;
  try {
    const from = options.filePath;
    root = scss
      ? postcssScss.parse(css, { from })
      : postcss.parse(css, { from });
  } catch (error) {
    throw new StylesheetError([
      `The stylesheet${options.file === undefined ? "" : ` ${options.file}`} does not parse: ${error instanceof Error ? error.message : String(error)}`,
    ]);
  }
  const items: StylesheetItem[] = [];
  const layers: string[] = [];
  const preamble: string[] = [];
  const loads: StylesheetLoad[] = [];
  const unheld: string[] = [];
  // Each top-level variable, with how many items stood before it was set.
  const variables = new Map<string, number>();
  let statesLayerOrder = false;
  let ruleCount = 0;

  const positionOf = (node: Node): SourcePosition | undefined => {
    const position = sourcePositionOf(node, options);
    return position !== undefined &&
      position.file === undefined &&
      options.file !== undefined
      ? { ...position, file: options.file }
      : position;
  };

  const refuse = (
    node: Node,
    what: string,
    advice = "Keep it in a module the source loads with @use, and include or call it from there",
  ): void => {
    unheld.push(
      `The SCSS source holds ${what}${lineSuffix(positionOf(node))}, which a template cannot hold. ${advice}`,
    );
  };

  /**
   * Refuses a nested rule's selector that a template cannot hold, and says
   * whether it did.
   */
  const refusesSelector = (node: Rule): boolean => {
    const selector = selectorAsWritten(node.selector);
    if (selector.endsWith(":")) {
      refuse(
        node,
        `the nested properties '${selector} { ... }'`,
        "Write each property in full ('font-family: serif')",
      );
      return true;
    }
    if (selector.includes("#{&}")) {
      refuse(
        node,
        `the parent selector interpolated, '#{&}', in the selector '${selector}'`,
        "Write the selector with '&' itself ('&__title'), or in full",
      );
      return true;
    }
    if (selector.includes("#{")) {
      refuse(
        node,
        `interpolation in the selector '${selector}'`,
        "Write the selector in full",
      );
      return true;
    }
    if (holdsPlaceholder(selector)) {
      refuse(node, `the placeholder selector '${selector}'`);
      return true;
    }
    return false;
  };

  /** Refuses a nested property declaration (`font: 2px { family: serif }`). */
  const refusesNestedProperties = (node: Declaration): boolean => {
    if (!(node as Declaration & { isNested?: boolean }).isNested) {
      return false;
    }
    refuse(
      node,
      `the nested properties '${node.prop}: ${node.value} { ... }'`,
      "Write each property in full ('font-family: serif')",
    );
    return true;
  };

  // A dotted name is one layer, and so is a layer inside another holding
  // only layers. The layers it sits in take no place in the order: CSS puts
  // a layer's own rules after the layers it holds whatever a statement says.
  const nameLayer = (name: string): void => {
    if (name !== "" && !layers.includes(name)) {
      layers.push(name);
    }
  };

  const pushRules = (
    selectors: readonly string[],
    atRules: string[],
    layer: string,
    declarations: StylesheetDeclaration[],
    position: SourcePosition | undefined,
  ): void => {
    if (declarations.length === 0) {
      return;
    }
    nameLayer(layer);
    for (const selector of selectors) {
      items.push({
        kind: "rule",
        index: ruleCount,
        atRules,
        layer,
        selector,
        declarations,
        ...position,
      });
      ruleCount += 1;
    }
  };

  /**
   * An include's content block as a style object. A key written again, a
   * property's fallback pair or a second rule of one selector, goes into a
   * nested `&` block after the first, so both reach the stylesheet in their
   * order.
   */
  const contentOf = (container: Container<ChildNode>): IncludeContent => {
    const content: IncludeContent = {};
    let current = content;
    const set = (key: string, value: string | true | IncludeContent): void => {
      if (current[key] !== undefined) {
        const nested = current["&"];
        if (typeof nested === "object") {
          current = nested;
        } else {
          const created: IncludeContent = {};
          current["&"] = created;
          current = created;
        }
      }
      current[key] = value;
    };
    container.each((node) => {
      if (node.type === "comment") {
        return;
      }
      if (node.type === "decl") {
        if (node.prop.startsWith("$")) {
          refuse(node, "a variable set inside a rule");
          return;
        }
        if (refusesNestedProperties(node)) {
          return;
        }
        set(propertyOf(node), valueOf(node));
        return;
      }
      if (node.type === "rule") {
        if (!refusesSelector(node)) {
          set(selectorAsWritten(node.selector), contentOf(node));
        }
        return;
      }
      const name = node.name.toLowerCase();
      if (UNHELD_SASS_AT_RULES[name] !== undefined) {
        refuse(node, UNHELD_SASS_AT_RULES[name]);
        return;
      }
      set(
        atRuleHeader(node),
        node.nodes === undefined ? true : contentOf(node),
      );
    });
    return content;
  };

  const walk = (
    container: Container<ChildNode>,
    atRules: string[],
    layer: string,
    parents: readonly string[] | undefined,
  ): void => {
    let pending: StylesheetDeclaration[] = [];
    let pendingPosition: SourcePosition | undefined;
    // Declarations after a nested rule or at-rule start a rule of their own,
    // on the line of the first of them.
    let afterNested = false;
    const positionOfPending = (node: Node): SourcePosition | undefined =>
      afterNested ? positionOf(node) : positionOf(container);
    const flush = (): void => {
      if (parents !== undefined) {
        pushRules(parents, atRules, layer, pending, pendingPosition);
      }
      pending = [];
      pendingPosition = undefined;
    };
    container.each((node) => {
      if (node.type === "comment") {
        return;
      }
      if (node.type === "decl") {
        if (scss && node.prop.startsWith("$")) {
          if (parents === undefined && atRules.length === 0) {
            const set = variables.get(node.prop);
            if (set !== undefined && set < items.length) {
              refuse(
                node,
                `the variable ${node.prop} set again after rules`,
                "The component's Sass preamble sets every top-level variable ahead of its rules, so each rule would read the last value; set it once, or give the other value a variable of its own",
              );
              return;
            }
            variables.set(node.prop, items.length);
            preamble.push(`${node.toString().trim()};`);
          } else {
            refuse(
              node,
              parents === undefined
                ? `a variable set inside ${atRules[atRules.length - 1]}`
                : "a variable set inside a rule",
            );
          }
          return;
        }
        if (scss && refusesNestedProperties(node)) {
          return;
        }
        if (parents === undefined) {
          throw new StylesheetError([
            `The declaration '${node.prop}: ${node.value}'${lineSuffix(positionOf(node))} stands outside a rule`,
          ]);
        }
        pendingPosition ??= positionOfPending(node);
        pending.push({
          property: propertyOf(node),
          value: valueOf(node),
          important: node.important === true,
        });
        return;
      }
      const name = node.type === "atrule" ? node.name.toLowerCase() : "";
      if (scss && node.type === "atrule" && name === "include") {
        if (parents !== undefined) {
          pendingPosition ??= positionOfPending(node);
          pending.push({
            property: atRuleHeader(node),
            value: "",
            important: false,
            include:
              node.nodes === undefined || node.nodes.length === 0
                ? true
                : contentOf(node),
            text:
              node.nodes === undefined
                ? `${node.toString().trim().replace(/;$/, "")};`
                : node.toString().trim(),
          });
          return;
        }
      }
      flush();
      afterNested = true;
      if (node.type === "rule") {
        if (scss && refusesSelector(node)) {
          return;
        }
        const selectors = node.selectors
          .map((selector) => selector.trim())
          .filter((selector) => selector !== "");
        const resolved =
          parents === undefined
            ? selectors
            : selectors.flatMap((selector) =>
                scss
                  ? resolveSassSelector(parents, selector)
                  : resolveNestedSelector(parents, selector),
              );
        walk(node, atRules, layer, resolved);
        return;
      }
      if (name === "charset") {
        return;
      }
      if (scss && UNHELD_SASS_AT_RULES[name] !== undefined) {
        refuse(node, UNHELD_SASS_AT_RULES[name]);
        return;
      }
      if (
        scss &&
        (name === "use" || name === "forward") &&
        parents === undefined &&
        atRules.length === 0
      ) {
        const statement = `${node.toString().trim().replace(/;$/, "")};`;
        preamble.push(statement);
        loads.push({ statement, ...positionOf(node) });
        return;
      }
      const qualified = (layerName: string): string =>
        layer === "" ? layerName : `${layer}.${layerName}`;
      if (name === "layer" && node.nodes === undefined) {
        statesLayerOrder = true;
        for (const layerName of node.params.split(",")) {
          if (layerName.trim() !== "") {
            nameLayer(qualified(layerName.trim()));
          }
        }
        return;
      }
      if (GROUPING_AT_RULES.has(name) && node.nodes !== undefined) {
        let inner = layer;
        if (name === "layer") {
          const layerName = node.params.trim();
          if (layerName === "") {
            throw new StylesheetError([
              `The layer${lineSuffix(positionOf(node))} has no name, so its rules cannot be kept apart from another unnamed layer's; give it a name`,
            ]);
          }
          inner = qualified(layerName);
          // A layer holding only layers is named by them; an empty one
          // names its place in the order.
          const holdsOnlyLayers = node.nodes.some(
            (child) => child.type !== "comment",
          )
            ? node.nodes.every(
                (child) =>
                  child.type === "comment" ||
                  (child.type === "atrule" &&
                    child.name.toLowerCase() === "layer" &&
                    child.nodes !== undefined),
              )
            : false;
          if (!holdsOnlyLayers) {
            nameLayer(inner);
          }
        }
        walk(node, [...atRules, atRuleHeader(node)], inner, parents);
        return;
      }
      if (parents !== undefined) {
        throw new StylesheetError([
          `The at-rule '@${name}'${lineSuffix(positionOf(node))} stands inside the rule '${parents.join(", ")}', where only @media, @supports, @container, @layer and @starting-style are read${scss ? ", and @include" : ""}`,
        ]);
      }
      const written = node.toString().trim();
      if (scss && name === "import" && atRules.length === 0) {
        loads.push({ statement: written, ...positionOf(node) });
      }
      nameLayer(layer);
      items.push({
        kind: "passage",
        name,
        atRules,
        css:
          node.type === "atrule" &&
          node.nodes === undefined &&
          !written.endsWith(";")
            ? `${written};`
            : written,
      });
    });
    flush();
  };

  walk(root, [], "", undefined);
  if (unheld.length > 0) {
    throw new StylesheetError(unheld);
  }
  return {
    items,
    layers,
    statesLayerOrder,
    ...(scss ? { preamble, loads } : {}),
  };
}

/** Where a part of a stylesheet stands in its source. */
export interface SourcePosition {
  line: number;
  /** The file, when known. */
  file?: string;
}

/**
 * Where a node stands in the source: through the stylesheet's source map
 * when it carries one, so a compiled source's node gives the line it was
 * written on, and in the stylesheet itself otherwise. A line of the source
 * file itself names it as the options name it; a line of a module it loads,
 * by the module's path from the working directory.
 */
function sourcePositionOf(
  node: Node,
  options: ParseStylesheetOptions,
): SourcePosition | undefined {
  const start = node.source?.start;
  const input = node.source?.input;
  if (start === undefined || input === undefined) {
    return undefined;
  }
  if (input.map === undefined) {
    return { line: start.line };
  }
  const origin = input.origin(start.line, start.column);
  if (origin === false) {
    return undefined;
  }
  // A source compiled from text, not a file, has no file to name.
  if (origin.file === undefined || origin.file.includes("data:")) {
    return { line: origin.line };
  }
  if (
    options.filePath !== undefined &&
    options.file !== undefined &&
    resolve(origin.file) === resolve(options.filePath)
  ) {
    return { line: origin.line, file: options.file };
  }
  return { line: origin.line, file: relative(process.cwd(), origin.file) };
}

/**
 * How an error names a place in the source: `' (line 5)'`, or
 * `' (line 5 of src/card.styles.scss)'` when the file is known.
 *
 * @param position - The place, when known.
 * @returns The suffix; empty when the place is not known.
 */
export function lineSuffix(position: SourcePosition | undefined): string {
  if (position === undefined) {
    return "";
  }
  return position.file === undefined
    ? ` (line ${position.line})`
    : ` (line ${position.line} of ${position.file})`;
}

/**
 * Writes a passage or a rule as CSS text, inside the at-rules around it. A
 * Sass include among a rule's declarations is written as the source has it.
 *
 * @param item - The rule or passage.
 * @returns Its CSS.
 *
 * @example
 * writeItem({ kind: 'passage', name: 'page', atRules: ['@media print'], css: '@page { margin: 0 }' });
 * // '@media print {\n  @page { margin: 0 }\n}'
 */
export function writeItem(item: StylesheetItem): string {
  let css =
    item.kind === "passage"
      ? item.css
      : `${item.selector} {\n${item.declarations
          .map(({ property, value, text }) =>
            text === undefined
              ? `  ${property}: ${value};`
              : text
                  .split("\n")
                  .map((line) => `  ${line}`)
                  .join("\n"),
          )
          .join("\n")}\n}`;
  for (const atRule of [...item.atRules].reverse()) {
    css = `${atRule} {\n${css
      .split("\n")
      .map((line) => (line === "" ? line : `  ${line}`))
      .join("\n")}\n}`;
  }
  return css;
}
