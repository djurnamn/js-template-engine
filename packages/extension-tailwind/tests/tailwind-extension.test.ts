import {
  createNamingExtension,
  process,
  type StylingContext,
  type StylingExtension,
} from "@js-template-engine/core";
import type { ElementNode, Template } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { tailwind } from "../src/tailwind-extension";

const context: StylingContext = {
  ancestorElements: [],
  warn() {
    throw new Error("the tailwind extension never warns");
  },
  error(message) {
    throw new Error(message);
  },
  fail(message): never {
    throw new Error(message);
  },
};

function element(
  classes: string | string[] | undefined,
  tag = "div",
): ElementNode {
  return {
    type: "element",
    tag,
    extensions: classes === undefined ? undefined : { tailwind: { classes } },
  };
}

describe("tailwind", () => {
  it("contributes classes in declared order", () => {
    expect(
      tailwind().contributeClasses(element(["px-4", "py-2"]), context),
    ).toEqual(["px-4", "py-2"]);
  });

  it("normalizes the string form", () => {
    expect(
      tailwind().contributeClasses(element("px-4  py-2 px-4"), context),
    ).toEqual(["px-4", "py-2"]);
  });

  it("passes variant-prefixed classes through verbatim", () => {
    expect(
      tailwind().contributeClasses(
        element(["md:px-6", "hover:bg-blue-700"]),
        context,
      ),
    ).toEqual(["md:px-6", "hover:bg-blue-700"]);
  });

  it("contributes nothing without an override", () => {
    expect(
      tailwind().contributeClasses({ type: "element", tag: "div" }, context),
    ).toEqual([]);
    expect(tailwind().contributeClasses(element(undefined), context)).toEqual(
      [],
    );
  });
});

describe("process with tailwind", () => {
  it("appends utility classes after static classes", () => {
    const template: Template = [
      {
        type: "element",
        tag: "button",
        attributes: { class: ["button"] },
        extensions: { tailwind: { classes: ["px-4", "py-2"] } },
        children: [{ type: "text", content: "Save" }],
      },
    ];
    const result = process(template, { extensions: [tailwind()] });
    expect(result.files[0].content).toContain(
      '<button class="button px-4 py-2">',
    );
  });

  it("never targets utility classes in generated CSS", () => {
    const template: Template = [
      {
        type: "element",
        tag: "div",
        attributes: { style: { ":hover": { opacity: "0.5" } } },
        extensions: { tailwind: { classes: ["px-4"] } },
      },
    ];
    const result = process(template, { extensions: [tailwind()] });
    const html = result.files[0].content;
    expect(html).toContain('class="px-4"');
    expect(html).toContain('[data-jte-node~="Component-0"]:hover');
    expect(html).not.toContain(".px-4");
  });
  it("never makes a group or peer marker the selector of a named node", () => {
    const naming: StylingExtension = createNamingExtension(
      {
        key: "naming",
        component: "component",
        part: "part",
        modifiers: "modifiers",
      },
      {
        component: (name) => name,
        part: (componentClass, part) => `${componentClass}__${part}`,
        modifier: (baseClass, modifier) => `${baseClass}--${modifier}`,
        state: (_baseClass, state) => `is-${state}`,
        separators: { part: "__", modifier: "--" },
      },
    );
    const template: Template = [
      {
        type: "element",
        tag: "label",
        naming: { component: "field" },
        attributes: { class: "group/field", style: { display: "flex" } },
        children: [
          {
            type: "element",
            tag: "input",
            naming: { part: "input" },
            attributes: {
              class: "peer",
              style: { margin: "0", ":focus": { outline: "none" } },
            },
          },
          {
            type: "element",
            tag: "span",
            naming: { part: "label" },
            attributes: {
              style: { "&:is(:where(.peer):checked ~ *)": { color: "red" } },
            },
          },
        ],
      },
    ];
    for (const options of [
      {},
      { output: "styles" as const },
      { output: "apply" as const },
    ]) {
      const output = process(template, {
        extensions: [
          { key: "react", kind: "target" } as never,
          naming,
          tailwind(options),
        ].slice(options.output === "apply" ? 0 : 1),
      });
      const text = output.files.map((file) => file.content).join("\n");
      expect(text).not.toMatch(/\.peer\s*[{:]/);
      expect(text).not.toMatch(/\.group\\\/field\s*[{:]/);
      expect(text).toContain(".field__input");
    }
    // Without tailwind() in the run the first static class is the selector.
    expect(
      process(template, { extensions: [naming] }).files[0].content,
    ).toMatch(/\.peer \{/);
    // The peer key reads back to its variant, and no rule is left.
    const converted = process(template, {
      extensions: [naming, tailwind({ convertStyles: true })],
    }).files[0].content;
    expect(converted).toContain('class="field__label peer-checked:text-[red]"');
    expect(converted).toContain('class="peer field__input m-0');
    expect(converted).not.toContain("<style");
  });
});
