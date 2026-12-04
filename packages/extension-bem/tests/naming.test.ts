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

  describe("a root that carries variants in a component that names nothing", () => {
    const button = (rest: Partial<ElementNode> = {}): Template => ({
      type: "component",
      name: "Button",
      props: {
        size: { type: "'small' | 'medium' | 'large'", default: "medium" },
        disabled: { type: "boolean", default: false },
      },
      children: [
        el({
          tag: "button",
          attributes: { style: { padding: "0.5rem" } },
          variants: [
            {
              prop: "size",
              values: {
                small: { style: { fontSize: "0.875rem" } },
                large: { style: { fontSize: "1.125rem" } },
              },
            },
            {
              condition: "disabled",
              state: "disabled",
              style: { opacity: 0.5 },
            },
          ],
          ...rest,
        }),
      ],
    });

    it("is named as the component, as naming: {} would", () => {
      const output = process(button(), { extensions: [bem()] });
      expect(output.files[0].content).toBe(
        process(button({ naming: {} }), { extensions: [bem()] }).files[0]
          .content,
      );
      expect(output.warnings).toEqual([]);
      const content = output.files[0].content;
      expect(content).toContain('<button class="button"');
      expect(content).toContain("if size === 'small': class=\"button--small\"");
      expect(content).toContain("if size === 'large': class=\"button--large\"");
      expect(content).toContain('if disabled: class="button--disabled"');
      expect(content).toContain(".button {\n  padding: 0.5rem;\n}");
      expect(content).toContain(".button--small {\n  font-size: 0.875rem;\n}");
      expect(content).toContain(".button--disabled {\n  opacity: 0.5;\n}");
      expect(content).not.toContain("data-jte");
    });

    it("stays unnamed with naming: false", () => {
      const content = process(button({ naming: false }), {
        extensions: [bem()],
      }).files[0].content;
      expect(content).not.toContain("class=");
      expect(content).toContain('data-jte-node="Button-0"');
    });

    it("stays unnamed when it refers to another component", () => {
      const content = process(button({ tag: "BaseButton" }), {
        extensions: [bem()],
      }).files[0].content;
      expect(content).not.toContain('class="button"');
    });

    it("is named beside a descendant written in extensions.bem, which keeps its keys", () => {
      const mixed = button({
        children: [el({ tag: "svg", extensions: { bem: { block: "icon" } } })],
      });
      const content = process(mixed, { extensions: [bem()] }).files[0].content;
      expect(content).toContain('<button class="button"');
      expect(content).toContain('if disabled: class="button--disabled"');
      expect(content).toContain('<svg class="icon">');
      expect(content).not.toContain("data-jte");
    });

    it("stays as its keys say when the root or an arm is written in extensions.bem", () => {
      const keyedArms: Template = {
        type: "component",
        name: "Button",
        props: { disabled: { type: "boolean", default: false } },
        children: [
          el({
            tag: "button",
            variants: [
              {
                condition: "disabled",
                style: { opacity: 0.5 },
                extensions: { bem: { modifier: "off" } },
              },
            ],
          }),
        ],
      };
      const content = process(keyedArms, { extensions: [bem()] }).files[0]
        .content;
      expect(content).not.toContain("class=");
      expect(content).toContain('data-jte-button-0="Button"');
    });

    it("stays as before when its arms carry only styles and a descendant is written in extensions.bem", () => {
      const alert: Template = {
        type: "component",
        name: "Alert",
        props: { danger: { type: "boolean", default: false } },
        children: [
          el({
            attributes: { style: { display: "flex" } },
            variants: [{ condition: "danger", style: { color: "red" } }],
            children: [
              el({
                tag: "span",
                extensions: { bem: { block: "mk-alert", element: "icon" } },
              }),
            ],
          }),
        ],
      };
      const content = process(alert, { extensions: [bem()] }).files[0].content;
      expect(content).not.toContain('class="alert"');
      expect(content).toContain('data-jte-node="Alert-0"');
      expect(content).toContain('data-jte-alert-0="Alert"');
      expect(content).toContain('<span class="mk-alert__icon">');
    });

    it("is left unnamed when its arms carry only classes, so two prop variants may share a value key", () => {
      const classesOnly: Template = {
        type: "component",
        name: "Button",
        props: {
          variant: { type: "'default' | 'outline'", default: "default" },
          size: { type: "'default' | 'sm'", default: "default" },
        },
        children: [
          el({
            tag: "button",
            variants: [
              {
                prop: "variant",
                values: {
                  default: { class: "bg-black" },
                  outline: { class: "border" },
                },
              },
              {
                prop: "size",
                values: { default: { class: "h-9" }, sm: { class: "h-8" } },
              },
            ],
          }),
        ],
      };
      const content = process(classesOnly, { extensions: [bem()] }).files[0]
        .content;
      expect(content).not.toContain("button--");
      expect(content).not.toContain('class="button"');
      expect(content).toContain("if variant === 'default': class=\"bg-black\"");
    });

    it("makes two styled prop variants sharing a value key the duplicate-modifier error", () => {
      const shared: Template = {
        type: "component",
        name: "Button",
        props: {
          variant: { type: "'default' | 'outline'", default: "default" },
          size: { type: "'default' | 'sm'", default: "default" },
        },
        children: [
          el({
            tag: "button",
            variants: [
              {
                prop: "variant",
                values: { default: { style: { color: "black" } } },
              },
              {
                prop: "size",
                values: { default: { style: { height: "2rem" } } },
              },
            ],
          }),
        ],
      };
      expect(() => process(shared, { extensions: [bem()] })).toThrow(
        /The modifier 'default' is turned on by two variants/,
      );
    });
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

describe("naming tokens", () => {
  const tabs = (style: Record<string, unknown>): Template => ({
    type: "component",
    name: "Tabs",
    props: {
      look: { type: "'plain' | 'solid'", default: "plain" },
      open: { type: "boolean", default: false },
    },
    children: [
      el({
        naming: { modifiers: ["bare"] },
        variants: [
          { prop: "look", values: { plain: {}, solid: {} } },
          { condition: "open", state: "open" },
        ],
        attributes: { style: style as never },
        children: [
          el({
            naming: { part: "tabList" },
            children: [
              el({
                naming: { part: "tab" },
                variants: [{ condition: "open", state: "selected" }],
              }),
            ],
          }),
        ],
      } as Partial<ElementNode>),
    ],
  });
  const STYLE = {
    display: "flex",
    "&:--modifier(solid)": { gap: "0" },
    "&:--modifier(solid):--modifier(bare)": { gap: "1px" },
    "&:hover:--state(open)": { gap: "2px" },
    "&:not(:--modifier(bare)):has(:--part(tab):focus-visible)": { gap: "3px" },
    ":--part(tabList)": { margin: "0" },
    "& > :--part(tab):--state(selected)": { color: "red" },
    ":--modifier(solid) &": { color: "blue" },
  };
  const stylesheet = (
    options: BemOptions = {},
    styling: Record<string, unknown> = {},
  ): string => {
    const files = process(tabs(STYLE), {
      extensions: [bem(options)],
      styling: { placement: "separate-file", ...styling },
    }).files;
    return files[files.length - 1].content;
  };
  const rules = (css: string): string[] =>
    [...css.matchAll(/^([^\s{}][^{}\n]*) \{$/gm)].map((match) => match[1]);

  it("writes each token as the block's, element's, modifier's or state's class", () => {
    expect(rules(stylesheet())).toEqual([
      ".tabs",
      ".tabs--solid",
      ".tabs--solid.tabs--bare",
      ".tabs--open:hover",
      ".tabs:not(.tabs--bare):has(.tabs__tab:focus-visible)",
      ".tabs__tab-list",
      ".tabs > .tabs__tab--selected",
      ".tabs--solid .tabs",
    ]);
  });

  it("writes a state as a class of its own under state: 'class'", () => {
    expect(rules(stylesheet({ state: "class" }))).toEqual([
      ".tabs",
      ".tabs--solid",
      ".tabs--solid.tabs--bare",
      ":where(.tabs).is-open:hover",
      ".tabs:not(.tabs--bare):has(.tabs__tab:focus-visible)",
      ".tabs__tab-list",
      ".tabs > :where(.tabs__tab).is-selected",
      ".tabs--solid .tabs",
    ]);
  });

  it("writes them in the build's casing, behind its namespace", () => {
    expect(
      rules(stylesheet({ namespace: "kit", casing: { block: "pascal" } })),
    ).toEqual([
      ".KitTabs",
      ".KitTabs--solid",
      ".KitTabs--solid.KitTabs--bare",
      ".KitTabs--open:hover",
      ".KitTabs:not(.KitTabs--bare):has(.KitTabs__tab:focus-visible)",
      ".KitTabs__tab-list",
      ".KitTabs > .KitTabs__tab--selected",
      ".KitTabs--solid .KitTabs",
    ]);
  });

  it("nests them under scss and native nesting", () => {
    expect(stylesheet({}, { language: "scss" })).toBe(
      [
        ".tabs {",
        "  display: flex;",
        "",
        "  &--solid {",
        "    gap: 0;",
        "  }",
        "",
        "  &--solid.tabs--bare {",
        "    gap: 1px;",
        "  }",
        "",
        "  &--open:hover {",
        "    gap: 2px;",
        "  }",
        "",
        "  &:not(.tabs--bare):has(.tabs__tab:focus-visible) {",
        "    gap: 3px;",
        "  }",
        "",
        "  &__tab-list {",
        "    margin: 0;",
        "  }",
        "",
        "  & > .tabs__tab--selected {",
        "    color: red;",
        "  }",
        "",
        "  .tabs--solid & {",
        "    color: blue;",
        "  }",
        "}",
        "",
      ].join("\n"),
    );
    expect(rules(stylesheet({}, { nesting: "native" }))).toEqual([
      ".tabs",
      ".tabs--solid",
      ".tabs--solid.tabs--bare",
      ".tabs--open:hover",
      ".tabs",
      ".tabs__tab-list",
      ".tabs",
    ]);
  });

  it("refuses a part token written from a part's class", () => {
    expect(() =>
      process(tabs({ "& .tabs__tab-list:--part(tab)": { gap: "0" } }), {
        extensions: [bem()],
      }),
    ).toThrow(
      "The naming tokens of '& .tabs__tab-list:--part(tab)' cannot be written as classes: ':--part(tab)' would be written from '.tabs__tab-list'",
    );
  });

  it("matches a token's name exactly, not by the class it spells", () => {
    expect(() =>
      process(tabs({ "& :--part(tab-list)": { gap: "0" } }), {
        extensions: [bem()],
      }),
    ).toThrow(
      "The naming token ':--part(tab-list)' names a part that no node of '.tabs' has; its parts are 'tabList', 'tab'",
    );
  });

  it("is a validation error where the name is not declared", () => {
    expect(() =>
      process(tabs({ "&:--modifier(huge)": { gap: "0" } }), {
        extensions: [bem()],
      }),
    ).toThrow(
      "The naming token ':--modifier(huge)' names a modifier that is not declared for '.tabs'; the modifiers declared there are 'bare', 'plain', 'solid' (at children[0].attributes.style['&:--modifier(huge)'])",
    );
  });
});
