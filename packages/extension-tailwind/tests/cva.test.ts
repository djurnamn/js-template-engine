import {
  createNamingExtension,
  process,
  type StylingExtension,
} from "@js-template-engine/core";
import { defineTemplate, type Template } from "@js-template-engine/types";
import { describe, expect, expectTypeOf, it } from "vitest";

import { fromCva } from "../src/cva";
import { tailwind } from "../src/tailwind-extension";

/** A BEM-shaped naming extension: `<block>--<modifier>` for each arm. */
const naming: StylingExtension = createNamingExtension(
  {
    key: "naming",
    component: "component",
    part: "part",
    modifiers: "modifiers",
  },
  {
    component: (name) => name.toLowerCase(),
    part: (componentClass, part) => `${componentClass}__${part}`,
    modifier: (baseClass, modifier) => `${baseClass}--${modifier}`,
    state: (_baseClass, state) => `is-${state}`,
    separators: { part: "__", modifier: "--" },
  },
);

const utilities = (classes: string | string[]) => ({
  extensions: { tailwind: { classes } },
});

/** shadcn's Button configuration, its sizes after its variants. */
const button = () =>
  fromCva("inline-flex items-center rounded-md", {
    variants: {
      variant: {
        default: "bg-slate-900 text-white",
        outline: ["border", "bg-white"],
        ghost: "",
      },
      size: {
        default: "h-9 px-4",
        sm: "h-8 px-3",
        icon: "size-9",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
    compoundVariants: [
      { variant: "outline", size: "sm", class: "border-2" },
      {
        variant: ["ghost", "outline"],
        size: "icon",
        className: "rounded-full",
      },
    ],
  });

/** A component whose root is the configuration's element. */
function component(cva: ReturnType<typeof button>): Template {
  return {
    type: "component",
    name: "Button",
    props: { ...cva.props },
    children: [
      {
        type: "element",
        tag: "button",
        naming: {},
        ...cva.node,
        children: [{ type: "slot" }],
      },
    ],
  };
}

describe("fromCva", () => {
  it("puts the base classes on the node, verbatim", () => {
    expect(fromCva("inline-flex  gap-2").node).toEqual({
      extensions: { tailwind: { classes: "inline-flex  gap-2" } },
    });
    expect(fromCva(["inline-flex", "", "gap-2"]).node).toEqual({
      extensions: { tailwind: { classes: ["inline-flex", "gap-2"] } },
    });
    expect(fromCva(undefined).node).toEqual({});
    expect(fromCva("").node).toEqual({});
  });

  it("makes each variant a prop variant, in key order, with an arm per value", () => {
    const { node } = button();
    expect(node.variants?.[0]).toEqual({
      prop: "variant",
      values: {
        default: utilities("bg-slate-900 text-white"),
        outline: utilities(["border", "bg-white"]),
        ghost: {},
      },
    });
  });

  it("names every arm of a variant sharing a value key with an earlier one <variant>-<value>", () => {
    const { node } = button();
    expect(node.variants?.[1]).toEqual({
      prop: "size",
      values: {
        default: { modifier: "size-default", ...utilities("h-9 px-4") },
        sm: { modifier: "size-sm", ...utilities("h-8 px-3") },
        icon: { modifier: "size-icon", ...utilities("size-9") },
      },
    });
    const unshared = fromCva("", {
      variants: { tone: { plain: "" }, size: { sm: "h-8" } },
    });
    expect(unshared.node.variants?.[1]).toEqual({
      prop: "size",
      values: { sm: utilities("h-8") },
    });
  });

  it("declares each variant's prop, typed by its value keys, with its default", () => {
    expect(button().props).toEqual({
      variant: { type: "'default' | 'outline' | 'ghost'", default: "default" },
      size: { type: "'default' | 'sm' | 'icon'", default: "default" },
    });
    expect(
      fromCva("", { variants: { tone: { plain: "", loud: "" } } }).props,
    ).toEqual({ tone: { type: "'plain' | 'loud'" } });
  });

  it("lowers compound entries to condition variants after the variants", () => {
    const { node } = button();
    expect(node.variants?.slice(2)).toEqual([
      {
        condition: "variant === 'outline' && size === 'sm'",
        modifier: "variant-outline-size-sm",
        ...utilities("border-2"),
      },
      {
        condition:
          "(variant === 'ghost' || variant === 'outline') && size === 'icon'",
        modifier: "variant-ghost-or-outline-size-icon",
        ...utilities("rounded-full"),
      },
    ]);
  });

  it("joins a compound entry's class and className, class first", () => {
    const { node } = fromCva("", {
      variants: { size: { sm: "", lg: "" } },
      compoundVariants: [{ size: "lg", class: "a", className: ["b", "c"] }],
    });
    expect(node.variants?.[1]).toEqual({
      condition: "size === 'lg'",
      modifier: "size-lg",
      ...utilities(["a", "b", "c"]),
    });
  });

  it("makes a true/false variant a boolean prop with condition variants", () => {
    const cva = fromCva("", {
      variants: { inset: { true: "pl-8", false: "" } },
      defaultVariants: { inset: false },
      compoundVariants: [{ inset: true, class: "font-bold" }],
    });
    expect(cva.props).toEqual({ inset: { type: "boolean", default: false } });
    expect(cva.node.variants).toEqual([
      { condition: "inset", modifier: "inset", ...utilities("pl-8") },
      { condition: "inset === false", modifier: "not-inset" },
      { condition: "inset", modifier: "inset-true", ...utilities("font-bold") },
    ]);
  });

  it("builds the variants as classes on their conditions", () => {
    const output = process(component(button()), {
      extensions: [tailwind()],
    }).files[0].content;
    expect(output).toContain(
      "<!-- if variant === 'outline' && size === 'sm': class=\"border-2\" -->",
    );
    expect(output).toContain('class="inline-flex items-center rounded-md"');
  });

  it("gives each arm its own class and rule in the CSS build, the shared value keys included", () => {
    const result = process(component(button()), {
      extensions: [naming, tailwind({ output: "styles" })],
    });
    const css = result.files.map((file) => file.content).join("\n");
    for (const selector of [
      ".button--default {",
      ".button--size-default {",
      ".button--size-sm {",
      ".button--outline {",
      ".button--variant-outline-size-sm {",
    ]) {
      expect(css).toContain(selector);
    }
    // the empty `ghost` arm writes its class and no rule
    expect(css).not.toContain(".button--ghost {");
    expect(css).toContain("button--ghost");
  });

  it("types the props and the configuration from the variants", () => {
    const cva = fromCva("", {
      variants: { size: { sm: "", lg: "" }, inset: { true: "" } },
      defaultVariants: { size: "sm" },
    });
    expectTypeOf(cva.props).toHaveProperty("size");
    expectTypeOf(cva.props).toHaveProperty("inset");
    // Never called: the configurations are type errors.
    const untyped = () => [
      fromCva("", {
        variants: { size: { sm: "" } },
        // @ts-expect-error - 'md' is not a value of size
        defaultVariants: { size: "md" },
      }),
      fromCva("", {
        variants: { size: { sm: "" } },
        // @ts-expect-error - tone is not a variant
        compoundVariants: [{ tone: "loud", class: "" }],
      }),
    ];
    expect(typeof untyped).toBe("function");
    // the fields pass defineTemplate's key check
    defineTemplate({
      type: "component",
      name: "Probe",
      props: { ...cva.props },
      children: [{ type: "element", tag: "div", naming: {}, ...cva.node }],
    });
  });

  it("names a compound entry -compound where an arm already has its name", () => {
    const { node } = fromCva("", {
      variants: { variant: { sm: "" }, size: { sm: "h-8", lg: "h-10" } },
      compoundVariants: [{ size: "sm", class: "text-xs" }],
    });
    expect(node.variants?.[2]).toEqual({
      condition: "size === 'sm'",
      modifier: "size-sm-compound",
      ...utilities("text-xs"),
    });
  });

  it("takes either boolean in a default or a compound entry, whichever value has classes", () => {
    const cva = fromCva("", {
      variants: { disabled: { true: "opacity-50" } },
      defaultVariants: { disabled: false },
      compoundVariants: [{ disabled: false, class: "cursor-pointer" }],
    });
    expect(cva.props).toEqual({
      disabled: { type: "boolean", default: false },
    });
    expect(cva.node.variants?.[1]).toEqual({
      condition: "disabled === false",
      modifier: "disabled-false",
      ...utilities("cursor-pointer"),
    });
  });

  it("makes a variant of number keys a number prop, compared as numbers", () => {
    const cva = fromCva("grid", {
      variants: { columns: { 1: "grid-cols-1", 2: "grid-cols-2" } },
      defaultVariants: { columns: 1 },
      compoundVariants: [{ columns: [1, 2], class: "gap-2" }],
    });
    expect(cva.props).toEqual({ columns: { type: "1 | 2", default: 1 } });
    expect(cva.node.variants?.[1]).toEqual({
      condition: "(columns === 1 || columns === 2)",
      modifier: "columns-1-or-2",
      ...utilities("gap-2"),
    });
    const output = process(
      {
        type: "component",
        name: "Grid",
        props: { ...cva.props },
        children: [{ type: "element", tag: "div", ...cva.node }],
      },
      { extensions: [tailwind()] },
    ).files[0].content;
    expect(output).toContain('<!-- if columns === 1: class="grid-cols-1" -->');
  });

  describe("refuses", () => {
    it("a variant name that is not an identifier", () => {
      expect(() =>
        fromCva("", { variants: { "icon-size": { sm: "" } } }),
      ).toThrow(
        "fromCva: the variant 'icon-size' is not an identifier, so it cannot name a prop. Rename it, as in 'iconSize'.",
      );
    });

    it("a class value that is not a string or a list of strings", () => {
      expect(() =>
        fromCva("", { variants: { size: { sm: { a: true } as never } } }),
      ).toThrow(
        "fromCva: the variant 'size' value 'sm' is an object; classes are a string or a list of strings.",
      );
    });

    it("a default that is not one of the variant's values", () => {
      expect(() =>
        fromCva("", {
          variants: { size: { sm: "" } },
          defaultVariants: { size: "md" as never },
        }),
      ).toThrow(
        "fromCva: defaultVariants gives the variant 'size' the value 'md', which is not one of its values ('sm').",
      );
      expect(() =>
        fromCva("", {
          variants: { size: { sm: "" } },
          defaultVariants: { tone: "loud" } as never,
        }),
      ).toThrow(
        "fromCva: defaultVariants names the variant 'tone', which the configuration does not declare.",
      );
    });

    it("a compound entry naming an unknown variant or value, or no variant", () => {
      const variants = { size: { sm: "", lg: "" } };
      expect(() =>
        fromCva("", {
          variants,
          compoundVariants: [{ tone: "loud", class: "x" } as never],
        }),
      ).toThrow(
        "fromCva: compoundVariants[0] names the variant 'tone', which the configuration does not declare.",
      );
      expect(() =>
        fromCva("", {
          variants,
          compoundVariants: [{ size: "lg" }, { size: "md" as never }],
        }),
      ).toThrow(
        "fromCva: compoundVariants[1] gives the variant 'size' the value 'md', which is not one of its values ('sm', 'lg').",
      );
      expect(() =>
        fromCva("", { variants, compoundVariants: [{ class: "x" }] }),
      ).toThrow(
        "fromCva: compoundVariants[0] names no variant, so its classes would apply to every instance. Move them into the base classes.",
      );
    });

    it("two arms that would get one modifier", () => {
      expect(() =>
        fromCva("", {
          variants: {
            size: { sm: "", "tone-loud": "" },
            tone: { sm: "", loud: "" },
          },
        }),
      ).toThrow(
        "fromCva: the variant 'tone' value 'loud' and the variant 'size' value 'tone-loud' would both have the modifier 'tone-loud', so a naming convention would write one class for both. Rename a variant or a value.",
      );
    });

    it("two modifiers a naming convention's casing writes alike", () => {
      expect(() =>
        fromCva("", { variants: { size: { iconSm: "", "icon-sm": "" } } }),
      ).toThrow(
        "fromCva: the variant 'size' value 'icon-sm' has the modifier 'icon-sm' and the variant 'size' value 'iconSm' the modifier 'iconSm', which kebab casing writes alike ('icon-sm'), so a naming convention would write one class for both. Rename a variant or a value.",
      );
      // across variants, the later one is named <variant>-<value> instead
      expect(
        fromCva("", { variants: { size: { large: "" }, tone: { Large: "" } } })
          .node.variants?.[1],
      ).toEqual({
        prop: "tone",
        values: { Large: { modifier: "tone-Large" } },
      });
    });

    it("a value key with no letter or digit", () => {
      expect(() => fromCva("", { variants: { size: { "": "" } } })).toThrow(
        "fromCva: the variant 'size' has the value '', which has no letter or digit to name its modifier. Give the value a name.",
      );
    });

    it("a variant name the generated components reserve", () => {
      expect(() => fromCva("", { variants: { class: { a: "x" } } })).toThrow(
        "fromCva: the variant 'class' is a JavaScript reserved word, so a condition cannot read it as a prop. Rename it.",
      );
      expect(() => fromCva("", { variants: { default: { a: "x" } } })).toThrow(
        "is a JavaScript reserved word",
      );
      for (const name of ["className", "style", "ref", "element"]) {
        expect(() => fromCva("", { variants: { [name]: { a: "x" } } })).toThrow(
          `fromCva: the variant '${name}' is a name every target takes for the element's own attributes, so it cannot name a prop. Rename it.`,
        );
      }
      for (const name of ["bem", "Tag2", "RootTag"]) {
        expect(() => fromCva("", { variants: { [name]: { a: "x" } } })).toThrow(
          `fromCva: the variant '${name}' is a name the generated components declare, so it cannot name a prop. Rename it.`,
        );
      }
    });

    it("a default or compound value of another kind than the variant's, which cva never matches", () => {
      expect(() =>
        fromCva("", {
          variants: { inset: { true: "pl-8" } },
          compoundVariants: [{ inset: "true" as never, class: "x" }],
        }),
      ).toThrow(
        "fromCva: compoundVariants[0] gives the variant 'inset' the string 'true', and its prop is a boolean: cva compares the two strictly, so it never matches. Write true.",
      );
      expect(() =>
        fromCva("", {
          variants: { columns: { 1: "", 2: "" } },
          defaultVariants: { columns: "1" as never },
        }),
      ).toThrow(
        "fromCva: defaultVariants gives the variant 'columns' the string '1', and its prop is a number: cva compares the two strictly, so it never matches. Write 1.",
      );
    });

    it("a variant mixing number values with others", () => {
      expect(() =>
        fromCva("", { variants: { size: { 1: "", sm: "" } } }),
      ).toThrow(
        "fromCva: the variant 'size' mixes number values (1) with others, so its prop has no one type to compare them as.",
      );
    });

    it("a variant mixing true or false with other values", () => {
      expect(() =>
        fromCva("", { variants: { size: { true: "", sm: "" } } }),
      ).toThrow(
        "fromCva: the variant 'size' mixes the values 'true' or 'false' with others.",
      );
    });
  });
});
