import postcss, { type AtRule, type Rule } from "postcss";

/**
 * A cascade evaluator for the tests, written without the loader: which
 * value each property takes on each element of a document, for a flat
 * stylesheet whose only at-rules are `@media` blocks, all applying or none.
 * It reads the selector subset the test stylesheets use.
 */
interface Candidate {
  value: string;
  specificity: number;
  order: number;
}

const SIDES = ["top", "right", "bottom", "left"];

/** The specificity of a selector of the subset: classes, attributes, types. */
function specificity(selector: string): number {
  let counted = selector;
  // `:where()` adds nothing; its arguments nest one level at most here.
  counted = counted.replace(/:where\((?:[^()]|\([^()]*\))*\)/g, "");
  const classes =
    (counted.match(/\.[\w-]+/g) ?? []).length +
    (counted.match(/\[[^\]]+\]/g) ?? []).length;
  const types = (
    counted
      .replace(/\.[\w-]+|\[[^\]]+\]|:[\w-]+|[()]/g, " ")
      .match(/[a-zA-Z][\w-]*/g) ?? []
  ).length;
  return classes * 100 + types;
}

/**
 * Computes the winning value of each property for each element.
 *
 * @param css - The stylesheet.
 * @param elements - The elements, each matching selectors through `matches`.
 * @param mediaApplies - Whether the `@media` blocks apply.
 * @returns The winning values, keyed by element index and property.
 */
export function cascade(
  css: string,
  elements: readonly { matches(selector: string): boolean }[],
  mediaApplies: boolean,
): Record<string, string> {
  const winners = new Map<string, Candidate>();
  let order = 0;
  const walk = (container: postcss.Container): void => {
    container.each((node) => {
      if (node.type === "atrule") {
        const atRule = node as AtRule;
        if (atRule.name === "media" && mediaApplies) {
          walk(atRule);
        }
        return;
      }
      if (node.type !== "rule") {
        return;
      }
      for (const selector of (node as Rule).selectors) {
        order += 1;
        node.each((declaration) => {
          if (declaration.type !== "decl") {
            return;
          }
          const properties =
            declaration.prop === "margin"
              ? SIDES.map((side) => `margin-${side}`)
              : [declaration.prop];
          elements.forEach((element, index) => {
            if (!element.matches(selector)) {
              return;
            }
            for (const property of properties) {
              const key = `${index} ${property}`;
              const candidate = {
                value: declaration.value,
                specificity: specificity(selector),
                order,
              };
              const current = winners.get(key);
              if (
                current === undefined ||
                candidate.specificity > current.specificity ||
                (candidate.specificity === current.specificity &&
                  candidate.order > current.order)
              ) {
                winners.set(key, candidate);
              }
            }
          });
        });
      }
    });
  };
  walk(postcss.parse(css));
  return Object.fromEntries(
    [...winners].map(([key, candidate]) => [key, candidate.value]),
  );
}
