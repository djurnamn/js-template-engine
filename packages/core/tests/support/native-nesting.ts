import {
  parseStylesheet,
  type CssItem,
} from "../../src/html/writers/css-parse";
import { isSingleCompound } from "../../src/html/writers/nested-blocks";

/**
 * Expands native CSS nesting the way a browser reads it (CSS Nesting): a
 * nested selector's `&` stands for `:is(<parent>)`, a nested selector
 * without `&` is a descendant of `:is(<parent>)`, and the declarations of an
 * at-rule nested in a style rule apply to `:is(<parent>)`, and a statement
 * at-rule in a style rule stays among that rule's declarations. `:is(X)` is then
 * written as `X` wherever X is one compound selector, the only place the two
 * are the same - so a parent that is a list, holds a combinator or names a
 * pseudo-element stays visible as `:is(...)` in the result.
 *
 * @param css - Stylesheet text using native nesting.
 * @returns Flat CSS, in the order a browser applies the rules.
 */
export function expandNativeNesting(css: string): string {
  const out: string[] = [];
  const walk = (
    items: readonly CssItem[],
    parent: string | undefined,
    wrappers: readonly string[],
  ): void => {
    // A statement at-rule inside a rule (`@apply px-4;`) is part of the
    // rule's own block, among its declarations.
    const isStatement = (item: CssItem): boolean =>
      parent !== undefined &&
      item.type === "at-rule" &&
      item.children === undefined;
    const declarations = items.filter(
      (item) => item.type === "declaration" || isStatement(item),
    );
    if (declarations.length > 0 && parent !== undefined) {
      out.push(
        wrap(
          `${parent} { ${declarations
            .map((item) =>
              item.type === "declaration"
                ? `${item.property}: ${item.value};`
                : item.type === "at-rule"
                  ? `${item.header};`
                  : "",
            )
            .join(" ")} }`,
          wrappers,
        ),
      );
    }
    for (const item of items) {
      if (item.type === "rule") {
        walk(
          item.children,
          parent === undefined
            ? item.selector
            : resolveAgainst(item.selector, parent),
          wrappers,
        );
      } else if (item.type === "at-rule") {
        if (item.children === undefined) {
          if (!isStatement(item)) {
            out.push(wrap(`${item.header};`, wrappers));
          }
        } else {
          walk(
            item.children,
            parent === undefined ? undefined : `:is(${parent})`,
            [...wrappers, item.header],
          );
        }
      }
    }
  };
  walk(parseStylesheet(css, "The stylesheet"), undefined, []);
  return out.join("\n");
}

/** A nested selector list resolved against its parent, per CSS Nesting. */
function resolveAgainst(selector: string, parent: string): string {
  return splitList(selector)
    .map((member) =>
      member.includes("&")
        ? member.replace(/&/g, `:is(${parent})`)
        : `:is(${parent}) ${member}`,
    )
    .join(", ");
}

/** Wraps a rule in at-rules, the first outermost. */
function wrap(rule: string, wrappers: readonly string[]): string {
  return wrappers.reduceRight(
    (inner, wrapper) => `${wrapper} { ${inner} }`,
    rule,
  );
}

/** Splits a selector list at its top-level commas. */
function splitList(selector: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < selector.length; i += 1) {
    const character = selector[i];
    if (character === "(" || character === "[") depth += 1;
    else if (character === ")" || character === "]") depth -= 1;
    else if (character === "," && depth === 0) {
      parts.push(selector.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(selector.slice(start).trim());
  return parts;
}

/**
 * Writes `:is(X)` as `X` wherever X is one compound selector that may stand
 * where `:is()` stood (it starts with a class, id, attribute or pseudo-class,
 * or the `:is()` starts a compound), innermost first.
 */
export function simplifyIs(selector: string): string {
  let current = selector;
  for (;;) {
    let changed = false;
    let searchFrom = 0;
    for (;;) {
      const start = current.indexOf(":is(", searchFrom);
      if (start === -1) break;
      let depth = 0;
      let end = start + 3;
      for (; end < current.length; end += 1) {
        if (current[end] === "(") depth += 1;
        else if (current[end] === ")") {
          depth -= 1;
          if (depth === 0) break;
        }
      }
      const inner = current.slice(start + 4, end);
      const startsCompound =
        start === 0 || /[\s>+~,(]/.test(current[start - 1]);
      if (
        !inner.includes(":is(") &&
        isSingleCompound(inner) &&
        (startsCompound || /^[.#[:]/.test(inner))
      ) {
        current = current.slice(0, start) + inner + current.slice(end + 1);
        changed = true;
        break;
      }
      searchFrom = start + 1;
    }
    if (!changed) return current;
  }
}
