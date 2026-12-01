import type { ProcessResult, Template } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import type { TargetExtension } from "../src/extension";
import { process } from "../src/process";
import type { StylingExtension } from "../src/styling-extensions";

const target = (key: string, classKey?: string): TargetExtension => ({
  key,
  kind: "target",
  render: (): ProcessResult => ({ files: [], warnings: [] }),
  ...(classKey === undefined ? {} : { restClassAndStyle: { classKey } }),
});

/** A naming extension giving every element `box`, and a utility one giving `flex` and `gap-[4px]`. */
const naming: StylingExtension = {
  key: "naming",
  kind: "styling",
  classKind: "semantic",
  contributeClasses: () => ["box"],
};
const utilities: StylingExtension = {
  key: "utilities",
  kind: "styling",
  classKind: "utility",
  contributeClasses: () => ["flex", "gap-[4px]"],
};

const template = (
  extensions: Record<string, unknown>,
  conditional = false,
): Template => ({
  type: "component",
  name: "Box",
  props: { open: { type: "boolean", default: false } },
  children: [
    {
      type: "element",
      tag: "div",
      attributes: { class: ["own"] },
      ...(conditional
        ? {
            conditionalAttributes: [
              { condition: "open", attributes: { class: "is-open" } },
            ],
          }
        : {}),
      extensions: extensions as never,
    },
  ],
});

const warningsOf = (
  source: Template,
  extension: TargetExtension,
  styling = [naming, utilities],
): string[] =>
  process(source, { extensions: [extension, ...styling] }).warnings.map(
    (warning) => warning.message,
  );

describe("class override warnings", () => {
  it("names the styling extension classes a class override leaves out", () => {
    expect(
      warningsOf(
        template(
          { vue: { attributes: { class: { $expression: "tone" } } } },
          true,
        ),
        target("vue"),
      ),
    ).toEqual([
      "<div>'s vue override of its class leaves out the classes the styling extensions give the node: box, flex, gap-[4px]. The override replaces the node's class, so their styles do not apply in vue. Write what the override adds as an expression entry of the node's own class, which keeps them, or write these classes in the override.",
    ]);
  });

  it("counts a class the override lists or names in an expression as written", () => {
    const listed = template({
      svelte: {
        attributes: {
          class: ["box", "flex gap-[4px]", { $expression: "rest.class" }],
        },
      },
    });
    expect(warningsOf(listed, target("svelte", "class"))).toEqual([]);
    const named = template({
      svelte: {
        attributes: {
          class: {
            $expression: "['box inline-flex gap-[4px]', rest.class].join(' ')",
          },
        },
      },
    });
    const warnings = warningsOf(named, target("svelte", "class"));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("give the node: flex. ");
  });

  it("reads className as the class only where the target spells it so", () => {
    const source = template({
      react: { attributes: { className: { $expression: "rest.className" } } },
      svelte: { attributes: { className: { $expression: "rest.className" } } },
    });
    expect(warningsOf(source, target("react", "className"))).toHaveLength(1);
    expect(warningsOf(source, target("svelte", "class"))).toEqual([]);
  });

  it("leaves alone a removal with null, another target’s override and a node with no contributed class", () => {
    expect(
      warningsOf(
        template({ react: { attributes: { className: null } } }),
        target("react", "className"),
      ),
    ).toEqual([]);
    expect(
      warningsOf(
        template({ react: { attributes: { class: ["own"] } } }),
        target("vue"),
      ),
    ).toEqual([]);
    expect(
      warningsOf(
        template({ vue: { attributes: { class: ["other"] } } }),
        target("vue"),
        [],
      ),
    ).toEqual([]);
  });
});
