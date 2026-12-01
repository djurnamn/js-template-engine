import {
  createNamingExtension,
  process,
  type NamingKeys,
  type StylingContext,
} from "@js-template-engine/core";
import type {
  ElementNode,
  Template,
  TemplateNode,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { suit, suitNamingKeys, type SuitOptions } from "../src/suit-extension";

/** Another convention's key map, as its package exports it. */
const bemKeys: NamingKeys = {
  key: "bem",
  component: "block",
  part: "element",
  modifiers: "modifiers",
};

const el = (rest: Partial<ElementNode> = {}): ElementNode => ({
  type: "element",
  tag: "div",
  ...rest,
});

function context(
  ancestorElements: ElementNode[] = [],
  warnings: string[] = [],
  componentName: string | null = "icon-button",
): StylingContext {
  return {
    ancestorElements,
    namingScope: {
      ...(componentName === null ? {} : { componentName }),
      namesNodes: true,
      keyMaps: { suit: suitNamingKeys, bem: bemKeys },
    },
    warn(message) {
      warnings.push(message);
    },
    fail(message): never {
      throw new Error(message);
    },
  };
}

/** The classes suit() gives a node below an unnamed root of `icon-button`. */
const classes = (
  node: ElementNode,
  options: SuitOptions = {},
  ancestors: ElementNode[] = [el()],
): readonly string[] =>
  suit(options).contributeClasses(node, context(ancestors));

/** The markup of a component on one line. */
const markup = (
  children: TemplateNode[],
  options: SuitOptions = {},
  name = "IconButton",
): string => {
  const template: Template = { type: "component", name, children };
  return process(template, {
    extensions: [suit(options)],
  }).files[0].content.replace(/\n\s*>/g, ">");
};

describe("what suit() declares", () => {
  it("reads its four keys from a node, and modifier and state from an arm", () => {
    const extension = suit();
    expect(extension.key).toBe("suit");
    expect(extension.kind).toBe("styling");
    expect(extension.classKind).toBe("semantic");
    expect(extension.runtime).toBeUndefined();
    expect(suitNamingKeys).toEqual({
      key: "suit",
      component: "componentName",
      part: "descendantName",
      modifiers: "modifiers",
      states: "states",
    });
    expect(extension.naming).toEqual({
      keys: suitNamingKeys,
      root: "named-components",
      sources: [],
    });
    expect(suit({ sources: [bemKeys] }).naming.sources).toEqual([bemKeys]);
    expect(extension.overrideKeys).toEqual({
      node: ["componentName", "descendantName", "modifiers", "states"],
      variant: ["modifier", "state"],
    });
    expect(suit({ root: "always" }).naming.root).toBe("always");
  });
});

describe("names from naming", () => {
  it("writes the template's name as the component name, in pascal case", () => {
    expect(classes(el({ naming: {} }))).toEqual(["IconButton"]);
  });

  it("writes a part as a descendant, in camel case", () => {
    expect(classes(el({ naming: { part: "icon-label" } }))).toEqual([
      "IconButton-iconLabel",
    ]);
  });

  it("writes modifiers on the base and states without it, in camel case", () => {
    expect(
      classes(
        el({ naming: { modifiers: ["extra-large"], states: ["is-open"] } }),
      ),
    ).toEqual(["IconButton", "IconButton--extraLarge", "is-isOpen"]);
    expect(
      classes(
        el({
          naming: { part: "label", modifiers: ["large"], states: ["hidden"] },
        }),
      ),
    ).toEqual(["IconButton-label", "IconButton-label--large", "is-hidden"]);
  });

  it("takes a redeclared component for the node and its descendants", () => {
    const menu = el({ naming: { component: "dropdown-menu" } });
    expect(classes(menu)).toEqual(["DropdownMenu"]);
    expect(classes(el({ naming: { part: "item" } }), {}, [el(), menu])).toEqual(
      ["DropdownMenu-item"],
    );
  });

  it("warns for a named node that belongs to no component", () => {
    const warnings: string[] = [];
    expect(
      suit().contributeClasses(
        el({ naming: { part: "icon" } }),
        context([el()], warnings, null),
      ),
    ).toEqual([]);
    expect(warnings).toEqual([
      "The node is named and belongs to no component: none is set on it or on an element above it, and the template declares no name, so the suit extension gives it no class",
    ]);
  });
});

describe("the automatic root", () => {
  const part = el({ tag: "span", naming: { part: "icon" } });

  it("names the root of a component that names a node", () => {
    expect(markup([el({ children: [part] })])).toBe(
      '<div class="IconButton"><span class="IconButton-icon"></span></div>\n',
    );
  });

  it("leaves a component that names nothing, and a root with naming: false, unnamed", () => {
    expect(markup([el({ children: [el({ tag: "span" })] })])).toBe(
      "<div><span></span></div>\n",
    );
    expect(markup([el({ naming: false, children: [part] })])).toBe(
      '<div><span class="IconButton-icon"></span></div>\n',
    );
  });

  it("names every root under root: 'always'", () => {
    expect(markup([el()], { root: "always" })).toBe(
      '<div class="IconButton"></div>\n',
    );
    expect(markup([el({ naming: false })], { root: "always" })).toBe(
      "<div></div>\n",
    );
  });
});

describe("names under extensions.suit", () => {
  it("are written exactly as given: no casing and no namespace", () => {
    expect(
      classes(
        el({
          extensions: {
            suit: {
              componentName: "btn",
              descendantName: "Icon_label",
              modifiers: ["is-LARGE"],
              states: ["Open-now"],
            },
          },
        }),
        { namespace: "djui", casing: { descendantName: "kebab" } },
      ),
    ).toEqual(["btn-Icon_label", "btn-Icon_label--is-LARGE", "is-Open-now"]);
  });

  it("take the place of the same part of naming, part by part", () => {
    expect(
      classes(
        el({
          naming: {
            component: "card",
            part: "card-title",
            modifiers: ["extra-large"],
            states: ["open"],
          },
          extensions: { suit: { descendantName: "TITLE", states: ["Shown"] } },
        }),
      ),
    ).toEqual(["Card-TITLE", "Card-TITLE--extraLarge", "is-Shown"]);
  });

  it("start a scope written as given for the descendants", () => {
    const root = el({ extensions: { suit: { componentName: "btn" } } });
    expect(classes(el({ naming: { part: "icon-label" } }), {}, [root])).toEqual(
      ["btn-iconLabel"],
    );
  });
});

describe("a template written with extensions.bem", () => {
  const reading = (options: SuitOptions = {}) =>
    suit({ ...options, sources: [bemKeys] });
  const template: Template = {
    type: "component",
    name: "Alert",
    props: { tone: { type: "'info' | 'danger'", default: "info" } },
    children: [
      el({
        extensions: { bem: { block: "mk-alert", modifiers: ["with-icon"] } },
        attributes: { style: { display: "flex" } },
        variants: [
          {
            prop: "tone",
            values: {
              info: {},
              danger: {
                style: { color: "red" },
                extensions: { bem: { modifier: "tone-danger" } },
              },
            },
          },
        ],
        children: [
          el({
            tag: "span",
            extensions: { bem: { element: "icon-label" } },
            attributes: { style: { fontWeight: 600 } },
          }),
        ],
      }),
    ],
  };

  it("gets no class under suit() alone: the block of an absent extension is inert", () => {
    const unstyledArms: Template = {
      ...template,
      children: [{ ...(template.children[0] as ElementNode), variants: [] }],
    };
    const result = process(unstyledArms, { extensions: [suit()] });
    expect(result.files[0].content).not.toContain("class=");
    expect(result.warnings).toEqual([]);
    // An arm's style then has no class to be the rule of, and a marker
    // carries it.
    const marked = process(template, { extensions: [suit()] }).files[0].content;
    expect(marked).toContain('[data-jte-alert-0="Alert"] {\n  color: red;\n}');
    expect(marked).not.toContain("class=");
  });

  it("is read where the BEM extension is in the build beside suit()", () => {
    const bemLike = createNamingExtension(bemKeys, {
      component: (name) => name,
      part: (componentClass, part) => `${componentClass}__${part}`,
      modifier: (baseClass, modifier) => `${baseClass}--${modifier}`,
      state: (baseClass, state) => `${baseClass}--${state}`,
      stateIncludesBase: true,
    });
    const output = process(
      {
        ...template,
        children: [{ ...(template.children[0] as ElementNode), variants: [] }],
      },
      { extensions: [bemLike, suit()] },
    ).files[0].content;
    expect(output).toContain(
      'class="mk-alert mk-alert--with-icon MkAlert MkAlert--withIcon"',
    );
    expect(output).toContain('class="mk-alert__icon-label MkAlert-iconLabel"');
  });

  it("is read with the BEM key map as a source, and written as SUIT CSS classes", () => {
    const output = process(template, { extensions: [reading()] }).files[0]
      .content;
    expect(output).toContain('class="MkAlert MkAlert--withIcon"');
    expect(output).toContain('class="MkAlert-iconLabel"');
    expect(output).toContain(".MkAlert {\n  display: flex;\n}");
    expect(output).toContain(".MkAlert-iconLabel {\n  font-weight: 600;\n}");
  });

  it("reads an arm's own modifier before the BEM block of the arm", () => {
    const output = process(template, { extensions: [reading()] }).files[0]
      .content;
    expect(output).toContain(`if tone === 'danger': class="MkAlert--danger"`);
    expect(output).toContain(".MkAlert--danger {\n  color: red;\n}");
  });

  it("adds no namespace to a name read from another convention", () => {
    const output = process(template, {
      extensions: [reading({ namespace: "djui" })],
    }).files[0].content;
    expect(output).toContain('class="MkAlert MkAlert--withIcon"');
    expect(output).not.toContain("djui-");
  });

  it("warns about nothing: the BEM blocks are no unread keys of suit", () => {
    expect(process(template, { extensions: [reading()] }).warnings).toEqual([]);
  });
});

describe("casing", () => {
  const node = el({
    naming: {
      part: "HTML-label",
      modifiers: ["is-large"],
      states: ["is-open"],
    },
  });

  it("cases each part by its own casing, a name or an object", () => {
    expect(
      classes(node, {
        casing: {
          componentName: "kebab",
          descendantName: { case: "camel", acronyms: "upper" },
          modifier: { case: "snake", letters: "upper" },
          state: "pascal",
        },
      }),
    ).toEqual([
      "icon-button-htmlLabel",
      "icon-button-htmlLabel--IS_LARGE",
      "is-IsOpen",
    ]);
  });

  it("keeps an acronym in capitals where the casing says so", () => {
    expect(
      classes(el({ naming: { component: "HTMLParser", part: "rawHTML" } }), {
        casing: {
          componentName: { case: "pascal", acronyms: "upper" },
          descendantName: { case: "camel", acronyms: "upper" },
        },
      }),
    ).toEqual(["HTMLParser-rawHTML"]);
    expect(
      classes(el({ naming: { component: "HTMLParser", part: "rawHTML" } })),
    ).toEqual(["HtmlParser-rawHtml"]);
  });

  it("writes a name as given under the verbatim casing", () => {
    expect(
      classes(el({ naming: { part: "Icon_label" } }), {
        casing: { componentName: "verbatim", descendantName: "verbatim" },
      }),
    ).toEqual(["icon-button-Icon_label"]);
  });
});

describe("namespace", () => {
  it("is written in camel case and joined with a hyphen", () => {
    expect(classes(el({ naming: {} }), { namespace: "djui" })).toEqual([
      "djui-IconButton",
    ]);
    expect(classes(el({ naming: {} }), { namespace: "My-Kit" })).toEqual([
      "myKit-IconButton",
    ]);
  });

  it("goes in front of a redeclared component, and reaches every part but a state", () => {
    expect(
      classes(
        el({
          naming: {
            component: "menu",
            part: "item",
            modifiers: ["active"],
            states: ["open"],
          },
        }),
        { namespace: "mk" },
      ),
    ).toEqual(["mk-Menu-item", "mk-Menu-item--active", "is-open"]);
  });

  it("is never added to a name under a convention key", () => {
    expect(
      classes(el({ extensions: { suit: { componentName: "Btn" } } }), {
        namespace: "djui",
      }),
    ).toEqual(["Btn"]);
    expect(
      classes(el({ extensions: { bem: { block: "btn" } } }), {
        namespace: "djui",
      }),
    ).toEqual(["Btn"]);
  });
});

describe("the modifier vocabulary", () => {
  it("collapses a hand-written modifier, keeps a descendant compound, drops another descendant modifier", () => {
    const template: Template = {
      type: "component",
      name: "Button",
      children: [
        el({
          attributes: {
            style: {
              display: "inline-flex",
              "&.Button--wide": { width: "100%" },
              "&.Button-iconLabel": { color: "inherit" },
            },
          },
          children: [
            el({
              tag: "span",
              naming: { part: "iconLabel" },
              attributes: {
                style: {
                  fontWeight: 600,
                  "&.Button-label--large": { fontSize: "1.25rem" },
                },
              },
            }),
          ],
        }),
      ],
    };
    const output = process(template, { extensions: [suit()] }).files[0].content;
    expect(output).toContain("\n.Button--wide {\n  width: 100%;\n}");
    expect(output).toContain(".Button.Button-iconLabel {");
    expect(output).not.toContain("Button-label--large");
  });
});

describe("factory errors", () => {
  it.each<[unknown, string | RegExp]>([
    [
      { casing: { block: "pascal" } },
      "suit(): 'casing' has no 'block' part; it takes 'componentName', 'descendantName', 'modifier', 'state'",
    ],
    [{ casing: "pascal" }, /suit\(\): 'casing' must be an object/],
    [
      { casing: { componentName: "title" } },
      /suit\(\): 'casing.componentName' must be a case, one of 'kebab', 'snake', 'camel', 'pascal', 'verbatim'/,
    ],
    [
      { casing: { descendantName: { case: "kebab", acronyms: "upper" } } },
      /suit\(\): 'casing.descendantName.acronyms' applies to the cases 'camel' and 'pascal', and the case is 'kebab'/,
    ],
    [
      { casing: { modifier: { case: "camel", letters: "upper" } } },
      /suit\(\): 'casing.modifier.letters' applies to the cases 'kebab' and 'snake', and the case is 'camel'/,
    ],
    [
      { casing: { state: { case: "camel", acronyms: "caps" } } },
      /'casing.state.acronyms' must be 'word' or 'upper'/,
    ],
    [
      { casing: { state: { case: "snake", letters: "caps" } } },
      /'casing.state.letters' must be 'lower' or 'upper'/,
    ],
    [
      { namespace: "" },
      "suit(): 'namespace' must be a word of letters, digits, hyphens and underscores, such as 'djui'; got \"\"",
    ],
    [
      { namespace: "my kit" },
      /suit\(\): 'namespace' must be a word of letters/,
    ],
    [{ namespace: 3 }, /suit\(\): 'namespace' must be a word of letters/],
    [
      { root: "never" },
      "suit(): 'root' must be 'named-components' or 'always'; got \"never\"",
    ],
  ])("rejects %j", (options, message) => {
    expect(() => suit(options as SuitOptions)).toThrow(message);
  });

  it("does not read an option it does not have", () => {
    const options = { statePrefix: "has-" } as SuitOptions;
    expect(() => suit(options)).not.toThrow();
    expect(classes(el({ naming: { states: ["open"] } }), options)).toEqual([
      "IconButton",
      "is-open",
    ]);
  });

  it("accepts every option at its default, and options left undefined", () => {
    expect(() =>
      suit({
        casing: {
          componentName: "pascal",
          descendantName: "camel",
          modifier: "camel",
          state: "camel",
        },
        root: "named-components",
        namespace: undefined,
      }),
    ).not.toThrow();
  });
});
