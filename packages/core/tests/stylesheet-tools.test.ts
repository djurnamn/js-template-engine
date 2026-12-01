import type { Stylesheet } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import {
  flattenStylesheet,
  stylesheetToolsFor,
} from "../src/html/stylesheet-tools";
import { CSS_WRITER } from "../src/html/writers/css";
import { selfCompoundClassReadersOf } from "../src/self-compound-class";
import { parseStylesheet } from "../src/html/writers/css-parse";
import { EQUIVALENCE_CASES } from "./support/equivalence-cases";
import { LAYER_FIXTURE, STYLE_FIXTURES } from "./support/style-fixtures";
import { stylesheetOfRules } from "./support/write-rule";

/*
 * A writer whose language is not CSS text writes from the tree
 * `flattenStylesheet` gives. The tree holds what the css writer's text
 * holds: read back, the text is the same tree.
 */

const tools = stylesheetToolsFor(["include"]);

/** The css writer's text for a stylesheet, read back as a tree. */
const readBack = (stylesheet: Stylesheet): unknown =>
  parseStylesheet(CSS_WRITER.write(stylesheet, tools), "The stylesheet");

const RULES = [
  ...Object.entries(STYLE_FIXTURES).map(
    ([name, fixture]) =>
      [
        `the ${name} fixture`,
        {
          selector: fixture.selector,
          style: fixture.style,
          selfCompoundClasses: selfCompoundClassReadersOf(
            "collapse" in fixture ? fixture.collapse : undefined,
          ),
        },
      ] as const,
  ),
  ...Object.entries(EQUIVALENCE_CASES).map(
    ([name, { style, collapse, selector = ".card" }]) =>
      [
        `the ${name} case`,
        {
          selector,
          style,
          selfCompoundClasses: selfCompoundClassReadersOf(collapse),
        },
      ] as const,
  ),
];

describe("flattenStylesheet", () => {
  it.each(RULES)("gives the tree of the css text for %s", (_name, rule) => {
    const stylesheet = stylesheetOfRules([rule]);
    expect(flattenStylesheet(stylesheet)).toEqual(readBack(stylesheet));
  });

  it.each(RULES)(
    "gives the tree of the layered css text for %s",
    (_name, rule) => {
      const stylesheet = stylesheetOfRules([rule], {
        layer: LAYER_FIXTURE,
        componentStyle:
          "@layer kit.reset, kit.base;\n@keyframes spin { to { rotate: 1turn; } }",
        trailingCss: '@property --x {\n  syntax: "*";\n  inherits: false;\n}',
      });
      expect(flattenStylesheet(stylesheet)).toEqual(readBack(stylesheet));
    },
  );

  it("keeps a rule several nodes give once, at its last place", () => {
    const shared = { selector: ".cell", style: { color: "red", margin: 0 } };
    const stylesheet = stylesheetOfRules([
      shared,
      { selector: ".row", style: { display: "flex" } },
      { selector: ".cell", style: { margin: 0, color: "red" } },
      {
        selector: ".cell",
        style: { "@layer base": { color: "red" } },
      },
      {
        selector: ".cell",
        style: { "@layer base": { color: "red" } },
      },
    ]);
    const items = flattenStylesheet(stylesheet);
    expect(items).toEqual(readBack(stylesheet));
    expect(items).toHaveLength(4);
  });

  it("wraps nothing in a layer when only its order statements stand", () => {
    const stylesheet = stylesheetOfRules([], {
      layer: LAYER_FIXTURE,
      componentStyle: "@layer kit.reset, kit.base;",
    });
    expect(flattenStylesheet(stylesheet)).toEqual(readBack(stylesheet));
  });

  it("is empty for an empty stylesheet", () => {
    expect(flattenStylesheet(stylesheetOfRules([]))).toEqual([]);
  });
});
