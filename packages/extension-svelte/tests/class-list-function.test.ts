import { process, type StylingExtension } from "@js-template-engine/core";
import type { Template, TemplateNode } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { svelte, type SvelteOptions } from "../src/index";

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
  mode: SvelteOptions["mode"],
  extensions: StylingExtension[] = [utilities(true)],
): string {
  return process(template, {
    extensions: [svelte({ mode }), ...extensions],
  }).files[0].content;
}

describe.each(["legacy", "runes"] as const)(
  "a class list function in %s mode",
  (mode) => {
    // The consumer's class as the call's argument: in runes mode any class
    // value, joined into a string first.
    const consumerArgument =
      mode === "runes" ? "consumerClassText(className)" : "className";

    it("passes a root's classes of the extension, an arm's and the consumer's through the function, in that order", () => {
      const output = content(button(), mode);
      expect(output).toContain("import { merge } from 'class-merge';");
      expect(output).toContain(
        `class={merge('h-9 px-4', large ? 'px-2' : '', ${consumerArgument})}`,
      );
    });

    it("types the consumer's class the function takes as every class value in runes mode, and as a string in legacy mode", () => {
      const output = content(button(), mode);
      if (mode === "runes") {
        expect(output).toContain("  class?: ClassValue | null | undefined;");
        expect(output).toContain(
          "import type { ClassValue, SvelteHTMLElements } from 'svelte/elements';",
        );
        expect(output).toContain(
          "function consumerClassText(value: unknown): string {",
        );
      } else {
        expect(output).toContain("let className: string | undefined");
        expect(output).not.toContain("ClassValue");
        expect(output).not.toContain("consumerClassText");
      }
    });

    it("declares no class text helper where the call takes no consumer class", () => {
      const output = content(
        button([], { passthrough: undefined, attributes: { type: "button" } }),
        mode,
      );
      expect(output).not.toContain("consumerClassText");
    });

    it("writes no class directive beside the call", () => {
      expect(content(button(), mode)).not.toContain("class:px-2");
    });

    it("wraps a node whose only run-time class is an arm of the extension, without a consumer class", () => {
      const output = content(
        button([], { passthrough: undefined, attributes: { type: "button" } }),
        mode,
      );
      expect(output).toContain(
        "class={merge('h-9 px-4', large ? 'px-2' : '')}",
      );
    });

    it("joins the author's classes and another extension's in front of the call, where the function cannot drop them", () => {
      const output = content(
        button([], {
          attributes: { class: ["authored"] },
          conditionalAttributes: [
            { condition: "tone", attributes: { class: "toned" } },
          ],
        }),
        mode,
        [naming, utilities(true)],
      );
      expect(output).toContain(
        `class={['authored grid', tone ? 'toned' : '', large ? 'grid--large' : '', merge('h-9 px-4', large ? 'px-2' : '', ${consumerArgument})].filter(Boolean).join(' ')}`,
      );
    });

    it("wraps a node with an expression class and leaves the other nodes literal", () => {
      const output = content(
        button([
          {
            type: "element",
            tag: "i",
            attributes: { class: [{ $expression: "tone" }] },
          },
          { type: "element", tag: "i" },
          {
            type: "element",
            tag: "b",
            attributes: { class: [{ $expression: "tone" }] },
          },
          { type: "element", tag: "em", variants: [{ condition: "large" }] },
        ]),
        mode,
      );
      expect(output).toContain("<i class={merge('size-4', tone)}></i");
      expect(output).toContain('<i class="size-4"></i');
      expect(output).toContain("<b class={tone || ''}></b");
      // One gated group has nothing to meet.
      expect(output).toContain("<em class:px-2={large}></em>");
    });

    it("imports nothing when no node calls the function", () => {
      const output = content(
        {
          type: "component",
          name: "Icon",
          children: [{ type: "element", tag: "i" }],
        },
        mode,
      );
      expect(output).toContain('<i class="size-4"></i>');
      expect(output).not.toContain("merge");
    });

    it("leaves a class the target's override replaces as the override spells it", () => {
      const output = content(
        button([], {
          extensions: {
            svelte: { attributes: { class: [{ $expression: "tone" }] } },
          },
        }),
        mode,
      );
      expect(output).not.toContain("merge(");
    });

    it("changes nothing for an extension that declares no function", () => {
      const output = content(button(), mode, [utilities(false)]);
      expect(output).not.toContain("merge");
      expect(output).toContain(
        mode === "legacy"
          ? `class="h-9 px-4{className ? ' ' + className : ''}"`
          : `class={['h-9 px-4', className]}`,
      );
      expect(output).toContain("class:px-2={large}");
    });

    it("reserves the function's name: a prop or an authored import of that name is an error", () => {
      expect(() =>
        content(button([], {}, { props: { merge: { type: "string" } } }), mode),
      ).toThrow(
        "'merge' takes the name of the function the 'utilities' styling extension passes class lists through",
      );
      expect(() =>
        content(
          button([], {}, { imports: ["import { merge } from './mine';"] }),
          mode,
        ),
      ).toThrow(
        "The component's imports declare 'merge', the function the 'utilities' styling extension passes class lists through, which the component imports under that name; rename the declaration",
      );
    });

    it("refuses a name that is no identifier or is a reserved word", () => {
      for (const name of ["default", "class", "two words"]) {
        expect(() => content(button(), mode, [utilities(true, name)])).toThrow(
          "The class list function of the 'utilities' styling extension takes the module it is imported from and the name it is exported under, an identifier that is no reserved word",
        );
      }
    });
  },
);
