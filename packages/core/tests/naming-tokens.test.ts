import type {
  ElementNode,
  NestedStyleObject,
  StylingOptions,
  Template,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { serializeRules } from "../src/html/writers/css";
import {
  hasAmpersand,
  hasInterpolatedParent,
  hasParentReference,
  isPartKey,
  maskStrings,
  readNamingTokens,
  relativeForm,
  replaceAmpersands,
  resolveAtRuleKey,
  resolveKey,
} from "../src/html/writers/style-keys";
import {
  createNamingExtension,
  type NamingConvention,
  type NamingExtension,
} from "../src/naming-extension";
import { namingTokensOf, resolveStylesheetTokens } from "../src/naming-tokens";
import { process } from "../src/process";
import { applyStylingExtensions } from "../src/styling-extensions";
import { normalizeTemplate } from "../src/normalize";

const kebab = (name: string): string =>
  name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

/** A convention of BEM's shape, a state written as a modifier or as a class of its own. */
const conventionWith = (stateIncludesBase: boolean): NamingConvention => ({
  component: (name, source) => (source === "own-key" ? name : kebab(name)),
  part: (componentClass, part, source) =>
    `${componentClass}__${source === "own-key" ? part : kebab(part)}`,
  modifier: (baseClass, modifier, source) =>
    `${baseClass}--${source === "own-key" ? modifier : kebab(modifier)}`,
  state: (baseClass, state) =>
    stateIncludesBase ? `${baseClass}--${kebab(state)}` : `is-${kebab(state)}`,
  stateIncludesBase,
  separators: { part: "__", modifier: "--" },
});

const KEYS = {
  key: "blocks",
  component: "block",
  part: "element",
  modifiers: "modifiers",
  states: "states",
} as const;

/** The naming extension whose states hold their base, as a modifier does. */
const included = createNamingExtension(KEYS, conventionWith(true));
/** The naming extension whose states are classes of their own. */
const shared = createNamingExtension(KEYS, conventionWith(false));

const style: NestedStyleObject = {
  display: "flex",
  "&:not(:--modifier(bare)):has(:--part(input):focus-visible)": {
    outline: "1px solid",
  },
  ":--part(input)": { opacity: "0" },
  "&:--part(thumb):hover": { opacity: "1" },
  "&:--modifier(large)": { padding: "4px" },
  "&:--modifier(large):--modifier(bare)": { padding: "5px" },
  "&:--state(open)": { color: "blue" },
  "&:--modifier(large):--state(open)": { color: "green" },
  "& > :--part(thumb):--state(open)": { color: "pink" },
  ":--modifier(large) &": { color: "teal" },
  ":hover": { "&:--modifier(large)": { color: "gold" } },
  "@media print": { ":--part(input)": { display: "none" } },
  "@scope (:--part(input)) to (:--part(thumb))": { color: "black" },
  "&:hover, &:--state(busy)": { cursor: "wait" },
};

const input: ElementNode = {
  type: "element",
  tag: "input",
  naming: { part: "input", modifiers: ["checked"] },
  attributes: {
    style: {
      margin: "0",
      ":--modifier(large) &": { margin: "1px" },
      "&:--modifier(checked)": { margin: "2px" },
      "&:has(:--part(thumb))": { margin: "3px" },
      ":not(:--modifier(checked))": { margin: "4px" },
    },
  },
};

const template = (rootStyle: NestedStyleObject = style): Template => ({
  type: "component",
  name: "Switch",
  props: {
    size: { type: "'small' | 'large'", default: "small" },
    open: { type: "boolean", default: false },
  },
  children: [
    {
      type: "element",
      tag: "label",
      naming: { modifiers: ["bare"], states: ["busy"] },
      variants: [
        {
          prop: "size",
          values: {
            small: {},
            large: {
              style: { gap: "2px", "& :--part(input)": { margin: "0" } },
            },
          },
        },
        { condition: "open", state: "open", style: { color: "red" } },
      ],
      attributes: { style: rootStyle },
      children: [
        input,
        {
          type: "element",
          tag: "span",
          naming: { part: "thumb" },
          variants: [{ condition: "open", state: "open" }],
        },
      ],
    },
  ],
});

const stylesheet = (
  extension: NamingExtension,
  styling: Partial<StylingOptions> = {},
  source: Template = template(),
): string => {
  const files = process(source, {
    extensions: [extension],
    styling: { placement: "separate-file", ...styling },
  }).files;
  return files[files.length - 1].content;
};

describe("namingTokensOf", () => {
  const component = normalizeTemplate(template(), "Switch");
  const [root] = component.children as ElementNode[];
  const [field, thumb] = root.children as ElementNode[];

  it("writes a selector's tokens from the element's classes", () => {
    const tokens = namingTokensOf(component, [included]);
    expect(tokens?.resolverOf(root)?.("&:--modifier(large)")).toBe(
      "&.switch--large",
    );
    expect(tokens?.resolverOf(field)?.("&:--modifier(checked)")).toBe(
      "&.switch__input--checked",
    );
    // A compound without `&` is written from the component's class.
    expect(tokens?.resolverOf(field)?.(":--modifier(large) &")).toBe(
      ".switch--large &",
    );
    expect(
      tokens?.resolverOf(thumb)?.("&:has(:--part(input)) > :--part(input)"),
    ).toBe("&:has(.switch__input) > .switch__input");
    expect(tokens?.resolverOf(root)?.("&:hover")).toBe("&:hover");
  });

  it("writes the node's own modifiers and states next to &, in token order", () => {
    const tokens = namingTokensOf(component, [shared]);
    const resolve = tokens?.resolverOf(root);
    expect(resolve?.("&::before:--modifier(large)")).toBe(
      "&.switch--large::before",
    );
    expect(resolve?.("&:hover:--state(open)")).toBe(
      "&:where(.switch).is-open:hover",
    );
    expect(resolve?.("&:--modifier(large):hover:--modifier(bare)")).toBe(
      "&.switch--large.switch--bare:hover",
    );
    // A token after a class written by hand is that class's.
    expect(resolve?.("&:hover.other:--modifier(x)")).toBe("&:hover.other--x");
  });

  it("writes the node's classes in place of an & that is the node's class", () => {
    const resolve = namingTokensOf(component, [shared])?.resolverOf(root);
    const written = (selector: string): string | undefined =>
      resolve?.(selector, ".switch");
    expect(written("&:--modifier(large)")).toBe(".switch--large");
    expect(written("&:hover:--modifier(large):--modifier(bare)")).toBe(
      ".switch--large.switch--bare:hover",
    );
    expect(written("&:--state(open)")).toBe(":where(.switch).is-open");
    expect(written("&:--modifier(large):--state(open)")).toBe(
      ".switch--large.is-open",
    );
    expect(written("&:where(:not(&:--modifier(bare)))")).toBe(
      "&:where(:not(.switch--bare))",
    );
    expect(written("&:not(&:--state(open))")).toBe(
      "&:not(:where(.switch).is-open)",
    );
    expect(written("&:--part(thumb)")).toBe(".switch__thumb");
    // An `&` no token is written from stays.
    expect(written("&:--modifier(large) > &")).toBe(".switch--large > &");
    expect(written(":--modifier(large) &")).toBe(".switch--large &");
  });

  it("keeps an & that is more than the node, the classes right after it", () => {
    const resolve = namingTokensOf(component, [shared])?.resolverOf(root);
    const written = (selector: string): string | undefined =>
      resolve?.(selector, ".switch:hover");
    expect(written("&:--modifier(large)")).toBe("&.switch--large");
    expect(written("&::before:--modifier(large)")).toBe(
      "&.switch--large::before",
    );
    expect(written("&:where(:not(&:--modifier(bare)))")).toBe(
      "&:where(:not(&.switch--bare))",
    );
    expect(written("&&:--state(open)")).toBe("&&:where(.switch).is-open");
    // The class of a node whose rule stands under another class is no `&`.
    expect(
      namingTokensOf(component, [shared])?.resolverOf(field)?.(
        "&:--modifier(checked)",
        ".switch",
      ),
    ).toBe("&.switch__input--checked");
  });

  it("writes a selector that stands on no node from the component's class", () => {
    const tokens = namingTokensOf(component, [shared]);
    expect(tokens?.resolverOf()?.(":--part(input):--modifier(checked)")).toBe(
      ".switch__input--checked",
    );
    expect(tokens?.resolverOf()?.(".switch:--state(open)")).toBe(
      ":where(.switch).is-open",
    );
  });

  it("writes a name as its node writes it", () => {
    const own = normalizeTemplate(
      {
        type: "component",
        name: "Switch",
        children: [
          {
            type: "element",
            tag: "label",
            naming: {},
            children: [
              {
                type: "element",
                tag: "i",
                extensions: { blocks: { element: "Thumb_Icon" } },
              },
            ],
          },
        ],
      },
      "Switch",
    );
    const tokens = namingTokensOf(own, [included]);
    expect(tokens?.resolverOf()?.(":--part(Thumb_Icon)")).toBe(
      ".switch__Thumb_Icon",
    );
    expect(tokens?.problemsOf(":--part(Thumb_Icon)")).toEqual([]);
  });

  it("names what is wrong with a selector's tokens", () => {
    const tokens = namingTokensOf(component, [included]);
    expect(tokens?.problemsOf("&:--modifier(large)", root)).toEqual([]);
    expect(tokens?.problemsOf("&:--state(open)", thumb)).toEqual([]);
    expect(tokens?.problemsOf("&:--modifier(huge)", root)).toEqual([
      "The naming token ':--modifier(huge)' names a modifier that is not declared for '.switch'; the modifiers declared there are 'bare', 'small', 'large'",
    ]);
    expect(tokens?.problemsOf("&:--modifier(large)", field)).toEqual([
      "The naming token ':--modifier(large)' names a modifier that is not declared for '.switch__input'; the modifiers declared there are 'checked'",
    ]);
    expect(tokens?.problemsOf("&:--state(open)", field)).toEqual([
      "The naming token ':--state(open)' names a state that is not declared for '.switch__input'; no state is declared there",
    ]);
    expect(tokens?.problemsOf("& > :--part(knob)", root)).toEqual([
      "The naming token ':--part(knob)' names a part that no node of '.switch' has; its parts are 'input', 'thumb'",
    ]);
    // A class written by hand is not the component's to check.
    expect(tokens?.problemsOf(".other:--modifier(x)", root)).toEqual([]);
  });

  it("names a token that stands where it cannot be written", () => {
    const tokens = namingTokensOf(component, [included]);
    const problems = (selector: string): string =>
      tokens?.problemsOf(selector, root).join("\n") ?? "";
    expect(problems("&:--modifier(large):--part(input)")).toContain(
      "The naming token ':--part(input)' follows '&:--modifier(large)' in its compound",
    );
    expect(problems("& :--part(input):--part(thumb)")).toContain(
      "The naming token ':--part(thumb)' follows ':--part(input)' in its compound",
    );
    expect(problems("&:nth-child(2 of :--part(input))")).toBe(
      "The pseudo-class ':nth-child()' holds a naming token; a naming token stands only inside ':not()', ':is()', ':where()' and ':has()'",
    );
    expect(problems(":host(:--modifier(large))")).toContain(
      "The pseudo-class ':host()' holds a naming token",
    );
    // A part token stands first in its compound, or right after '&' or
    // the one class it is written from.
    expect(problems("&:hover:--part(input)")).toContain(
      "The naming token ':--part(input)' follows '&:hover' in its compound",
    );
    expect(problems("&:not(:--modifier(large)):--part(input)")).toContain(
      "follows '&:not(:--modifier(large))'",
    );
    expect(problems("&:is(.x:focus :--part(input))")).toBe("");
    expect(problems("&:has(> :--part(input):hover)")).toBe("");
  });

  it("is undefined without a naming extension and null with two", () => {
    expect(namingTokensOf(component, [])).toBeUndefined();
    expect(namingTokensOf(component, [included, shared])).toBeNull();
  });
});

describe("the key reader", () => {
  const component = normalizeTemplate(template(), "Switch");
  const resolve = namingTokensOf(component, [shared])?.resolverOf(
    (component.children as ElementNode[])[0],
  );
  const resolver = (selector: string): string =>
    selector
      .replace(/:--modifier\((\w+)\)/g, ".switch--$1")
      .replace(/:--part\((\w+)\)/g, ".switch__$1");

  it("leaves a key as it is without a resolver", () => {
    expect(readNamingTokens("&:--modifier(a)", ".switch", undefined)).toEqual({
      key: "&:--modifier(a)",
      absolute: false,
    });
    expect(resolveKey("&:--modifier(a)", ".switch", undefined)).toBe(
      ".switch:--modifier(a)",
    );
    expect(resolve).toBeDefined();
  });

  it("reads a part key as the part's own rule", () => {
    expect(readNamingTokens(":--part(x):hover", ".switch", resolver)).toEqual({
      key: ".switch__x:hover",
      absolute: true,
    });
    expect(readNamingTokens("&:--part(x)", ".switch", resolver)).toEqual({
      key: ".switch__x",
      absolute: true,
    });
    expect(resolveKey(":--part(x), &:hover", ".switch", [], resolver)).toBe(
      ".switch__x, .switch:hover",
    );
  });

  it("stands a key without & on the node", () => {
    expect(
      readNamingTokens(":not(:--modifier(a))", ".switch", resolver),
    ).toEqual({ key: "&:not(.switch--a)", absolute: false });
  });

  it("reads a selector the node's classes stand in for & in as absolute", () => {
    expect(readNamingTokens("&:--modifier(bare)", ".switch", resolve)).toEqual({
      key: ".switch--bare",
      absolute: true,
    });
    expect(
      readNamingTokens("&:where(:not(&:--modifier(bare)))", ".switch", resolve),
    ).toEqual({ key: "&:where(:not(.switch--bare))", absolute: false });
    expect(
      readNamingTokens("&:--modifier(bare)", ".switch:hover", resolve),
    ).toEqual({ key: "&.switch--bare", absolute: false });
    expect(
      resolveKey(
        "&:where(:not(&:--modifier(bare)))",
        ".switch",
        undefined,
        resolve,
      ),
    ).toBe(".switch:where(:not(.switch--bare))");
  });

  it("writes a shared state's compound alone where & is the node's class", () => {
    expect(resolveKey("&:--state(busy)", ".switch", undefined, resolve)).toBe(
      ":where(.switch).is-busy",
    );
    expect(
      resolveKey("&:--state(busy)", ".switch:hover", undefined, resolve),
    ).toBe(".switch:hover:where(.switch).is-busy");
  });

  it("writes the tokens of an @scope prelude, and of no other at-rule", () => {
    expect(
      resolveAtRuleKey("@scope (:--part(a)) to (&:--part(b))", ".x", resolver),
    ).toBe("@scope (.switch__a) to (.x.switch__b)");
    expect(resolveAtRuleKey("@media (:--part(a))", ".x", resolver)).toBe(
      "@media (:--part(a))",
    );
  });

  it("serializes with a resolver given by hand", () => {
    expect(
      serializeRules(
        ".switch",
        { "& > :--part(x)": { color: "red" } },
        undefined,
        undefined,
        resolver,
      ),
    ).toEqual([".switch > .switch__x {\n  color: red;\n}"]);
  });
});

describe("applyStylingExtensions", () => {
  it("gives each element of a named component a resolver", () => {
    const { component } = applyStylingExtensions(
      normalizeTemplate(template(), "Switch"),
      [included],
    );
    const [root] = component.children as ElementNode[];
    expect(component.namingTokens?.size).toBe(3);
    expect(component.namingTokens?.get(root)?.("&:--modifier(large)")).toBe(
      "&.switch--large",
    );
    expect(component.componentNamingTokens?.(":--part(thumb)")).toBe(
      ".switch__thumb",
    );
  });

  it("gives none in a build with two naming extensions", () => {
    const other = createNamingExtension(
      { ...KEYS, key: "others" },
      conventionWith(false),
    );
    const { component } = applyStylingExtensions(
      normalizeTemplate(template({ color: "red" }), "Switch"),
      [included, other],
    );
    expect(component.namingTokens).toBeUndefined();
  });
});

describe("tokens in a stylesheet", () => {
  it("writes flat css, a state as a modifier", () => {
    expect(stylesheet(included)).toMatchInlineSnapshot(`
      ".switch {
        display: flex;
      }

      .switch:not(.switch--bare):has(.switch__input:focus-visible) {
        outline: 1px solid;
      }

      .switch__input {
        opacity: 0;
      }

      .switch__thumb:hover {
        opacity: 1;
      }

      .switch--large {
        padding: 4px;
      }

      .switch--large.switch--bare {
        padding: 5px;
      }

      .switch--open {
        color: blue;
      }

      .switch--large.switch--open {
        color: green;
      }

      .switch > .switch__thumb--open {
        color: pink;
      }

      .switch--large .switch {
        color: teal;
      }

      .switch:hover.switch--large {
        color: gold;
      }

      @media print {
        .switch__input {
          display: none;
        }
      }

      @scope (.switch__input) to (.switch__thumb) {
        .switch {
          color: black;
        }
      }

      .switch:hover, .switch--busy {
        cursor: wait;
      }

      .switch--large {
        gap: 2px;
      }

      .switch--large .switch__input {
        margin: 0;
      }

      .switch--open {
        color: red;
      }

      .switch__input {
        margin: 0;
      }

      .switch--large .switch__input {
        margin: 1px;
      }

      .switch__input--checked {
        margin: 2px;
      }

      .switch__input:has(.switch__thumb) {
        margin: 3px;
      }

      .switch__input:not(.switch__input--checked) {
        margin: 4px;
      }
      "
    `);
  });

  it("writes flat css, a state as a class of its own", () => {
    expect(stylesheet(shared)).toMatchInlineSnapshot(`
      ".switch {
        display: flex;
      }

      .switch:not(.switch--bare):has(.switch__input:focus-visible) {
        outline: 1px solid;
      }

      .switch__input {
        opacity: 0;
      }

      .switch__thumb:hover {
        opacity: 1;
      }

      .switch--large {
        padding: 4px;
      }

      .switch--large.switch--bare {
        padding: 5px;
      }

      :where(.switch).is-open {
        color: blue;
      }

      .switch--large.is-open {
        color: green;
      }

      .switch > :where(.switch__thumb).is-open {
        color: pink;
      }

      .switch--large .switch {
        color: teal;
      }

      .switch:hover.switch--large {
        color: gold;
      }

      @media print {
        .switch__input {
          display: none;
        }
      }

      @scope (.switch__input) to (.switch__thumb) {
        .switch {
          color: black;
        }
      }

      .switch:hover, :where(.switch).is-busy {
        cursor: wait;
      }

      .switch--large {
        gap: 2px;
      }

      .switch--large .switch__input {
        margin: 0;
      }

      :where(.switch).is-open {
        color: red;
      }

      .switch__input {
        margin: 0;
      }

      .switch--large .switch__input {
        margin: 1px;
      }

      .switch__input--checked {
        margin: 2px;
      }

      .switch__input:has(.switch__thumb) {
        margin: 3px;
      }

      .switch__input:not(.switch__input--checked) {
        margin: 4px;
      }
      "
    `);
  });

  it("writes native nesting", () => {
    expect(stylesheet(shared, { nesting: "native" })).toMatchInlineSnapshot(`
      ".switch {
        display: flex;

        &:not(.switch--bare):has(.switch__input:focus-visible) {
          outline: 1px solid;
        }
      }

      .switch__input {
        opacity: 0;
      }

      .switch__thumb:hover {
        opacity: 1;
      }

      .switch--large {
        padding: 4px;
      }

      .switch--large.switch--bare {
        padding: 5px;
      }

      :where(.switch).is-open {
        color: blue;
      }

      .switch--large.is-open {
        color: green;
      }

      .switch {
        & > :where(.switch__thumb).is-open {
          color: pink;
        }

        .switch--large & {
          color: teal;
        }

        &:hover {
          &.switch--large {
            color: gold;
          }
        }
      }

      @media print {
        .switch__input {
          display: none;
        }
      }

      @scope (.switch__input) to (.switch__thumb) {
        .switch {
          color: black;
        }
      }

      .switch:hover, :where(.switch).is-busy {
        cursor: wait;
      }

      .switch--large {
        gap: 2px;

        & .switch__input {
          margin: 0;
        }
      }

      :where(.switch).is-open {
        color: red;
      }

      .switch__input {
        margin: 0;

        .switch--large & {
          margin: 1px;
        }
      }

      .switch__input--checked {
        margin: 2px;
      }

      .switch__input {
        &:has(.switch__thumb) {
          margin: 3px;
        }

        &:not(.switch__input--checked) {
          margin: 4px;
        }
      }
      "
    `);
  });

  it("writes scss", () => {
    expect(stylesheet(shared, { language: "scss" })).toMatchInlineSnapshot(`
      ".switch {
        display: flex;

        &:not(.switch--bare):has(.switch__input:focus-visible) {
          outline: 1px solid;
        }

        &__input {
          opacity: 0;
        }

        &__thumb:hover {
          opacity: 1;
        }

        &--large {
          padding: 4px;
        }

        &--large.switch--bare {
          padding: 5px;
        }
      }

      :where(.switch).is-open {
        color: blue;
      }

      .switch {
        &--large.is-open {
          color: green;
        }

        & > :where(.switch__thumb).is-open {
          color: pink;
        }

        .switch--large & {
          color: teal;
        }

        &:hover {
          &.switch--large {
            color: gold;
          }
        }

        @media print {
          &__input {
            display: none;
          }
        }

        @scope (.switch__input) to (.switch__thumb) {
          color: black;
        }
      }

      .switch:hover, :where(.switch).is-busy {
        cursor: wait;
      }

      .switch--large {
        gap: 2px;

        & .switch__input {
          margin: 0;
        }
      }

      :where(.switch).is-open {
        color: red;
      }

      .switch__input {
        margin: 0;

        .switch--large & {
          margin: 1px;
        }

        &--checked {
          margin: 2px;
        }

        &:has(.switch__thumb) {
          margin: 3px;
        }

        &:not(.switch__input--checked) {
          margin: 4px;
        }
      }
      "
    `);
  });

  it("writes a class next to the node's, whatever stands between", () => {
    const tokens: NestedStyleObject = {
      "&::before:--modifier(large)": { gap: "0" },
      "&:hover:--state(open)": { gap: "1px" },
    };
    expect(
      stylesheet(shared, {}, template(tokens)).split(
        "\n\n.switch--large {\n  gap: 2px",
      )[0],
    ).toBe(
      [
        ".switch--large::before {\n  gap: 0;\n}",
        ":where(.switch).is-open:hover {\n  gap: 1px;\n}",
      ].join("\n\n"),
    );
    expect(
      stylesheet(shared, { language: "scss" }, template(tokens)).split(
        "\n\n.switch--large {\n  gap: 2px",
      )[0],
    ).toBe(
      [
        ".switch {\n  &--large::before {\n    gap: 0;\n  }\n}",
        ":where(.switch).is-open:hover {\n  gap: 1px;\n}",
      ].join("\n\n"),
    );
  });

  it("writes a state inside :has() with its base where the state's class leaves the base out", () => {
    const tokens = { "&:has(:--state(open))": { gap: "0" } };
    expect(
      stylesheet(shared, {}, template(tokens)).split("\n\n.switch--large")[0],
    ).toContain(".switch:has(:where(.switch).is-open) {\n  gap: 0;\n}");
    expect(
      stylesheet(included, {}, template(tokens)).split("\n\n.switch--large")[0],
    ).toContain(".switch:has(.switch--open) {\n  gap: 0;\n}");
  });

  it("writes the same rules in the html target's style block", () => {
    const html = process(template({ "&:--modifier(large)": { gap: "0" } }), {
      extensions: [included],
    }).files[0].content;
    expect(html).toContain(".switch--large {\n  gap: 0;\n}");
  });

  it("writes the tokens of the component-level style", () => {
    const source = template({ color: "red" });
    (source as { style?: string }).style =
      ".switch:--modifier(bare) :--part(thumb):--state(open) { color: red; }\n@media print { :--part(thumb) { display: none; } }";
    expect(stylesheet(shared, {}, source)).toContain(
      ".switch--bare :where(.switch__thumb).is-open { color: red; }\n@media print { .switch__thumb { display: none; } }",
    );
  });
});

describe("tokens through sass", () => {
  const sassTemplate = (rootStyle: NestedStyleObject): Template => {
    const source = template(rootStyle);
    (source as { style?: string }).style = `@mixin sized {
  &:--modifier(large) { padding: 4px; }
  &:--part(input) { opacity: 0; }
  & > :--part(thumb):--state(open) { color: pink; }
  @media print { @content; }
}`;
    return source;
  };

  it("resolves a token a mixin writes, and one inside @include content", () => {
    const css = stylesheet(
      shared,
      {},
      sassTemplate({
        "@include sized": {
          ":--part(thumb)": { color: "red" },
          "&:--state(busy)": { color: "blue" },
        },
      }),
    );
    expect(css.split("\n\n.switch--large {\n  gap")[0]).toMatchInlineSnapshot(`
      ".switch--large {
        padding: 4px;
      }

      .switch__input {
        opacity: 0;
      }

      .switch > :where(.switch__thumb).is-open {
        color: pink;
      }

      @media print {
        .switch__thumb {
          color: red;
        }

        :where(.switch).is-busy {
          color: blue;
        }
      }"
    `);
  });

  it("resolves them under native nesting too", () => {
    const css = stylesheet(
      included,
      { nesting: "native" },
      sassTemplate({ "@include sized": true }),
    );
    expect(css.split("\n\n.switch--large {\n  gap")[0]).toMatchInlineSnapshot(`
      ".switch--large {
        padding: 4px;
      }

      .switch__input {
        opacity: 0;
      }

      .switch {
        & > .switch__thumb--open {
          color: pink;
        }
      }"
    `);
  });
});

describe("resolveStylesheetTokens", () => {
  const resolver = namingTokensOf(
    { name: "b", children: [{ type: "element", tag: "div", naming: {} }] },
    [included],
  )?.resolverOf();

  it("reads selectors and @scope preludes only", () => {
    expect(
      resolveStylesheetTokens(
        [
          "/* :--part(a) { */",
          ".b :--part(a), :--part(b) { content: ':--part(c) {'; }",
          "@scope (:--part(a)) { :--part(b) { color: red } }",
          "@media (:--part(a)) { .x { color: red } }",
        ].join("\n"),
        resolver,
      ),
    ).toBe(
      [
        "/* :--part(a) { */",
        ".b .b__a, .b__b { content: ':--part(c) {'; }",
        "@scope (.b__a) { .b__b { color: red } }",
        "@media (:--part(a)) { .x { color: red } }",
      ].join("\n"),
    );
  });

  it("leaves the tokens of a mixin's body to where it is included", () => {
    const text = "@mixin x { &:--part(a) { color: red } }";
    expect(resolveStylesheetTokens(text, resolver)).toBe(text);
  });

  it("returns the text as it is without a resolver or without tokens", () => {
    expect(resolveStylesheetTokens(":--part(a) {}", undefined)).toBe(
      ":--part(a) {}",
    );
    expect(resolveStylesheetTokens(".a { color: red }", resolver)).toBe(
      ".a { color: red }",
    );
  });
});

describe("an '&' inside a string or an attribute selector", () => {
  it("is not read as selector syntax", () => {
    expect(maskStrings('&[data-x="&"]:hover')).toBe("&            :hover");
    expect(hasAmpersand('.a[data-x="&"]')).toBe(false);
    expect(hasAmpersand(".\\[\\&\\>svg\\]")).toBe(false);
    expect(replaceAmpersands("&:is(&) [a='&]']", ".b")).toBe(
      ".b:is(.b) [a='&]']",
    );
  });

  it("reads an '&' inside a Sass interpolation as no parent reference, and writes it as it stands", () => {
    expect(hasParentReference("&:not(#{&}--dense)")).toBe(true);
    expect(hasParentReference(".a:not(#{&}--dense)")).toBe(false);
    expect(hasParentReference(".a:not(#{fn(&, '}')}--x)")).toBe(false);
    expect(hasInterpolatedParent(".a:not(#{&}--dense)")).toBe(true);
    expect(hasInterpolatedParent('&:not([data-x="#{&}"])')).toBe(false);
    expect(hasAmpersand(".a:not(#{&}--dense)")).toBe(true);
    expect(replaceAmpersands("&:not(#{&}--dense)", ".b")).toBe(
      ".b:not(#{.b}--dense)",
    );
    expect(relativeForm(".b--x:not(#{&}--y)", ".b")).toBe("&--x:not(#{&}--y)");
    expect(relativeForm(":where(.b).is-open", ".b")).toBeUndefined();
  });

  it("leaves a key opening with a part token the part's own rule", () => {
    expect(isPartKey(':--part(icon)[data-x="&"]')).toBe(true);
    expect(isPartKey(":--part(icon):has(> &)")).toBe(false);
  });
});
