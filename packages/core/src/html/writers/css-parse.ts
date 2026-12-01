import { TemplateError } from "../../TemplateError";

/** One item of a parsed stylesheet. */
export type CssItem =
  | { readonly type: "declaration"; property: string; value: string }
  | { readonly type: "rule"; selector: string; children: CssItem[] }
  | {
      readonly type: "at-rule";
      /** The at-rule's name and prelude, `@media (min-width: 40rem)`. */
      header: string;
      /** The block's items; `undefined` for a statement (`@import ...;`). */
      children?: CssItem[];
    };

/**
 * Parses a stylesheet into its rules, at-rules and declarations, nesting
 * included. Comments are left out; quoted strings and parentheses are kept
 * whole, so a `;`, `{` or `}` inside them splits nothing.
 *
 * @param css - The stylesheet.
 * @param describe - What the stylesheet is, for the error message.
 * @returns The stylesheet's top-level items, in order.
 * @throws TemplateError When a brace is unbalanced, or a statement inside a
 *   block is neither a declaration nor an at-rule.
 *
 * @example
 * parseStylesheet('@import "x.css"; .a { color: red; }', 'the style');
 * // [{ type: 'at-rule', header: '@import "x.css"' },
 * //  { type: 'rule', selector: '.a', children: [{ type: 'declaration', property: 'color', value: 'red' }] }]
 */
export function parseStylesheet(css: string, describe: string): CssItem[] {
  let index = 0;

  const fail = (detail: string): never => {
    throw new TemplateError(`${describe} cannot be read as CSS: ${detail}`);
  };

  const segment = (text: string, items: CssItem[]): void => {
    const trimmed = text.trim();
    if (trimmed === "") {
      return;
    }
    if (trimmed.startsWith("@")) {
      items.push({ type: "at-rule", header: trimmed });
      return;
    }
    const colon = trimmed.indexOf(":");
    if (colon <= 0) {
      fail(`'${trimmed}' is neither a declaration nor an at-rule`);
    }
    items.push({
      type: "declaration",
      property: trimmed.slice(0, colon).trim(),
      value: trimmed.slice(colon + 1).trim(),
    });
  };

  const parseBlock = (nested: boolean): CssItem[] => {
    const items: CssItem[] = [];
    let buffer = "";
    let depth = 0;
    while (index < css.length) {
      const character = css[index];
      if (character === "/" && css[index + 1] === "*") {
        const end = css.indexOf("*/", index + 2);
        index = end === -1 ? css.length : end + 2;
        continue;
      }
      if (character === '"' || character === "'") {
        let end = index + 1;
        while (end < css.length && css[end] !== character) {
          end += css[end] === "\\" ? 2 : 1;
        }
        buffer += css.slice(index, end + 1);
        index = end + 1;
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
        const head = buffer.trim();
        buffer = "";
        const children = parseBlock(true);
        items.push(
          head.startsWith("@")
            ? { type: "at-rule", header: head, children }
            : { type: "rule", selector: head, children },
        );
      } else if (character === ";") {
        segment(buffer, items);
        buffer = "";
      } else if (character === "}") {
        if (!nested) {
          fail("a '}' closes no block");
        }
        segment(buffer, items);
        return items;
      } else {
        buffer += character;
      }
    }
    if (nested) {
      fail("a '{' is never closed");
    }
    segment(buffer, items);
    return items;
  };

  return parseBlock(false);
}
