import {
  applyStylingExtensions,
  createNamingExtension,
  formatClassRuntimeCall,
  type NamingKeys,
  normalizeTemplate,
  process,
  type StylingContext,
} from "@js-template-engine/core";
import type {
  ElementNode,
  Extension,
  Template,
  TemplateNode,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { bem, bemNamingKeys, type BemOptions } from "../src/bem-extension";

/** Another convention's key map, as its package exports it. */
const suitKeys: NamingKeys = {
  key: "suit",
  component: "componentName",
  part: "descendantName",
  modifiers: "modifiers",
  states: "states",
};

const el = (rest: Partial<ElementNode> = {}): ElementNode => ({
  type: "element",
  tag: "div",
  ...rest,
});

function context(
  ancestorElements: ElementNode[] = [],
  componentName = "IconButton",
): StylingContext {
  return {
    ancestorElements,
    namingScope: {
      componentName,
      namesNodes: true,
      keyMaps: { bem: bemNamingKeys, suit: suitKeys },
    },
    warn() {},
    fail(message): never {
      throw new Error(message);
    },
  };
}

/** The classes bem() gives a node below an unnamed root of `IconButton`. */
const classes = (
  node: ElementNode,
  options: BemOptions = {},
  ancestors: ElementNode[] = [el()],
): readonly string[] =>
  bem(options).contributeClasses(node, context(ancestors));

/** The markup of a component on one line. */
const markup = (
  children: TemplateNode[],
  options: BemOptions = {},
  name = "IconButton",
): string => {
  const template: Template = { type: "component", name, children };
  return process(template, {
    extensions: [bem(options)],
  }).files[0].content.replace(/\n\s*>/g, ">");
};

describe("what bem() declares", () => {
  it("reads block, element and modifiers from a node, and modifier from an arm", () => {
    const extension = bem();
    expect(extension.key).toBe("bem");
    expect(extension.classKind).toBe("semantic");
    expect(bemNamingKeys).toEqual({
      key: "bem",
      component: "block",
      part: "element",
      modifiers: "modifiers",
    });
    expect(extension.naming).toEqual({
      keys: bemNamingKeys,
      root: "named-components",
      sources: [],
    });
    expect(bem({ sources: [suitKeys] }).naming.sources).toEqual([suitKeys]);
    expect(extension.overrideKeys).toEqual({
      node: ["block", "element", "modifiers"],
      variant: ["modifier"],
    });
    expect(bem({ root: "always" }).naming.root).toBe("always");
  });
});

describe("names from naming", () => {
  it("writes the template's name as the block, in kebab case", () => {
    expect(classes(el({ naming: {} }))).toEqual(["icon-button"]);
  });

  it("writes a part as an element and each modifier on the base, in kebab case", () => {
    expect(
      classes(
        el({ naming: { part: "iconLabel", modifiers: ["extraLarge", "x2"] } }),
      ),
    ).toEqual([
      "icon-button__icon-label",
      "icon-button__icon-label--extra-large",
      "icon-button__icon-label--x2",
    ]);
  });

  it("writes a state as a modifier by default", () => {
    expect(
      classes(el({ naming: { modifiers: ["raised"], states: ["isOpen"] } })),
    ).toEqual(["icon-button", "icon-button--raised", "icon-button--is-open"]);
    expect(
      classes(el({ naming: { part: "body", states: ["clamped"] } })),
    ).toEqual(["icon-button__body", "icon-button__body--clamped"]);
  });

  it("writes a state as a prefixed class under state: 'class'", () => {
    expect(
      classes(el({ naming: { states: ["isOpen"] } }), { state: "class" }),
    ).toEqual(["icon-button", "is-is-open"]);
    expect(
      classes(el({ naming: { states: ["open"] } }), {
        state: "class",
        statePrefix: "has-",
      }),
    ).toEqual(["icon-button", "has-open"]);
  });

  it("takes a redeclared component for the node and its descendants", () => {
    const menu = el({ naming: { component: "DropdownMenu" } });
    expect(classes(menu)).toEqual(["dropdown-menu"]);
    expect(classes(el({ naming: { part: "item" } }), {}, [el(), menu])).toEqual(
      ["dropdown-menu__item"],
    );
  });

  it("uses the configured separators", () => {
    expect(
      classes(el({ naming: { part: "icon", modifiers: ["large"] } }), {
        elementSeparator: "-",
        modifierSeparator: "_",
      }),
    ).toEqual(["icon-button-icon", "icon-button-icon_large"]);
  });
});

describe("the automatic root", () => {
  const part = el({ tag: "span", naming: { part: "icon" } });

  it("names the root of a component that names a node", () => {
    expect(markup([el({ children: [part] })])).toBe(
      '<div class="icon-button"><span class="icon-button__icon"></span></div>\n',
    );
  });

  it("leaves a component that names nothing untouched", () => {
    expect(markup([el({ children: [el({ tag: "span" })] })])).toBe(
      "<div><span></span></div>\n",
    );
  });

  it("leaves a root with naming: false unnamed", () => {
    expect(markup([el({ naming: false, children: [part] })])).toBe(
      '<div><span class="icon-button__icon"></span></div>\n',
    );
  });

  it("names every root under root: 'always', but one with naming: false", () => {
    expect(
      markup([el({ children: [el({ tag: "span" })] })], { root: "always" }),
    ).toBe('<div class="icon-button"><span></span></div>\n');
    expect(markup([el({ naming: false })], { root: "always" })).toBe(
      "<div></div>\n",
    );
  });

  it("carries the variants of an unkeyed root", () => {
    const output = markup([
      el({
        variants: [{ condition: "wide", modifier: "wide" }],
        children: [part],
      }),
    ]);
    expect(output).toContain('if wide: class="icon-button--wide"');
  });
});

describe("names under extensions.bem", () => {
  it("are written exactly as given: no casing and no namespace", () => {
    const options: BemOptions = {
      namespace: "djui",
      casing: { block: "pascal", element: "camel", modifier: "snake" },
    };
    expect(
      classes(
        el({
          extensions: {
            bem: {
              block: "DjuiBadge",
              element: "status_Dot",
              modifiers: ["Is-ON"],
            },
          },
        }),
        options,
      ),
    ).toEqual(["DjuiBadge__status_Dot", "DjuiBadge__status_Dot--Is-ON"]);
  });

  it("take the place of the same part of naming, part by part", () => {
    expect(
      classes(
        el({
          naming: {
            component: "Card",
            part: "cardTitle",
            modifiers: ["extraLarge"],
          },
          extensions: { bem: { element: "Title" } },
        }),
      ),
    ).toEqual(["card__Title", "card__Title--extra-large"]);
  });

  it("join a verbatim element to a block from the template name", () => {
    expect(classes(el({ extensions: { bem: { element: "Icon" } } }))).toEqual([
      "icon-button__Icon",
    ]);
  });

  it("start a scope written as given for the descendants", () => {
    const root = el({ extensions: { bem: { block: "DjuiBadge" } } });
    expect(classes(el({ naming: { part: "statusDot" } }), {}, [root])).toEqual([
      "DjuiBadge__status-dot",
    ]);
  });
});

describe("names under another convention's block", () => {
  const suitKeyed = el({
    extensions: {
      suit: {
        componentName: "MkAlert",
        descendantName: "iconLabel",
        modifiers: ["extraLarge"],
        states: ["isOpen"],
      },
    },
  });

  it("are read as the name and written in BEM casing", () => {
    expect(classes(suitKeyed)).toEqual([
      "mk-alert__icon-label",
      "mk-alert__icon-label--extra-large",
      "mk-alert__icon-label--is-open",
    ]);
  });

  it("take no namespace, since the name may carry one", () => {
    expect(classes(suitKeyed, { namespace: "djui" })[0]).toBe(
      "mk-alert__icon-label",
    );
  });

  it("come after naming", () => {
    expect(
      classes({ ...suitKeyed, naming: { component: "Notice", part: "mark" } }),
    ).toEqual([
      "notice__mark",
      "notice__mark--extra-large",
      "notice__mark--is-open",
    ]);
  });
});

describe("which other convention's blocks are read", () => {
  const suitWritten: TemplateNode[] = [
    el({
      extensions: {
        suit: { componentName: "MkAlert", modifiers: ["extraLarge"] },
      },
      children: [el({ extensions: { suit: { descendantName: "iconLabel" } } })],
    }),
  ];
  const result = (extensions: Extension[]) =>
    process(
      { type: "component", name: "Alert", children: suitWritten },
      { extensions },
    );

  it("none under bem() alone: the block of an absent extension is inert", () => {
    const output = result([bem()]);
    expect(output.files[0].content.replace(/\n\s*>/g, ">")).toBe(
      "<div><div></div></div>\n",
    );
    expect(output.warnings).toEqual([]);
  });

  it("those whose key map is given in sources", () => {
    expect(
      result([bem({ sources: [suitKeys] })]).files[0].content.replace(
        /\n\s*>/g,
        ">",
      ),
    ).toBe(
      '<div class="mk-alert mk-alert--extra-large"><div class="mk-alert__icon-label"></div></div>\n',
    );
  });

  it("those of the other naming extensions in the build", () => {
    const other = createNamingExtension(suitKeys, {
      component: (name) => name,
      part: (componentClass, part) => `${componentClass}-${part}`,
      modifier: (baseClass, modifier) => `${baseClass}--${modifier}`,
      state: (_baseClass, state) => `is-${state}`,
    });
    expect(result([bem(), other]).files[0].content).toContain(
      'class="mk-alert mk-alert--extra-large MkAlert MkAlert--extraLarge"',
    );
  });

  it("with two known and no naming for a part, fails asking for naming", () => {
    const thirdKeys: NamingKeys = {
      key: "third",
      component: "root",
      part: "piece",
      modifiers: "flags",
    };
    const both: Template = {
      type: "component",
      name: "Alert",
      children: [
        el({
          extensions: {
            suit: { componentName: "MkAlert" },
            third: { root: "alert" },
          },
        }),
      ],
    };
    expect(() =>
      process(both, { extensions: [bem({ sources: [suitKeys, thirdKeys] })] }),
    ).toThrow(
      "The node's component is written under 'extensions.suit.componentName' and 'extensions.third.root' and not under 'naming', so the bem extension cannot tell which to read; give the node's 'naming' a 'component'",
    );
    // With one of them known, there is one name to read.
    expect(
      process(both, { extensions: [bem({ sources: [suitKeys] })] }).files[0]
        .content,
    ).toContain('class="mk-alert"');
  });
});

describe("casing", () => {
  const node = el({
    naming: { part: "HTMLLabel", modifiers: ["isLarge"], states: ["isOpen"] },
  });

  it.each([
    ["kebab", "icon-button"],
    ["snake", "icon_button"],
    ["camel", "iconButton"],
    ["pascal", "IconButton"],
    ["verbatim", "IconButton"],
  ] as const)("writes the block in %s case", (name, expected) => {
    expect(classes(el({ naming: {} }), { casing: { block: name } })).toEqual([
      expected,
    ]);
  });

  it("cases each part by its own casing, a name or an object", () => {
    expect(
      classes(node, {
        casing: {
          block: "pascal",
          element: { case: "pascal", acronyms: "upper" },
          modifier: { case: "snake", letters: "upper" },
          state: "camel",
        },
      }),
    ).toEqual([
      "IconButton__HTMLLabel",
      "IconButton__HTMLLabel--IS_LARGE",
      "IconButton__HTMLLabel--isOpen",
    ]);
  });

  it("leaves the other parts in kebab case", () => {
    expect(classes(node, { casing: { element: "camel" } })).toEqual([
      "icon-button__htmlLabel",
      "icon-button__htmlLabel--is-large",
      "icon-button__htmlLabel--is-open",
    ]);
  });

  it("cases a state written as a class by the state's casing", () => {
    expect(
      classes(el({ naming: { states: ["is-open"] } }), {
        state: "class",
        statePrefix: "",
        casing: { state: "camel" },
      }),
    ).toEqual(["icon-button", "isOpen"]);
  });
});

describe("namespace", () => {
  it("is a word in front of the block before casing", () => {
    expect(classes(el({ naming: {} }), { namespace: "djui" })).toEqual([
      "djui-icon-button",
    ]);
    expect(
      classes(el({ naming: {} }), {
        namespace: "djui",
        casing: { block: "pascal" },
      }),
    ).toEqual(["DjuiIconButton"]);
    expect(
      classes(el({ naming: {} }), {
        namespace: "my-kit",
        casing: { block: "camel" },
      }),
    ).toEqual(["myKitIconButton"]);
  });

  it("is joined as given under the verbatim casing", () => {
    expect(
      classes(el({ naming: {} }), {
        namespace: "Dj",
        casing: { block: "verbatim" },
      }),
    ).toEqual(["DjIconButton"]);
  });

  it("goes in front of a redeclared component, and reaches every part", () => {
    expect(
      classes(
        el({
          naming: { component: "Menu", part: "item", modifiers: ["active"] },
        }),
        { namespace: "mk" },
      ),
    ).toEqual(["mk-menu__item", "mk-menu__item--active"]);
  });
});

describe("the modifier vocabulary of a cased name", () => {
  it("collapses a hand-written modifier of the cased base class", () => {
    const template: Template = {
      type: "component",
      name: "IconButton",
      children: [
        el({
          attributes: {
            style: {
              display: "flex",
              "&.djui-icon-button--wide": { width: "100%" },
              "&.djui-icon-button__label--wide": { width: "50%" },
            },
          },
          children: [
            el({
              tag: "span",
              naming: { part: "label" },
              attributes: { style: { fontWeight: 600 } },
            }),
          ],
        }),
      ],
    };
    const output = process(template, {
      extensions: [bem({ namespace: "djui" })],
    }).files[0].content;
    expect(output).toContain("\n.djui-icon-button--wide {\n  width: 100%;\n}");
    expect(output).not.toContain("djui-icon-button__label--wide");
    expect(output).toContain(".djui-icon-button__label {");
  });
});

describe("runtime mode with names from naming", () => {
  const template: Template = {
    type: "component",
    name: "IconButton",
    props: { wide: { type: "boolean" } },
    children: [
      el({
        naming: { modifiers: ["extraLarge"], states: ["isOpen"] },
        variants: [{ condition: "wide", modifier: "wide" }],
        children: [el({ tag: "span", naming: { part: "iconLabel" } })],
      }),
    ],
  };
  const styled = (options: BemOptions = {}) => {
    const { component } = applyStylingExtensions(
      normalizeTemplate(template, "IconButton"),
      [bem({ mode: "runtime", ...options })],
    );
    const root = component.children[0] as ElementNode;
    const label = (root.children ?? [])[0] as ElementNode;
    const call = (node: ElementNode) => {
      const runtimeCall = component.classRuntimeCalls?.get(node);
      return runtimeCall === undefined
        ? undefined
        : formatClassRuntimeCall(
            runtimeCall.elementName,
            runtimeCall.staticModifiers,
            runtimeCall.conditionalModifiers,
          );
    };
    return { component, root, label, call };
  };

  it("binds the helper to the template's name as the one block", () => {
    const { component, root, label, call } = styled();
    expect(component.classRuntime?.block).toBe("icon-button");
    expect(call(root)).toBe(
      "bem(undefined, { 'extra-large': true, 'is-open': true, wide: wide })",
    );
    expect(call(label)).toBe("bem('icon-label')");
    expect(component.classRuntimeCalls?.get(root)?.trailingClasses).toEqual([]);
  });

  it("binds it to the cased block behind the namespace", () => {
    expect(
      styled({ namespace: "djui", casing: { block: "pascal" } }).component
        .classRuntime?.block,
    ).toBe("DjuiIconButton");
  });

  it("leaves a state written as a class of its own after the call", () => {
    const { component, root, call } = styled({ state: "class" });
    expect(call(root)).toBe(
      "bem(undefined, { 'extra-large': true, wide: wide })",
    );
    const runtimeCall = component.classRuntimeCalls?.get(root);
    expect(runtimeCall?.trailingClasses).toEqual(["is-is-open"]);
    expect(runtimeCall?.contributedClasses).toEqual([
      "icon-button",
      "icon-button--extra-large",
    ]);
  });

  it("fails on a second component in one template", () => {
    const two: Template = {
      type: "component",
      name: "IconButton",
      children: [
        el({
          children: [el({ tag: "span", naming: { component: "Tooltip" } })],
        }),
      ],
    };
    expect(() =>
      applyStylingExtensions(normalizeTemplate(two, "IconButton"), [
        bem({ mode: "runtime" }),
      ]),
    ).toThrow(/one block per component/);
  });
});

describe("factory errors", () => {
  it.each<[unknown, string | RegExp]>([
    [
      { casing: { component: "pascal" } },
      "bem(): 'casing' has no 'component' part; it takes 'block', 'element', 'modifier', 'state'",
    ],
    [{ casing: "pascal" }, /bem\(\): 'casing' must be an object/],
    [
      { casing: { block: "title" } },
      /bem\(\): 'casing.block' must be a case, one of 'kebab', 'snake', 'camel', 'pascal', 'verbatim'/,
    ],
    [
      { casing: { element: { case: "kebab", acronyms: "upper" } } },
      /bem\(\): 'casing.element.acronyms' applies to the cases 'camel' and 'pascal', and the case is 'kebab'/,
    ],
    [
      { casing: { modifier: { case: "pascal", letters: "upper" } } },
      /bem\(\): 'casing.modifier.letters' applies to the cases 'kebab' and 'snake', and the case is 'pascal'/,
    ],
    [
      { casing: { state: { case: "verbatim", letters: "lower" } } },
      /'casing.state.letters' applies/,
    ],
    [
      { casing: { block: { case: "pascal", acronyms: "caps" } } },
      /'casing.block.acronyms' must be 'word' or 'upper'/,
    ],
    [
      { casing: { block: { case: "kebab", separator: "." } } },
      /'casing.block' has no 'separator' option/,
    ],
    [
      { state: "attribute" },
      "bem(): 'state' must be 'modifier' or 'class'; got \"attribute\"",
    ],
    [
      { namespace: "" },
      "bem(): 'namespace' must be a word of letters, digits, hyphens and underscores, such as 'djui'; got \"\"",
    ],
    [{ namespace: "  " }, /bem\(\): 'namespace' must be a word of letters/],
    [{ namespace: "my kit" }, /bem\(\): 'namespace' must be a word of letters/],
    [{ namespace: "djui." }, /bem\(\): 'namespace' must be a word of letters/],
    [{ namespace: 7 }, /bem\(\): 'namespace' must be a word of letters/],
    [
      { root: "never" },
      "bem(): 'root' must be 'named-components' or 'always'; got \"never\"",
    ],
  ])("rejects %j", (options, message) => {
    expect(() => bem(options as BemOptions)).toThrow(message);
  });

  it("takes a namespace of letters, digits, hyphens and underscores", () => {
    for (const namespace of ["djui", "my-kit", "kit_2", "DJ"]) {
      expect(() => bem({ namespace })).not.toThrow();
    }
  });

  it("does not read an option it does not have", () => {
    const options = { prefix: "x", elementSeperator: "-" } as BemOptions;
    expect(() => bem(options)).not.toThrow();
    expect(classes(el({ naming: { part: "icon" } }), options)).toEqual([
      "icon-button__icon",
    ]);
  });

  it("does not read a statePrefix while a state is written as a modifier", () => {
    for (const options of [
      { statePrefix: "has-" },
      { state: "modifier", statePrefix: "has-" },
    ] as BemOptions[]) {
      expect(classes(el({ naming: { states: ["open"] } }), options)).toEqual([
        "icon-button",
        "icon-button--open",
      ]);
    }
    expect(
      classes(el({ naming: { states: ["open"] } }), {
        state: "class",
        statePrefix: "has-",
      }),
    ).toEqual(["icon-button", "has-open"]);
  });

  it("accepts every option at its default, and options left undefined", () => {
    expect(() =>
      bem({
        elementSeparator: "__",
        modifierSeparator: "--",
        state: "modifier",
        casing: {
          block: "kebab",
          element: "kebab",
          modifier: "kebab",
          state: "kebab",
        },
        root: "named-components",
        namespace: undefined,
        statePrefix: undefined,
        mode: "literal",
        importSource: "use-bem",
      }),
    ).not.toThrow();
    expect(() => bem({ state: "class", statePrefix: "is-" })).not.toThrow();
  });
});
