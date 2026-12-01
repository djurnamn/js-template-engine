import { less } from "@js-template-engine/extension-less";
import {
  namingKeyMapsOf,
  process,
  renderInstance,
  type StylingContext,
  type VariantArm,
} from "@js-template-engine/core";
import type { ElementNode, Template, Variant } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { suit } from "../src/suit-extension";

function context(ancestorElements: ElementNode[] = []): StylingContext {
  return {
    ancestorElements,
    namingScope: {
      componentName: "Button",
      namesNodes: true,
      keyMaps: namingKeyMapsOf([
        suit({
          sources: [
            {
              key: "bem",
              component: "block",
              part: "element",
              modifiers: "modifiers",
            },
          ],
        }),
      ]),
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

const button: ElementNode = { type: "element", tag: "button", naming: {} };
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

describe("a variant arm's class under suit()", () => {
  it("writes a modifier on the base class of the component and of a descendant", () => {
    const extension = suit();
    expect(
      extension.contributeVariantClasses?.(
        button,
        arm({ modifier: "extra-large" }),
        context(),
      ),
    ).toEqual(["Button--extraLarge"]);
    expect(
      extension.contributeVariantClasses?.(
        icon,
        arm({ modifier: "large" }),
        context([button]),
      ),
    ).toEqual(["Button-icon--large"]);
  });

  it("writes a state without the base, as a class nodes share", () => {
    const extension = suit();
    expect(
      extension.contributeVariantClasses?.(
        icon,
        arm({ state: "is-disabled" }),
        context([button]),
      ),
    ).toEqual(["is-isDisabled"]);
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

  it("writes the arm's own block exactly as given, a modifier or a state", () => {
    const extension = suit();
    expect(
      extension.contributeVariantClasses?.(
        button,
        arm({ modifier: "large", extensions: { suit: { modifier: "LG" } } }),
        context(),
      ),
    ).toEqual(["Button--LG"]);
    expect(
      extension.contributeVariantClasses?.(
        button,
        arm({ state: "disabled", extensions: { suit: { state: "Off" } } }),
        context(),
      ),
    ).toEqual(["is-Off"]);
    // The block decides the kind too: a state for an arm naming a modifier.
    const asState = arm({
      modifier: "busy",
      extensions: { suit: { state: "loading" } },
    });
    expect(
      extension.contributeVariantClasses?.(button, asState, context()),
    ).toEqual(["is-loading"]);
    expect(extension.sharesVariantClass?.(button, asState, context())).toBe(
      true,
    );
  });

  it("reads a BEM block's modifier for an arm naming nothing itself", () => {
    expect(
      suit().contributeVariantClasses?.(
        button,
        arm({ extensions: { bem: { modifier: "extra-large" } } }),
        context(),
      ),
    ).toEqual(["Button--extraLarge"]);
  });

  it("gives nothing for an arm with neither, and for a node without a name", () => {
    expect(
      suit().contributeVariantClasses?.(button, arm({}), context()),
    ).toEqual([]);
    expect(
      suit().contributeVariantClasses?.(
        { type: "element", tag: "div" },
        arm({ modifier: "large" }),
        context([button]),
      ),
    ).toEqual([]);
  });
});

describe("variants built with suit()", () => {
  it("lowers each arm to its class and its rule", () => {
    const output = process(component(variants), { extensions: [suit()] })
      .files[0].content;
    expect(output).toBe(`<style>
.Button:where(:not(.Button--interactive)) {
  cursor: default;
}

.Button--large {
  font-size: 1.125rem;
}

.Button--large:hover {
  color: red;
}

:where(.Button).is-disabled {
  opacity: 0.5;
}

.Button--interactive {
  cursor: pointer;
}
</style>

<!-- if size === 'small': class="Button--small" --><!-- if size === 'large': class="Button--large" --><!-- if disabled: class="is-disabled" style="opacity: 0.5" --><!-- if interactive: class="Button--interactive" style="cursor: pointer" --><button class="Button"></button>
`);
  });

  it("writes the state rule in arm order in scss, a rule of its own", () => {
    const result = process(component(variants), {
      extensions: [suit()],
      styling: { language: "scss", placement: "separate-file" },
    });
    expect(result.files.find((file) => file.path === "Button.scss")?.content)
      .toBe(`.Button {
  &:where(:not(.Button--interactive)) {
    cursor: default;
  }
}

.Button--large {
  font-size: 1.125rem;

  &:hover {
    color: red;
  }
}

:where(.Button).is-disabled {
  opacity: 0.5;
}

.Button--interactive {
  cursor: pointer;
}
`);
  });

  it("writes it the same way in less and in native css nesting", () => {
    for (const [extensions, styling] of [
      [[less()], { placement: "separate-file" }],
      [[], { nesting: "native", placement: "separate-file" }],
    ] as const) {
      const stylesheet = process(component(variants), {
        extensions: [suit(), ...extensions],
        styling,
      }).files.find((file) => /\.(less|css)$/.test(file.path))?.content;
      expect(stylesheet).toContain(
        "}\n\n:where(.Button).is-disabled {\n  opacity: 0.5;\n}\n\n.Button--interactive {",
      );
    }
  });

  it("keeps the nested blocks of a state rule under the compound", () => {
    const output = process(
      component([
        {
          condition: "disabled",
          state: "disabled",
          style: { opacity: 0.5, ":hover": { opacity: 0.4 } },
        },
      ]),
      { extensions: [suit()] },
    ).files[0].content;
    expect(output).toContain(
      ":where(.Button).is-disabled:hover {\n  opacity: 0.4;\n}",
    );
  });

  it("renders one instance from its prop values", () => {
    expect(
      renderInstance(component(variants), {
        props: { size: "large", disabled: true },
        extensions: [suit()],
      }).markup,
    ).toBe('<button class="Button Button--large is-disabled"></button>');
  });

  it("drops an arm state the node always carries, with a warning", () => {
    const { warnings } = process(
      component([{ condition: "disabled", state: "disabled" }], {
        naming: { states: ["disabled"] },
      }),
      { extensions: [suit()] },
    );
    expect(warnings).toEqual([
      {
        message:
          "The variant arm for 'disabled' can never change anything: the node always carries 'is-disabled', so the arm renders nothing",
        nodePath: "children[0].variants[0]",
      },
    ]);
  });
});

describe("two modifiers the casing writes as one class", () => {
  it("fails naming the casing option", () => {
    const template: Template = {
      type: "component",
      name: "Button",
      props: { a: { type: "boolean" }, b: { type: "boolean" } },
      children: [
        {
          ...button,
          variants: [
            { condition: "a", modifier: "extra-large" },
            { condition: "b", modifier: "extraLarge" },
          ],
        },
      ],
    };
    expect(() => process(template, { extensions: [suit()] })).toThrow(
      "both written as the class 'Button--extraLarge', which the casing of the build's naming convention (its 'casing' option) makes of both",
    );
  });
});
