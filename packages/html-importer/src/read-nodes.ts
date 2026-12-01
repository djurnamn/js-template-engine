import { VOID_ELEMENTS } from "@js-template-engine/core";
import type {
  Attributes,
  AttributeValue,
  ClassEntry,
  ConditionalAttributes,
  ConditionalNode,
  ElementNode,
  EventDefinition,
  ExpressionBinding,
  IterationNode,
  NestedStyleObject,
  SlotNode,
  TemplateNode,
} from "@js-template-engine/types";

import {
  ELEMENT_ANNOTATION_KINDS,
  GENERATED_NODE_ATTRIBUTE,
  isConditionalMarker,
  PASSTHROUGH_ROOT_DESCRIPTION,
  readEngineAnnotation,
  unescapeComment,
  type EngineAnnotation,
  type WrittenAttribute,
} from "./engine-annotations";
import { boundAttributeForm } from "./engine-probe";
import {
  decodeAttributeValue,
  type HtmlElement,
  type HtmlNode,
} from "./html-tree";
import {
  readAnnotatedStyle,
  readClassValue,
  readInlineStyle,
  readStyleValue,
  splitText,
  wholePlaceholder,
} from "./placeholders";
import type { ReportKind } from "./report";
import type { InlineDeclaration } from "./stylesheet-equivalence";

/** A report entry before its node has a path. */
export interface PendingEntry {
  kind: ReportKind;
  topic: string;
  /** The node the entry is about; absent for the component as a whole. */
  node?: object;
  /** What follows the node's path, such as `.variants[0]`. */
  suffix?: string;
  /** A path given as it is, for an entry that names no node object. */
  path?: string;
  message: string;
  required?: boolean;
  /** The short form of a required edit. */
  todo?: string;
}

/** What reading a document's nodes needs and collects. */
export interface ReadContext {
  /** Whether the engine's own comments and placeholders are read back. */
  engineAnnotations: boolean;
  /** Whether text is kept exactly, or indentation is taken out of it. */
  whitespace: "collapse" | "preserve";
  /**
   * Whether a passthrough root's comment is read as `passthrough: true`.
   * Turned off, it stays a comment: a component whose surface needs props
   * the HTML does not hold cannot take the key.
   */
  passthrough: boolean;
  /** Whether the import was given a stylesheet beside the HTML. */
  stylesheetGiven: boolean;
  /** How many passthrough comments were read as the key. */
  passthroughRead: number;
  /** The report entries, in document order. */
  entries: PendingEntry[];
  /** Each element the engine marked for a generated selector, with its mark. */
  generatedNodes: Map<ElementNode, string>;
  /**
   * Each conditional entry that sets a marker the engine generated to carry
   * the entry's rule, with the marker's attribute and value.
   */
  conditionalMarkers: Map<ConditionalAttributes, ConditionalMarkerRead>;
  /** The `display` declarations of the stylesheet, which decide what is a block. */
  displayRules: DisplayRule[];
  /** What the stylesheet's `display` decided beside whitespace, by element. */
  displayNotes: Map<HtmlNode, string>;
  /** Each element's own `style` attribute, read and not yet placed. */
  inlineStyles: Map<ElementNode, InlineStyle>;
}

/** A conditional entry's generated marker, as read. */
export interface ConditionalMarkerRead {
  /** The element the entry belongs to. */
  element: ElementNode;
  /** The marker's attribute: `data-jte-badge-0`. */
  attribute: string;
  /** The marker's value: `Badge`. */
  value: string;
}

/** A `display` declaration of the stylesheet, with the elements it names. */
export interface DisplayRule {
  /** The classes of the selector's subject. */
  classes: string[];
  /** The tag of the selector's subject, if it names one. */
  tag?: string;
  /** The value of `display`. */
  display: string;
  /** The selector, as written. */
  selector: string;
  /**
   * Whether the selector is classes and a tag alone, outside any at-rule,
   * so that it plainly matches an element carrying the classes.
   */
  plain: boolean;
}

/** A `style` attribute as written, and the declarations it makes. */
export interface InlineStyle {
  /** The attribute's value, exactly. */
  text: string;
  /** Its declarations in order, standard property names in lower case. */
  declarations: InlineDeclaration[];
  /**
   * The style the engine's html output binds in the same attribute, which
   * stays the node's style whether the declarations are placed or not.
   */
  bound?: NestedStyleObject;
  /** The parts of the attribute that are left out whatever happens, and why. */
  left?: Array<{ declaration: string; reason: string }>;
}

/** Why a part of a `style` attribute is not a declaration of the template. */
const NOT_A_DECLARATION = "is not a declaration";
const BOUND_BEFORE =
  "comes after a bound declaration it could override, and a build writes the bound one inline, where it would win instead";

/**
 * Elements a browser lays out as blocks: whitespace beside one, or at the
 * edge of its content, renders nowhere. Every other element, an unknown or
 * a custom one included, is taken to sit in a line, where whitespace
 * renders as a space.
 */
const BLOCK_TAGS = new Set(
  (
    "address article aside blockquote body br caption center col colgroup " +
    "dd details dialog dir div dl dt fieldset figcaption figure footer form " +
    "h1 h2 h3 h4 h5 h6 header hgroup hr html legend li listing main menu nav " +
    "ol optgroup option p plaintext pre search section summary table tbody " +
    "td tfoot th thead tr ul xmp"
  ).split(" "),
);

/** Elements that render no box, which whitespace reads past as a comment. */
const BOXLESS_TAGS = new Set(
  "base head link meta script style template title".split(" "),
);

/** Elements between whose children a browser renders no whitespace. */
const WHITESPACE_IGNORING_TAGS = new Set(
  "colgroup datalist select table tbody tfoot thead tr".split(" "),
);

const WHITESPACE_PRESERVING_TAGS = new Set(["pre", "textarea"]);

/** Input types whose `value` is what the control stands for, not its text. */
const IDENTITY_VALUE_INPUT_TYPES = new Set(
  "button checkbox hidden image radio reset submit".split(" "),
);

/** The attributes that refer to another element by its id. */
const ID_REFERENCE_ATTRIBUTES = new Set(
  (
    "for form list headers popovertarget commandfor anchor aria-controls " +
    "aria-labelledby aria-describedby aria-owns aria-activedescendant " +
    "aria-details aria-errormessage aria-flowto"
  ).split(" "),
);

/** Where a run of sibling nodes sits. */
interface SiblingPosition {
  /** The parent's tag; absent at the root. */
  parentTag?: string;
  /** Whether every character of text is kept (inside `pre`, `textarea`). */
  preserving: boolean;
  /** Whether whitespace between elements renders nowhere here. */
  ignoring: boolean;
  /** Whether the nodes sit inside an `svg`. */
  insideSvg: boolean;
  /**
   * Whether the parent is laid out as a block, so that whitespace at the
   * edge of its content renders nowhere. The root is read as one.
   */
  block: boolean;
}

const ROOT_POSITION: SiblingPosition = {
  block: true,
  preserving: false,
  ignoring: false,
  insideSvg: false,
};

function childPosition(
  element: HtmlElement,
  parent: SiblingPosition,
  context: ReadContext,
): SiblingPosition {
  const tag = element.tag;
  const insideSvg =
    tag === "svg" ||
    (parent.insideSvg && tag !== "text" && tag !== "foreignObject");
  return {
    parentTag: tag,
    preserving: parent.preserving || WHITESPACE_PRESERVING_TAGS.has(tag),
    ignoring: insideSvg || WHITESPACE_IGNORING_TAGS.has(tag),
    block: isBlock(element, context),
    insideSvg,
  };
}

const hasLineBreak = (text: string): boolean => /[\n\r]/.test(text);

/**
 * Whether text is collapsible whitespace alone: spaces, tabs, line breaks
 * and form feeds. A non-breaking space is no such whitespace.
 */
const isBlank = (text: string): boolean => /^[ \t\n\r\f]*$/.test(text);

const elementClasses = (node: HtmlElement): string[] =>
  (node.attributes.find((attribute) => attribute.name === "class")?.value ?? "")
    .split(/\s+/)
    .filter(Boolean);

const describeElement = (node: HtmlElement): string =>
  `<${node.tag}${elementClasses(node)
    .map((name) => `.${name}`)
    .join("")}>`;

/**
 * The `display` the stylesheet plainly gives an element: the last rule of
 * classes and a tag alone that the element carries. A rule that names the
 * element under a state or in a context is noted, not followed.
 */
function displayOf(
  node: HtmlElement,
  context: ReadContext,
): DisplayRule | undefined {
  const classes = elementClasses(node);
  const naming = context.displayRules.filter(
    (rule) =>
      rule.classes.length > 0 &&
      rule.classes.every((name) => classes.includes(name)) &&
      (rule.tag === undefined || rule.tag === node.tag),
  );
  const plain = naming.filter((rule) => rule.plain).pop();
  const byTag = !node.foreign && BLOCK_TAGS.has(node.tag);
  const decided =
    plain === undefined ? byTag : !/^(?:inline|contents)/.test(plain.display);
  const conditional = naming.filter(
    (rule) =>
      !rule.plain && /^(?:inline|contents)/.test(rule.display) === decided,
  );
  if (plain !== undefined && decided !== byTag) {
    context.displayNotes.set(
      node,
      `The stylesheet's rule '${plain.selector}' sets 'display: ${plain.display}' on ${describeElement(node)}, which its tag alone lays out ${byTag ? "as a block" : "in a line"}. Whitespace beside it and at the edge of its content is read by the rule: ${decided ? "removed, as beside a block" : "kept as a space, as in a line"}`,
    );
  } else if (conditional.length > 0 && !context.displayNotes.has(node)) {
    const [rule] = conditional;
    context.displayNotes.set(
      node,
      `The rule '${rule.selector}' sets 'display: ${rule.display}' on ${describeElement(node)} under a state or in a context the import does not evaluate. Whitespace beside it is read ${decided ? "as beside a block, and removed" : "as in a line, and kept as a space"}; check it against the HTML`,
    );
  }
  return plain;
}

/** Whether an element is laid out as a block, by the stylesheet or its tag. */
function isBlock(node: HtmlNode, context: ReadContext): boolean {
  if (node.kind !== "element") {
    return false;
  }
  const rule = displayOf(node, context);
  return rule === undefined
    ? !node.foreign && BLOCK_TAGS.has(node.tag)
    : !/^(?:inline|contents)/.test(rule.display);
}

/** Whether whitespace reads past a node: a comment, or an element with no box. */
const isBoxless = (node: HtmlNode): boolean =>
  node.kind === "comment" ||
  (node.kind === "text" && isBlank(node.value)) ||
  (node.kind === "element" && !node.foreign && BOXLESS_TAGS.has(node.tag));

/**
 * Takes indentation out of a run of siblings, by the rules a browser
 * collapses whitespace with. Only whitespace that holds a line break is
 * touched: it renders nowhere at the edge of a block's content and beside
 * a block element, and is removed there; anywhere else it renders as one
 * space, and is written as one. Whitespace without a line break, and any
 * whitespace that does not collapse (a non-breaking space), stays as
 * written.
 */
function normalizeWhitespace(
  nodes: HtmlNode[],
  position: SiblingPosition,
  context: ReadContext,
  guessed: Set<HtmlNode>,
): HtmlNode[] {
  if (position.preserving) {
    return nodes;
  }
  const result: HtmlNode[] = [];
  /** Whether whitespace before `index` sits at the start of a line. */
  const startsLine = (index: number): boolean => {
    for (let before = index - 1; before >= 0; before -= 1) {
      if (!isBoxless(nodes[before])) {
        return isBlock(nodes[before], context);
      }
    }
    return position.block;
  };
  const endsLine = (index: number): boolean => {
    for (let after = index + 1; after < nodes.length; after += 1) {
      if (!isBoxless(nodes[after])) {
        return isBlock(nodes[after], context);
      }
    }
    return position.block;
  };
  /** Whether the text already written ends in a space this one would join. */
  const followsSpace = (): boolean => {
    for (let before = result.length - 1; before >= 0; before -= 1) {
      const written = result[before];
      if (written.kind === "text" && written.value !== "") {
        return /[ \t\n\r\f]$/.test(written.value);
      }
      if (!isBoxless(written)) {
        return false;
      }
    }
    return false;
  };
  nodes.forEach((node, index) => {
    if (node.kind !== "text" || !hasLineBreak(node.value)) {
      result.push(node);
      return;
    }
    const blank = isBlank(node.value);
    if (blank && (position.ignoring || position.parentTag === undefined)) {
      return;
    }
    if (context.whitespace === "preserve") {
      result.push(node);
      return;
    }
    if (blank) {
      if (!startsLine(index) && !endsLine(index) && !followsSpace()) {
        const space: HtmlNode = { kind: "text", value: " " };
        guessed.add(space);
        result.push(space);
      }
      return;
    }
    let value = node.value;
    const leading = /^[ \t\n\r\f]+/.exec(value)?.[0] ?? "";
    if (hasLineBreak(leading)) {
      value = `${startsLine(index) || followsSpace() ? "" : " "}${value.slice(leading.length)}`;
    }
    const trailing = /[ \t\n\r\f]+$/.exec(value)?.[0] ?? "";
    if (hasLineBreak(trailing)) {
      value = `${value.slice(0, -trailing.length)}${endsLine(index) ? "" : " "}`;
    }
    value = value.replace(
      /[ \t\f]*[\n\r][ \t\n\r\f]*/g,
      (run, offset: number) =>
        offset === 0 || offset + run.length === value.length ? run : " ",
    );
    result.push({ kind: "text", value });
  });
  return result;
}

/** How a comment that could be one of the engine's annotations starts. */
const MARKER_START =
  /^(?:if[: ]|else(?: if:|$)|for:|slot(?:$|[: (])|component:|tag:|passthrough:|spread:|property |on |\/(?:if|for|slot|component)$)/;

/** A block the engine's comments open, while its content is being read. */
interface Frame {
  kind: "root" | "if" | "for" | "slot" | "component";
  /** The list nodes are added to: the block's content, or a branch's. */
  list: TemplateNode[];
  /** The comments that opened the block and its branches, as written. */
  comments: Array<{ text: string; list: TemplateNode[] }>;
  /** The node the block becomes when it closes. */
  node?: ConditionalNode | IterationNode | SlotNode | ElementNode;
  /** The annotation of a slot or component block. */
  annotation?: EngineAnnotation;
  /**
   * Whether a later block of the same kind closed while this one was open:
   * its closing comment could have been this block's.
   */
  closedInside?: boolean;
}

/** An annotation waiting for the element it describes. */
interface PendingAnnotation {
  annotation: EngineAnnotation;
  text: string;
}

function commentNode(text: string): TemplateNode {
  return { type: "comment", content: text };
}

function attributeValue(
  name: string,
  written: string,
  tag: string,
  context: ReadContext,
): AttributeValue {
  const expression = context.engineAnnotations
    ? wholePlaceholder(written)
    : undefined;
  if (expression !== undefined) {
    return { $expression: expression };
  }
  if (
    (written === "" || written.toLowerCase() === name.toLowerCase()) &&
    boundAttributeForm(name, tag) === "boolean"
  ) {
    return true;
  }
  return written;
}

function classAttribute(
  value: string,
  context: ReadContext,
): Attributes["class"] | undefined {
  const entries: ClassEntry[] = readClassValue(
    value,
    context.engineAnnotations,
  );
  if (entries.length === 0) {
    return undefined;
  }
  return entries.length === 1 && typeof entries[0] === "string"
    ? entries[0]
    : entries;
}

/** The attributes of a list an annotation writes, as template attributes. */
function writtenAttributes(
  attributes: WrittenAttribute[],
  tag: string,
  context: ReadContext,
): Attributes {
  const result: Attributes = {};
  for (const { name, value } of attributes) {
    if (value === undefined) {
      result[name] = true;
      continue;
    }
    const decoded = decodeAttributeValue(value);
    if (name === "class") {
      result.class = classAttribute(decoded, context);
    } else if (name === "style") {
      result.style = readStyleValue(decoded, true).style;
    } else {
      const expression = wholePlaceholder(decoded);
      result[name] =
        expression === undefined ? decoded : { $expression: expression };
    }
  }
  return result;
}

class NodeReader {
  constructor(private readonly context: ReadContext) {}

  private note(
    kind: ReportKind,
    topic: string,
    node: object | undefined,
    message: string,
  ): void {
    this.context.entries.push({ kind, topic, node, message });
  }

  /** Reads a run of sibling HTML nodes into template nodes. */
  read(nodes: HtmlNode[], position: SiblingPosition): TemplateNode[] {
    const guessed = new Set<HtmlNode>();
    const siblings = normalizeWhitespace(
      nodes,
      position,
      this.context,
      guessed,
    );
    const root: Frame = { kind: "root", list: [], comments: [] };
    const frames: Frame[] = [root];
    let pending: PendingAnnotation[] = [];
    const top = (): Frame => frames[frames.length - 1];
    const add = (node: TemplateNode): void => {
      top().list.push(node);
    };
    const flushPending = (): void => {
      for (const { text } of pending) {
        const node = commentNode(text);
        add(node);
        this.note(
          "left",
          "annotation",
          node,
          `The comment '${text}' describes an element, and none follows it; it is kept as a comment`,
        );
      }
      pending = [];
    };

    for (const sibling of siblings) {
      if (sibling.kind === "text") {
        flushPending();
        const texts = this.context.engineAnnotations
          ? splitText(sibling.value)
          : sibling.value === ""
            ? []
            : [{ type: "text" as const, content: sibling.value }];
        for (const text of texts) {
          add(text);
          if (text.expression !== undefined) {
            this.note(
              "inferred",
              "annotation",
              text,
              `The placeholder '{{ ${text.expression} }}' is read as the expression '${text.expression}'`,
            );
          }
        }
        if (guessed.has(sibling) && texts.length === 1) {
          this.note(
            "guessed",
            "whitespace",
            texts[0],
            "The line break between two inline nodes is written as one space, as a browser renders it; remove the text node if the two should touch",
          );
        }
        continue;
      }
      if (sibling.kind === "element") {
        const element = this.readElement(sibling, position);
        if (element === undefined) {
          continue;
        }
        this.applyAnnotations(element, pending, add);
        pending = [];
        add(element);
        continue;
      }
      // A comment: an annotation of the engine's, or the author's own.
      const raw = sibling.value;
      const text = unescapeComment(
        raw.startsWith(" ") && raw.endsWith(" ") && raw.length >= 2
          ? raw.slice(1, -1)
          : raw.trim(),
      );
      const annotation = this.context.engineAnnotations
        ? readEngineAnnotation(text)
        : undefined;
      if (annotation === undefined) {
        flushPending();
        const node = commentNode(text);
        add(node);
        if (this.context.engineAnnotations && MARKER_START.test(text)) {
          this.note(
            "left",
            "annotation",
            node,
            `The comment '${text}' starts as one of the engine's annotations and does not read as one; it is kept as a comment`,
          );
        }
        continue;
      }
      if (ELEMENT_ANNOTATION_KINDS.has(annotation.kind)) {
        pending.push({ annotation, text });
        continue;
      }
      if (annotation.kind === "component") {
        const node: ElementNode = {
          type: "element",
          tag: annotation.tag,
          ...(annotation.attributes.length === 0
            ? {}
            : {
                attributes: writtenAttributes(
                  annotation.attributes,
                  annotation.tag,
                  this.context,
                ),
              }),
          ...(annotation.scope === undefined
            ? {}
            : { slotScope: annotation.scope }),
        };
        this.applyAnnotations(node, pending, add);
        pending = [];
        frames.push({
          kind: "component",
          list: [],
          comments: [{ text, list: [] }],
          node,
          annotation,
        });
        continue;
      }
      flushPending();
      switch (annotation.kind) {
        case "if": {
          const node: ConditionalNode = {
            type: "conditional",
            conditions: [
              {
                statement: "if",
                condition: annotation.condition,
                children: [],
              },
            ],
          };
          const list = node.conditions[0].children;
          frames.push({ kind: "if", list, comments: [{ text, list }], node });
          break;
        }
        case "else-if":
        case "else": {
          this.demoteOptional(frames, "if");
          const frame = top();
          const conditional = frame.node as ConditionalNode | undefined;
          const last =
            conditional?.conditions[conditional.conditions.length - 1];
          if (
            frame.kind !== "if" ||
            conditional === undefined ||
            last?.statement === "else"
          ) {
            this.stray(text, add);
            break;
          }
          const branch =
            annotation.kind === "else"
              ? { statement: "else" as const, children: [] }
              : {
                  statement: "else-if" as const,
                  condition: annotation.condition,
                  children: [],
                };
          conditional.conditions.push(branch);
          frame.list = branch.children;
          frame.comments.push({ text, list: branch.children });
          break;
        }
        case "for": {
          const node: IterationNode = {
            type: "iteration",
            items: annotation.items,
            item: annotation.item,
            ...(annotation.index === undefined
              ? {}
              : { index: annotation.index }),
            ...(annotation.key === undefined ? {} : { key: annotation.key }),
            children: [],
          };
          frames.push({
            kind: "for",
            list: node.children,
            comments: [{ text, list: node.children }],
            node,
          });
          break;
        }
        case "slot": {
          // A slot's fallback holds no slot, so a slot still open here has
          // no fallback: it is its opening comment alone.
          // Content projected into a component's named slot may hold one.
          if (
            top().kind === "slot" &&
            !(
              frames[frames.length - 2].kind === "component" &&
              (top().node as SlotNode).name !== undefined &&
              (top().node as SlotNode).exposes === undefined
            )
          ) {
            this.unwind(frames);
          }
          const node: SlotNode = {
            type: "slot",
            ...(annotation.name === undefined ? {} : { name: annotation.name }),
            ...(annotation.exposes === undefined
              ? {}
              : { exposes: annotation.exposes }),
          };
          frames.push({
            kind: "slot",
            list: [],
            comments: [{ text, list: [] }],
            node,
            annotation,
          });
          break;
        }
        case "end-if":
          this.close(frames, "if", text);
          break;
        case "end-for":
          this.close(frames, "for", text);
          break;
        case "end-slot":
          this.close(frames, "slot", text);
          break;
        case "end-component":
          this.close(frames, "component", text);
          break;
        default:
          add(commentNode(text));
      }
    }
    flushPending();
    while (frames.length > 1) {
      this.unwind(frames);
    }
    return root.list;
  }

  private stray(text: string, add: (node: TemplateNode) => void): void {
    const node = commentNode(text);
    add(node);
    this.note(
      "left",
      "annotation",
      node,
      `The comment '${text}' closes or continues a block that is not open there; it is kept as a comment`,
    );
  }

  /**
   * Closes the blocks above the nearest block of a kind that have no
   * closing comment of their own: a slot without a fallback and a
   * component with nothing projected are the opening comment alone.
   */
  private demoteOptional(frames: Frame[], kind: Frame["kind"]): void {
    const index = this.nearest(frames, kind);
    if (index === -1) {
      return;
    }
    while (frames.length - 1 > index) {
      this.unwind(frames);
    }
  }

  /** The nearest open block of a kind, not looking past an `if` or a `for`. */
  private nearest(frames: Frame[], kind: Frame["kind"]): number {
    for (let index = frames.length - 1; index > 0; index -= 1) {
      if (frames[index].kind === kind) {
        return index;
      }
      if (frames[index].kind === "if" || frames[index].kind === "for") {
        return -1;
      }
    }
    return -1;
  }

  /**
   * Ends the innermost block without a closing comment: a slot or a
   * component stands alone and its content follows it; an `if` or a `for`
   * that never closes goes back to the comments it was written as.
   */
  private unwind(frames: Frame[]): void {
    const frame = frames.pop()!;
    const parent = frames[frames.length - 1];
    if (frame.kind === "slot" || frame.kind === "component") {
      const scoped =
        frame.annotation?.kind === "slot" &&
        frame.annotation.scope !== undefined;
      if (scoped) {
        // Only a projection names a scope, and a projection always closes.
        const node = commentNode(frame.comments[0].text);
        parent.list.push(node, ...frame.list);
        this.note(
          "left",
          "annotation",
          node,
          `The comment '${frame.comments[0].text}' opens a named slot's content that never closes; it is kept as a comment`,
        );
        return;
      }
      // Named-slot blocks read inside a component that stands alone are
      // slots with a fallback.
      for (const child of frame.list) {
        const projection =
          child.type === "slot" ? projections.get(child) : undefined;
        if (child.type === "slot" && projection !== undefined) {
          child.fallback = projection.content;
          projections.delete(child);
        }
      }
      parent.list.push(frame.node as TemplateNode, ...frame.list);
      this.noteBlock(frame);
      if (frame.closedInside === true) {
        this.note(
          "guessed",
          "annotation",
          frame.node,
          `'${frame.comments[0].text}' is read as standing alone, and the closing comment after it as closing a later block of the same kind; the html output is the same either way`,
        );
      }
      return;
    }
    for (const { text, list } of frame.comments) {
      const node = commentNode(text);
      parent.list.push(node, ...list);
      this.note(
        "left",
        "annotation",
        node,
        `The comment '${text}' opens a block that never closes; it is kept as a comment`,
      );
    }
  }

  private close(frames: Frame[], kind: Frame["kind"], text: string): void {
    let index = this.nearest(frames, kind);
    // The engine writes no closing comment for a block without content: an
    // empty block of the kind stands alone, and the comment closes the one
    // before it.
    while (index !== -1) {
      while (frames.length - 1 > index) {
        this.unwind(frames);
      }
      if (frames[index].list.length > 0) {
        break;
      }
      this.unwind(frames);
      index = this.nearest(frames, kind);
    }
    if (index === -1) {
      this.stray(text, (node) => frames[frames.length - 1].list.push(node));
      return;
    }
    const frame = frames.pop()!;
    const parent = frames[frames.length - 1];
    // An earlier block of the same kind that is still open could have been
    // the one this comment closes.
    for (let below = frames.length - 1; below > 0; below -= 1) {
      if (frames[below].kind === "if" || frames[below].kind === "for") {
        break;
      }
      if (frames[below].kind === kind) {
        frames[below].closedInside = true;
      }
    }
    if (frame.kind === "slot") {
      const slot = frame.node as SlotNode;
      const annotation = frame.annotation as Extract<
        EngineAnnotation,
        { kind: "slot" }
      >;
      const projectable =
        parent.kind === "component" && slot.name !== undefined;
      if (annotation.scope !== undefined && !projectable) {
        const opening = commentNode(frame.comments[0].text);
        parent.list.push(opening, ...frame.list, commentNode(text));
        this.note(
          "left",
          "annotation",
          opening,
          `The comment '${frame.comments[0].text}' names a scope, as content projected into a component's named slot does, and sits in no component reference; it is kept as a comment`,
        );
        return;
      }
      if (projectable && annotation.exposes === undefined) {
        // Content projected into the composed component's named slot, if
        // the block ends the component's content; decided when it closes.
        projections.set(slot, {
          content: frame.list,
          scope: annotation.scope,
        });
      } else {
        slot.fallback = frame.list;
      }
    } else if (frame.kind === "component") {
      this.closeComponent(frame);
    }
    parent.list.push(frame.node as TemplateNode);
    this.noteBlock(frame);
  }

  /** Lists a block read from the engine's comments. */
  private noteBlock(frame: Frame): void {
    const what =
      frame.kind === "if"
        ? "a conditional"
        : frame.kind === "for"
          ? "an iteration"
          : frame.kind === "slot"
            ? "a slot"
            : "a component reference";
    this.note(
      "inferred",
      "annotation",
      frame.node,
      `The comment '${frame.comments[0].text}' is read as ${what}`,
    );
    const exposes =
      frame.kind === "slot" ? (frame.node as SlotNode).exposes : undefined;
    if (exposes !== undefined) {
      this.note(
        "left",
        "annotation",
        frame.node,
        `The slot exposes ${Object.keys(exposes).join(", ")}, and the html output does not carry the type of an exposed value; write each 'type' again where the template had one`,
      );
    }
  }

  /**
   * Gives a component reference its content: the default children, and the
   * named-slot blocks that end it as `slots`.
   */
  private closeComponent(frame: Frame): void {
    const node = frame.node as ElementNode;
    const children = [...frame.list];
    const named: Array<[string, ProjectedContent]> = [];
    while (children.length > 0) {
      const last = children[children.length - 1];
      const projection =
        last.type === "slot" ? projections.get(last) : undefined;
      if (
        last.type !== "slot" ||
        projection === undefined ||
        last.name === undefined ||
        named.some(([name]) => name === last.name)
      ) {
        break;
      }
      named.unshift([last.name, projection]);
      children.pop();
    }
    // A named-slot block that is not at the end is a slot with a fallback.
    for (const child of children) {
      if (child.type === "slot" && projections.has(child)) {
        child.fallback = projections.get(child)!.content;
        projections.delete(child);
      }
    }
    if (children.length > 0) {
      node.children = children;
    }
    for (const [name, projection] of named) {
      if (projection.scope === undefined) {
        this.note(
          "guessed",
          "annotation",
          node,
          `The 'slot: ${name}' block that ends the content of the component reference is read as content projected into its '${name}' slot; a slot of this component with a fallback is written the same way`,
        );
      }
    }
    if (named.length > 0) {
      node.slots = Object.fromEntries(
        named.map(([name, projection]) => [
          name,
          projection.scope === undefined
            ? projection.content
            : { content: projection.content, slotScope: projection.scope },
        ]),
      );
    }
  }

  /** Writes the annotations before an element onto it. */
  private applyAnnotations(
    element: ElementNode,
    pending: PendingAnnotation[],
    add: (node: TemplateNode) => void,
  ): void {
    const tag =
      typeof element.tag === "string" ? element.tag : element.tag.default;
    const attributes: Attributes = { ...(element.attributes ?? {}) };
    const spreads: ExpressionBinding[] = [];
    const events: EventDefinition[] = [];
    const kept = new Set<string>();
    const keep = (text: string, why: string): void => {
      const node = commentNode(text);
      add(node);
      kept.add(text);
      this.note("left", "annotation", node, why);
    };
    pending.forEach(({ annotation, text }, index) => {
      switch (annotation.kind) {
        case "tag":
          if (annotation.default === tag) {
            element.tag = {
              $expression: annotation.expression,
              default: annotation.default,
            };
          } else {
            keep(
              text,
              `The comment '${text}' names a default tag the element after it does not have; it is kept as a comment`,
            );
          }
          break;
        case "passthrough":
          if (
            this.context.passthrough &&
            annotation.description === PASSTHROUGH_ROOT_DESCRIPTION
          ) {
            element.passthrough = true;
            this.context.passthroughRead += 1;
          } else if (annotation.description === PASSTHROUGH_ROOT_DESCRIPTION) {
            keep(
              text,
              `The comment '${text}' marks the element as taking the consumer's attributes, and the component's root takes a form whose props the HTML does not hold; it is kept as a comment. Write 'passthrough: true' on the element once the props are declared`,
            );
          } else {
            keep(
              text,
              `The comment '${text}' describes how a component routes its consumer's attributes, which cannot be read back exactly; it is kept as a comment. Write 'passthrough' on the element by hand`,
            );
          }
          break;
        case "spread":
          spreads.push({ $expression: annotation.expression });
          break;
        case "event":
          events.push({
            name: annotation.name,
            handler: annotation.handler,
            ...(annotation.modifiers === undefined
              ? {}
              : { modifiers: annotation.modifiers }),
          } as EventDefinition);
          break;
        case "property":
          if (boundAttributeForm(annotation.name, tag) === "property") {
            attributes[annotation.name] = { $expression: annotation.value };
          } else {
            keep(
              text,
              `The comment '${text}' names a property this element does not have; it is kept as a comment`,
            );
          }
          break;
        case "conditional-attributes": {
          const [only] = annotation.attributes;
          const entryFollows = pending
            .slice(index + 1)
            .some(
              (later) =>
                later.annotation.kind === "conditional-attributes" &&
                !(
                  later.annotation.attributes.length === 1 &&
                  later.annotation.attributes[0].value === undefined &&
                  boundAttributeForm(
                    later.annotation.attributes[0].name,
                    tag,
                  ) === "boolean"
                ),
            );
          if (
            annotation.attributes.length === 1 &&
            only.value === undefined &&
            !entryFollows &&
            attributes[only.name] === undefined &&
            boundAttributeForm(only.name, tag) === "boolean"
          ) {
            // A boolean attribute bound to an expression.
            attributes[only.name] = { $expression: annotation.condition };
            if (only.name === "checked" || only.name === "selected") {
              const initial =
                only.name === "checked" ? "defaultChecked" : "defaultSelected";
              this.note(
                "guessed",
                "annotation",
                element,
                `'${text}' is read as '${only.name}' bound to the expression. The html output writes a bound '${initial}', and a select's value on its options, the same way: bind '${initial}', or the select's 'value' or 'defaultValue', if that is what the component had`,
              );
            }
            break;
          }
          const entry: ConditionalAttributes = {
            condition: annotation.condition,
            attributes: writtenAttributes(
              annotation.attributes,
              tag,
              this.context,
            ),
          };
          (element.conditionalAttributes ??= []).push(entry);
          const markers = Object.entries(entry.attributes).filter(
            ([name, value]) =>
              typeof value === "string" && isConditionalMarker(name, value),
          );
          if (markers.length === 1) {
            const [[attribute, value]] = markers;
            this.context.conditionalMarkers.set(entry, {
              element,
              attribute,
              value: value as string,
            });
          }
          break;
        }
        default:
          break;
      }
    });
    for (const { text } of pending) {
      if (!kept.has(text)) {
        this.note(
          "inferred",
          "annotation",
          element,
          `The comment '${text}' is read onto the element after it`,
        );
      }
    }
    if (spreads.length > 0) {
      attributes.$spread = spreads.length === 1 ? spreads[0] : spreads;
    }
    if (Object.keys(attributes).length > 0) {
      element.attributes = attributes;
    }
    if (events.length > 0) {
      element.events = events;
    }
  }

  private readElement(
    source: HtmlElement,
    position: SiblingPosition,
  ): ElementNode | undefined {
    const { context } = this;
    const tag = source.tag;
    if (tag === "script" && !source.foreign) {
      this.note(
        "left",
        "script",
        undefined,
        `A <script> element is dropped${source.attributes.some((attribute) => attribute.name === "src") ? ` (src="${source.attributes.find((attribute) => attribute.name === "src")?.value}")` : ""}: a template holds no page script. Behavior goes into the component's 'script', its events and its props`,
      );
      return undefined;
    }
    if (tag === "style" && !source.foreign) {
      // Read as the stylesheet, by the import as a whole.
      return undefined;
    }
    if (
      tag === "link" &&
      source.attributes.some(
        (attribute) =>
          attribute.name === "rel" &&
          attribute.value.toLowerCase().split(/\s+/).includes("stylesheet"),
      )
    ) {
      if (context.stylesheetGiven) {
        return undefined;
      }
      this.note(
        "left",
        "styles",
        undefined,
        `The stylesheet link to '${source.attributes.find((attribute) => attribute.name === "href")?.value ?? ""}' is dropped: a build writes its own. Its rules are read only when that stylesheet is given to the import`,
      );
      return undefined;
    }

    const node: ElementNode = { type: "element", tag };
    const attributes: Attributes = {};
    for (const { name, value } of source.attributes) {
      if (/^on[a-z]+$/.test(name)) {
        this.note(
          "left",
          "script",
          node,
          `The inline event handler ${name}="${value}" is dropped: write it as an entry of the element's 'events', with the handler in the component's 'script'`,
        );
        continue;
      }
      if (name === GENERATED_NODE_ATTRIBUTE && context.engineAnnotations) {
        context.generatedNodes.set(node, value);
        continue;
      }
      if (name === "class") {
        const classes = classAttribute(value, context);
        if (classes !== undefined) {
          attributes.class = classes;
        }
        continue;
      }
      if (name === "style") {
        // Placed once the stylesheet is known: as the node's style where
        // that renders the same, and left out where it would not. With
        // engineAnnotations, a bound declaration is the node's bound style,
        // which renders inline under every placement.
        const read = context.engineAnnotations
          ? readAnnotatedStyle(value)
          : { bound: {}, apart: [], ...readInlineStyle(value) };
        const hasBound = Object.keys(read.bound).length > 0;
        if (hasBound) {
          attributes.style = read.bound;
        }
        const left = [
          ...read.apart.map((declaration) => ({
            declaration,
            reason: BOUND_BEFORE,
          })),
          ...read.unread.map((declaration) => ({
            declaration,
            reason: NOT_A_DECLARATION,
          })),
        ];
        if (read.declarations.length > 0 || left.length > 0) {
          context.inlineStyles.set(node, {
            text: value.trim(),
            declarations: read.declarations,
            ...(hasBound ? { bound: read.bound } : {}),
            ...(left.length > 0 ? { left } : {}),
          });
        }
        if (
          !context.engineAnnotations &&
          /white-space\s*:\s*(?:pre|break-spaces)/i.test(value)
        ) {
          this.note(
            "left",
            "whitespace",
            node,
            "The style attribute sets 'white-space', so whitespace is significant in the element, and the import took indentation out of its text as a browser does without it. Check the element's text",
          );
        }
        continue;
      }
      attributes[name] = attributeValue(name, value, tag, context);
    }

    const children = VOID_ELEMENTS.has(tag)
      ? []
      : this.read(
          source.children,
          childPosition(source, position, this.context),
        );

    const display = context.displayNotes.get(source);
    if (display !== undefined) {
      this.note("guessed", "whitespace", node, display);
    }
    if (source.implied) {
      this.note(
        "inferred",
        "element",
        node,
        `The <${tag}> element is not written in the HTML: a browser adds it there, and so does the import`,
      );
    }
    if (!source.foreign && tag === "noscript") {
      this.note(
        "left",
        "element",
        node,
        "The content of the <noscript> element is read as text, as a browser with scripting reads it, not as elements. Decide whether the component needs it",
      );
    }
    if (
      context.engineAnnotations &&
      tag === "input" &&
      typeof attributes.value === "object"
    ) {
      this.note(
        "guessed",
        "annotation",
        node,
        "The bound 'value' is read as 'value'. The html output writes a bound 'defaultValue' the same way: bind 'defaultValue' if that is what the component had",
      );
    }
    if (!source.foreign) {
      this.readFormDefaults(node, tag, attributes, children);
      if (tag === "slot") {
        this.note(
          "left",
          "element",
          node,
          "A <slot> element is kept as an element, which every target renders as a tag. Where the component should take content from its consumer, replace it with a slot node: { type: 'slot' }",
        );
      } else if (tag === "template") {
        this.note(
          "left",
          "element",
          node,
          "A <template> element is kept as an element with its content as children; a browser does not render it. Decide whether the component needs it",
        );
      } else if (tag.includes("-")) {
        this.note(
          "inferred",
          "element",
          node,
          `<${tag}> is a custom element and is kept as written. Boolean attributes are not known for it, so each attribute keeps its string value`,
        );
      }
    }
    if (Object.keys(attributes).length > 0) {
      node.attributes = attributes;
    }
    if (children.length > 0) {
      node.children = children;
    }
    return node;
  }

  /**
   * A form control's static state is its default: markup's `value`,
   * `checked` and `selected` are what the control starts with, which the
   * format writes as `defaultValue`, `defaultChecked` and `defaultSelected`.
   */
  private readFormDefaults(
    node: ElementNode,
    tag: string,
    attributes: Attributes,
    children: TemplateNode[],
  ): void {
    const rename = (from: string, to: string): void => {
      const entries = Object.entries(attributes);
      for (const key of Object.keys(attributes)) {
        delete attributes[key];
      }
      for (const [name, value] of entries) {
        attributes[name === from ? to : name] = value;
      }
      this.note(
        "inferred",
        "form",
        node,
        `The static '${from}' of the <${tag}> is what the control starts with, written as '${to}'. Bind '${from}' to a prop where the component controls it`,
      );
    };
    if (tag === "input") {
      const type =
        typeof attributes.type === "string" ? attributes.type : "text";
      if (
        typeof attributes.value === "string" &&
        !IDENTITY_VALUE_INPUT_TYPES.has(type.toLowerCase())
      ) {
        rename("value", "defaultValue");
      }
      if (attributes.checked === true) {
        rename("checked", "defaultChecked");
      }
    } else if (tag === "option" && attributes.selected === true) {
      rename("selected", "defaultSelected");
    } else if (tag === "textarea" && children.length > 0) {
      const [only] = children;
      const text =
        children.length === 1 && only.type === "text" ? only : undefined;
      if (text !== undefined) {
        attributes.defaultValue =
          text.expression !== undefined
            ? { $expression: text.expression }
            : (text.content ?? "");
        children.length = 0;
        this.note(
          "inferred",
          "form",
          node,
          "The text of the <textarea> is what the control starts with, written as 'defaultValue'",
        );
      }
    }
  }
}

/** Content projected into a composed component's named slot. */
interface ProjectedContent {
  content: TemplateNode[];
  scope?: string[];
}

/** The named-slot blocks read inside a component block, until it closes. */
const projections = new WeakMap<SlotNode, ProjectedContent>();

/**
 * Reads parsed HTML into template nodes: elements with the format's
 * attribute rules, text with indentation taken out, comments, and the
 * engine's own annotations and placeholders as the nodes they stand for.
 *
 * @param nodes - The root nodes of the parsed HTML.
 * @param context - The options of the read, and what it collects.
 * @returns The template nodes.
 */
export function readNodes(
  nodes: HtmlNode[],
  context: ReadContext,
): TemplateNode[] {
  return new NodeReader(context).read(nodes, ROOT_POSITION);
}

/**
 * Lists every id another attribute refers to, so the report can say that a
 * component rendered twice would repeat it.
 *
 * @param nodes - The template nodes.
 * @returns Each such id's element, with the id and the attributes that
 *   refer to it.
 */
export function referencedIds(
  nodes: TemplateNode[],
): Array<{ node: ElementNode; id: string; references: string[] }> {
  const ids = new Map<string, ElementNode>();
  const references = new Map<string, string[]>();
  const visit = (children: TemplateNode[]): void => {
    for (const child of children) {
      if (child.type === "element") {
        for (const [name, value] of Object.entries(child.attributes ?? {})) {
          if (typeof value !== "string") {
            continue;
          }
          if (name === "id") {
            ids.set(value, child);
          } else if (ID_REFERENCE_ATTRIBUTES.has(name)) {
            for (const id of value.split(/\s+/).filter(Boolean)) {
              references.set(id, [...(references.get(id) ?? []), name]);
            }
          } else if (name === "href" && value.startsWith("#")) {
            references.set(value.slice(1), [
              ...(references.get(value.slice(1)) ?? []),
              name,
            ]);
          }
        }
        visit(child.children ?? []);
        for (const projected of Object.values(child.slots ?? {})) {
          visit(Array.isArray(projected) ? projected : projected.content);
        }
      } else if (child.type === "conditional") {
        child.conditions.forEach((branch) => visit(branch.children));
      } else if (child.type === "iteration" || child.type === "fragment") {
        visit(child.children);
      } else if (child.type === "slot") {
        visit(child.fallback ?? []);
      }
    }
  };
  visit(nodes);
  return [...ids]
    .filter(([id]) => references.has(id))
    .map(([id, node]) => ({ node, id, references: references.get(id)! }));
}
