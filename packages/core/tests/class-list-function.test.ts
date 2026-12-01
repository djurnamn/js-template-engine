import type { ElementNode, Template } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import {
  classListFunctionCallFor,
  classListFunctionImports,
  classListFunctionUseOf,
  formatClassListFunctionCall,
} from "../src/class-list-function";
import { normalizeTemplate } from "../src/normalize";
import {
  applyStylingExtensions,
  type StylingExtension,
} from "../src/styling-extensions";

const merge = { importSource: "class-merge", name: "merge" };

/**
 * A utility extension with a class list function: classes for an `i`, a
 * class for a `button` and one for each of its arms.
 */
function utilities(
  overrides: Partial<StylingExtension> = {},
): StylingExtension {
  return {
    key: "utilities",
    kind: "styling",
    classKind: "utility",
    classListFunction: merge,
    contributeClasses: (element) =>
      element.tag === "i"
        ? ["size-4"]
        : element.tag === "button"
          ? ["px-4", "part"]
          : [],
    contributeVariantClasses: (element) =>
      element.tag === "button" ? ["px-2"] : [],
    ...overrides,
  };
}

/** A naming extension that gives every element a class and declares no function. */
const naming: StylingExtension = {
  key: "naming",
  kind: "styling",
  classKind: "semantic",
  contributeClasses: () => ["part"],
};

const template: Template = {
  type: "component",
  name: "Button",
  props: { size: { type: "'default' | 'large'", default: "default" } },
  children: [
    {
      type: "element",
      tag: "button",
      attributes: { class: "authored" },
      variants: [{ prop: "size", values: { large: {} } }],
      children: [
        { type: "element", tag: "i" },
        { type: "element", tag: "span" },
      ],
    },
  ],
};

function applied(extensions: StylingExtension[]) {
  const { component } = applyStylingExtensions(
    normalizeTemplate(template, "Button"),
    extensions,
  );
  const button = component.children[0] as ElementNode;
  const [icon, label] = button.children as ElementNode[];
  return { component, button, icon, label };
}

describe("a class list function", () => {
  it("binds each element to the declaring extension's own classes, an arm's included", () => {
    const { component, button, icon, label } = applied([naming, utilities()]);
    const bindings = component.classListFunctions;
    expect(bindings?.get(button)).toMatchObject(merge);
    // `part` is the naming extension's class too, so it is not an argument.
    expect([...(bindings?.get(button)?.classes ?? [])]).toEqual([
      "px-4",
      "px-2",
    ]);
    expect([...(bindings?.get(icon)?.classes ?? [])]).toEqual(["size-4"]);
    expect(bindings?.has(label)).toBe(false);
  });

  it("is absent when no extension declares one", () => {
    expect(applied([naming]).component.classListFunctions).toBeUndefined();
  });

  it("takes the function of the extension whose classes the element carries", () => {
    const silent = utilities({
      key: "silent",
      classListFunction: { importSource: "other-merge", name: "other" },
      contributeClasses: () => [],
      contributeVariantClasses: () => [],
    });
    const { component, icon } = applied([silent, utilities()]);
    expect(component.classListFunctions?.get(icon)?.name).toBe("merge");
  });

  it("refuses the classes of two extensions with a function on one element", () => {
    const second = utilities({
      key: "second",
      classListFunction: { importSource: "other-merge", name: "other" },
    });
    expect(() => applied([utilities(), second])).toThrow(
      "The element carries classes of 'utilities' and 'second', which each declare a function class lists pass through",
    );
  });

  it("refuses one name for the functions of two modules in a component", () => {
    const second = utilities({
      key: "second",
      classListFunction: { importSource: "other-merge", name: "merge" },
      contributeClasses: (element) => (element.tag === "span" ? ["flex"] : []),
      contributeVariantClasses: () => [],
    });
    const first = utilities({
      contributeClasses: (element) => (element.tag === "i" ? ["size-4"] : []),
      contributeVariantClasses: () => [],
    });
    expect(() => applied([first, second])).toThrow(
      "'merge' of 'class-merge' and 'merge' of 'other-merge'",
    );
  });

  it("writes the call where an argument is decided at run time and there are two, and marks the function used", () => {
    const { component, button, icon, label } = applied([naming, utilities()]);
    const use = classListFunctionUseOf(component);
    // Unconditional classes alone, and a class of another source with a
    // run-time one, take no call.
    expect(
      classListFunctionCallFor(use, icon, ["part", "size-4"], [], 0),
    ).toBeUndefined();
    expect(
      classListFunctionCallFor(use, label, ["part"], [], 1),
    ).toBeUndefined();
    expect(classListFunctionImports(use)).toEqual([]);

    expect(
      classListFunctionCallFor(use, icon, ["part", "size-4"], [], 1),
    ).toEqual({
      name: "merge",
      outsideClasses: ["part"],
      argumentClasses: ["size-4"],
      outsideGroups: [],
      argumentGroups: [],
    });
    // An arm's class of the extension is a run-time argument of its own;
    // the arm's other class stays outside.
    expect(
      classListFunctionCallFor(
        use,
        button,
        ["authored", "part", "px-4"],
        [
          {
            condition: "size === 'large'",
            attributes: { class: ["part--large", "px-2"] },
          },
        ],
        0,
      ),
    ).toEqual({
      name: "merge",
      outsideClasses: ["authored", "part"],
      argumentClasses: ["px-4"],
      outsideGroups: [
        { conditions: ["size === 'large'"], classes: ["part--large"] },
      ],
      argumentGroups: [{ conditions: ["size === 'large'"], classes: ["px-2"] }],
    });
    // One gated group and nothing else is a single argument.
    expect(
      classListFunctionCallFor(
        use,
        button,
        [],
        [{ condition: "large", attributes: { class: ["px-2"] } }],
        0,
      ),
    ).toBeUndefined();
    expect(classListFunctionImports(use)).toEqual([
      "import { merge } from 'class-merge';",
    ]);
  });

  it("formats the call", () => {
    expect(
      formatClassListFunctionCall("merge", ["'px-4 py-2'", "extraClass"]),
    ).toBe("merge('px-4 py-2', extraClass)");
  });
});
