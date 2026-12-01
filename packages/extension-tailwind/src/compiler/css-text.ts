import type { TailwindAstNode } from "./tailwind-module";

/**
 * Writes one node of Tailwind's syntax tree as CSS text, two spaces per
 * level, without a trailing newline.
 *
 * @param node - A rule, at-rule or declaration.
 * @param indentation - The indentation of the node's first line.
 * @returns The CSS text; empty for a comment or a declaration without a value.
 * @example
 * astToCss({
 *   kind: 'at-rule',
 *   name: '@property',
 *   params: '--tw-shadow',
 *   nodes: [{ kind: 'declaration', property: 'inherits', value: 'false' }],
 * });
 * // '@property --tw-shadow {\n  inherits: false;\n}'
 */
export function astToCss(node: TailwindAstNode, indentation = ""): string {
  switch (node.kind) {
    case "declaration":
      return node.value === undefined
        ? ""
        : `${indentation}${node.property}: ${node.value}${node.important === true ? " !important" : ""};`;
    case "rule":
      return block(node.selector ?? "", node.nodes ?? [], indentation);
    case "at-rule": {
      const prelude = `${node.name} ${node.params ?? ""}`.trim();
      return node.nodes === undefined || node.nodes.length === 0
        ? `${indentation}${prelude};`
        : block(prelude, node.nodes, indentation);
    }
    case "context":
    case "at-root":
      return (node.nodes ?? [])
        .map((child) => astToCss(child, indentation))
        .filter((text) => text !== "")
        .join("\n");
    default:
      return "";
  }
}

function block(
  prelude: string,
  nodes: readonly TailwindAstNode[],
  indentation: string,
): string {
  const body = nodes
    .map((child) => astToCss(child, `${indentation}  `))
    .filter((text) => text !== "");
  return [`${indentation}${prelude} {`, ...body, `${indentation}}`].join("\n");
}

/**
 * Splits a stylesheet into its top-level statements: each rule with its
 * block, each at-rule statement up to its semicolon, each comment. Braces,
 * semicolons and comment marks inside strings and comments do not count.
 *
 * @param css - The stylesheet.
 * @returns The statements in order, trimmed.
 * @example
 * topLevelStatements('@layer a, b;\n@layer a {\n  :root { --x: 1; }\n}');
 * // ['@layer a, b;', '@layer a {\n  :root { --x: 1; }\n}']
 */
export function topLevelStatements(css: string): string[] {
  const statements: string[] = [];
  let depth = 0;
  let start = 0;
  let index = 0;
  const close = (end: number): void => {
    const statement = css.slice(start, end).trim();
    if (statement !== "") {
      statements.push(statement);
    }
    start = end;
  };
  while (index < css.length) {
    const character = css[index];
    if (character === "/" && css[index + 1] === "*") {
      const end = css.indexOf("*/", index + 2);
      const after = end === -1 ? css.length : end + 2;
      if (depth === 0 && css.slice(start, index).trim() === "") {
        start = index;
        close(after);
      }
      index = after;
      continue;
    }
    if (character === '"' || character === "'") {
      index += 1;
      while (index < css.length && css[index] !== character) {
        index += css[index] === "\\" ? 2 : 1;
      }
      index += 1;
      continue;
    }
    if (character === "\\") {
      index += 2;
      continue;
    }
    if (character === "{") {
      depth += 1;
    } else if (character === "}") {
      depth -= 1;
      if (depth === 0) {
        close(index + 1);
      }
    } else if (character === ";" && depth === 0) {
      close(index + 1);
    }
    index += 1;
  }
  close(css.length);
  return statements;
}
