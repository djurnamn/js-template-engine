import { cssModules } from "@js-template-engine/extension-css-modules";
import { process as processTemplate } from "@js-template-engine/core";
import { bem, bemNamingKeys } from "@js-template-engine/extension-bem";
import { suit } from "@js-template-engine/extension-suit";
import { react } from "@js-template-engine/extension-react";
import type {
  ComponentNode,
  ElementNode,
  Template,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { attachStylesheet, StylesheetError } from "../src";
import { builtCss, canonicalCss } from "./support";

const button: ComponentNode = {
  type: "component",
  name: "Button",
  props: {
    size: { type: "'small' | 'large'" },
    disabled: { type: "boolean", default: false },
  },
  children: [
    {
      type: "element",
      tag: "button",
      naming: { modifiers: ["solid"] },
      variants: [
        { prop: "size", values: { small: {}, large: {} } },
        { condition: "disabled", state: "disabled" },
      ],
      children: [
        { type: "element", tag: "span", naming: { part: "icon" } },
        { type: "slot" },
      ],
    },
  ],
};

const suitCss = `.Button { padding: 1rem; }
.Button:hover { outline: 1px solid; }
.Button--solid { background: navy; }
@media (min-width: 40rem) { .Button { padding: 2rem; } }
:where(.Button).is-disabled { opacity: 0.5; }
.Button--small { font-size: 0.875rem; }
.Button--large { font-size: 1.125rem; }
.Button-icon { width: 1em; }
.Button--large .Button-icon { width: 1.25em; }
`;

describe("the SUIT CSS convention", () => {
  it("reads a stylesheet written with suit()'s class names", () => {
    const styled = attachStylesheet(button, suitCss, {
      extensions: [suit()],
    }) as ComponentNode;
    const root = styled.children[0] as ElementNode;
    expect(root.attributes?.style).toEqual({
      padding: "1rem",
      ":hover": { outline: "1px solid" },
      "&.Button--solid": { background: "navy" },
      "@media (min-width: 40rem)": { padding: "2rem" },
    });
    expect(root.variants).toEqual([
      {
        prop: "size",
        values: {
          small: { style: { "font-size": "0.875rem" } },
          large: { style: { "font-size": "1.125rem" } },
        },
      },
      { condition: "disabled", state: "disabled", style: { opacity: "0.5" } },
    ]);
    expect((root.children?.[0] as ElementNode).attributes?.style).toEqual({
      width: "1em",
      ".Button--large &": { width: "1.25em" },
    });
    expect(canonicalCss(builtCss(styled, [suit()])).rules).toEqual(
      canonicalCss(suitCss).rules,
    );
  });

  it("refuses the same stylesheet under another convention, naming its classes", () => {
    let errors: readonly string[] = [];
    try {
      attachStylesheet(button, suitCss, { extensions: [bem()] });
    } catch (error) {
      errors = error instanceof StylesheetError ? error.errors : [];
    }
    expect(errors.join("\n")).toContain("the rule '.Button-icon' (line 8)");
    expect(errors.join("\n")).toContain(".button__icon");
  });
});

describe("the root named by its component", () => {
  const card: ComponentNode = {
    type: "component",
    name: "MediaCard",
    props: { wide: { type: "boolean" } },
    children: [
      {
        type: "element",
        tag: "article",
        variants: [{ condition: "wide", modifier: "wide" }],
        children: [{ type: "element", tag: "h2", naming: { part: "title" } }],
      },
    ],
  };

  it("attaches the component class's rules to a root with no key", () => {
    const css = `.media-card { padding: 1rem; }
.media-card--wide { width: 100%; }
.media-card__title { margin: 0; }
`;
    const styled = attachStylesheet(card, css, {
      extensions: [bem()],
    }) as ComponentNode;
    const root = styled.children[0] as ElementNode;
    expect(root.naming).toBeUndefined();
    expect(root.attributes?.style).toEqual({ padding: "1rem" });
    expect(root.variants).toEqual([
      { condition: "wide", modifier: "wide", style: { width: "100%" } },
    ]);
    expect((root.children?.[0] as ElementNode).attributes?.style).toEqual({
      margin: "0",
    });
    expect(canonicalCss(builtCss(styled, [bem()])).rules).toEqual(
      canonicalCss(css).rules,
    );
  });

  it("reads the same template under suit(), by its class names", () => {
    const css = `.MediaCard { padding: 1rem; }
.MediaCard--wide { width: 100%; }
.MediaCard-title { margin: 0; }
`;
    const styled = attachStylesheet(card, css, { extensions: [suit()] });
    expect(canonicalCss(builtCss(styled, [suit()])).rules).toEqual(
      canonicalCss(css).rules,
    );
  });

  it("has no class for a root that opts out, and names what the build has", () => {
    const optedOut: ComponentNode = {
      ...card,
      children: [
        { ...(card.children[0] as ElementNode), naming: false, variants: [] },
      ],
    };
    let errors: readonly string[] = [];
    try {
      attachStylesheet(optedOut, ".media-card { padding: 1rem; }", {
        extensions: [bem()],
      });
    } catch (error) {
      errors = error instanceof StylesheetError ? error.errors : [];
    }
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(
      "No node of the component carries a class of the rule '.media-card' (line 1). The component's classes in this build are .media-card__title.",
    );
  });
});

describe("a template written with extensions.bem, attached under suit()", () => {
  /** suit() given BEM's key map: it reads the names written for BEM. */
  const reading = () => suit({ sources: [bemNamingKeys] });
  const alert: ComponentNode = {
    type: "component",
    name: "Alert",
    props: {
      tone: { type: "'info' | 'danger'" },
      open: { type: "boolean" },
    },
    children: [
      {
        type: "element",
        tag: "div",
        extensions: { bem: { block: "mk-alert", modifiers: ["with-icon"] } },
        variants: [
          { prop: "tone", values: { info: {}, danger: {} } },
          { condition: "open", state: "open" },
        ],
        children: [
          {
            type: "element",
            tag: "span",
            extensions: { bem: { element: "icon-label" } },
          },
        ],
      },
    ],
  };
  const css = `.MkAlert { display: flex; }
.MkAlert--withIcon { gap: 0.5rem; }
.MkAlert--danger { color: red; }
:where(.MkAlert).is-open { opacity: 1; }
.MkAlert-iconLabel { font-weight: 600; }
`;

  it("reads the BEM names as the names suit() writes", () => {
    const styled = attachStylesheet(alert, css, {
      extensions: [reading()],
    }) as ComponentNode;
    const root = styled.children[0] as ElementNode;
    expect(root.extensions).toEqual({
      bem: { block: "mk-alert", modifiers: ["with-icon"] },
    });
    expect(root.attributes?.style).toEqual({
      display: "flex",
      "&.MkAlert--withIcon": { gap: "0.5rem" },
    });
    expect(root.variants).toEqual([
      {
        prop: "tone",
        values: { info: {}, danger: { style: { color: "red" } } },
      },
      { condition: "open", state: "open", style: { opacity: "1" } },
    ]);
    expect((root.children?.[0] as ElementNode).attributes?.style).toEqual({
      "font-weight": "600",
    });
    expect(canonicalCss(builtCss(styled, [reading()])).rules).toEqual(
      canonicalCss(css).rules,
    );
  });

  it("finds no node under suit() alone: the BEM blocks are not read", () => {
    let errors: readonly string[] = [];
    try {
      attachStylesheet(alert, ".MkAlert { display: flex; }", {
        extensions: [suit()],
      });
    } catch (error) {
      errors = error instanceof StylesheetError ? error.errors : [];
    }
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("No node of the component carries a class");
  });

  it("refuses a stylesheet written with the BEM class names", () => {
    let errors: readonly string[] = [];
    try {
      attachStylesheet(alert, ".mk-alert__icon-label { font-weight: 600; }", {
        extensions: [reading()],
      });
    } catch (error) {
      errors = error instanceof StylesheetError ? error.errors : [];
    }
    expect(errors.join("\n")).toContain(".MkAlert-iconLabel");
  });
});

describe("CSS Modules as the class scope", () => {
  const css = `.Button { padding: 1rem; }
.Button--solid { background: navy; }
:where(.Button).is-disabled { opacity: 0.5; }
.Button--large { font-size: 1.125rem; }
.Button__icon { width: 1em; }
`;

  /** The same component with its styles written in the template. */
  const authored: Template = {
    ...button,
    children: [
      {
        ...(button.children[0] as ElementNode),
        attributes: {
          style: {
            padding: "1rem",
            "&.Button--solid": { background: "navy" },
          },
        },
        variants: [
          {
            prop: "size",
            values: {
              small: {},
              large: { style: { "font-size": "1.125rem" } },
            },
          },
          {
            condition: "disabled",
            state: "disabled",
            style: { opacity: "0.5" },
          },
        ],
        children: [
          {
            type: "element",
            tag: "span",
            naming: { part: "icon" },
            attributes: { style: { width: "1em" } },
          },
          { type: "slot" },
        ],
      },
    ],
  };

  it("scopes the classes of attached rules as it scopes authored ones", () => {
    const extensions = [
      bem({ casing: { block: "pascal" }, state: "class" }),
      react(),
      cssModules(),
    ];
    const styling = { placement: "separate-file" } as const;
    const styled = attachStylesheet(button, css, { extensions });
    const built = processTemplate(styled, { extensions, styling });
    expect(built.files).toEqual(
      processTemplate(authored, { extensions, styling }).files,
    );
    const component = built.files.find((file) => file.path === "Button.tsx");
    expect(component?.content).toContain("styles['Button']");
    expect(component?.content).toContain("styles['Button--large']");
    expect(component?.content).toContain("styles['Button__icon']");
    expect(
      built.files.find((file) => file.path === "Button.module.css")?.content,
    ).toContain(".Button--large {\n  font-size: 1.125rem;\n}");
  });
});
