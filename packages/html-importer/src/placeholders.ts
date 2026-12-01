import { propertiesInteract } from "@js-template-engine/core/emitter";
import postcss from "postcss";
import type {
  ClassEntry,
  ExpressionBinding,
  NestedStyleObject,
  TextNode,
} from "@js-template-engine/types";

const OPEN = "{{ ";
const CLOSE = " }}";

/**
 * Skips a quoted string starting at `start`, a template literal's
 * placeholders included.
 *
 * @returns The index after the closing quote, or the text's length when
 *   the string does not close.
 */
function skipString(text: string, start: number): number {
  const quote = text[start];
  let index = start + 1;
  while (index < text.length) {
    const character = text[index];
    if (character === "\\") {
      index += 2;
      continue;
    }
    if (character === quote) {
      return index + 1;
    }
    if (quote === "`" && character === "$" && text[index + 1] === "{") {
      index = skipBalanced(text, index + 1);
      continue;
    }
    index += 1;
  }
  return text.length;
}

/** Skips a bracketed run starting at its opening bracket. */
function skipBalanced(text: string, start: number): number {
  let depth = 0;
  let index = start;
  while (index < text.length) {
    const character = text[index];
    if (character === '"' || character === "'" || character === "`") {
      index = skipString(text, index);
      continue;
    }
    if ("([{".includes(character)) {
      depth += 1;
    } else if (")]}".includes(character)) {
      depth -= 1;
      if (depth === 0) {
        return index + 1;
      }
    }
    index += 1;
  }
  return text.length;
}

/**
 * Reads the `{{ expression }}` placeholder that starts at `start`: the
 * expression ends at the first ` }}` outside its strings and brackets, so
 * an expression holding `}}` reads whole.
 *
 * @param text - The text holding the placeholder.
 * @param start - Where its `{{` is.
 * @returns The expression and the index after the placeholder, or
 *   `undefined` when no placeholder starts there.
 *
 * @example
 * readPlaceholder("{{ open ? '}}' : name }} more", 0);
 * // { expression: "open ? '}}' : name", end: 24 }
 */
export function readPlaceholder(
  text: string,
  start: number,
): { expression: string; end: number } | undefined {
  if (!text.startsWith(OPEN, start)) {
    return undefined;
  }
  let index = start + OPEN.length;
  while (index < text.length) {
    if (text.startsWith(CLOSE, index)) {
      const expression = text.slice(start + OPEN.length, index);
      return expression.trim() === ""
        ? undefined
        : { expression, end: index + CLOSE.length };
    }
    const character = text[index];
    if (character === '"' || character === "'" || character === "`") {
      index = skipString(text, index);
    } else if ("([{".includes(character)) {
      index = skipBalanced(text, index);
    } else {
      index += 1;
    }
  }
  return undefined;
}

/** The expression of a value that is one placeholder and nothing else. */
export function wholePlaceholder(value: string): string | undefined {
  const placeholder = readPlaceholder(value, 0);
  return placeholder !== undefined && placeholder.end === value.length
    ? placeholder.expression
    : undefined;
}

/**
 * Splits text into text nodes: static runs as `content`, each
 * `{{ expression }}` placeholder as an `expression`.
 *
 * @param text - The text, entities decoded.
 * @returns The nodes, in order; none for empty text.
 *
 * @example
 * splitText('Hello {{ name }}!');
 * // [{ type: 'text', content: 'Hello ' }, { type: 'text', expression: 'name' }, { type: 'text', content: '!' }]
 */
export function splitText(text: string): TextNode[] {
  const nodes: TextNode[] = [];
  let staticStart = 0;
  let index = text.indexOf(OPEN);
  while (index !== -1) {
    const placeholder = readPlaceholder(text, index);
    if (placeholder === undefined) {
      index = text.indexOf(OPEN, index + 1);
      continue;
    }
    if (index > staticStart) {
      nodes.push({ type: "text", content: text.slice(staticStart, index) });
    }
    nodes.push({ type: "text", expression: placeholder.expression });
    staticStart = placeholder.end;
    index = text.indexOf(OPEN, staticStart);
  }
  if (staticStart < text.length) {
    nodes.push({ type: "text", content: text.slice(staticStart) });
  }
  return nodes;
}

/**
 * Reads a `class` attribute's value into its entries: each class name a
 * string, each placeholder an expression binding.
 *
 * @param value - The attribute's value.
 * @param placeholders - Whether `{{ expression }}` tokens are read.
 * @returns The entries, in order.
 */
export function readClassValue(
  value: string,
  placeholders: boolean,
): ClassEntry[] {
  const entries: ClassEntry[] = [];
  let index = 0;
  while (index < value.length) {
    if (/\s/.test(value[index])) {
      index += 1;
      continue;
    }
    const placeholder = placeholders
      ? readPlaceholder(value, index)
      : undefined;
    if (placeholder !== undefined) {
      entries.push({ $expression: placeholder.expression });
      index = placeholder.end;
      continue;
    }
    let end = index;
    while (end < value.length && !/\s/.test(value[end])) {
      end += 1;
    }
    entries.push(value.slice(index, end));
    index = end;
  }
  return entries;
}

/** Splits a declaration list at the semicolons outside strings and brackets. */
function splitDeclarations(value: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let index = 0;
  while (index < value.length) {
    const character = value[index];
    if (character === '"' || character === "'") {
      index = skipString(value, index);
    } else if (character === "(" || character === "{") {
      index = skipBalanced(value, index);
    } else if (character === ";") {
      parts.push(value.slice(start, index));
      start = index + 1;
      index += 1;
    } else {
      index += 1;
    }
  }
  parts.push(value.slice(start));
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

/**
 * Reads a `style` attribute's value into a style object. Property names
 * stay as written. A declaration that is a placeholder alone is the whole
 * object's expression, and a placeholder value a bound property.
 *
 * @param value - The attribute's value.
 * @param placeholders - Whether `{{ expression }}` values are read.
 * @returns The style object, and the declarations that did not read as
 *   `property: value`.
 *
 * @example
 * readStyleValue('color: red; --gap: 4px', false).style;
 * // { color: 'red', '--gap': '4px' }
 */
export function readStyleValue(
  value: string,
  placeholders: boolean,
): { style: NestedStyleObject; unread: string[] } {
  const style: NestedStyleObject = {};
  const unread: string[] = [];
  for (const declaration of splitDeclarations(value)) {
    const whole = placeholders ? wholePlaceholder(declaration) : undefined;
    if (whole !== undefined && style.$expression === undefined) {
      style.$expression = whole;
      continue;
    }
    const colon = declaration.indexOf(":");
    const property = colon === -1 ? "" : declaration.slice(0, colon).trim();
    const written = colon === -1 ? "" : declaration.slice(colon + 1).trim();
    if (property === "" || written === "" || /\s/.test(property)) {
      unread.push(declaration);
      continue;
    }
    const expression = placeholders ? wholePlaceholder(written) : undefined;
    const binding: ExpressionBinding | undefined =
      expression === undefined ? undefined : { $expression: expression };
    style[property] = binding ?? written;
  }
  return { style, unread };
}

/**
 * Reads a `style` attribute of the engine's html output into the bound
 * style it carries and its plain declarations. A bound declaration renders
 * as an inline style under every placement, so it stays the node's bound
 * style. A plain declaration is an inline style of the HTML, placed as one.
 * A plain declaration the bound style could decide otherwise is kept
 * apart: one after a placeholder that is the whole style, one of a
 * property also bound, and one after a bound declaration of a property it
 * interacts with, since in the HTML it wins and in a build the bound
 * declaration does.
 *
 * @param value - The attribute's value.
 * @returns The bound style, the plain declarations as
 *   {@link readInlineStyle} reads them, the plain declarations kept apart as
 *   written, and the parts that are no declaration.
 *
 * @example
 * readAnnotatedStyle('color: red; width: {{ size }}').declarations;
 * // [{ property: 'color', value: 'red', important: false }]
 */
export function readAnnotatedStyle(value: string): {
  bound: NestedStyleObject;
  declarations: Array<{ property: string; value: string; important: boolean }>;
  apart: string[];
  unread: string[];
} {
  const bound: NestedStyleObject = {};
  const unread: string[] = [];
  const plain: Array<{
    written: string;
    property: string;
    value: string;
    important: boolean;
    afterWhole: boolean;
    after: string[];
  }> = [];
  const boundProperties: string[] = [];
  for (const declaration of splitDeclarations(value)) {
    const whole = wholePlaceholder(declaration);
    if (whole !== undefined && bound.$expression === undefined) {
      bound.$expression = whole;
      continue;
    }
    const colon = declaration.indexOf(":");
    const property = colon === -1 ? "" : declaration.slice(0, colon).trim();
    const written = colon === -1 ? "" : declaration.slice(colon + 1).trim();
    if (
      property === "" ||
      (written === "" && !property.startsWith("--")) ||
      /\s/.test(property)
    ) {
      unread.push(declaration);
      continue;
    }
    const expression = wholePlaceholder(written);
    if (expression !== undefined) {
      bound[property] = { $expression: expression };
      boundProperties.push(
        property.startsWith("--") ? property : property.toLowerCase(),
      );
      continue;
    }
    const read = readInlineStyle(declaration).declarations[0];
    if (read === undefined) {
      unread.push(declaration);
      continue;
    }
    plain.push({
      written: declaration,
      ...read,
      afterWhole: bound.$expression !== undefined,
      after: [...boundProperties],
    });
  }
  const declarations: Array<{
    property: string;
    value: string;
    important: boolean;
  }> = [];
  const apart: string[] = [];
  for (const { written, after, afterWhole, ...declaration } of plain) {
    const decided =
      afterWhole ||
      boundProperties.includes(declaration.property) ||
      (!declaration.property.startsWith("--") &&
        after.some(
          (other) =>
            !other.startsWith("--") &&
            propertiesInteract(other, declaration.property),
        ));
    if (decided) {
      apart.push(written);
    } else {
      declarations.push(declaration);
    }
  }
  return { bound, declarations, apart, unread };
}

/** Whether a property and value read back from CSS as one declaration. */
function isDeclaration(property: string, value: string): boolean {
  try {
    const rule = postcss.parse(`a{${property}:${value}}`).first;
    return (
      rule?.type === "rule" &&
      rule.nodes.length === 1 &&
      rule.nodes[0].type === "decl" &&
      rule.nodes[0].prop === property
    );
  } catch {
    return false;
  }
}

/**
 * Reads a `style` attribute's value into its declarations, in order, with
 * nothing merged: a property set twice is two declarations. A standard
 * property's name is case-insensitive and is written in lower case; a
 * custom property's name is kept exactly.
 *
 * @param value - The attribute's value.
 * @returns The declarations, and the parts that are none.
 *
 * @example
 * readInlineStyle('COLOR: Red !important; --Gap: 4px').declarations;
 * // [{ property: 'color', value: 'Red', important: true }, { property: '--Gap', value: '4px', important: false }]
 */
export function readInlineStyle(value: string): {
  declarations: Array<{ property: string; value: string; important: boolean }>;
  unread: string[];
} {
  const declarations: Array<{
    property: string;
    value: string;
    important: boolean;
  }> = [];
  const unread: string[] = [];
  for (const declaration of splitDeclarations(value)) {
    const colon = declaration.indexOf(":");
    const property = colon === -1 ? "" : declaration.slice(0, colon).trim();
    const written = colon === -1 ? "" : declaration.slice(colon + 1).trim();
    if (
      property === "" ||
      (written === "" && !property.startsWith("--")) ||
      /\s/.test(property)
    ) {
      unread.push(declaration);
      continue;
    }
    if (!isDeclaration(property, written)) {
      unread.push(declaration);
      continue;
    }
    const important = /!\s*important\s*$/i.test(written);
    declarations.push({
      property: property.startsWith("--") ? property : property.toLowerCase(),
      value: written.replace(/\s*!\s*important\s*$/i, ""),
      important,
    });
  }
  return { declarations, unread };
}
