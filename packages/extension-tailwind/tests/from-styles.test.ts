import {
  process,
  TemplateError,
  type StylingContext,
} from "@js-template-engine/core";
import type { ElementNode, Template } from "@js-template-engine/types";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { convertUtilityClasses } from "../src/conversion/convert";
import { convertStyleToUtilities } from "../src/conversion/from-styles";
import { tailwind } from "../src/tailwind-extension";
import { compileWithTailwind } from "./support/real-tailwind";

function fail(message: string): never {
  throw new Error(message);
}

function classesFor(style: Record<string, unknown>): string[] {
  return convertStyleToUtilities(style as never, fail).classes;
}

const context: StylingContext = {
  ancestorElements: [],
  warn() {
    throw new Error("the tailwind extension never warns");
  },
  error: fail,
  fail,
};

describe("style-to-utility conversion", () => {
  it("converts a dark selector key back to dark:", () => {
    const withSelector = (
      darkSelector: string,
      style: Record<string, unknown>,
    ) =>
      convertStyleToUtilities(style as never, fail, { darkSelector }).classes;
    expect(
      withSelector('[data-mode="dark"]', {
        ':where(:root:is([data-mode="dark"])) &': { padding: "0.5rem" },
        ":hover": {
          ':where(:root:is([data-mode="dark"])) &': { margin: "0.5rem" },
        },
      }),
    ).toEqual(["dark:p-2", "hover:dark:m-2"]);
    // A bare attribute key is the element's own state, not dark mode.
    expect(() =>
      withSelector('[data-mode="dark"]', {
        '[data-mode="dark"]': { padding: "0.5rem" },
      }),
    ).toThrow("Cannot convert style selector '[data-mode=\"dark\"]'");
    expect(
      withSelector(":root.dark &", { ":root.dark &": { padding: "0.5rem" } }),
    ).toEqual(["dark:p-2"]);
    expect(() =>
      withSelector(".dark", {
        "@media (prefers-color-scheme: dark)": { padding: "0.5rem" },
      }),
    ).toThrow(
      "Cannot convert style selector '@media (prefers-color-scheme: dark)'",
    );
  });

  it("converts named utilities across families", () => {
    expect(
      classesFor({
        paddingInline: "1rem",
        marginTop: "0.5rem",
        borderRadius: "0.375rem",
        backgroundColor: "oklch(54.6% 0.245 262.881)",
        color: "#fff",
        display: "flex",
        justifyContent: "space-between",
        fontWeight: "600",
      }),
    ).toEqual([
      "px-4",
      "mt-2",
      "rounded-md",
      "bg-blue-600",
      "text-white",
      "flex",
      "justify-between",
      "font-semibold",
    ]);
  });

  it("converts resize and field-sizing back to their utilities", () => {
    expect(
      classesFor({
        resize: "vertical",
        fieldSizing: "content",
        ":focus": { resize: "both" },
      }),
    ).toEqual(["resize-y", "field-sizing-content", "focus:resize"]);
  });

  it("resolves negative scale values", () => {
    expect(
      classesFor({ marginLeft: "-0.5rem", top: "-1rem", zIndex: "-10" }),
    ).toEqual(["-ml-2", "-top-4", "-z-10"]);
  });

  it("recovers opacity modifiers as /opacity colors", () => {
    expect(
      classesFor({
        backgroundColor:
          "color-mix(in oklab, oklch(54.6% 0.245 262.881) 75%, transparent)",
      }),
    ).toEqual(["bg-blue-600/75"]);
  });

  it("falls back to arbitrary values and properties for total coverage", () => {
    expect(classesFor({ padding: "3px", "mask-type": "luminance" })).toEqual([
      "p-[3px]",
      "[mask-type:luminance]",
    ]);
  });

  it("converts a box-shadow to the named shadow utility that draws it, and any other to the arbitrary property", () => {
    expect(
      classesFor({
        boxShadow:
          "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
      }),
    ).toEqual(["shadow-md"]);
    expect(classesFor({ boxShadow: "0 0 #0000" })).toEqual(["shadow-none"]);
    // `shadow-[0_0_2px_red]` would compute to Tailwind's five composed
    // layers, where the authored style has one.
    expect(classesFor({ boxShadow: "0 0 2px red" })).toEqual([
      "[box-shadow:0_0_2px_red]",
    ]);
    expect(classesFor({ boxShadow: "0 4px 12px rgba(0, 0, 0, 0.15)" })).toEqual(
      ["[box-shadow:0_4px_12px_rgba(0,_0,_0,_0.15)]"],
    );
    for (const keyword of [
      "inherit",
      "initial",
      "unset",
      "revert",
      "revert-layer",
    ]) {
      expect(classesFor({ boxShadow: keyword })).toEqual([
        `[box-shadow:${keyword}]`,
      ]);
    }
  });

  it("writes a type hint where the fallback would pick another property", () => {
    expect(
      classesFor({
        color: "var(--ink)",
        fontSize: "var(--size)",
        borderTopWidth: "var(--rule)",
        fontWeight: "var(--weight)",
        boxShadow: "var(--elevation)",
        fontFamily: "Inter, sans-serif",
      }),
    ).toEqual([
      "text-[var(--ink)]",
      "text-[length:var(--size)]",
      "border-t-[length:var(--rule)]",
      "[font-weight:var(--weight)]",
      "[box-shadow:var(--elevation)]",
      "[font-family:Inter,_sans-serif]",
    ]);
  });

  it("accepts a math function written without operator spacing", () => {
    expect(
      classesFor({ width: "calc(100%-2rem)", height: "calc(100vh - 4rem)" }),
    ).toEqual(["w-[calc(100%-2rem)]", "h-[calc(100vh_-_4rem)]"]);
  });

  it("keeps underscores in url() and var() names as written", () => {
    expect(
      classesFor({
        padding: "var(--c_d)",
        fontSize: "var(--my_size)",
        backgroundImage: "url(a_b.png)",
        width: "calc(var(--side_gap) * 2)",
      }),
    ).toEqual([
      "p-[var(--c_d)]",
      "text-[length:var(--my_size)]",
      "[background-image:url(a_b.png)]",
      "w-[calc(var(--side_gap)_*_2)]",
    ]);
  });

  it("rejects a url() holding a space", () => {
    expect(() => classesFor({ backgroundImage: 'url("a b.png")' })).toThrow(
      `Cannot convert CSS declaration 'background-image: url("a b.png")' to a Tailwind utility`,
    );
  });

  it("carries !important as the trailing modifier", () => {
    expect(classesFor({ borderWidth: "2px !important" })).toEqual([
      "border-2!",
    ]);
  });

  it("inverts nested blocks to variant prefixes", () => {
    expect(
      classesFor({
        ":hover": { color: "oklch(39.6% 0.141 25.723)" },
        "@media (min-width: 48rem)": { padding: "2rem" },
        "@media (prefers-color-scheme: dark)": { color: "#fff" },
        "@media (hover: hover)": {
          ":hover": { textDecorationLine: "underline" },
        },
        "@media (min-width: 64rem)": {
          "@media (hover: hover)": {
            ":hover": { textDecorationLine: "underline" },
          },
        },
      }),
    ).toEqual([
      "hover:text-red-900",
      "md:p-8",
      "dark:text-white",
      "hover:underline",
      "lg:hover:underline",
    ]);
    expect(
      classesFor({
        ":user-invalid": { marginTop: "0" },
        ":user-valid": { marginBottom: "0" },
      }),
    ).toEqual(["user-invalid:mt-0", "user-valid:mb-0"]);
  });

  it("inverts a pseudo-class or pseudo-element key written with & as it does the key without", () => {
    expect(
      classesFor({
        "&:hover": { opacity: "0.85" },
        "&:focus-visible": { marginTop: "0" },
        "&::placeholder": { color: "#fff" },
        "@media (hover: hover)": {
          "&:hover": { textDecorationLine: "underline" },
        },
        ":focus-within, &:active": { marginBottom: "0" },
      }),
    ).toEqual([
      "hover:opacity-[0.85]",
      "focus-visible:mt-0",
      "placeholder:text-white",
      "hover:underline",
      "focus-within:mb-0",
      "active:mb-0",
    ]);
  });

  it("keeps per-property expression values as the remaining style", () => {
    expect(
      convertStyleToUtilities(
        { color: "#fff", fontSize: { $expression: "size" } } as never,
        fail,
      ),
    ).toEqual({
      classes: ["text-white"],
      remainingStyle: { fontSize: { $expression: "size" } },
    });
  });

  it("errors on a selector with no Tailwind variant equivalent", () => {
    expect(() => classesFor({ ".parent &": { color: "#fff" } })).toThrow(
      /'.parent &'.*no.*variant equivalent.*outside the supported conversion subset/s,
    );
  });

  it("errors on a $include - Sass source is not a utility", () => {
    expect(() => classesFor({ $include: "typography('body')" })).toThrow(
      /Sass include.*cannot be converted/s,
    );
  });

  it("errors on a $include nested inside a variant block", () => {
    expect(() =>
      classesFor({ ":hover": { $include: "focus-ring()" } }),
    ).toThrow(/Sass include.*cannot be converted/s);
  });

  it("errors on an @include at-rule key - Sass source is not a utility", () => {
    expect(() => classesFor({ "@include typography": true })).toThrow(
      /Sass include.*cannot be converted/s,
    );
  });

  it("errors on an @include key nested inside a variant block", () => {
    expect(() =>
      classesFor({ ":hover": { "@include focus-ring": true } }),
    ).toThrow(/Sass include.*cannot be converted/s);
  });
});

describe("converting a build that resolves its styles through Sass", () => {
  // Any load path has every style compiled by Sass, which writes a nested
  // key back with its `&`.
  const loadPaths = [fileURLToPath(new URL(".", import.meta.url))];
  const build = (style: Record<string, unknown>) =>
    process(
      {
        type: "component",
        name: "Button",
        children: [
          {
            type: "element",
            tag: "button",
            naming: {},
            attributes: { style },
          },
        ],
      } as Template,
      {
        extensions: [tailwind({ convertStyles: true })],
        styling: { loadPaths },
      },
    ).files[0].content;

  it("converts a pseudo-class key, with or without its &", () => {
    for (const key of [":hover", "&:hover"]) {
      expect(build({ cursor: "pointer", [key]: { opacity: "0.85" } })).toBe(
        '<button class="cursor-pointer hover:opacity-[0.85]"></button>\n',
      );
    }
    expect(build({ "&:focus-visible": { opacity: "0.85" } })).toContain(
      'class="focus-visible:opacity-[0.85]"',
    );
  });

  it("names a key that does not convert as the author wrote it", () => {
    expect(() => build({ ":first-line-ish": { opacity: "0.85" } })).toThrow(
      "Cannot convert style selector ':first-line-ish'",
    );
  });
});

describe("the named utilities tailwindcss itself has", () => {
  it("names a declaration where Tailwind has the utility", () => {
    expect(
      classesFor({
        cursor: "pointer",
        opacity: 0,
        flex: 1,
        placeItems: "center",
        float: "left",
        marginInlineStart: "0.25rem",
        insetInlineEnd: "1px",
        scrollMarginTop: "-0.5rem",
        letterSpacing: "0.03em",
        willChange: "transform",
      }),
    ).toEqual([
      "cursor-pointer",
      "opacity-0",
      "flex-1",
      "place-items-center",
      "float-left",
      "ms-1",
      "inset-e-px",
      "-scroll-mt-2",
      "tracking-[0.03em]",
      "will-change-transform",
    ]);
    expect(
      classesFor({ ":hover": { cursor: "not-allowed !important" } }),
    ).toEqual(["hover:cursor-not-allowed!"]);
  });

  it("reads a zero in any unit as the zero of the scale, and nothing else", () => {
    expect(classesFor({ padding: "0px", marginInlineEnd: "0rem" })).toEqual([
      "p-0",
      "me-0",
    ]);
    // A number is no percentage, and `flex: 0px` a basis, not a factor.
    expect(classesFor({ opacity: "0.6" })).toEqual(["opacity-[0.6]"]);
    expect(classesFor({ opacity: "1" })).toEqual(["opacity-[1]"]);
    expect(classesFor({ flex: "0px" })).toEqual(["flex-[0px]"]);
  });

  it("keeps a background shorthand an arbitrary property", () => {
    // `bg-[var(--x)]` sets background-color, and would leave in place an
    // image the shorthand resets.
    expect(classesFor({ background: "var(--x)" })).toEqual([
      "[background:var(--x)]",
    ]);
    expect(classesFor({ background: "transparent" })).toEqual([
      "[background:transparent]",
    ]);
    expect(classesFor({ backgroundColor: "var(--y)" })).toEqual([
      "bg-[var(--y)]",
    ]);
  });

  it("keeps mask-type an arbitrary property", () => {
    expect(classesFor({ maskType: "luminance" })).toEqual([
      "[mask-type:luminance]",
    ]);
  });

  it("writes declarations of one block that are a static utility as that utility", () => {
    expect(
      classesFor({
        display: "block",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        ":hover": { width: "100%", height: "100%", color: "red" },
      }),
    ).toEqual(["block", "truncate", "hover:size-full", "hover:text-[red]"]);
    // Not across blocks.
    expect(
      classesFor({
        overflow: "hidden",
        ":hover": { textOverflow: "ellipsis" },
      }),
    ).toEqual(["overflow-hidden", "hover:text-ellipsis"]);
    expect(
      classesFor({
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        overflowX: "auto",
      }),
    ).toEqual(["truncate", "overflow-x-auto"]);
  });

  it("reads a utility the conversion table does not map from the generated tables, for the check alone", () => {
    expect(convertUtilityClasses(["ms-1"], () => undefined)).toEqual({});
    expect(
      convertUtilityClasses(["ms-1", "float-left", "-inset-e-2"], fail, {
        readBack: true,
      }),
    ).toEqual({
      "margin-inline-start": "0.25rem",
      float: "left",
      "inset-inline-end": "-0.5rem",
    });
  });
});

describe("keys that select the element through :has(), :not(), :is() and :where()", () => {
  it("converts :has() and :not() to their variants", () => {
    expect(
      classesFor({
        "&:has(> input:checked)": { color: "red" },
        "&:has(.x)": { height: "0" },
        ":has(:checked)": { opacity: "50%" },
        "&:not(.x, .y)": { padding: "0" },
        "&:not(:disabled)": { margin: "0" },
        '&:not([data-state="open"])': { display: "none" },
      }),
    ).toEqual([
      "has-[>_input:checked]:text-[red]",
      "has-[.x]:h-0",
      "has-checked:opacity-50",
      "not-[.x,_.y]:p-0",
      "not-disabled:m-0",
      "not-[[data-state=open]]:hidden",
    ]);
  });

  it("converts :is(), :where() and several of them to an arbitrary variant", () => {
    expect(
      classesFor({
        "&:is(.a, .b)": { color: "red" },
        "&:where(.a)": { margin: "0" },
        "&:not(.a):not(.b)": { padding: "0" },
        "&:is(.group:hover *)": { display: "none" },
        "@media (min-width: 48rem)": { "&:has(.x)": { width: "0" } },
      }),
    ).toEqual([
      "[&:is(.a,_.b)]:text-[red]",
      "[&:where(.a)]:m-0",
      "[&:not(.a):not(.b)]:p-0",
      "[&:is(.group:hover_*)]:hidden",
      "md:has-[.x]:w-0",
    ]);
  });

  it("converts the utilities back to the keys", () => {
    expect(
      convertUtilityClasses(
        [
          "has-[>_input:checked]:p-0",
          "has-checked:p-0",
          "not-[.x,_.y]:p-0",
          "[&:is(.a,_.b)]:p-0",
        ],
        fail,
        { readBack: true },
      ),
    ).toEqual({
      "&:not(.x, .y)": { padding: "0" },
      "&:has(:checked)": { padding: "0" },
      "&:has(> input:checked)": { padding: "0" },
      "&:is(.a, .b)": { padding: "0" },
    });
    // Outside the check they stay outside the supported subset.
    expect(() => convertUtilityClasses(["has-[.x]:p-0"], fail)).toThrow(
      "outside the supported conversion subset",
    );
  });

  it("errors on a key a class cannot hold or that reaches another element", () => {
    for (const key of [
      '&:not([title="two words"])',
      "&:has(.a) .b",
      "&:is(.a)::before",
      "&:has()",
      "&:not(&.a)",
    ]) {
      expect(() => classesFor({ [key]: { padding: "0" } }), key).toThrow(
        `Cannot convert style selector '${key}'`,
      );
    }
  });
});

describe("selector-list keys", () => {
  it("converts a block once for each member", () => {
    expect(
      classesFor({
        ":indeterminate, &[data-indeterminate]": {
          color: "red",
          background: "var(--c)",
        },
        ":hover, :focus-visible": { opacity: "50%" },
        "@media print": { ":first-child, :last-child": { margin: "0" } },
      }),
    ).toEqual([
      "indeterminate:text-[red]",
      "indeterminate:[background:var(--c)]",
      "data-indeterminate:text-[red]",
      "data-indeterminate:[background:var(--c)]",
      "hover:opacity-50",
      "focus-visible:opacity-50",
      "print:first:m-0",
      "print:last:m-0",
    ]);
  });

  it("checks each member against the blocks around the list", () => {
    expect(
      classesFor({
        ":hover, :focus-visible": { color: "red" },
        ":active": { color: "blue" },
      }),
    ).toEqual([
      "hover:text-[red]",
      "focus-visible:text-[red]",
      "active:text-[blue]",
    ]);
    expect(() =>
      classesFor({
        ":active": { color: "blue" },
        ":hover, :focus-visible": { color: "red" },
      }),
    ).toThrow(
      "'color' under ':hover' is written after 'color' under ':active' and overrides it where both apply",
    );
  });

  it("errors on a list with a member that has no variant", () => {
    expect(() => classesFor({ ":hover, & .icon": { color: "red" } })).toThrow(
      "Cannot convert style selector ':hover, & .icon'",
    );
  });
});

describe("reporting what does not convert", () => {
  const template = (style: Record<string, unknown>): Template => [
    {
      type: "element",
      tag: "div",
      attributes: { class: "card", style: style as never },
      children: [
        {
          type: "element",
          tag: "span",
          attributes: { style: { "& + &": { margin: "0" } } },
        },
      ],
    },
  ];

  it("reports every key and declaration of a component in one error", () => {
    let error: unknown;
    try {
      process(
        template({
          color: "red",
          "& .icon": { color: "red" },
          ".theme &": { color: "red" },
          ":hover": {
            "& > svg": { margin: "0" },
            gridTemplateAreas: '"a"\n"b"',
          },
        }),
        { extensions: [tailwind({ convertStyles: true })] },
      );
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(TemplateError);
    expect((error as TemplateError).errors, String(error)).toBeDefined();
    expect(
      (error as TemplateError).errors?.map(
        ({ message, nodePath }) =>
          `${nodePath}: ${message.split(" to a Tailwind")[0]}`,
      ),
    ).toEqual([
      "children[0]: Cannot convert style selector '& .icon'",
      "children[0]: Cannot convert style selector '.theme &'",
      "children[0]: Cannot convert style selector '& > svg' under ':hover'",
      'children[0]: Cannot convert CSS declaration \'grid-template-areas: "a"\n"b"\'',
      "children[0].children[0]: Cannot convert style selector '& + &'",
    ]);
  });

  it("reports every pair of blocks the utilities would reorder, with what does not convert", () => {
    let error: unknown;
    try {
      process(
        template({
          "&[data-active]": { background: "var(--a)" },
          '&[aria-selected="true"]': { background: "var(--b)" },
          ":active": { color: "blue" },
          ":hover": { color: "red" },
          "& .icon": { color: "red" },
        }),
        { extensions: [tailwind({ convertStyles: true })] },
      );
    } catch (caught) {
      error = caught;
    }
    const messages = (error as TemplateError).errors?.map(
      ({ message }) => message,
    );
    expect(messages).toHaveLength(4);
    expect(messages?.[0]).toContain("style selector '& .icon'");
    expect(messages?.[1]).toContain(
      "Tailwind's stylesheet sorts 'aria-selected:' before 'data-active:'",
    );
    expect(messages?.[2]).toContain(
      "Tailwind's stylesheet sorts 'hover:' before 'active:'",
    );
  });

  it("reports the unconvertible keys of an arm with the node’s", () => {
    let error: unknown;
    try {
      process(
        {
          type: "component",
          name: "Card",
          props: { open: { type: "boolean", default: false } },
          children: [
            {
              type: "element",
              tag: "div",
              attributes: {
                class: "card",
                style: { "& .icon": { color: "red" } },
              },
              variants: [
                {
                  condition: "open",
                  class: "card--open",
                  style: {
                    "& .icon": { color: "blue" },
                    "& > p": { margin: "0" },
                  },
                },
              ],
            },
          ],
        },
        { extensions: [tailwind({ convertStyles: true })] },
      );
    } catch (caught) {
      error = caught;
    }
    expect((error as TemplateError).errors).toHaveLength(3);
  });
});

describe("tailwind({ convertStyles: true })", () => {
  function element(style: Record<string, unknown>): ElementNode {
    return {
      type: "element",
      tag: "div",
      attributes: { style: style as never },
    };
  }

  it("lifts the authored style into classes and clears the remainder", () => {
    expect(
      tailwind({ convertStyles: true }).convertStyleToClasses?.(
        element({ paddingInline: "1rem", display: "flex" }),
        context,
      ),
    ).toEqual({ classes: ["px-4", "flex"], remainingStyle: undefined });
  });

  it("leaves a whole-object expression style untouched", () => {
    expect(
      tailwind({ convertStyles: true }).convertStyleToClasses?.(
        {
          type: "element",
          tag: "div",
          attributes: { style: { $expression: "styles" } },
        },
        context,
      ),
    ).toBeUndefined();
  });

  it("does nothing in the default mode", () => {
    expect(
      tailwind().convertStyleToClasses?.(
        element({ paddingInline: "1rem" }),
        context,
      ),
    ).toBeUndefined();
  });
});

describe("process with tailwind({ convertStyles: true })", () => {
  it("emits utility classes instead of CSS, with no stylesheet", () => {
    const template: Template = [
      {
        type: "element",
        tag: "button",
        attributes: {
          class: ["save"],
          style: { paddingInline: "1rem", borderRadius: "0.375rem" },
        },
        children: [{ type: "text", content: "Save" }],
      },
    ];
    const result = process(template, {
      extensions: [tailwind({ convertStyles: true })],
    });
    const html = result.files[0].content;
    expect(html).toContain('<button class="save px-4 rounded-md">');
    expect(html).not.toContain("<style");
    expect(html).not.toContain("padding-inline");
  });

  it("raises a processing error carrying the node path", () => {
    const template: Template = [
      {
        type: "element",
        tag: "div",
        attributes: { style: { ".parent &": { color: "#fff" } } },
      },
    ];
    expect(() =>
      process(template, { extensions: [tailwind({ convertStyles: true })] }),
    ).toThrow(/no.*variant equivalent.*children\[0\]/s);
  });
});

describe("reading back the keys utility-to-style conversion writes", () => {
  function forward(
    classes: readonly string[],
    darkSelector?: string,
  ): Record<string, unknown> {
    const errors: string[] = [];
    const style = convertUtilityClasses(
      classes,
      (message) => errors.push(message),
      darkSelector === undefined ? {} : { darkSelector },
    );
    expect(errors).toEqual([]);
    return style;
  }

  function reverse(
    style: Record<string, unknown>,
    darkSelector?: string,
  ): string[] {
    return convertStyleToUtilities(
      style as never,
      fail,
      darkSelector === undefined ? {} : { darkSelector },
    ).classes;
  }

  const PSEUDO_CLASS_VARIANTS = [
    "hover",
    "focus",
    "focus-visible",
    "focus-within",
    "active",
    "visited",
    "target",
    "open",
    "first",
    "last",
    "only",
    "odd",
    "even",
    "first-of-type",
    "last-of-type",
    "only-of-type",
    "empty",
    "disabled",
    "enabled",
    "checked",
    "indeterminate",
    "required",
    "optional",
    "valid",
    "invalid",
    "user-valid",
    "user-invalid",
    "read-only",
    "placeholder-shown",
  ];
  const PSEUDO_ELEMENT_VARIANTS = [
    "placeholder",
    "selection",
    "marker",
    "backdrop",
    "first-line",
    "first-letter",
  ];
  const AT_RULE_VARIANTS = [
    "sm",
    "md",
    "lg",
    "xl",
    "2xl",
    "dark",
    "motion-safe",
    "motion-reduce",
    "print",
  ];
  const ATTRIBUTE_VARIANTS = [
    "aria-checked",
    "aria-invalid",
    "aria-[sort=ascending]",
    'aria-[label="a]',
    "data-active",
    "data-[state=open]",
    "data-[state=two_words]",
    "data-[lang|=en]",
    "data-[lang|=en_i]",
    "data-[name^=a_S]",
    "data-[name~=x]",
    "data-[name$=y]",
    "data-[name*=z]",
    'data-[size="a_i"]',
    "data-[snake=a\\_b]",
    "data-[quote='x']",
  ];
  const COMPOUND_VARIANTS = [
    ...["hover", ...PSEUDO_CLASS_VARIANTS.slice(1)].flatMap((inner) => [
      `group-${inner}`,
      `peer-${inner}`,
    ]),
    "group-hover/card",
    "peer-checked/option",
    "group-aria-checked",
    "peer-aria-[sort=ascending]",
    "group-data-active/card",
    "peer-data-[state=open]",
    "group-[.is-open]",
    "peer-[.is-open]/field",
    "group-[&.a,_&.b]",
    "group-[:focus]",
    "group-[&::before]",
    "group-[&_.child]",
  ];
  const VARIANTS = [
    ...PSEUDO_CLASS_VARIANTS,
    ...PSEUDO_ELEMENT_VARIANTS,
    ...AT_RULE_VARIANTS,
    ...ATTRIBUTE_VARIANTS,
    ...COMPOUND_VARIANTS,
  ];
  const BASES = ["p-2", "text-red-500", "mt-[3px]", "underline"];
  const STACKS = [
    "md:hover",
    "hover:focus",
    "focus:hover",
    "dark:group-hover",
    "group-hover:dark",
    "data-[state=open]:md",
    "md:aria-checked:focus-visible",
    "peer-checked:placeholder",
    "print:group-hover/card:motion-reduce",
  ];

  it("reads back every single variant as written", () => {
    for (const variant of VARIANTS) {
      for (const base of BASES) {
        const utility = `${variant}:${base}`;
        expect(reverse(forward([utility])), utility).toEqual([utility]);
      }
    }
  });

  it("reads back stacked variants in the order written", () => {
    for (const stack of STACKS) {
      const utility = `${stack}:p-2`;
      expect(reverse(forward([utility])), utility).toEqual([utility]);
    }
  });

  it("converts the read-back utilities to the same style", () => {
    const utilities = [
      ...BASES,
      ...VARIANTS.map((variant) => `${variant}:p-2`),
      ...STACKS.map((stack) => `${stack}:mt-[3px]`),
      "hover:p-4",
      "group-hover:p-4",
      "md:p-4",
      "hover:mt-1",
    ];
    const style = forward(utilities);
    const readBack = reverse(style);
    // No utility is read back twice.
    expect(new Set(readBack).size).toBe(readBack.length);
    // Equal in emitted order, compared as serialized text.
    expect(JSON.stringify(forward(readBack))).toBe(JSON.stringify(style));
  });

  it("reads back dark under a configured dark selector", () => {
    for (const darkSelector of [".dark", "&:where(.dark, .dark *)"]) {
      for (const utility of ["dark:p-2", "hover:dark:p-2", "dark:hover:p-2"]) {
        expect(
          reverse(forward([utility], darkSelector), darkSelector),
          utility,
        ).toEqual([utility]);
      }
    }
  });

  it("reads the canonical form back for an equivalent spelling", () => {
    for (const [written, canonical] of [
      ["aria-[checked=true]:p-2", "aria-checked:p-2"],
      ["data-[active]:p-2", "data-active:p-2"],
      ['data-[state="open"]:p-2', "data-[state=open]:p-2"],
      ["group-[&:focus]:p-2", "group-focus:p-2"],
    ]) {
      expect(reverse(forward([written])), written).toEqual([canonical]);
    }
  });

  /** Converts each key's block on its own, so no two keys compete. */
  function eachKey(style: Record<string, unknown>): string[] {
    return Object.entries(style).flatMap(([key, block]) =>
      classesFor({ [key]: block }),
    );
  }

  it("inverts attribute selectors on the node to aria-* and data-*", () => {
    expect(
      eachKey({
        '&[aria-invalid="true"]': { padding: "0.5rem" },
        "&[data-active]": { padding: "0.5rem" },
        '&[data-state="open"]': { padding: "0.5rem" },
        '&[aria-sort="ascending"]': { padding: "0.5rem" },
        '&[data-lang|="en" i]': { padding: "0.5rem" },
        '&[data-size="a i"]': { padding: "0.5rem" },
        '&[data-label="two words"]': { padding: "0.5rem" },
        '&[data-snake="a_b"]': { padding: "0.5rem" },
      }),
    ).toEqual([
      "aria-invalid:p-2",
      "data-active:p-2",
      "data-[state=open]:p-2",
      "aria-[sort=ascending]:p-2",
      "data-[lang|=en_i]:p-2",
      'data-[size="a_i"]:p-2',
      "data-[label=two_words]:p-2",
      "data-[snake=a\\_b]:p-2",
    ]);
  });

  it("inverts the open pseudo-class and the print and motion media queries", () => {
    expect(
      eachKey({
        ":is([open], :popover-open, :open)": { padding: "0.5rem" },
        "@media print": { padding: "0.5rem" },
        "@media (prefers-reduced-motion: no-preference)": { padding: "0.5rem" },
        "@media (prefers-reduced-motion: reduce)": { padding: "0.5rem" },
      }),
    ).toEqual([
      "open:p-2",
      "print:p-2",
      "motion-safe:p-2",
      "motion-reduce:p-2",
    ]);
  });

  it("inverts group-* and peer-* keys", () => {
    expect(
      classesFor({
        "@media (hover: hover)": {
          "&:is(:where(.group):hover *)": { padding: "0.5rem" },
          ":hover": { margin: "0.5rem" },
          "&:is(:where(.peer\\/field):hover ~ *)": { color: "#fff" },
        },
      }),
    ).toEqual(["group-hover:p-2", "hover:m-2", "peer-hover/field:text-white"]);
    expect(
      eachKey({
        "&:is(:where(.peer):checked ~ *)": { padding: "0.5rem" },
        '&:is(:where(.group\\/card)[data-state="open"] *)': {
          padding: "0.5rem",
        },
        "&:is(:where(.group):is(.is-open) *)": { padding: "0.5rem" },
        "&:is(:is(:where(.group).a, :where(.group).b) *)": {
          padding: "0.5rem",
        },
        "&:is(:where(.group):hover *)": { padding: "0.5rem" },
        // A bracketed selector naming a marker of its own.
        "&:is(:where(.peer):is(:where(.group)) ~ *)": { padding: "0.5rem" },
        "&:is(:where(.group):is(:where(.peer)) *)": { padding: "0.5rem" },
        "&:is(:where(.group):is(:where(.group\\/x)) *)": { padding: "0.5rem" },
      }),
    ).toEqual([
      "peer-checked:p-2",
      "group-data-[state=open]/card:p-2",
      "group-[.is-open]:p-2",
      "group-[&.a,_&.b]:p-2",
      // Outside the hover media query, the selector alone is written.
      "group-[&:hover]:p-2",
      "peer-[:where(.group)]:p-2",
      "group-[:where(.peer)]:p-2",
      "group-[:where(.group\\/x)]:p-2",
    ]);
  });

  it("reads a self key as the selector itself", () => {
    expect(
      classesFor({
        padding: "1rem",
        ":hover": { padding: "0.5rem" },
        "&": { ":focus": { margin: "0.5rem" }, ":is(&)": { color: "#fff" } },
        "@media (hover: hover)": { "&": { ":hover": { opacity: "50%" } } },
      }),
    ).toEqual([
      "p-4",
      "hover:p-2",
      "focus:m-2",
      "text-white",
      "hover:opacity-50",
    ]);
  });

  it("errors on keys the utility-to-style conversion does not write", () => {
    for (const key of [
      ".card--large &",
      "&.block--modifier",
      "& .descendant",
      "&[data-state=open]",
      "&[data-a][data-b]",
      '&[title="x"]',
      "&:is(:where(.group):hover *)x",
      ":popover-open",
    ]) {
      expect(() => classesFor({ [key]: { padding: "0.5rem" } }), key).toThrow(
        `Cannot convert style selector '${key}'`,
      );
    }
    expect(() =>
      classesFor({ "@media (hover: hover)": { ":focus": { padding: "0" } } }),
    ).toThrow("Cannot convert style selector '@media (hover: hover)'");
    expect(() =>
      classesFor({ "@media (hover: hover)": { padding: "0" } }),
    ).toThrow("Cannot convert style selector '@media (hover: hover)'");
  });

  it("errors where the utilities would reorder the cascade", () => {
    expect(() =>
      classesFor({
        "@media (min-width: 48rem)": { color: "red" },
        "&": { color: "blue" },
      }),
    ).toThrow(
      "Cannot convert the style to Tailwind utilities: 'color' under '&' is written after 'color' under '@media (min-width: 48rem)' and overrides it where both apply, and the utilities would apply them in another order than the authored style: Tailwind's stylesheet sorts a utility without variants before 'md:', whatever the order of the classes, so 'md:text-[red]' would override 'text-[blue]'.",
    );
    expect(() =>
      classesFor({ ":active": { padding: "1px" }, ":focus": { padding: "0" } }),
    ).toThrow(
      "'padding' under ':focus' is written after 'padding' under ':active' and overrides it where both apply, and the utilities would apply them in another order than the authored style: Tailwind's stylesheet sorts 'focus:' before 'active:', whatever the order of the classes, so 'active:p-px' would override 'focus:p-0'.",
    );
    // The reported case: Tailwind sorts data-* after aria-*.
    expect(() =>
      classesFor({
        "&[data-active]": { background: "var(--a)" },
        '&[aria-selected="true"]': { background: "var(--b)" },
      }),
    ).toThrow(
      "'background' under '&[aria-selected=\"true\"]' is written after 'background' under '&[data-active]' and overrides it where both apply, and the utilities would apply them in another order than the authored style: Tailwind's stylesheet sorts 'aria-selected:' before 'data-active:', whatever the order of the classes, so 'data-active:[background:var(--a)]' would override 'aria-selected:[background:var(--b)]'.",
    );
    // Two blocks setting one property to one value have no order to keep.
    expect(
      classesFor({
        "&[data-active]": { opacity: "50%" },
        '&[aria-selected="true"]': { opacity: "50%" },
      }),
    ).toEqual(["data-active:opacity-50", "aria-selected:opacity-50"]);
    // The order Tailwind applies them in converts.
    expect(
      classesFor({
        color: "blue",
        "@media (min-width: 48rem)": { color: "red" },
      }),
    ).toEqual(["text-[blue]", "md:text-[red]"]);
    expect(
      classesFor({ ":focus": { padding: "0" }, ":active": { padding: "1px" } }),
    ).toEqual(["focus:p-0", "active:p-px"]);
    // A later block of the same selector overriding an earlier one converts
    // to the later declaration alone: Tailwind's stylesheet, not the class
    // list, would order the two utilities.
    expect(classesFor({ color: "red", "&": { color: "blue" } })).toEqual([
      "text-[blue]",
    ]);
  });

  it("errors on a variant a utility would not read back", () => {
    const key = '&:is(:where(.group)[data-x="]"] *)';
    expect(() => classesFor({ [key]: { padding: "1rem" } })).toThrow(
      `Cannot convert style selector '${key}'`,
    );
  });

  it("errors on whitespace a class cannot hold", () => {
    const key = '&[data-x="a\tb"]';
    expect(() => classesFor({ [key]: { padding: "1rem" } })).toThrow(
      `Cannot convert style selector '${key}'`,
    );
    expect(() => classesFor({ gridTemplateAreas: '"a"\n"b"' })).toThrow(
      "Cannot convert CSS declaration",
    );
  });

  it("drops an empty hover media block, as any empty block", () => {
    expect(classesFor({ "@media (hover: hover)": {} })).toEqual([]);
    expect(classesFor({ ":focus": {} })).toEqual([]);
  });

  it("errors on an expression value inside a nested block", () => {
    expect(() =>
      classesFor({ ":hover": { color: { $expression: "tone" } } }),
    ).toThrow(
      "Cannot convert the expression value of 'color' under style selector ':hover'",
    );
    expect(() =>
      classesFor({ "&": { ":focus": { color: { $expression: "tone" } } } }),
    ).toThrow("under style selector '& :focus'");
  });
});

describe("a kit's cascade layer beside Tailwind's utilities", () => {
  /** The cascade layers of a stylesheet, in the order it first names them. */
  function layerOrder(css: string): string[] {
    const names: string[] = [];
    for (const [, list] of css.matchAll(/@layer ([^;{]+)[;{]/g)) {
      for (const name of list.split(",").map((part) => part.trim())) {
        if (!names.includes(name)) {
          names.push(name);
        }
      }
    }
    return names;
  }
  const kitRule = "@layer kit.components { .card { padding: 1rem; } }";
  const utilities = '@source inline("p-8");';

  it("lets the layer the page names later win, as the installed tailwindcss writes them", async () => {
    // The kit's stylesheet after Tailwind's: its layer is named last, so a
    // rule of the kit overrides a utility whatever their specificity.
    const after = await compileWithTailwind(
      `@import "tailwindcss";\n${utilities}\n${kitRule}`,
    );
    expect(after).toMatch(/@layer utilities \{\s*\.p-8 \{/);
    expect(layerOrder(after)).toEqual([
      "theme",
      "base",
      "components",
      "utilities",
      "kit.components",
    ]);
    // The kit's layer named ahead of Tailwind's: the utility overrides.
    const before = await compileWithTailwind(
      `@layer kit.components;\n@import "tailwindcss";\n${utilities}\n${kitRule}`,
    );
    expect(layerOrder(before)).toEqual([
      "kit.components",
      "theme",
      "base",
      "components",
      "utilities",
    ]);
    // A rule in no layer is written outside every layer, where it
    // overrides all of them.
    const unlayered = await compileWithTailwind(
      `@import "tailwindcss";\n${utilities}\n.card { padding: 1rem; }`,
    );
    expect(unlayered).toMatch(/\n\.card \{/);
    expect(layerOrder(unlayered)).toEqual([
      "theme",
      "base",
      "components",
      "utilities",
    ]);
  });
});
