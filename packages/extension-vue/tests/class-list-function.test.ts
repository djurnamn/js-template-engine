import { process, type StylingExtension } from "@js-template-engine/core";
import type { Template, TemplateNode } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { vue } from "../src/index";

/**
 * A utility extension giving a `button` and an `i` classes, and a `button`'s
 * variant arm one, with or without a class list function.
 */
function utilities(
  declaresFunction: boolean,
  name = "merge",
): StylingExtension {
  return {
    key: "utilities",
    kind: "styling",
    classKind: "utility",
    ...(declaresFunction
      ? { classListFunction: { importSource: "class-merge", name } }
      : {}),
    contributeClasses: (element) =>
      element.tag === "button"
        ? ["h-9", "px-4"]
        : element.tag === "i"
          ? ["size-4"]
          : [],
    contributeVariantClasses: (element) =>
      element.tag === "button" || element.tag === "em" ? ["px-2"] : [],
  };
}

/** A naming extension giving a `button` a class and its arm a modifier. */
const naming: StylingExtension = {
  key: "naming",
  kind: "styling",
  classKind: "semantic",
  contributeClasses: (element) => (element.tag === "button" ? ["grid"] : []),
  contributeVariantClasses: (element) =>
    element.tag === "button" ? ["grid--large"] : [],
};

function button(
  children: TemplateNode[] = [],
  root: Record<string, unknown> = {},
  component: Record<string, unknown> = {},
): Template {
  return {
    type: "component",
    name: "Button",
    props: { large: { type: "boolean" }, tone: { type: "string" } },
    ...component,
    children: [
      {
        type: "element",
        tag: "button",
        passthrough: true,
        variants: [{ condition: "large" }],
        ...root,
        children,
      },
    ],
  } as Template;
}

function content(
  template: Template,
  extensions: StylingExtension[] = [utilities(true)],
): string {
  return process(template, { extensions: [vue(), ...extensions] }).files[0]
    .content;
}

describe("a class list function", () => {
  it("passes a root's classes of the extension, an arm's and the consumer's through the function, in that order", () => {
    const output = content(button());
    expect(output).toContain("import { normalizeClass } from 'vue';");
    expect(output).toContain("import { merge } from 'class-merge';");
    expect(output).toContain(
      `:class="merge('h-9 px-4', large ? 'px-2' : '', normalizeClass($attrs.class))"`,
    );
  });

  it("keeps the consumer's class out of the spread, which would join it again", () => {
    const output = content(button());
    expect(output).toContain(
      `v-bind="consumerAttributes($attrs, 'root', ['class'])"`,
    );
    expect(output).not.toContain('v-bind="$attrs"');
  });

  it("wraps a node whose only run-time class is an arm of the extension, without a consumer class or normalizeClass", () => {
    const output = content(
      button([], { passthrough: undefined, attributes: { type: "button" } }),
    );
    expect(output).toContain(`:class="merge('h-9 px-4', large ? 'px-2' : '')"`);
    expect(output).not.toContain("normalizeClass");
  });

  it("joins the author's classes and another extension's in front of the call, where the function cannot drop them", () => {
    const output = content(
      button([], {
        attributes: { class: ["authored"] },
        conditionalAttributes: [
          { condition: "tone", attributes: { class: "toned" } },
        ],
      }),
      [naming, utilities(true)],
    );
    expect(output).toContain('class="authored grid"');
    expect(output).toContain(
      `:class="[tone ? 'toned' : '', large ? 'grid--large' : '', merge('h-9 px-4', large ? 'px-2' : '', normalizeClass($attrs.class))]"`,
    );
  });

  it("reads an expression class through normalizeClass, so an array or an object is never dropped, and leaves the other nodes literal", () => {
    const output = content(
      button([
        {
          type: "element",
          tag: "i",
          attributes: { class: [{ $expression: "{ toned: tone }" }] },
        },
        { type: "element", tag: "i" },
        {
          type: "element",
          tag: "b",
          attributes: { class: [{ $expression: "tone" }] },
        },
        { type: "element", tag: "em", variants: [{ condition: "large" }] },
      ]),
    );
    expect(output).toContain(
      `<i :class="merge('size-4', normalizeClass({ toned: tone }))" />`,
    );
    expect(output).toContain('<i class="size-4" />');
    expect(output).toContain('<b :class="[tone]" />');
    // One gated group has nothing to meet.
    expect(output).toContain(`<em :class="{ 'px-2': large }" />`);
  });

  it("treats a node spreading rest as the other targets do: no call without a run-time class of its own", () => {
    const spreading = (attributes: Record<string, unknown>): string =>
      content({
        type: "component",
        name: "Icon",
        rest: { tag: "i" },
        children: [{ type: "element", tag: "i", attributes }],
      } as Template);
    const bare = spreading({ $spread: { $expression: "rest" } });
    expect(bare).toContain('class="size-4"');
    expect(bare).not.toContain("merge");
    expect(
      spreading({
        $spread: { $expression: "withoutClass(rest)" },
        class: [{ $expression: "consumerClass(rest)" }],
      }),
    ).toContain(
      `:class="merge('size-4', normalizeClass(consumerClass(rest)))"`,
    );
  });

  it("imports nothing when no node calls the function", () => {
    const output = content({
      type: "component",
      name: "Icon",
      children: [{ type: "element", tag: "i" }],
    });
    expect(output).toContain('<i class="size-4" />');
    expect(output).not.toContain("merge");
    expect(output).not.toContain("normalizeClass");
  });

  it("leaves a class the target's override replaces as the override spells it", () => {
    const output = content(
      button([], {
        extensions: {
          vue: { attributes: { class: [{ $expression: "tone" }] } },
        },
      }),
    );
    expect(output).not.toContain("merge(");
    expect(output).toContain('v-bind="$attrs"');
  });

  it("changes nothing for an extension that declares no function", () => {
    const output = content(button(), [utilities(false)]);
    expect(output).not.toContain("merge");
    expect(output).toContain('class="h-9 px-4"');
    expect(output).toContain(`:class="{ 'px-2': large }"`);
    expect(output).toContain('v-bind="$attrs"');
  });

  it("reserves the function's name: a prop or an authored import of that name is an error", () => {
    expect(() =>
      content(button([], {}, { props: { merge: { type: "string" } } })),
    ).toThrow(
      "'merge' takes the name of the function the 'utilities' styling extension passes class lists through",
    );
    expect(() =>
      content(button([], {}, { imports: ["import { merge } from './mine';"] })),
    ).toThrow(
      "The component's imports declare 'merge', the function the 'utilities' styling extension passes class lists through, which the component imports under that name; rename the declaration",
    );
  });

  it("refuses a name that is no identifier or is a reserved word", () => {
    for (const name of ["default", "class", "two words"]) {
      expect(() => content(button(), [utilities(true, name)])).toThrow(
        "The class list function of the 'utilities' styling extension takes the module it is imported from and the name it is exported under, an identifier that is no reserved word",
      );
    }
  });
});
