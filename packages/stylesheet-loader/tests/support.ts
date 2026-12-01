import { process as processTemplate } from "@js-template-engine/core";
import { lessSourceCompilers } from "@js-template-engine/extension-less";
import { sassSourceCompilers } from "@js-template-engine/extension-sass";
import type { Extension, Template } from "@js-template-engine/types";
import postcss, { type AtRule, type Rule } from "postcss";

/** The compilers of the languages a stylesheet source is written in. */
export const sourceCompilers = {
  ...sassSourceCompilers(),
  ...lessSourceCompilers(),
};

/** The CSS the engine writes for a template, as a separate stylesheet. */
export function builtCss(template: Template, extensions: Extension[]): string {
  const result = processTemplate(template, {
    extensions,
    componentName: "Component",
    styling: { placement: "separate-file" },
  });
  return result.files.find((file) => file.path.endsWith(".css"))?.content ?? "";
}

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * A flat stylesheet as comparable data, written without the loader's own
 * reader: each rule's at-rules and selector, with its declarations sorted,
 * and everything that is not a rule, as text. Declarations of rules with the
 * same at-rules and selector are merged.
 */
export function canonicalCss(css: string): {
  rules: Record<string, string[]>;
  passages: string[];
} {
  const rules: Record<string, string[]> = {};
  const passages: string[] = [];
  const grouping = new Set(["media", "supports", "container", "layer"]);
  const walk = (container: postcss.Container, atRules: string[]): void => {
    container.each((node) => {
      if (node.type === "rule") {
        for (const selector of (node as Rule).selectors) {
          const key = [...atRules, normalize(selector)].join(" | ");
          const declarations: string[] = [];
          node.each((declaration) => {
            if (declaration.type === "decl") {
              declarations.push(
                `${declaration.prop}: ${normalize(declaration.value)}${declaration.important ? " !important" : ""}`,
              );
            }
          });
          rules[key] = [
            ...new Set([...(rules[key] ?? []), ...declarations]),
          ].sort();
        }
      } else if (node.type === "atrule") {
        const atRule = node as AtRule;
        if (grouping.has(atRule.name) && atRule.nodes !== undefined) {
          walk(atRule, [
            ...atRules,
            `@${atRule.name} ${normalize(atRule.params)}`,
          ]);
        } else {
          passages.push(normalize(atRule.toString()));
        }
      }
    });
  };
  walk(postcss.parse(css), []);
  return { rules, passages };
}

/** The order rules appear in, by at-rules and selector. */
export function ruleOrder(css: string): string[] {
  const order: string[] = [];
  const walk = (container: postcss.Container, atRules: string[]): void => {
    container.each((node) => {
      if (node.type === "rule") {
        order.push(
          [...atRules, normalize((node as Rule).selector)].join(" | "),
        );
      } else if (
        node.type === "atrule" &&
        (node as AtRule).nodes !== undefined
      ) {
        const atRule = node as AtRule;
        walk(atRule, [
          ...atRules,
          `@${atRule.name} ${normalize(atRule.params)}`,
        ]);
      }
    });
  };
  walk(postcss.parse(css), []);
  return order;
}
