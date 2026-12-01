import {
  applyStylingExtensions,
  namingKeyMapsOf,
  type NamingKeys,
  normalizeTemplate,
  process,
  renderInstance,
  type StylingContext,
  type VariantArm,
} from "@js-template-engine/core";
import type { ElementNode, Template, Variant } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { bem } from "../src/bem-extension";

/** Another convention's key map, as its package exports it. */
const suitKeys: NamingKeys = {
  key: "suit",
  component: "componentName",
  part: "descendantName",
  modifiers: "modifiers",
  states: "states",
};

function context(ancestorElements: ElementNode[] = []): StylingContext {
  return {
    ancestorElements,
    namingScope: {
      componentName: "Button",
      namesNodes: true,
      keyMaps: namingKeyMapsOf([bem({ sources: [suitKeys] })]),
    },
    warn() {},
    fail(message): never {
      throw new Error(message);
    },
  };
}

const arm = (parts: Partial<VariantArm>): VariantArm => ({
  condition: "on",
  classes: [],
  ...parts,
});

const button: ElementNode = {
  type: "element",
  tag: "button",
  naming: {},
};
const icon: ElementNode = {
  type: "element",
  tag: "i",
  naming: { part: "icon" },
};

function component(
  variants: Variant[],
  rest: Partial<ElementNode> = {},
): Template {
  return {
    type: "component",
    name: "Button",
    props: {
      size: { type: "'small' | 'large'", default: "small" },
      disabled: { type: "boolean", default: false },
      interactive: { type: "boolean", default: false },
    },
    children: [{ ...button, variants, ...rest }],
  };
}

const variants: Variant[] = [
  {
    prop: "size",
    values: {
      small: {},
      large: { style: { fontSize: "1.125rem", ":hover": { color: "red" } } },
    },
  },
  { condition: "disabled", state: "disabled", style: { opacity: 0.5 } },
  {
    condition: "interactive",
    modifier: "interactive",
    style: { cursor: "pointer" },
    otherwise: { style: { cursor: "default" } },
  },
];

describe("a variant arm's class under a naming convention", () => {
  it("writes a modifier on the base class of a block and of an element", () => {
    const extension = bem();
    expect(
      extension.contributeVariantClasses?.(
        button,
        arm({ modifier: "large" }),
        context(),
      ),
    ).toEqual(["button--large"]);
    expect(
      extension.contributeVariantClasses?.(
        icon,
        arm({ modifier: "large" }),
        context([button]),
      ),
    ).toEqual(["button__icon--large"]);
  });

  it("writes a state as a modifier of the base class", () => {
    expect(
      bem().contributeVariantClasses?.(
        icon,
        arm({ state: "disabled" }),
        context([button]),
      ),
    ).toEqual(["button__icon--disabled"]);
    expect(
      bem().sharesVariantClass?.(
        icon,
        arm({ state: "disabled" }),
        context([button]),
      ),
    ).toBe(false);
  });

  it("writes a state without the base under state: 'class'", () => {
    const extension = bem({ state: "class" });
    expect(
      extension.contributeVariantClasses?.(
        icon,
        arm({ state: "disabled" }),
        context([button]),
      ),
    ).toEqual(["is-disabled"]);
    expect(
      extension.sharesVariantClass?.(
        icon,
        arm({ state: "disabled" }),
        context([button]),
      ),
    ).toBe(true);
    expect(
      extension.sharesVariantClass?.(
        icon,
        arm({ modifier: "large" }),
        context([button]),
      ),
    ).toBe(false);
  });

  it("follows the separators and the state prefix", () => {
    const extension = bem({
      elementSeparator: "-",
      modifierSeparator: "_",
      state: "class",
      statePrefix: "has-",
    });
    expect(
      extension.contributeVariantClasses?.(
        icon,
        arm({ modifier: "large" }),
        context([button]),
      ),
    ).toEqual(["button-icon_large"]);
    expect(
      extension.contributeVariantClasses?.(
        button,
        arm({ state: "focus" }),
        context(),
      ),
    ).toEqual(["has-focus"]);
    expect(
      bem({ modifierSeparator: "_" }).contributeVariantClasses?.(
        button,
        arm({ state: "focus" }),
        context(),
      ),
    ).toEqual(["button_focus"]);
  });

  it("cases an arm's modifier and state, and writes its own block's modifier as given", () => {
    const extension = bem({ casing: { modifier: "camel", state: "snake" } });
    expect(
      extension.contributeVariantClasses?.(
        button,
        arm({ modifier: "extra-large" }),
        context(),
      ),
    ).toEqual(["button--extraLarge"]);
    expect(
      extension.contributeVariantClasses?.(
        button,
        arm({ state: "isOpen" }),
        context(),
      ),
    ).toEqual(["button--is_open"]);
    expect(
      extension.contributeVariantClasses?.(
        button,
        arm({ modifier: "large", extensions: { bem: { modifier: "LG-x" } } }),
        context(),
      ),
    ).toEqual(["button--LG-x"]);
    // The block's modifier takes the place of a state too.
    expect(
      extension.contributeVariantClasses?.(
        button,
        arm({ state: "open", extensions: { bem: { modifier: "opened" } } }),
        context(),
      ),
    ).toEqual(["button--opened"]);
  });

  it("reads another convention's arm block for an arm naming nothing itself", () => {
    expect(
      bem().contributeVariantClasses?.(
        button,
        arm({ extensions: { suit: { modifier: "extraLarge" } } }),
        context(),
      ),
    ).toEqual(["button--extra-large"]);
    expect(
      bem({ state: "class" }).contributeVariantClasses?.(
        button,
        arm({ extensions: { suit: { state: "isBusy" } } }),
        context(),
      ),
    ).toEqual(["is-is-busy"]);
  });

  it("reads a name written under extensions.bem", () => {
    expect(
      bem().contributeVariantClasses?.(
        { type: "element", tag: "a", extensions: { bem: { block: "link" } } },
        arm({ modifier: "active" }),
        context(),
      ),
    ).toEqual(["link--active"]);
  });

  it("gives nothing for an arm with neither, and for a node without a name", () => {
    expect(
      bem().contributeVariantClasses?.(button, arm({}), context()),
    ).toEqual([]);
    expect(
      bem().contributeVariantClasses?.(
        { type: "element", tag: "div" },
        arm({ modifier: "large" }),
        context([button]),
      ),
    ).toEqual([]);
    expect(
      bem().contributeVariantClasses?.(
        { type: "element", tag: "div", naming: false },
        arm({ state: "open" }),
        context(),
      ),
    ).toEqual([]);
  });
});

describe("variants built with bem()", () => {
  it("lowers each arm to its class and its rule", () => {
    const output = process(component(variants), { extensions: [bem()] })
      .files[0].content;
    expect(output).toBe(`<style>
.button:where(:not(.button--interactive)) {
  cursor: default;
}

.button--large {
  font-size: 1.125rem;
}

.button--large:hover {
  color: red;
}

.button--disabled {
  opacity: 0.5;
}

.button--interactive {
  cursor: pointer;
}
</style>

<!-- if size === 'small': class="button--small" --><!-- if size === 'large': class="button--large" --><!-- if disabled: class="button--disabled" style="opacity: 0.5" --><!-- if interactive: class="button--interactive" style="cursor: pointer" --><button class="button"></button>
`);
  });

  it("writes a state's rule as the compound of one class under state: 'class'", () => {
    const output = process(component(variants), {
      extensions: [bem({ state: "class" })],
    }).files[0].content;
    expect(output).toContain(
      ":where(.button).is-disabled {\n  opacity: 0.5;\n}",
    );
    expect(output).toContain(
      '<!-- if disabled: class="is-disabled" style="opacity: 0.5" -->',
    );
    expect(output).not.toContain("button--disabled");
    // The rule keeps its place among the arms' rules, in arm order.
    expect(
      [...output.matchAll(/^(\S[^{\n]*) \{$/gm)].map((match) => match[1]),
    ).toEqual([
      ".button:where(:not(.button--interactive))",
      ".button--large",
      ".button--large:hover",
      ":where(.button).is-disabled",
      ".button--interactive",
    ]);
  });

  it("writes the state rule in arm order and nests the otherwise rule in scss", () => {
    const result = process(component(variants), {
      extensions: [bem({ state: "class" })],
      styling: { language: "scss", placement: "separate-file" },
    });
    expect(result.files.find((file) => file.path === "Button.scss")?.content)
      .toBe(`.button {
  &:where(:not(.button--interactive)) {
    cursor: default;
  }
}

.button--large {
  font-size: 1.125rem;

  &:hover {
    color: red;
  }
}

:where(.button).is-disabled {
  opacity: 0.5;
}

.button--interactive {
  cursor: pointer;
}
`);
  });

  it("keeps a hand-written modifier rule and an arm rule of one class, in order", () => {
    const output = process(
      component(
        [{ prop: "size", values: { large: { style: { fontSize: "2rem" } } } }],
        { attributes: { style: { "&.button--large": { margin: "0" } } } },
      ),
      { extensions: [bem()] },
    ).files[0].content;
    expect(output).toContain(
      ".button--large {\n  margin: 0;\n}\n\n.button--large {\n  font-size: 2rem;\n}",
    );
  });

  it("drops an arm modifier the node always carries, with its rule and a warning", () => {
    const { markup } = renderInstance(
      component([{ prop: "size", values: { small: {}, large: {} } }], {
        naming: { modifiers: ["large"] },
      }),
      { props: { size: "large" }, extensions: [bem()] },
    );
    expect(markup).toBe('<button class="button button--large"></button>');
    const { warnings } = process(
      component(
        [{ prop: "size", values: { large: { style: { fontSize: "2rem" } } } }],
        { naming: { modifiers: ["large"] } },
      ),
      { extensions: [bem()] },
    );
    expect(warnings).toEqual([
      {
        message:
          "The variant arm for 'size === 'large'' can never change anything: the node always carries 'button--large', so the arm renders nothing",
        nodePath: "children[0].variants[0].values.large",
      },
    ]);
  });

  it("renders one instance from its prop values", () => {
    const template = component(variants);
    expect(
      renderInstance(template, {
        props: { size: "large", disabled: true },
        extensions: [bem()],
      }).markup,
    ).toBe('<button class="button button--large button--disabled"></button>');
    expect(
      renderInstance(template, {
        props: { interactive: true },
        extensions: [bem()],
      }).markup,
    ).toBe(
      '<button class="button button--small button--interactive"></button>',
    );
  });

  it("counts an arm's literal class of another element against the dropped selectors", () => {
    const node = (armClass: string): Template => ({
      type: "component",
      name: "Card",
      props: { wide: { type: "boolean" } },
      children: [
        {
          type: "element",
          tag: "div",
          children: [
            {
              type: "element",
              tag: "div",
              naming: { part: "body" },
              attributes: {
                style: { "&.card__footer--wide": { margin: "0" } },
              },
              variants: [{ condition: "wide", class: armClass }],
            },
          ],
        },
      ],
    });
    const css = (template: Template) =>
      process(template, { extensions: [bem()] }).files[0].content;
    expect(css(node("roomy"))).not.toContain("card__footer--wide {");
    expect(css(node("card__footer"))).toContain(
      ".card__body.card__footer--wide {",
    );
  });
});

describe("an arm rule among two nodes sharing an element class", () => {
  const cell = (tag: string, cellVariants?: Variant[]): ElementNode => ({
    type: "element",
    tag,
    naming: { part: "cell" },
    attributes: { style: { padding: "1rem" } },
    ...(cellVariants === undefined ? {} : { variants: cellVariants }),
  });
  const rules = (first?: Variant[], second?: Variant[]): string[] =>
    [
      ...process(
        {
          type: "component",
          name: "Table",
          props: { dense: { type: "boolean" } },
          children: [
            {
              type: "element",
              tag: "tr",
              children: [cell("th", first), cell("td", second)],
            },
          ],
        },
        { extensions: [bem({ state: "class" })] },
      ).files[0].content.matchAll(/^([.:].*) \{$/gm),
    ].map((match) => match[1]);
  const modifier: Variant[] = [
    { condition: "dense", modifier: "dense", style: { padding: "0" } },
  ];
  const state: Variant[] = [
    { condition: "dense", state: "dense", style: { padding: "0" } },
  ];

  it("lets the shared base rule follow an arm's rule only the first node gives", () => {
    expect(rules(modifier)).toEqual([".table__cell--dense", ".table__cell"]);
  });

  it("keeps the arm rule last when every node sharing the class carries the variant", () => {
    expect(rules(modifier, modifier)).toEqual([
      ".table__cell",
      ".table__cell--dense",
    ]);
  });

  it("gives a state arm's rule the weight of one class, as a modifier's has", () => {
    expect(rules(state)).toEqual([
      ":where(.table__cell).is-dense",
      ".table__cell",
    ]);
  });
});

describe("the arms a build without a naming extension renders", () => {
  it("renders literal classes and nothing of a modifier or state without a style", () => {
    const output = process(
      component([
        { prop: "size", values: { small: {}, large: { class: "roomy" } } },
        { condition: "disabled", state: "disabled" },
      ]),
      { extensions: [] },
    ).files[0].content;
    expect(output).toBe(
      "<!-- if size === 'large': class=\"roomy\" --><button></button>\n",
    );
  });

  it("carries an arm style whose modifier nothing writes as a class on a marker", () => {
    const output = process(component(variants), { extensions: [] }).files[0]
      .content;
    expect(output).toContain('[data-jte-button-0="Button"] {');
    expect(output).not.toContain("button--");
  });
});

describe("variants under bem runtime mode", () => {
  it("folds an arm modifier into the call and leaves a literal class and, under state: 'class', a state beside it", () => {
    const { component: styled } = applyStylingExtensions(
      normalizeTemplate(
        component([
          {
            prop: "size",
            values: { small: {}, large: { class: "big" } },
          },
          { condition: "disabled", state: "disabled" },
        ]),
        "Button",
      ),
      [bem({ mode: "runtime", state: "class" })],
    );
    const element = styled.children[0] as ElementNode;
    const call = styled.classRuntimeCalls?.get(element);
    expect(call?.conditionalModifiers).toEqual([
      { modifier: "small", condition: "size === 'small'" },
      { modifier: "large", condition: "size === 'large'" },
    ]);
    expect(call?.foldedConditionalClasses).toEqual([
      "button--small",
      "button--large",
    ]);
    expect(element.conditionalAttributes).toEqual([
      {
        condition: "size === 'small'",
        attributes: { class: ["button--small"] },
      },
      {
        condition: "size === 'large'",
        attributes: { class: ["big", "button--large"] },
      },
      { condition: "disabled", attributes: { class: ["is-disabled"] } },
    ]);
  });
});

describe("a state under bem runtime mode", () => {
  it("folds into the call as a modifier", () => {
    const { component: styled } = applyStylingExtensions(
      normalizeTemplate(
        component([{ condition: "disabled", state: "disabled" }], {
          naming: { states: ["open"] },
        }),
        "Button",
      ),
      [bem({ mode: "runtime" })],
    );
    const element = styled.children[0] as ElementNode;
    const call = styled.classRuntimeCalls?.get(element);
    expect(styled.classRuntime?.block).toBe("button");
    expect(call?.staticModifiers).toEqual(["open"]);
    expect(call?.contributedClasses).toEqual(["button", "button--open"]);
    expect(call?.trailingClasses).toEqual([]);
    expect(call?.conditionalModifiers).toEqual([
      { modifier: "disabled", condition: "disabled" },
    ]);
  });
});

describe("two modifiers a casing writes as one class", () => {
  const template = (first: string, second: string): Template => ({
    type: "component",
    name: "Button",
    props: { a: { type: "boolean" }, b: { type: "boolean" } },
    children: [
      {
        ...button,
        variants: [
          { condition: "a", modifier: first },
          { condition: "b", modifier: second },
        ],
      },
    ],
  });

  it("fails naming the casing option", () => {
    expect(() =>
      process(template("extraLarge", "extra-large"), { extensions: [bem()] }),
    ).toThrow(
      "The modifiers 'extra-large', here, and 'extraLarge', at children[0].variants[0], belong to two variants and are both written as the class 'button--extra-large', which the casing of the build's naming convention (its 'casing' option) makes of both",
    );
  });

  it("builds where the casing keeps them apart", () => {
    expect(() =>
      process(template("extraLarge", "extra-large"), {
        extensions: [bem({ casing: { modifier: "verbatim" } })],
      }),
    ).not.toThrow();
  });
});

describe("two prop variants with a value key in common", () => {
  const template: Template = {
    type: "component",
    name: "Button",
    props: {
      variant: { type: "'default' | 'outline'", default: "default" },
      size: { type: "'default' | 'small'", default: "default" },
    },
    children: [
      {
        ...button,
        variants: [
          { prop: "variant", values: { default: {}, outline: {} } },
          { prop: "size", values: { default: {}, small: {} } },
        ],
      },
    ],
  };

  it("builds without a naming extension, which writes no modifier class", () => {
    const output = process(template, { extensions: [] }).files[0].content;
    expect(output).not.toContain("button--");
  });

  it("fails under bem(), which writes both arms as one class, naming the modifier to set", () => {
    expect(() => process(template, { extensions: [bem()] })).toThrow(
      "The modifier 'default' is turned on by two variants, here and at children[0].variants[0].values.default, and each is written as the class 'button--default'",
    );
    expect(() => process(template, { extensions: [bem()] })).toThrow(
      "such as modifier: 'size-default' on this arm",
    );
  });
});
