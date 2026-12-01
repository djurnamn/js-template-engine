import { parse, parseFragment } from "parse5";

/** An element of the parsed HTML. */
export interface HtmlElement {
  kind: "element";
  /** The tag, in the casing HTML gives it (`div`, `linearGradient`). */
  tag: string;
  /** The attributes, in source order, each name as HTML cases it. */
  attributes: Array<{ name: string; value: string }>;
  children: HtmlNode[];
  /** Whether the element is SVG or MathML content, or inside it. */
  foreign: boolean;
  /**
   * Whether the parser added the element itself, as HTML requires, with no
   * tag in the source: a `tbody` around the rows of a table.
   */
  implied: boolean;
}

/** A run of text, with entities decoded. */
export interface HtmlText {
  kind: "text";
  value: string;
}

/** A comment, without its delimiters. */
export interface HtmlComment {
  kind: "comment";
  value: string;
}

/** One node of the parsed HTML. */
export type HtmlNode = HtmlElement | HtmlText | HtmlComment;

/** What {@link parseHtml} read. */
export interface ParsedHtml {
  /** The nodes to import: a fragment's own, or a document's body. */
  nodes: HtmlNode[];
  /** Whether the input was a whole document, whose body was taken. */
  document: boolean;
  /** The attributes of a document's `body`, which is not imported itself. */
  bodyAttributes: Array<{ name: string; value: string }>;
}

interface Parse5Node {
  nodeName: string;
  tagName?: string;
  namespaceURI?: string;
  attrs?: Array<{ name: string; value: string; prefix?: string }>;
  childNodes?: Parse5Node[];
  content?: Parse5Node;
  value?: string;
  data?: string;
  sourceCodeLocation?: unknown;
}

const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

function convert(node: Parse5Node): HtmlNode | undefined {
  if (node.nodeName === "#text") {
    return { kind: "text", value: node.value ?? "" };
  }
  if (node.nodeName === "#comment") {
    return { kind: "comment", value: node.data ?? "" };
  }
  if (node.tagName === undefined) {
    return undefined;
  }
  // A <template> keeps its children in a fragment of its own.
  const children = node.content?.childNodes ?? node.childNodes ?? [];
  return {
    kind: "element",
    tag: node.tagName,
    attributes: (node.attrs ?? []).map((attribute) => ({
      name:
        attribute.prefix === undefined || attribute.prefix === ""
          ? attribute.name
          : `${attribute.prefix}:${attribute.name}`,
      value: attribute.value,
    })),
    children: convertAll(children),
    foreign:
      node.namespaceURI !== undefined && node.namespaceURI !== HTML_NAMESPACE,
    implied:
      node.sourceCodeLocation === undefined || node.sourceCodeLocation === null,
  };
}

function convertAll(nodes: Parse5Node[]): HtmlNode[] {
  return nodes.flatMap((node) => {
    const converted = convert(node);
    return converted === undefined ? [] : [converted];
  });
}

function findElement(nodes: Parse5Node[], tag: string): Parse5Node | undefined {
  for (const node of nodes) {
    if (node.tagName === tag) {
      return node;
    }
    const found = findElement(node.childNodes ?? [], tag);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

/**
 * Parses HTML as a browser does. Input that is a whole document (it has a
 * doctype, or an `html`, `head` or `body` tag) gives its head's `style`
 * elements and its body's nodes; anything else is read as a fragment.
 *
 * @param html - The HTML text.
 * @returns The nodes to import and whether a document's body was taken.
 *
 * @example
 * parseHtml('<p class="note">Hello</p>').nodes;
 * // [{ kind: 'element', tag: 'p', attributes: [{ name: 'class', value: 'note' }], ... }]
 */
export function parseHtml(html: string): ParsedHtml {
  if (/<(?:!doctype|html|head|body)[\s>]/i.test(html)) {
    const document = parse(html, {
      sourceCodeLocationInfo: true,
    }) as unknown as Parse5Node;
    const head = findElement(document.childNodes ?? [], "head");
    const body = findElement(document.childNodes ?? [], "body");
    const styles = (head?.childNodes ?? []).filter(
      (node) => node.tagName === "style",
    );
    return {
      nodes: convertAll([...styles, ...(body?.childNodes ?? [])]),
      document: true,
      bodyAttributes: (body?.attrs ?? []).map(({ name, value }) => ({
        name,
        value,
      })),
    };
  }
  const fragment = parseFragment(html, {
    sourceCodeLocationInfo: true,
  }) as unknown as Parse5Node;
  return {
    nodes: convertAll(fragment.childNodes ?? []),
    document: false,
    bodyAttributes: [],
  };
}

/**
 * Decodes the entities of an attribute value written as markup writes it.
 *
 * @param value - The value between its quotes, as written.
 * @returns The value it stands for.
 *
 * @example
 * decodeAttributeValue('a &amp; b &quot;c&quot;'); // 'a & b "c"'
 */
export function decodeAttributeValue(value: string): string {
  const fragment = parseFragment(
    `<i t="${value.replace(/"/g, "&quot;")}"></i>`,
  ) as unknown as Parse5Node;
  return fragment.childNodes?.[0]?.attrs?.[0]?.value ?? value;
}
