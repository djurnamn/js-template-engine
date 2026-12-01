import {
  applyCasing,
  resolveCasing,
  templateErrorDetails,
  TemplateError,
  validateTemplate,
} from "@js-template-engine/core";
import type {
  ComponentNode,
  ElementNode,
  Extension,
  TemplateNode,
} from "@js-template-engine/types";

import {
  attachStyles,
  inlineNodeStyle,
  inlineStyleEntry,
  readConditionalMarkers,
  type StylesMode,
} from "./attach-styles";
import postcss from "postcss";
import selectorParser from "postcss-selector-parser";
import { undeclaredNamesOf } from "./free-names";
import { parseHtml, type HtmlNode } from "./html-tree";
import {
  readNaming,
  staticClassesOf,
  type ConventionOption,
} from "./read-naming";
import {
  readNodes,
  referencedIds,
  type DisplayRule,
  type PendingEntry,
  type ReadContext,
} from "./read-nodes";
import type { ImportReport, ReportedConvention, ReportEntry } from "./report";
import { selectElements } from "./select-element";

/** What {@link importHtml} takes beside the HTML. */
export interface ImportHtmlOptions {
  /** The component's name, in PascalCase. */
  name?: string;
  /**
   * The HTML file's name or path, which names the component when `name` is
   * left out: `media-card.html` gives `MediaCard`.
   */
  fileName?: string;
  /**
   * A selector naming the one element to import, for HTML that holds more
   * than the component: tags, ids, classes and attributes, joined by
   * descendant and child combinators. The first match is taken.
   */
  select?: string;
  /**
   * The component's stylesheet, as CSS; compile SCSS, Sass or Less first.
   * Left out, the `<style>` elements of the HTML are read as the
   * stylesheet.
   */
  stylesheet?: string;
  /**
   * Where the styles are kept: `'sibling'` (the default) leaves them in a
   * stylesheet beside the template, which then carries names alone;
   * `'inline'` writes each rule onto its node as a style object.
   */
  styles?: StylesMode;
  /**
   * The naming conventions to read the classes with: `'bem'`, `'suit'`,
   * either with the options its extension is built with, a list of them to
   * choose from by score, or `'none'` to keep every class as written. Left
   * out, `bem` and `suit` are both tried.
   */
  convention?: ConventionOption | ConventionOption[] | "none";
  /**
   * The word the naming convention puts in front of every component's name
   * (`'mk'` makes `Alert` the class `mk-alert` under BEM), for a convention
   * named without its options.
   */
  namespace?: string;
  /**
   * The cascade layer the build the template is for wraps each component's
   * rules in (`styling.layer`), with the layer order it declares. The
   * import's own check builds with it. A stylesheet whose rules sit in one
   * `@layer` block of that name is read without the block, which the build
   * writes again; a stylesheet with any other layers of its own is
   * refused, since they would nest inside the build's.
   */
  layer?: { name: string; order?: string[] };
  /**
   * Whether the input is read as the engine's own html output: its `if`,
   * `for`, `slot` and `component` comments, the comments before an
   * element and `{{ expression }}` placeholders become the nodes, keys and
   * expressions they stand for, each listed in the report. Defaults to
   * `false`: every comment stays a comment and every brace stays text,
   * since hand-written HTML can hold a comment or text of the same form.
   */
  engineAnnotations?: boolean;
  /**
   * How text is read: `'collapse'` (the default) takes indentation out of
   * it, as a browser does; `'preserve'` keeps every character of text, for
   * the engine's own html output, which never indents with text.
   */
  whitespace?: "collapse" | "preserve";
  /**
   * Whether a modifier or state class with rules in the stylesheet and no
   * element carrying it is written as a variant with an empty condition.
   * Defaults to `true`; `false` leaves its rules to the stylesheet loader.
   */
  variants?: boolean;
}

/** What {@link importHtml} returns. */
export interface ImportResult {
  /** The component's name. */
  name: string;
  /** The template: plain data, ready to write as JSON or a module. */
  template: ComponentNode;
  /**
   * The stylesheet to keep beside the template as `<name>.styles.css`, in
   * `sibling` mode with a stylesheet given: the rules the stylesheet
   * loader attaches to the template.
   */
  stylesheet?: string;
  /** The naming convention the classes were read with, if any. */
  convention?: ReportedConvention;
  /**
   * The styling extensions the template builds with: the naming
   * convention's, with the options the classes need.
   */
  extensions: Extension[];
  /** What was inferred, guessed and left for a person. */
  report: ImportReport;
}

const pascal = (name: string): string =>
  applyCasing(name, resolveCasing("pascal", "name"));

/**
 * The name a file gives its component: its base name without extensions,
 * in PascalCase.
 */
function nameFromFile(fileName: string): string | undefined {
  const base = fileName.split(/[\\/]/).pop() ?? "";
  const stem = base.replace(/\.[^.]*$/, "").split("--")[0];
  const name = pascal(stem.replace(/[^A-Za-z0-9]+/g, " ").trim());
  return name === "" ? undefined : /^[0-9]/.test(name) ? `_${name}` : name;
}

/**
 * The `display` declarations of a stylesheet, each with the classes and
 * tag of its selector's subject, and whether the selector is those alone.
 */
function readDisplayRules(css: string): DisplayRule[] {
  const rules: DisplayRule[] = [];
  let root: postcss.Root;
  try {
    root = postcss.parse(css);
  } catch {
    return rules;
  }
  root.walkDecls("display", (declaration) => {
    const rule = declaration.parent;
    if (rule?.type !== "rule") {
      return;
    }
    const nested = rule.parent?.type !== "root";
    for (const selector of (rule as postcss.Rule).selectors) {
      try {
        const [parsed] = selectorParser().astSync(selector).nodes;
        const last = parsed.nodes
          .map((node) => node.type)
          .lastIndexOf("combinator");
        const subject = parsed.nodes.slice(last + 1);
        rules.push({
          classes: subject.flatMap((node) =>
            node.type === "class" ? [node.value] : [],
          ),
          tag: subject.find((node) => node.type === "tag")?.value.toLowerCase(),
          display: declaration.value.trim().toLowerCase(),
          selector: selector.trim(),
          plain:
            !nested &&
            last === -1 &&
            subject.every(
              (node) => node.type === "class" || node.type === "tag",
            ),
        });
      } catch {
        // A selector that does not parse names no element.
      }
    }
  });
  return rules;
}

/**
 * A stylesheet without the one `@layer` block all its rules sit in, when
 * that block is the layer the build wraps a component's rules in.
 *
 * @returns The block's content; `undefined` for a stylesheet with no layer
 *   of its own.
 * @throws When the stylesheet has layers the build's layer cannot hold: a
 *   block of another name, several blocks, rules outside the block, or an
 *   order of layers that is not the build's.
 */
function unwrapLayer(
  css: string,
  layer: { name: string; order?: string[] },
): string | undefined {
  let root: postcss.Root;
  try {
    root = postcss.parse(css);
  } catch {
    return undefined;
  }
  const layers: postcss.AtRule[] = [];
  root.walkAtRules("layer", (rule) => {
    layers.push(rule);
  });
  if (layers.length === 0) {
    return undefined;
  }
  const names = (rule: postcss.AtRule): string[] =>
    rule.params
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean);
  const top = root.nodes.filter((node) => node.type !== "comment");
  const topBlocks = top.filter(
    (node): node is postcss.AtRule =>
      node.type === "atrule" &&
      node.name === "layer" &&
      node.nodes !== undefined,
  );
  const statements = top.filter(
    (node): node is postcss.AtRule =>
      node.type === "atrule" &&
      node.name === "layer" &&
      node.nodes === undefined,
  );
  const [block] = topBlocks;
  const sameOrder = statements.every((statement) => {
    const stated = names(statement);
    const order = layer.order ?? [layer.name];
    return (
      stated.length === order.length &&
      stated.every((name, index) => name === order[index])
    );
  });
  if (
    topBlocks.length === 1 &&
    layers.length === 1 + statements.length &&
    top.length === 1 + statements.length &&
    block.params.trim() === layer.name &&
    sameOrder
  ) {
    const start = block.source?.start?.offset;
    const end = block.source?.end?.offset;
    const inner =
      start === undefined || end === undefined
        ? (block.nodes ?? []).map((node) => node.toString()).join("\n\n")
        : css.slice(css.indexOf("{", start) + 1, css.lastIndexOf("}", end));
    const lines = inner
      .replace(/^\s*\n/, "")
      .trimEnd()
      .split("\n");
    const indent = Math.min(
      ...lines
        .filter((line) => line.trim() !== "")
        .map((line) => /^[ \t]*/.exec(line)![0].length),
    );
    return lines
      .map((line) => line.slice(Number.isFinite(indent) ? indent : 0))
      .join("\n");
  }
  const own = [...new Set(layers.flatMap(names))];
  throw new Error(
    `The stylesheet has cascade layers of its own (${own.length === 0 ? "unnamed" : own.join(", ")}), and the build wraps the component's rules in the layer '${layer.name}'${layer.order === undefined ? "" : ` (ordered ${layer.order.join(", ")})`}, where they would become layers inside it and no longer the ones the stylesheet names. Import the stylesheet without its @layer blocks, keep its rules in one '@layer ${layer.name}' block, or import for a build without a styling layer`,
  );
}

/**
 * The stylesheet text of each `style` element, as it applies: an element
 * with a `media` attribute applies under that query, so its rules are
 * wrapped in it. An element whose type is not CSS, or that cannot be
 * wrapped, is not read and is reported.
 */
function styleTexts(nodes: HtmlNode[], entries: PendingEntry[]): string[] {
  return nodes.flatMap((node) => {
    if (node.kind !== "element") {
      return [];
    }
    if (node.tag !== "style" || node.foreign) {
      return styleTexts(node.children, entries);
    }
    const text = node.children
      .map((child) => (child.kind === "text" ? child.value : ""))
      .join("")
      .trim();
    const attribute = (name: string): string | undefined =>
      node.attributes.find((entry) => entry.name === name)?.value;
    const type = attribute("type")?.trim().toLowerCase();
    const media = attribute("media")?.trim();
    const skip = (why: string): string[] => {
      entries.push({
        kind: "left",
        topic: "styles",
        message: `A <style> element is not read: ${why}. Its rules are not in the import`,
      });
      return [];
    };
    if (text === "") {
      return [];
    }
    if (type !== undefined && type !== "" && type !== "text/css") {
      return skip(`its type is '${type}', which is not CSS`);
    }
    if (media === undefined || media === "" || media.toLowerCase() === "all") {
      return [text];
    }
    if (/@(?:import|namespace|charset)\b/.test(text)) {
      return skip(
        `it applies under media="${media}" and holds an @import, @namespace or @charset, which cannot sit inside a media query`,
      );
    }
    entries.push({
      kind: "inferred",
      topic: "styles",
      message: `A <style> element applies under media="${media}", so its rules are read inside '@media ${media}'`,
    });
    return [`@media ${media} {\n${text}\n}`];
  });
}

/** The order a node's keys are written in, for a person reading them. */
const KEY_ORDER = [
  "type",
  "name",
  "tag",
  "description",
  "props",
  "ids",
  "derived",
  "statement",
  "condition",
  "items",
  "item",
  "index",
  "key",
  "naming",
  "passthrough",
  "attributes",
  "conditionalAttributes",
  "variants",
  "events",
  "exposes",
  "slotScope",
  "style",
  "conditions",
  "children",
  "fallback",
  "slots",
];

/** A copy of a node tree with each node's keys in {@link KEY_ORDER}. */
function ordered(value: unknown, node = true): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => ordered(entry, node));
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  const entries = Object.entries(value);
  // Attributes, styles and props keep the order they were read in; a map
  // of slots and a slot's content are on the way to more nodes.
  if (!node || !("type" in value || "statement" in value)) {
    return Object.fromEntries(
      entries.map(([key, entry]) => [key, ordered(entry, node)]),
    );
  }
  const rank = (key: string): number => {
    const index = KEY_ORDER.indexOf(key);
    return index === -1 ? KEY_ORDER.length : index;
  };
  return Object.fromEntries(
    entries
      .sort(([left], [right]) => rank(left) - rank(right))
      .map(([key, entry]) => [
        key,
        ordered(
          entry,
          ["children", "fallback", "conditions", "slots"].includes(key),
        ),
      ]),
  );
}

/** The path of every node object of a component, as validation names it. */
function pathsOf(component: ComponentNode): Map<object, string> {
  const paths = new Map<object, string>();
  const visit = (nodes: TemplateNode[], prefix: string): void => {
    nodes.forEach((node, index) => {
      const path = `${prefix}[${index}]`;
      paths.set(node, path);
      switch (node.type) {
        case "element":
          visit(node.children ?? [], `${path}.children`);
          for (const [name, projected] of Object.entries(node.slots ?? {})) {
            if (Array.isArray(projected)) {
              visit(projected, `${path}.slots.${name}`);
            } else {
              visit(projected.content, `${path}.slots.${name}.content`);
            }
          }
          break;
        case "conditional":
          node.conditions.forEach((branch, branchIndex) =>
            visit(
              branch.children,
              `${path}.conditions[${branchIndex}].children`,
            ),
          );
          break;
        case "iteration":
        case "fragment":
          visit(node.children, `${path}.children`);
          break;
        case "slot":
          visit(node.fallback ?? [], `${path}.fallback`);
          break;
        default:
          break;
      }
    });
  };
  visit(component.children, "children");
  return paths;
}

/**
 * Reads the comments the engine's html output writes at its head: each
 * declared id and each derived value, by name.
 */
function readHeadComments(
  component: ComponentNode,
  entries: PendingEntry[],
): void {
  const counts = new Map<string, number>();
  let derivedStarted = false;
  while (component.children.length > 1) {
    const [first] = component.children;
    if (first.type !== "comment") {
      return;
    }
    const id =
      /^([A-Za-z_$][\w$]*) = (?:([A-Za-z_$][\w$]*) \?\? )?'([A-Za-z][\w-]*)-(\d+)' \(an id per instance\)$/.exec(
        first.content,
      );
    if (id !== null && !derivedStarted) {
      const [, name, prop, prefix, count] = id;
      const expected = (counts.get(prefix) ?? 0) + 1;
      if (Number(count) !== expected) {
        return;
      }
      counts.set(prefix, expected);
      component.ids = {
        ...(component.ids ?? {}),
        [name]: prop === undefined ? prefix : { prefix, prop },
      };
      if (prop !== undefined && component.props?.[prop] === undefined) {
        component.props = {
          ...(component.props ?? {}),
          [prop]: { type: "string" },
        };
      }
      component.children.shift();
      entries.push({
        kind: "inferred",
        topic: "id",
        message: `The head comment declares the id '${name}'${prop === undefined ? "" : `, which the prop '${prop}' replaces when given`}. The markup holds its value at rest, '${prefix}-${count}', where the component's expressions read it: bind those attributes to '${name}' again`,
      });
      continue;
    }
    const derived = /^([A-Za-z_$][\w$]*) = (.+)$/s.exec(first.content);
    if (derived !== null && !derived[2].endsWith("(an id per instance)")) {
      derivedStarted = true;
      component.derived = {
        ...(component.derived ?? {}),
        [derived[1]]: derived[2],
      };
      component.children.shift();
      entries.push({
        kind: "inferred",
        topic: "annotation",
        message: `The head comment declares the derived value '${derived[1]}'`,
      });
      continue;
    }
    break;
  }
  // What is left at the head is listed: a comment the output wrote there
  // that does not carry enough to be read back.
  for (const child of component.children) {
    if (child.type !== "comment") {
      return;
    }
    const twoWay =
      /^([A-Za-z_$][\w$]*): ([A-Za-z_$][\w$]*)(?:, else | as given, reported through )/.exec(
        child.content,
      );
    if (twoWay !== null) {
      entries.push({
        kind: "left",
        topic: "annotation",
        node: child,
        message: `The head comment names the two-way value '${twoWay[1]}' of the prop '${twoWay[2]}', and not its setter or its type, so it stays a comment and the prop is not declared. Declare '${twoWay[2]}' with its 'bindable' block and remove the comment`,
      });
    } else if (/^[A-Za-z_$][\w$]* = /.test(child.content)) {
      entries.push({
        kind: "left",
        topic: "annotation",
        node: child,
        message: `The head comment '${child.content}' declares an id or a derived value and stays a comment, since a comment before it does: the head keeps its order. Declare it under 'ids' or 'derived' and remove the comment`,
      });
    }
  }
}

/**
 * Reads static HTML into a component template for a person to finish.
 *
 * The result is a start on a port: one component whose nodes are the
 * HTML's elements, text and comments, with class names read back into
 * `naming` through a naming convention and, with a stylesheet, each rule
 * attached to its node through the stylesheet loader. Static HTML holds no
 * props, events, conditions, iteration or slots, so none are written; the
 * report lists what was inferred, what was guessed and what is left for a
 * person, each with its node path. The comments and placeholders of the
 * engine's own html output are read back as the nodes they stand for.
 *
 * @param html - The HTML: a fragment, or a whole document whose body is
 *   taken.
 * @param options - The component's name, the stylesheet, the conventions
 *   to try and where the styles are kept.
 * @returns The template, the stylesheet to keep beside it, and the report.
 * @throws When the HTML holds no element to import, or `select` matches
 *   none or is a selector the importer does not read.
 *
 * @example
 * const { template, report } = importHtml(
 *   '<article class="card"><h2 class="card__title">Title</h2></article>',
 *   { stylesheet: '.card__title { margin: 0 }' }
 * );
 * // template.children[0].children[0].naming: { part: 'title' }
 */
export function importHtml(
  html: string,
  options: ImportHtmlOptions = {},
): ImportResult {
  const entries: PendingEntry[] = [];
  // The engine ends a file with a line break that is no part of its text.
  const parsed = parseHtml(
    options.whitespace === "preserve" ? html.replace(/\r?\n$/, "") : html,
  );
  let nodes = parsed.nodes;
  if (parsed.document) {
    entries.push({
      kind: "inferred",
      topic: "structure",
      message:
        "The HTML is a whole document: its body is imported, and its head is read for style elements alone",
    });
  }
  const documentStyles = styleTexts(nodes, entries);
  if (parsed.bodyAttributes.length > 0) {
    entries.push({
      kind: "left",
      topic: "structure",
      message: `The <body> itself is not imported, so its attributes are not either: ${parsed.bodyAttributes.map(({ name, value }) => `${name}="${value}"`).join(" ")}. Write the ones the component needs on its root`,
    });
  }
  if (options.select !== undefined) {
    const selected = selectElements(nodes, options.select);
    if (selected.length === 0) {
      throw new Error(
        `The selector '${options.select}' matches no element of the HTML`,
      );
    }
    if (selected.length > 1) {
      entries.push({
        kind: "guessed",
        topic: "structure",
        message: `The selector '${options.select}' matches ${selected.length} elements; the first is imported`,
      });
    }
    nodes = [selected[0]];
  }

  // The stylesheet: the one given, else the HTML's own style elements. It
  // is known before the nodes are read, since its `display` declarations
  // say what is laid out as a block.
  const blocks = documentStyles.filter((text) => text.trim() !== "");
  const authored =
    options.stylesheet ??
    (blocks.length > 0
      ? blocks.map((text) => text.trim()).join("\n\n")
      : undefined);
  const displayRules = readDisplayRules(authored ?? "");
  const reading = (passthrough: boolean): ReadContext => ({
    displayRules,
    displayNotes: new Map(),
    inlineStyles: new Map(),
    engineAnnotations: options.engineAnnotations ?? false,
    whitespace: options.whitespace ?? "collapse",
    passthrough,
    stylesheetGiven: options.stylesheet !== undefined,
    passthroughRead: 0,
    entries: [],
    generatedNodes: new Map(),
    conditionalMarkers: new Map(),
  });
  let context = reading(true);
  let children = readNodes(nodes, context);
  if (context.passthroughRead > 0) {
    // A passthrough root in every branch of a root conditional is a
    // surface whose branches declare props, which the HTML does not hold.
    try {
      validateTemplate(children);
    } catch (error) {
      if (!(error instanceof TemplateError)) {
        throw error;
      }
      context = reading(false);
      children = readNodes(nodes, context);
    }
  }
  entries.push(...context.entries);
  const roots = children.filter(
    (child) => child.type !== "comment" && child.type !== "text",
  );
  if (roots.length === 0 && !children.some((child) => child.type === "text")) {
    throw new Error("The HTML holds no element to import");
  }

  const firstElement = children.find(
    (child): child is ElementNode => child.type === "element",
  );
  const rootClass =
    firstElement === undefined ? undefined : staticClassesOf(firstElement)[0];
  if (
    options.name !== undefined &&
    !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(options.name)
  ) {
    throw new Error(
      `A component's name is an identifier, such as MediaCard; got '${options.name}'`,
    );
  }
  const given = options.name ?? nameFromFile(options.fileName ?? "");
  const fromClass =
    rootClass === undefined
      ? undefined
      : pascal(rootClass.split("__")[0].split("--")[0]);
  const name = given ?? (fromClass || "Component");
  if (given === undefined) {
    entries.push({
      kind: fromClass ? "guessed" : "left",
      topic: "structure",
      message: fromClass
        ? `The component is named '${name}' after its root's class '${rootClass}'`
        : "The component has no name to read and is called 'Component'; name it",
    });
  }

  const component: ComponentNode = { type: "component", name, children };
  if (context.engineAnnotations) {
    readHeadComments(component, entries);
  }
  if (roots.length > 1) {
    entries.push({
      kind: "inferred",
      topic: "structure",
      message: `The HTML has ${roots.length} root nodes, so the component renders them side by side, as a fragment does. Pass a selector to import one of them`,
    });
  }
  for (const { node, id, references } of referencedIds(component.children)) {
    entries.push({
      kind: "left",
      topic: "id",
      node,
      message: `The id '${id}' is referred to by ${[...new Set(references)].join(", ")} and is kept as written, so two instances of the component would share it. Declare it under the component's 'ids' and bind the id and each attribute that refers to it to that name`,
    });
  }

  // Each element's classes as the input wrote them, before naming takes
  // the ones a convention writes.
  const inputClasses = new Map<ElementNode, string[]>();
  const carried = new Set<string>();
  const remember = (list: TemplateNode[]): void => {
    for (const node of list) {
      if (node.type === "element") {
        inputClasses.set(node, staticClassesOf(node));
        for (const name of staticClassesOf(node)) {
          carried.add(name);
        }
        for (const entry of node.conditionalAttributes ?? []) {
          for (const name of staticClassesOf({
            type: "element",
            tag: "div",
            attributes: { class: entry.attributes.class },
          })) {
            carried.add(name);
          }
        }
        remember(node.children ?? []);
        for (const projected of Object.values(node.slots ?? {})) {
          remember(Array.isArray(projected) ? projected : projected.content);
        }
      } else if (node.type === "conditional") {
        node.conditions.forEach((branch) => remember(branch.children));
      } else if (node.type === "iteration" || node.type === "fragment") {
        remember(node.children);
      } else if (node.type === "slot") {
        remember(node.fallback ?? []);
      }
    }
  };
  remember(component.children);

  const asked: ConventionOption[] =
    options.convention === "none"
      ? []
      : options.convention === undefined
        ? ["bem", "suit"]
        : Array.isArray(options.convention)
          ? options.convention
          : [options.convention];
  // A namespace given beside a convention named alone is one of its
  // options, and leaves the others for the import to find.
  const choices: ConventionOption[] =
    options.namespace === undefined
      ? asked
      : asked.map((choice) =>
          typeof choice === "string"
            ? {
                convention: choice,
                options: { namespace: options.namespace },
              }
            : ({
                convention: choice.convention,
                options: { namespace: options.namespace, ...choice.options },
              } as ConventionOption),
        );
  const naming =
    choices.length === 0
      ? { baseClasses: new Map<ElementNode, string>() }
      : readNaming(
          component,
          choices,
          {
            name,
            nameGiven: given !== undefined,
            fixed: asked.every((choice) => typeof choice !== "string"),
          },
          entries,
        );
  const convention = "convention" in naming ? naming.convention : undefined;
  const extension = "extension" in naming ? naming.extension : undefined;
  if (convention !== undefined) {
    entries.push({
      kind: convention.chosen ? "guessed" : "inferred",
      topic: "naming",
      message: `The classes are read as ${convention.name === "bem" ? "BEM" : "SUIT CSS"} names, which explains ${convention.explained} of ${convention.total} class tokens${convention.chosen ? "; it was chosen by that score" : ""}. Build with the ${convention.name} extension to get the classes back`,
    });
  }

  let stylesheet = authored;
  if (options.stylesheet === undefined && blocks.length > 0) {
    entries.push({
      kind: "inferred",
      topic: "styles",
      message: `No stylesheet was given, so the ${blocks.length === 1 ? "<style> element" : `${blocks.length} <style> elements`} of the HTML ${blocks.length === 1 ? "is" : "are"} read as the stylesheet`,
    });
  } else if (blocks.length > 0) {
    entries.push({
      kind: "left",
      topic: "styles",
      message:
        "The <style> elements of the HTML are dropped, since a stylesheet was given; move any rule of theirs the component needs into it",
    });
  }
  let template = component;
  let sibling: string | undefined;
  const significant =
    /white-space(?:-collapse)?\s*:\s*((?:pre(?:-wrap|-line)?|break-spaces|preserve(?:-breaks|-spaces)?)\b)/.exec(
      stylesheet ?? "",
    );
  if (significant !== null && options.whitespace !== "preserve") {
    entries.push({
      kind: "left",
      topic: "whitespace",
      message: `The stylesheet sets 'white-space: ${significant[1]}', which makes whitespace significant in the elements it styles, and the import took indentation out of text as a browser does without it. Check the text of those elements against the HTML`,
    });
  }
  // A stylesheet inside the layer the build wraps the component's rules
  // in comes out of it: the build puts the layer back.
  if (stylesheet !== undefined && options.layer !== undefined) {
    const unwrapped = unwrapLayer(stylesheet, options.layer);
    if (unwrapped !== undefined) {
      stylesheet = unwrapped;
      entries.push({
        kind: "inferred",
        topic: "styles",
        message: `The stylesheet's rules sit inside '@layer ${options.layer.name}', the layer the build wraps the component's rules in. They are read without that block, which the build writes around them again`,
      });
    }
  }
  const inlineStyles = context.inlineStyles;
  if (stylesheet !== undefined && stylesheet.trim() !== "") {
    const attached = attachStyles(component, {
      stylesheet,
      expected: authored,
      mode: options.styles ?? "sibling",
      extension,
      layer: options.layer,
      inlineStyles,
      baseClasses: naming.baseClasses,
      inputClasses,
      carried,
      generatedNodes: context.generatedNodes,
      conditionalMarkers: context.conditionalMarkers,
      variants: options.variants ?? true,
      entries,
    });
    template = attached.template;
    sibling = attached.stylesheet;
  } else {
    readConditionalMarkers(context.conditionalMarkers, undefined, entries);
    for (const [node, mark] of context.generatedNodes) {
      node.attributes = { ...(node.attributes ?? {}), "data-jte-node": mark };
    }
    // With no stylesheet there is no rule a style attribute could lose to.
    for (const [node, inline] of inlineStyles) {
      if (inline.declarations.length > 0) {
        node.attributes = {
          ...(node.attributes ?? {}),
          style: inlineNodeStyle(inline),
        };
      }
      entries.push(
        inlineStyleEntry(
          node,
          inline,
          inline.declarations.length > 0,
          "The component has no stylesheet whose rules it could lose to",
        ),
      );
    }
  }

  const undeclared = undeclaredNamesOf(component);
  if (undeclared.length > 0) {
    entries.push({
      kind: "left",
      topic: "props",
      message: `The expressions read ${undeclared.length === 1 ? "a name" : "names"} the component does not declare: ${undeclared.join(", ")}. Declare each, most often as a prop with its type; a build for a scripted target does not compile until then`,
    });
  }

  // What still stops the template from validating, beside the variants.
  const required = entries.some((entry) => entry.required === true);
  if (!required) {
    try {
      validateTemplate(template, {
        extensions: extension === undefined ? [] : [extension],
      });
    } catch (error) {
      if (!(error instanceof TemplateError)) {
        throw error;
      }
      for (const detail of templateErrorDetails(error)) {
        entries.push({
          kind: "left",
          topic: "structure",
          path: detail.nodePath,
          required: true,
          message: `The template does not validate here: ${detail.message}`,
        });
      }
    }
  }

  const paths = pathsOf(component);
  const styleAttributes = {
    written: entries.filter((entry) =>
      entry.message.startsWith("The style attribute (style="),
    ).length,
    left: entries.filter((entry) =>
      entry.message.startsWith("The style attribute is left out"),
    ).length,
  };
  const report: ImportReport = {
    name,
    ...(convention === undefined ? {} : { convention }),
    ...(styleAttributes.written + styleAttributes.left === 0
      ? {}
      : { styleAttributes }),
    entries: entries.map((entry): ReportEntry => {
      const path =
        entry.path ??
        (entry.node === undefined ? "" : (paths.get(entry.node) ?? ""));
      return {
        kind: entry.kind,
        topic: entry.topic,
        path: `${path}${entry.suffix ?? ""}`,
        message: entry.message,
        ...(entry.required === true ? { required: true } : {}),
        ...(entry.todo === undefined ? {} : { todo: entry.todo }),
      };
    }),
  };
  return {
    name,
    template: ordered(template) as ComponentNode,
    ...(sibling === undefined ? {} : { stylesheet: sibling }),
    ...(convention === undefined ? {} : { convention }),
    extensions: extension === undefined ? [] : [extension],
    report,
  };
}
