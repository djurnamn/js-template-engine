import { endOfString } from "./source-text";

/**
 * The class a top-level `&` of a Less source is written as while Less
 * compiles it. Less writes a top-level `&` as nothing (`&:hover` becomes
 * `:hover`), so the class keeps its place through the compile and is
 * written back as `&`, which the loader reads as the component's root, as
 * it does in CSS and SCSS.
 */
const LESS_ROOT_CLASS = "stylesheet-loader-less-root-7d3f";

/** The at-rules whose rules stand where the at-rule stands. */
const GROUPING_AT_RULE =
  /^@(?:media|supports|container|layer|document|-moz-document|scope|starting-style)\b/i;

/** What a block of a Less source is, for the `&` of the rules it holds. */
type BlockKind = "rule" | "grouping" | "other";

/**
 * Writes each `&` in the selector of a Less rule at the top of the source
 * (or inside `@media`, `@supports` and the other grouping at-rules there)
 * as a class Less keeps, so the compiled CSS can say where it stood. A rule
 * nested in another rule, a mixin definition's body and a detached ruleset
 * keep their `&`, which Less gives their parent's selector. An `&` in a
 * comment, a string or an `@{...}` interpolation is left as it is.
 *
 * @param text - The Less source.
 * @returns The source with each top-level `&` marked; the text as it is
 *   when none is.
 *
 * @example
 * markLessRoot('&:hover { color: red }');
 * // '.stylesheet-loader-less-root-7d3f:hover { color: red }'
 */
export function markLessRoot(text: string): string {
  if (!text.includes("&")) {
    return text;
  }
  const marked: number[] = [];
  const blocks: BlockKind[] = [];
  let preludeStart = 0;
  let ampersands: number[] = [];
  let parentheses = 0;
  let i = 0;
  while (i < text.length) {
    const character = text[i];
    const next = text[i + 1];
    if (character === "\\") {
      i += 2;
      continue;
    }
    if (character === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
      continue;
    }
    // A `//` inside parentheses is part of a `url(...)`, not a comment.
    if (character === "/" && next === "/" && parentheses === 0) {
      const end = text.indexOf("\n", i + 2);
      i = end === -1 ? text.length : end + 1;
      continue;
    }
    if (character === '"' || character === "'") {
      i = endOfString(text, i);
      continue;
    }
    if (character === "@" && next === "{") {
      const end = text.indexOf("}", i + 2);
      i = end === -1 ? text.length : end + 1;
      continue;
    }
    if (character === "(") {
      parentheses += 1;
    } else if (character === ")") {
      parentheses = Math.max(0, parentheses - 1);
    } else if (character === "&") {
      ampersands.push(i);
    } else if (parentheses === 0 && character === ";") {
      preludeStart = i + 1;
      ampersands = [];
    } else if (character === "{") {
      const prelude = text
        .slice(preludeStart, i)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/[^\n]*/g, "")
        .trim();
      const kind: BlockKind = !prelude.startsWith("@")
        ? "rule"
        : GROUPING_AT_RULE.test(prelude)
          ? "grouping"
          : "other";
      if (kind === "rule" && blocks.every((block) => block === "grouping")) {
        marked.push(...ampersands);
      }
      blocks.push(kind);
      preludeStart = i + 1;
      ampersands = [];
      parentheses = 0;
    } else if (character === "}") {
      blocks.pop();
      preludeStart = i + 1;
      ampersands = [];
      parentheses = 0;
    }
    i += 1;
  }
  if (marked.length === 0) {
    return text;
  }
  let written = "";
  let from = 0;
  for (const position of marked) {
    written += `${text.slice(from, position)}.${LESS_ROOT_CLASS}`;
    from = position + 1;
  }
  return written + text.slice(from);
}

/**
 * Writes the class {@link markLessRoot} gave each top-level `&` of a Less
 * source back as `&` in the CSS Less compiled.
 *
 * @param css - The compiled CSS.
 * @returns The CSS with each marked `&` back in its place.
 */
export function unmarkLessRoot(css: string): string {
  return css.split(`.${LESS_ROOT_CLASS}`).join("&");
}
