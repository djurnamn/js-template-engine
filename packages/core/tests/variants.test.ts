import type {
  ComponentNode,
  ElementNode,
  NestedStyleObject,
  Template,
  Variant,
  VariantStyling,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { groupConditionalClasses } from "../src/class-list";
import { createNamingExtension } from "../src/naming-extension";
import { renderInstance } from "../src/html/render-instance";
import { normalizeTemplate } from "../src/normalize";
import { process } from "../src/process";
import {
  applyStylingExtensions,
  type StylingContext,
  type StylingExtension,
} from "../src/styling-extensions";
import { TemplateError } from "../src/TemplateError";
import { validateTemplate } from "../src/validate";
import {
  closedPropValuesOf,
  expandVariantArms,
  expandVariants,
  variantStylings,
  type VariantArm,
} from "../src/variants";

/** A naming extension in miniature: `block`, `block--modifier`, `is-state`. */
const names: StylingExtension = createNamingExtension(
  {
    key: "names",
    component: "component",
    part: "part",
    modifiers: "modifiers",
  },
  {
    component: (name) => name.toLowerCase(),
    part: (componentClass, part) => `${componentClass}__${part}`,
    modifier: (baseClass, modifier) => `${baseClass}--${modifier}`,
    state: (_baseClass, state) => `is-${state}`,
  },
);

/** A utility extension reading `extensions.utilities` of an arm. */
const utilities: StylingExtension = {
  key: "utilities",
  kind: "styling",
  classKind: "utility",
  overrideKeys: { variant: ["classes", "style"] },
  contributeClasses: () => [],
  contributeVariantClasses(_element, arm) {
    const block = arm.extensions?.utilities as
      | { classes?: string[] }
      | undefined;
    return block?.classes ?? [];
  },
  contributeVariantStyles(_element, arm) {
    const block = arm.extensions?.utilities as
      | { style?: NestedStyleObject }
      | undefined;
    return block?.style;
  },
};

function element(
  variants: Variant[],
  rest: Partial<ElementNode> = {},
): ElementNode {
  return {
    type: "element",
    tag: "button",
    naming: {},
    variants,
    ...rest,
  };
}

function component(node: ElementNode, props = defaultProps): Template {
  return { type: "component", name: "Button", props, children: [node] };
}

const defaultProps = {
  size: { type: "'small' | 'large'", default: "small" },
  tone: { type: "string" },
  disabled: { type: "boolean", default: false },
  interactive: { type: "boolean", default: false },
};

/** The element after styling, with the processing warnings. */
function lowered(
  node: ElementNode,
  extensions: StylingExtension[] = [names],
): ElementNode {
  const { component: styled } = applyStylingExtensions(
    normalizeTemplate(component(node), "Button"),
    extensions,
  );
  return styled.children[0] as ElementNode;
}

function html(
  node: ElementNode,
  extensions: StylingExtension[] = [names],
  styling: { language?: "css" | "scss"; placement?: "separate-file" } = {},
): string {
  return process(component(node), { extensions, styling })
    .files.map((file) => file.content)
    .join("\n");
}

function validationErrors(template: unknown): Array<[string, string]> {
  try {
    validateTemplate(template as Template);
  } catch (error) {
    expect(error).toBeInstanceOf(TemplateError);
    const caught = error as TemplateError;
    return (caught.errors ?? [caught]).map((detail) => [
      detail.nodePath ?? "",
      detail.message,
    ]);
  }
  return [];
}

function errorPaths(node: ElementNode, props = defaultProps): string[] {
  return validationErrors(component(node, props)).map(([path]) => path);
}

describe("expandVariants", () => {
  it("gives a prop variant one arm per value, in key order", () => {
    const arms = expandVariantArms(
      element([
        { prop: "size", values: { small: {}, large: { class: "big" } } },
      ]),
    );
    expect(arms).toEqual<VariantArm[]>([
      {
        condition: "size === 'small'",
        prop: "size",
        value: "small",
        modifier: "small",
        classes: [],
      },
      {
        condition: "size === 'large'",
        prop: "size",
        value: "large",
        modifier: "large",
        classes: ["big"],
      },
    ]);
  });

  it("keeps an explicit modifier and leaves the default out beside a state", () => {
    const [named, stated] = expandVariantArms(
      element([
        {
          prop: "tone",
          values: { danger: { modifier: "error" }, busy: { state: "loading" } },
        },
      ]),
    );
    expect(named.modifier).toBe("error");
    expect(stated.modifier).toBeUndefined();
    expect(stated.state).toBe("loading");
  });

  it("writes the value as a single-quoted string literal", () => {
    const [arm] = expandVariantArms(
      element([{ prop: "tone", values: { "it's": {} } }]),
    );
    expect(arm.condition).toBe("tone === 'it\\'s'");
  });

  it("gives a condition variant its arm and the negated arm of otherwise", () => {
    const style = { cursor: "default" };
    const [positive, negative] = expandVariantArms(
      element([
        {
          condition: " interactive ",
          modifier: "interactive",
          class: "a  b",
          otherwise: { style },
        },
      ]),
    );
    expect(positive).toEqual({
      condition: "interactive",
      modifier: "interactive",
      classes: ["a", "b"],
    });
    expect(negative.condition).toBe("!(interactive)");
    expect(negative.complementOf).toBe(positive);
    expect(negative.style).toBe(style);
    expect(negative.modifier).toBeUndefined();
  });

  it("names each arm by the path of its styling", () => {
    const node = element([
      { prop: "size", values: { small: {}, large: {} } },
      { condition: "disabled", otherwise: {} },
    ]);
    const paths = [
      "variants[0].values.small",
      "variants[0].values.large",
      "variants[1]",
      "variants[1].otherwise",
    ];
    expect(expandVariants(node).map(({ path }) => path)).toEqual(paths);
    expect(variantStylings(node).map(({ path }) => path)).toEqual(paths);
  });

  it("gives no arms for a node without variants", () => {
    expect(expandVariantArms({ type: "element", tag: "div" })).toEqual([]);
  });
});

describe("lowering variants onto conditionalAttributes", () => {
  it("turns each arm into an entry after the existing ones and drops the key", () => {
    const node = lowered(
      element(
        [
          { prop: "size", values: { small: {}, large: {} } },
          { condition: "disabled", state: "disabled" },
        ],
        {
          conditionalAttributes: [
            { condition: "active", attributes: { class: ["on"] } },
          ],
        },
      ),
    );
    expect(node.variants).toBeUndefined();
    expect(node.conditionalAttributes).toEqual([
      { condition: "active", attributes: { class: ["on"] } },
      {
        condition: "size === 'small'",
        attributes: { class: ["button--small"] },
      },
      {
        condition: "size === 'large'",
        attributes: { class: ["button--large"] },
      },
      { condition: "disabled", attributes: { class: ["is-disabled"] } },
    ]);
  });

  it("never mutates the template", () => {
    const node = element([{ condition: "disabled", state: "disabled" }]);
    const before = structuredClone(node);
    lowered(node);
    expect(node).toEqual(before);
  });

  it("hands every extension the arms on the context", () => {
    const seen: Array<readonly VariantArm[] | undefined> = [];
    lowered(element([{ condition: "disabled", class: "off" }]), [
      {
        key: "recorder",
        kind: "styling",
        classKind: "utility",
        contributeClasses(_element, context) {
          seen.push(context.variantArms);
          return [];
        },
      },
    ]);
    expect(seen).toEqual([[{ condition: "disabled", classes: ["off"] }]]);
  });

  it("orders an arm literal, then semantic, then utility, whatever the extension order", () => {
    const node = lowered(
      element([
        {
          condition: "interactive",
          modifier: "interactive",
          class: ["literal"],
          extensions: { utilities: { classes: ["cursor-pointer"] } },
        },
      ]),
      [utilities, names],
    );
    expect(node.conditionalAttributes?.[0].attributes.class).toEqual([
      "literal",
      "button--interactive",
      "cursor-pointer",
    ]);
  });

  it("hangs the rule on the first literal class, else the modifier class", () => {
    const style = { fontSize: "1.125rem" };
    const node = lowered(
      element([
        {
          prop: "size",
          values: { small: { style }, large: { class: "big", style } },
        },
      ]),
    );
    expect(node.conditionalAttributes).toEqual([
      {
        condition: "size === 'small'",
        attributes: { class: ["button--small"], style },
      },
      {
        condition: "size === 'large'",
        attributes: { class: ["big", "button--large"], style },
      },
    ]);
    const css = html(
      element([
        {
          prop: "size",
          values: { small: { style }, large: { class: "big", style } },
        },
      ]),
    );
    expect(css).toContain(".button--small {\n  font-size: 1.125rem;\n}");
    expect(css).toContain(".big {\n  font-size: 1.125rem;\n}");
    expect(css).not.toContain(".button--large {");
  });

  it("keeps a state arm's style on its entry, the rule of a compound that weighs one class", () => {
    const node = lowered(
      element(
        [
          {
            condition: "disabled",
            state: "disabled",
            style: { opacity: 0.5 },
          },
        ],
        { attributes: { style: { cursor: "pointer" } } },
      ),
    );
    expect(node.conditionalAttributes).toEqual([
      {
        condition: "disabled",
        attributes: { class: ["is-disabled"], style: { opacity: 0.5 } },
      },
    ]);
    expect(node.attributes?.style).toEqual({ cursor: "pointer" });
    expect(
      html(
        element([
          { condition: "disabled", state: "disabled", style: { opacity: 0.5 } },
        ]),
      ),
    ).toContain(":where(.button).is-disabled {\n  opacity: 0.5;\n}");
  });

  it("writes the rules of modifier and state arms in arm order, after the node rule", () => {
    const rulesOf = (variants: Variant[]): string[] =>
      [
        ...html(
          element(variants, { attributes: { style: { color: "black" } } }),
        ).matchAll(/^(\S[^{\n]*) \{$/gm),
      ].map((match) => match[1]);
    const modifier: Variant = {
      condition: "interactive",
      modifier: "interactive",
      style: { color: "red" },
    };
    const state: Variant = {
      condition: "disabled",
      state: "disabled",
      style: { color: "blue" },
    };
    expect(rulesOf([modifier, state])).toEqual([
      ".button",
      ".button--interactive",
      ":where(.button).is-disabled",
    ]);
    expect(rulesOf([state, modifier])).toEqual([
      ".button",
      ":where(.button).is-disabled",
      ".button--interactive",
    ]);
  });

  it("hangs a state arm's rule on its literal class when it has one", () => {
    const node = lowered(
      element([
        {
          condition: "disabled",
          state: "disabled",
          class: "off",
          style: { opacity: 0.5 },
        },
      ]),
    );
    expect(node.attributes?.style).toBeUndefined();
    expect(node.conditionalAttributes).toEqual([
      {
        condition: "disabled",
        attributes: { class: ["off", "is-disabled"], style: { opacity: 0.5 } },
      },
    ]);
  });

  it("writes an otherwise rule on the node, excluding the class of the arm it complements", () => {
    const variants: Variant[] = [
      {
        condition: "interactive",
        modifier: "interactive",
        style: { cursor: "pointer" },
        otherwise: { style: { cursor: "default" } },
      },
    ];
    const node = lowered(element(variants));
    expect(node.conditionalAttributes).toEqual([
      {
        condition: "interactive",
        attributes: {
          class: ["button--interactive"],
          style: { cursor: "pointer" },
        },
      },
    ]);
    expect(node.attributes?.style).toEqual({
      "&:where(:not(.button--interactive))": { cursor: "default" },
    });
    const css = html(element(variants));
    expect(css).toContain(
      ".button:where(:not(.button--interactive)) {\n  cursor: default;\n}",
    );
    expect(css.indexOf(".button:where")).toBeLessThan(
      css.indexOf(".button--interactive {"),
    );
    // The otherwise arm has no class, so it renders no conditional entry.
    expect(css).not.toContain("if !(interactive)");
  });

  it("gives an otherwise arm with a class of its own an entry on the negated condition", () => {
    const node = lowered(
      element([
        {
          condition: "interactive",
          modifier: "interactive",
          otherwise: { modifier: "inert", style: { cursor: "default" } },
        },
      ]),
    );
    expect(node.conditionalAttributes).toEqual([
      {
        condition: "interactive",
        attributes: { class: ["button--interactive"] },
      },
      {
        condition: "!(interactive)",
        attributes: { class: ["button--inert"], style: { cursor: "default" } },
      },
    ]);
    expect(node.attributes?.style).toBeUndefined();
  });

  it("renders nothing for an arm with no class and no rule", () => {
    const node = lowered(
      element([{ prop: "size", values: { small: {}, large: {} } }], {
        naming: undefined,
      }),
      [names],
    );
    expect(node.conditionalAttributes).toBeUndefined();
    expect(node.variants).toBeUndefined();
  });

  it("layers an extension's arm style beneath the authored one and reports it for the component CSS", () => {
    const received: NestedStyleObject[][] = [];
    const node = lowered(
      element([
        {
          condition: "interactive",
          modifier: "interactive",
          style: { cursor: "pointer" },
          extensions: {
            utilities: { style: { cursor: "wait", opacity: "80%" } },
          },
        },
      ]),
      [
        names,
        {
          ...utilities,
          contributeComponentCss(styles) {
            received.push([...styles]);
            return undefined;
          },
        },
      ],
    );
    expect(node.conditionalAttributes?.[0].attributes.style).toEqual({
      cursor: "pointer",
      opacity: "80%",
    });
    expect(received).toEqual([[{ cursor: "wait", opacity: "80%" }]]);
  });

  it("adds no class to the unconditional list, so the node keeps its selector", () => {
    const css = html(
      element(
        [{ condition: "interactive", class: "hot", style: { color: "red" } }],
        { attributes: { style: { margin: "0" } } },
      ),
    );
    expect(css).toContain(".button {\n  margin: 0;\n}");
    expect(css).toContain(".hot {\n  color: red;\n}");
    expect(css).toContain('<button class="button"');
  });
});

describe("a style with no class to carry it", () => {
  const styled: Variant[] = [
    { prop: "size", values: { large: { style: { fontSize: "2rem" } } } },
  ];

  it("is the rule of a marker the arm sets under its condition, where the build writes no name", () => {
    const output = html(element(styled), [utilities]);
    expect(output).toContain(
      '<!-- if size === \'large\': data-jte-button-0="Button" style="font-size: 2rem" -->',
    );
    expect(output).toContain(
      '[data-jte-button-0="Button"] {\n  font-size: 2rem;\n}',
    );
  });

  it("is the rule of a marker in a build with no styling extension", () => {
    const output = process(component(element(styled)), { extensions: [] })
      .files[0].content;
    expect(output).toContain('[data-jte-button-0="Button"] {');
    expect(output).not.toContain("button--large");
  });

  it("leaves no trace of arms without a style in a build that writes no name", () => {
    const output = process(
      component(
        element([
          { prop: "size", values: { small: {}, large: {} } },
          { condition: "disabled", state: "disabled" },
        ]),
      ),
      { extensions: [] },
    ).files[0].content;
    expect(output).toBe("<button></button>\n");
  });

  it("gives each arm a marker of its own, counted in arm order", () => {
    const application = applyStylingExtensions(
      normalizeTemplate(
        component(
          element([
            {
              prop: "size",
              values: {
                small: { style: { fontSize: "1rem" } },
                large: { style: { fontSize: "2rem" } },
              },
            },
          ]),
        ),
        "Button",
      ),
      [],
    );
    const entries = (application.component.children[0] as ElementNode)
      .conditionalAttributes;
    expect(entries?.map((entry) => entry.attributes)).toEqual([
      { "data-jte-button-0": "Button", style: { fontSize: "1rem" } },
      { "data-jte-button-1": "Button", style: { fontSize: "2rem" } },
    ]);
    expect(
      entries?.map((entry) =>
        application.component.conditionalRuleSelectors?.get(entry),
      ),
    ).toEqual(['[data-jte-button-0="Button"]', '[data-jte-button-1="Button"]']);
  });

  it("marks an otherwise arm whose positive arm has no class either, under the negated condition", () => {
    const output = html(
      element([
        {
          condition: "interactive",
          modifier: "interactive",
          otherwise: { style: { cursor: "default" } },
        },
      ]),
      [utilities],
    );
    expect(output).toContain(
      '<!-- if !(interactive): data-jte-button-0="Button" style="cursor: default" -->',
    );
  });

  it("does not arise for an arm with a literal class", () => {
    const output = html(
      element([
        {
          prop: "size",
          values: { large: { class: "big", style: { fontSize: "2rem" } } },
        },
      ]),
      [utilities],
    );
    expect(output).toContain(".big {\n  font-size: 2rem;\n}");
    expect(output).not.toContain("data-jte-button-");
  });

  it("does not arise for an arm whose modifier a naming extension writes as a class", () => {
    const output = html(element(styled), [names]);
    expect(output).toContain(".button--large {\n  font-size: 2rem;\n}");
    expect(output).not.toContain("data-jte-button-");
  });

  it("counts a node's authored entries ahead of its arms, in document order", () => {
    const output = html(
      element(styled, {
        conditionalAttributes: [
          { condition: "disabled", attributes: { style: { opacity: 0.5 } } },
        ],
        children: [
          {
            type: "element",
            tag: "span",
            conditionalAttributes: [
              {
                condition: "disabled",
                attributes: { style: { color: "gray" } },
              },
            ],
          },
        ],
      }),
      [],
    );
    expect(output).toContain(
      '<!-- if disabled: data-jte-button-0="Button" style="opacity: 0.5" -->',
    );
    expect(output).toContain(
      '<!-- if size === \'large\': data-jte-button-1="Button" style="font-size: 2rem" -->',
    );
    expect(output).toContain(
      '<!-- if disabled: data-jte-button-2="Button" style="color: gray" -->',
    );
  });
});

describe("variants without a styling extension", () => {
  it("lowers literal classes and their rules", () => {
    const output = html(
      element([
        {
          prop: "size",
          values: {
            small: {},
            large: { class: "big", style: { fontSize: "2rem" } },
          },
        },
        { condition: "disabled", state: "disabled", class: "off" },
      ]),
      [],
    );
    expect(output).toContain(
      '<!-- if size === \'large\': class="big" style="font-size: 2rem" -->',
    );
    expect(output).toContain('<!-- if disabled: class="off" -->');
    expect(output).toContain(".big {\n  font-size: 2rem;\n}");
    expect(output).not.toContain("button--");
    expect(output).not.toContain("is-disabled");
  });

  it("leaves a component without variants untouched", () => {
    const normalized = normalizeTemplate(
      component({ type: "element", tag: "div" }),
      "Button",
    );
    expect(applyStylingExtensions(normalized, []).component).toBe(normalized);
  });
});

describe("two prop variants with a value key in common", () => {
  const props = {
    variant: { type: "'default' | 'outline'", default: "default" },
    size: { type: "'default' | 'sm'", default: "default" },
    disabled: { type: "boolean", default: false },
  };
  const variants: Variant[] = [
    {
      prop: "variant",
      values: {
        default: { extensions: { utilities: { classes: ["bg-primary"] } } },
        outline: { extensions: { utilities: { classes: ["border"] } } },
      },
    },
    {
      prop: "size",
      values: {
        default: { extensions: { utilities: { classes: ["h-9"] } } },
        sm: { extensions: { utilities: { classes: ["h-8"] } } },
      },
    },
  ];
  const templateOf = (node: ElementNode): Template => ({
    type: "component",
    name: "Button",
    props,
    children: [node],
  });
  const build = (extensions: StylingExtension[], list = variants) =>
    process(templateOf(element(list)), { extensions });
  const errorsOf = (run: () => unknown): Array<[string, string]> => {
    try {
      run();
    } catch (error) {
      expect(error).toBeInstanceOf(TemplateError);
      const caught = error as TemplateError;
      return (caught.errors ?? [caught]).map((detail) => [
        detail.nodePath ?? "",
        detail.message,
      ]);
    }
    return [];
  };

  it("is valid, and builds where no extension writes the modifiers as classes", () => {
    expect(validationErrors(templateOf(element(variants)))).toEqual([]);
    for (const extensions of [[], [utilities]]) {
      const output = build(extensions)
        .files.map((file) => file.content)
        .join("\n");
      expect(output).not.toContain("button--");
    }
    const output = build([utilities]).files[0].content;
    expect(output).toContain(
      "<!-- if variant === 'default': class=\"bg-primary\" -->",
    );
    expect(output).toContain("<!-- if size === 'default': class=\"h-9\" -->");
  });

  it("is a processing error where a naming extension writes both as one class, with the fix", () => {
    const errors = errorsOf(() => build([names, utilities]));
    expect(errors.map(([path]) => path)).toEqual([
      "children[0].variants[1].values.default",
    ]);
    expect(errors[0][1]).toContain(
      "The modifier 'default' is turned on by two variants, here and at children[0].variants[0].values.default, and each is written as the class 'button--default', so the node would carry the class under either condition and their styles would share one rule. A prop variant's arm takes its value key as its modifier unless it names one: give one of the arms a modifier of its own, such as modifier: 'size-default' on this arm",
    );
  });

  it("builds once one arm names a modifier of its own", () => {
    const renamed: Variant[] = [
      variants[0],
      {
        prop: "size",
        values: {
          default: {
            modifier: "size-default",
            extensions: { utilities: { classes: ["h-9"] } },
          },
          sm: { extensions: { utilities: { classes: ["h-8"] } } },
        },
      },
    ];
    const output = build([names, utilities], renamed).files[0].content;
    expect(output).toContain("button--default bg-primary");
    expect(output).toContain("button--size-default h-9");
  });

  it("names the prop variant's arm to rename when the other arm names its modifier", () => {
    const errors = errorsOf(() =>
      build(
        [names],
        [
          { condition: "disabled", modifier: "sm" },
          { prop: "size", values: { default: {}, sm: {} } },
        ],
      ),
    );
    expect(errors.map(([path]) => path)).toEqual([
      "children[0].variants[1].values.sm",
    ]);
    expect(errors[0][1]).toContain("such as modifier: 'size-sm' on this arm");
    const reversed = errorsOf(() =>
      build(
        [names],
        [
          { prop: "size", values: { default: {}, sm: {} } },
          { condition: "disabled", modifier: "sm" },
        ],
      ),
    );
    expect(reversed[0][1]).toContain(
      "such as modifier: 'size-sm' on the arm at children[0].variants[0].values.sm",
    );
  });

  it("reports the shared class once where the arms also style it", () => {
    const errors = errorsOf(() =>
      build(
        [names],
        [
          { prop: "variant", values: { default: { style: { opacity: 1 } } } },
          { prop: "size", values: { default: { style: { opacity: 0.5 } } } },
        ],
      ),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0][1]).toContain("is turned on by two variants");
  });

  it("is no error on a node without a name, which gets no modifier class", () => {
    const output = process(
      templateOf({ type: "element", tag: "button", variants } as ElementNode),
      { extensions: [names, utilities] },
    ).files[0].content;
    expect(output).not.toContain("--default");
  });
});

describe("variant classes among the other class sources", () => {
  it("drops an arm class the node carries statically and joins a class shared by arms", () => {
    const node = lowered(
      element(
        [
          {
            prop: "size",
            values: {
              small: { class: ["shared", "button"] },
              large: { class: ["shared"] },
            },
          },
        ],
        {
          conditionalAttributes: [
            { condition: "active", attributes: { class: ["button--small"] } },
          ],
        },
      ),
    );
    expect(
      groupConditionalClasses(node.conditionalAttributes ?? [], ["button"]),
    ).toEqual([
      {
        conditions: ["active", "size === 'small'"],
        classes: ["button--small"],
      },
      {
        conditions: ["size === 'small'", "size === 'large'"],
        classes: ["shared"],
      },
      { conditions: ["size === 'large'"], classes: ["button--large"] },
    ]);
  });
});

describe("Sass in an arm style", () => {
  const preamble = "@mixin raised { box-shadow: 0 1px 2px black; }";
  const template: Template = {
    type: "component",
    name: "Button",
    style: preamble,
    props: defaultProps,
    children: [
      element([
        {
          prop: "size",
          values: {
            large: { style: { "@include raised": true, fontSize: "2rem" } },
          },
        },
        {
          condition: "disabled",
          state: "disabled",
          style: { "@include raised": true },
        },
        {
          condition: "interactive",
          modifier: "interactive",
          otherwise: { style: { "@include raised": true } },
        },
      ]),
    ],
  };

  it("is resolved under css, in a modifier, a state and an otherwise rule", () => {
    const output = process(template, { extensions: [names] }).files[0].content;
    expect(output).not.toContain("@include");
    expect(output).toContain(
      ".button--large {\n  box-shadow: 0 1px 2px black;\n  font-size: 2rem;\n}",
    );
    expect(output).toContain(
      ":where(.button).is-disabled {\n  box-shadow: 0 1px 2px black;\n}",
    );
    expect(output).toContain(
      ".button:where(:not(.button--interactive)) {\n  box-shadow: 0 1px 2px black;\n}",
    );
  });

  it("passes through under scss", () => {
    const result = process(template, {
      extensions: [names],
      styling: { language: "scss", placement: "separate-file" },
    });
    const stylesheet = result.files.find((file) =>
      file.path.endsWith(".scss"),
    )?.content;
    expect(stylesheet).toContain(
      ".button--large {\n  @include raised;\n  font-size: 2rem;\n}",
    );
    expect(stylesheet).toContain(
      ":where(.button).is-disabled {\n  @include raised;\n}",
    );
    expect(stylesheet).toContain(
      "&:where(:not(.button--interactive)) {\n    @include raised;\n  }",
    );
  });

  it("warns once about a $include in an arm style", () => {
    const result = process(
      {
        type: "component",
        name: "Button",
        style: preamble,
        props: defaultProps,
        children: [
          element([
            {
              prop: "size",
              values: { large: { style: { $include: "raised" } } },
            },
          ]),
        ],
      },
      { extensions: [names] },
    );
    expect(
      result.warnings.filter(({ message }) => message.includes("'$include'")),
    ).toHaveLength(1);
    expect(result.files[0].content).toContain("box-shadow: 0 1px 2px black;");
  });
});

describe("shared-selector warnings with variants", () => {
  const elementNames = names;
  const twoNodes = (first: VariantStyling, second: VariantStyling) =>
    process(
      {
        type: "component",
        name: "Table",
        props: { dense: { type: "boolean" } },
        children: [
          {
            type: "element",
            tag: "table",
            children: [
              {
                type: "element",
                tag: "th",
                naming: { part: "cell" },
                attributes: { style: { padding: "1rem" } },
                variants: [{ condition: "dense", ...first }],
              },
              {
                type: "element",
                tag: "td",
                naming: { part: "cell" },
                attributes: { style: { padding: "1rem" } },
                variants: [{ condition: "dense", ...second }],
              },
            ],
          },
        ],
      },
      { extensions: [elementNames] },
    );

  it("stays silent for a rule keyed on a modifier class", () => {
    const result = twoNodes(
      { modifier: "dense", style: { padding: "0" } },
      { modifier: "dense", style: { padding: "0.25rem" } },
    );
    expect(result.warnings).toEqual([]);
  });

  it("stays silent for a rule keyed on a state compound, an arm rule as a modifier class is", () => {
    const result = twoNodes(
      { state: "dense", style: { padding: "0" } },
      { state: "dense", style: { padding: "0.25rem" } },
    );
    expect(result.warnings).toEqual([]);
    expect(result.files[0].content).toContain(
      ":where(.table__cell).is-dense {",
    );
  });
});

describe("a variant arm's extension blocks", () => {
  /** A styling extension that reads no block of an arm. */
  const plain: StylingExtension = {
    key: "plain",
    kind: "styling",
    classKind: "semantic",
    contributeClasses: () => [],
  };
  const withBlock = (extensions: Record<string, unknown>) =>
    component(
      element([
        {
          condition: "interactive",
          modifier: "interactive",
          extensions,
          otherwise: { extensions },
        },
      ]),
    );
  const errorsFor = (
    extensions: Record<string, unknown>,
    build: StylingExtension[],
  ): Array<[string, string]> => {
    try {
      validateTemplate(withBlock(extensions), { extensions: build });
    } catch (error) {
      const caught = error as TemplateError;
      return (caught.errors ?? [caught]).map((detail) => [
        detail.nodePath ?? "",
        detail.message,
      ]);
    }
    return [];
  };

  it("rejects a key the extension does not read from an arm", () => {
    const errors = errorsFor({ utilities: { clases: ["x"], classes: ["y"] } }, [
      names,
      utilities,
    ]);
    expect(errors.map(([path]) => path)).toEqual([
      "children[0].variants[0].extensions.utilities.clases",
      "children[0].variants[0].otherwise.extensions.utilities.clases",
    ]);
    expect(errors[0][1]).toBe(
      "The utilities extension reads no 'clases' key from a variant arm, so it would have no effect; on a variant arm it reads classes, style",
    );
  });

  it("rejects a block of an extension in the build that reads nothing from an arm", () => {
    const errors = errorsFor({ plain: { anything: true } }, [plain, utilities]);
    expect(errors.map(([path]) => path)).toEqual([
      "children[0].variants[0].extensions.plain",
      "children[0].variants[0].otherwise.extensions.plain",
    ]);
    expect(errors[0][1]).toBe(
      "The plain extension reads nothing from a variant arm, so this block would have no effect; remove it",
    );
  });

  it("leaves a block of an extension outside the build inert", () => {
    expect(errorsFor({ utilities: { clases: ["x"] } }, [names])).toEqual([]);
    expect(
      process(withBlock({ utilities: { clases: ["x"] } }), {
        extensions: [names],
      }).warnings,
    ).toEqual([]);
  });

  it("is checked by process and renderInstance too", () => {
    expect(() =>
      process(withBlock({ plain: {} }), { extensions: [plain] }),
    ).toThrow(/reads nothing from a variant arm/);
    expect(() =>
      renderInstance(withBlock({ plain: {} }), { extensions: [plain] }),
    ).toThrow(/reads nothing from a variant arm/);
  });
});

describe("a prop variant on a number or boolean prop", () => {
  const props = {
    level: { type: "1 | 2 | 3", default: 1 },
    columns: { type: "number" },
    ratio: { type: "0.5 | 1 | undefined" },
    on: { type: "boolean", default: false },
    flag: { type: "true | undefined" },
    mixed: { type: "1 | 'auto'" },
  };
  const numbered = (variants: Variant[]): ComponentNode =>
    component(element(variants), props as never) as ComponentNode;

  it("compares a number prop with a number literal", () => {
    const template = numbered([
      { prop: "level", values: { 1: {}, 2: { class: "two" } } },
      { prop: "columns", values: { 12: {}, "-1": { modifier: "none" } } },
      { prop: "ratio", values: { "0.5": { modifier: "half" } } },
    ]);
    expect(validationErrors(template)).toEqual([]);
    const { component: styled } = applyStylingExtensions(
      normalizeTemplate(template, "Button"),
      [names],
    );
    expect((styled.children[0] as ElementNode).conditionalAttributes).toEqual([
      { condition: "level === 1", attributes: { class: ["button--1"] } },
      { condition: "level === 2", attributes: { class: ["two", "button--2"] } },
      { condition: "columns === 12", attributes: { class: ["button--12"] } },
      { condition: "columns === -1", attributes: { class: ["button--none"] } },
      { condition: "ratio === 0.5", attributes: { class: ["button--half"] } },
    ]);
    expect(
      renderInstance(template, { props: { level: 2 }, extensions: [names] })
        .markup,
    ).toBe('<button class="button two button--2"></button>');
  });

  it("rejects a value that is no number of the union", () => {
    const errors = validationErrors(
      numbered([
        { prop: "level", values: { 1: {}, 4: {}, high: {} } },
        { prop: "columns", values: { wide: {} } },
      ]),
    );
    expect(errors.map(([path]) => path)).toEqual([
      "children[0].variants[0].values.4",
      "children[0].variants[0].values.high",
      "children[0].variants[1].values.wide",
    ]);
    expect(errors[0][1]).toBe(
      "The variant value '4' is not a value of the prop 'level', typed 1 | 2 | 3",
    );
  });

  it("rejects a boolean prop, pointing to the condition form", () => {
    const errors = validationErrors(
      numbered([
        { prop: "on", values: { true: {}, false: {} } },
        { prop: "flag", values: { true: { modifier: "flagged" } } },
      ]),
    );
    expect(errors.map(([path]) => path)).toEqual([
      "children[0].variants[0].prop",
      "children[0].variants[1].prop",
    ]);
    expect(errors[0][1]).toBe(
      "The variant's prop 'on' is typed boolean, and a prop variant compares its prop with each value as a string or a number, so no arm would hold. Write a condition variant: { condition: 'on', ..., otherwise: { ... } }",
    );
  });

  it("keeps the string comparison for a type it cannot read", () => {
    const template = numbered([{ prop: "mixed", values: { 1: {}, auto: {} } }]);
    expect(validationErrors(template)).toEqual([]);
    expect(
      expandVariantArms(template.children[0] as ElementNode, template).map(
        (arm) => arm.condition,
      ),
    ).toEqual(["mixed === '1'", "mixed === 'auto'"]);
  });
});

describe("one class from two variant arms", () => {
  const style = { opacity: 0.5 };
  const other = { opacity: 0.8 };

  it("rejects an otherwise arm turning on another variant's modifier, or its own", () => {
    const errors = validationErrors(
      component(
        element([
          { prop: "size", values: { small: {}, large: { modifier: "large" } } },
          { condition: "disabled", otherwise: { modifier: "large" } },
          {
            condition: "interactive",
            modifier: "hot",
            otherwise: { modifier: "hot" },
          },
          { condition: "tone", state: "on", otherwise: { state: "on" } },
        ]),
      ),
    );
    expect(errors.map(([path]) => path)).toEqual([
      "children[0].variants[1].otherwise",
      "children[0].variants[2].otherwise",
      "children[0].variants[3].otherwise",
    ]);
    expect(errors[0][1]).toContain(
      "The modifier 'large' is turned on by two variants",
    );
    expect(errors[1][1]).toContain(
      "The 'otherwise' arm turns on the modifier 'hot' that its own variant turns on, at children[0].variants[2]",
    );
    expect(errors[2][1]).toContain("turns on the state 'on'");
  });

  it("rejects two arms of one prop variant giving one modifier two styles", () => {
    const errors = validationErrors(
      component(
        element([
          {
            prop: "tone",
            values: {
              a: { modifier: "soft", style },
              b: { modifier: "soft", style: other },
              c: { modifier: "soft", style },
              d: { modifier: "soft" },
            },
          },
        ]),
      ),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0][0]).toBe("children[0].variants[0].values.b");
    expect(errors[0][1]).toContain(
      "The modifier 'soft' is turned on by two arms, here and at children[0].variants[0].values.a, with different styles",
    );
  });

  it("rejects one state given two styles, and allows it one style", () => {
    expect(
      errorPaths(
        element([
          { condition: "disabled", state: "off", style },
          {
            condition: "interactive",
            otherwise: { state: "off", style: other },
          },
        ]),
      ),
    ).toEqual(["children[0].variants[1].otherwise"]);
    expect(
      errorPaths(
        element([
          { condition: "disabled", state: "off", style },
          { condition: "interactive", otherwise: { state: "off", style } },
          { condition: "tone", state: "off" },
        ]),
      ),
    ).toEqual([]);
  });

  const processingErrors = (variants: Variant[]): Array<[string, string]> => {
    try {
      process(component(element(variants)), { extensions: [names] });
    } catch (error) {
      const caught = error as TemplateError;
      return (caught.errors ?? [caught]).map((detail) => [
        detail.nodePath ?? "",
        detail.message,
      ]);
    }
    return [];
  };

  it("rejects a literal class that is another arm's modifier or state class, where one styles it", () => {
    const errors = processingErrors([
      { prop: "size", values: { large: { style } } },
      { condition: "disabled", class: "button--large" },
      { condition: "interactive", state: "hot" },
      { condition: "tone", class: "is-hot", style },
    ]);
    expect(errors.map(([path]) => path)).toEqual([
      "children[0].variants[1]",
      "children[0].variants[3]",
    ]);
    expect(errors[0][1]).toContain(
      "The class 'button--large' comes from two variant arms, here and at children[0].variants[0].values.large, one writing it as a literal class and the other as its modifier or state",
    );
  });

  it("rejects one literal class given two styles by two arms", () => {
    const errors = processingErrors([
      { condition: "disabled", class: "dim", style },
      { condition: "interactive", class: "dim", style: other },
    ]);
    expect(errors).toHaveLength(1);
    expect(errors[0][0]).toBe("children[0].variants[1]");
    expect(errors[0][1]).toContain(
      "The class 'dim' is given two styles by two variant arms, here and at children[0].variants[0]",
    );
  });

  it("allows a shared class with one style, or with none", () => {
    expect(
      processingErrors([
        { condition: "disabled", class: "dim", style },
        { condition: "interactive", class: "dim", style },
        { condition: "tone", class: "dim" },
        { prop: "size", values: { large: {} } },
        { condition: "tone === 'x'", class: "button--large" },
      ]),
    ).toEqual([]);
  });
});

describe("an arm whose class the node always carries", () => {
  it("emits neither the class nor the rule, and warns at the arm", () => {
    const result = process(
      component(
        element(
          [
            {
              prop: "size",
              values: { small: {}, large: { style: { fontSize: "2rem" } } },
            },
            { condition: "disabled", class: "fixed", style: { opacity: 0.5 } },
            {
              condition: "interactive",
              state: "open",
              style: { color: "red" },
            },
          ],
          {
            attributes: { class: ["fixed"] },
            naming: { modifiers: ["large"], states: ["open"] },
          },
        ),
      ),
      { extensions: [names] },
    );
    const output = result.files[0].content;
    expect(output).not.toContain("<style>");
    expect(output).toBe(
      '<!-- if size === \'small\': class="button--small" --><button class="fixed button button--large is-open"></button>\n',
    );
    expect(result.warnings.map(({ nodePath }) => nodePath)).toEqual([
      "children[0].variants[0].values.large",
      "children[0].variants[1]",
      "children[0].variants[2]",
    ]);
    expect(result.warnings[0].message).toBe(
      "The variant arm for 'size === 'large'' can never change anything: the node always carries 'button--large', so the arm renders nothing",
    );
  });

  it("keeps the other classes of the arm and leaves the style out", () => {
    const result = process(
      component(
        element(
          [
            {
              condition: "disabled",
              class: ["fixed", "extra"],
              style: { opacity: 0.5 },
            },
            {
              condition: "interactive",
              modifier: "interactive",
              otherwise: { style: { cursor: "default" } },
            },
          ],
          { attributes: { class: ["fixed", "button--interactive"] } },
        ),
      ),
      { extensions: [names] },
    );
    expect(result.files[0].content).toBe(
      '<!-- if disabled: class="extra" --><button class="fixed button--interactive button"></button>\n',
    );
    expect(result.warnings.map(({ message }) => message)).toEqual([
      "The node always carries 'fixed', the class the style of the variant arm for 'disabled' would be the rule of, so the style would always apply and is left out",
      "The variant arm for 'interactive' can never change anything: the node always carries 'button--interactive', so the arm renders nothing",
    ]);
  });
});

describe("renderInstance with variants", () => {
  const template = component(
    element(
      [
        {
          prop: "size",
          values: { small: {}, large: { class: "big" } },
        },
        {
          condition: "interactive",
          modifier: "interactive",
          otherwise: { class: "inert", state: "inert" },
        },
      ],
      { children: [{ type: "text", content: "Go" }] },
    ),
  );

  it("resolves a prop arm from the given value", () => {
    const { markup, warnings } = renderInstance(template, {
      props: { size: "large", interactive: true },
      extensions: [names],
    });
    expect(warnings).toEqual([]);
    expect(markup).toBe(
      '<button class="button big button--large button--interactive">Go</button>',
    );
  });

  it("resolves the default value and an otherwise arm", () => {
    const { markup } = renderInstance(template, { extensions: [names] });
    expect(markup).toBe(
      '<button class="button button--small inert is-inert">Go</button>',
    );
  });

  it("resolves literal classes without a styling extension", () => {
    const { markup } = renderInstance(template, { props: { size: "large" } });
    expect(markup).toBe('<button class="big inert">Go</button>');
  });
});

describe("validation of variants", () => {
  it("accepts both forms", () => {
    expect(
      validationErrors(
        component(
          element([
            {
              prop: "size",
              values: { small: {}, large: { style: { fontSize: "2rem" } } },
            },
            {
              condition: "disabled",
              state: "disabled",
              class: ["off"],
              extensions: { tailwind: { classes: "opacity-50" } },
              otherwise: { class: "on" },
            },
          ]),
        ),
      ),
    ).toEqual([]);
  });

  it("rejects variants that is not a list of objects", () => {
    expect(errorPaths(element({ prop: "size" } as never))).toEqual([
      "children[0].variants",
    ]);
    expect(errorPaths(element(["large"] as never))).toEqual([
      "children[0].variants",
    ]);
  });

  it("rejects an entry with both a condition and a prop, or neither", () => {
    const errors = validationErrors(
      component(
        element([
          { condition: "disabled", prop: "size", values: {} } as never,
          { class: "x" } as never,
        ]),
      ),
    );
    expect(errors).toEqual([
      [
        "children[0].variants[0]",
        "A variant takes a 'condition' or a 'prop' with 'values', not both",
      ],
      [
        "children[0].variants[1]",
        "A variant requires a 'condition', or a 'prop' with 'values'",
      ],
    ]);
  });

  it("rejects an unknown key on either form and on an arm", () => {
    expect(
      errorPaths(
        element([
          { condition: "disabled", attributes: { class: "x" } } as never,
          { prop: "size", values: { large: { classes: "x" } } } as never,
          { condition: "disabled", otherwise: { condition: "x" } } as never,
        ]),
      ),
    ).toEqual([
      "children[0].variants[0].attributes",
      "children[0].variants[1].values.large.classes",
      "children[0].variants[2].otherwise.condition",
    ]);
  });

  it("rejects otherwise on a prop variant and inside otherwise", () => {
    const errors = validationErrors(
      component(
        element([
          { prop: "size", values: {}, otherwise: { class: "x" } } as never,
          { condition: "disabled", otherwise: { otherwise: {} } } as never,
        ]),
      ),
    );
    expect(errors.map(([path]) => path)).toEqual([
      "children[0].variants[0].otherwise",
      "children[0].variants[1].otherwise.otherwise",
    ]);
    expect(errors[0][1]).toContain("'otherwise' goes with 'condition'");
  });

  it("rejects a prop variant without values, and a value that is not an arm", () => {
    expect(
      errorPaths(
        element([
          { prop: "size" } as never,
          { prop: "size", values: { large: "big" } } as never,
        ]),
      ),
    ).toEqual([
      "children[0].variants[0].values",
      "children[0].variants[1].values.large",
    ]);
  });

  it("rejects an empty condition", () => {
    expect(errorPaths(element([{ condition: " " }]))).toEqual([
      "children[0].variants[0].condition",
    ]);
  });

  it("rejects a modifier and a state together, and an empty one", () => {
    const errors = validationErrors(
      component(
        element([
          { condition: "disabled", modifier: "off", state: "disabled" },
          { prop: "size", values: { large: { modifier: "" } } },
        ]),
      ),
    );
    expect(errors).toEqual([
      [
        "children[0].variants[0]",
        "A variant arm turns on a modifier or a state, not both; got the modifier 'off' and the state 'disabled'",
      ],
      [
        "children[0].variants[1].values.large.modifier",
        "A variant's 'modifier' must be a non-empty string; leave the key out for an arm without one",
      ],
    ]);
  });

  it("rejects a prop that is no identifier or is not declared", () => {
    const errors = validationErrors(
      component(
        element([
          { prop: "props.size", values: {} },
          { prop: "scale", values: {} },
        ]),
      ),
    );
    expect(errors.map(([path]) => path)).toEqual([
      "children[0].variants[0].prop",
      "children[0].variants[1].prop",
    ]);
    expect(errors[1][1]).toContain(
      "The variant's prop 'scale' is not declared",
    );
  });

  it("accepts a derived value, a two-way value, a branch prop and an override prop", () => {
    const template: Template = {
      type: "component",
      name: "Field",
      props: {
        value: {
          type: "string",
          bindable: { current: "currentValue", setter: "setValue" },
        },
      },
      derived: { tone: "currentValue === '' ? 'empty' : 'filled'" },
      extensions: { react: { props: { density: { type: "string" } } } },
      children: [
        {
          type: "conditional",
          conditions: [
            {
              statement: "if",
              condition: "kind",
              props: { kind: { type: "'link'" } },
              children: [
                element([
                  { prop: "tone", values: { anything: {} } },
                  { prop: "currentValue", values: { x: {} } },
                  { prop: "kind", values: { link: { modifier: "as-link" } } },
                  { prop: "density", values: { compact: {} } },
                ]),
              ],
            },
          ],
        },
      ],
    };
    expect(validationErrors(template)).toEqual([]);
  });

  it("checks no declaration in a node-array template", () => {
    expect(
      validationErrors([element([{ prop: "size", values: { large: {} } }])]),
    ).toEqual([]);
  });

  it("rejects a value outside the prop's string literals", () => {
    const errors = validationErrors(
      component(element([{ prop: "size", values: { small: {}, huge: {} } }])),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0][0]).toBe("children[0].variants[0].values.huge");
    expect(errors[0][1]).toContain(
      "The variant value 'huge' is not a value of the prop 'size', typed 'small' | 'large'",
    );
  });

  it("reads an optional union and leaves any other type unchecked", () => {
    const props = {
      size: { type: `"small" | 'large' | undefined` },
      tone: { type: "string" },
      level: { type: "'low' | Level" },
    };
    expect(
      errorPaths(
        element([
          { prop: "size", values: { small: {}, medium: {} } },
          { prop: "tone", values: { anything: {} } },
          { prop: "level", values: { other: {} } },
        ]),
        props as never,
      ),
    ).toEqual(["children[0].variants[0].values.medium"]);
  });

  it("rejects an expression class and an expression style", () => {
    const errors = validationErrors(
      component(
        element([
          { condition: "disabled", class: [{ $expression: "x" }] } as never,
          {
            condition: "disabled",
            class: "off",
            style: { color: { $expression: "tone" } },
          } as never,
          {
            condition: "disabled",
            class: "off",
            style: { $expression: "styles" },
          } as never,
          { condition: "disabled", class: 3 } as never,
          { condition: "disabled", class: "off", style: "color: red" } as never,
        ]),
      ),
    );
    expect(errors.map(([path]) => path)).toEqual([
      "children[0].variants[0].class[0]",
      "children[0].variants[1].style.color",
      "children[0].variants[2].style",
      "children[0].variants[3].class",
      "children[0].variants[4].style",
    ]);
    expect(errors[0][1]).toBe(
      "Expression bindings are not allowed on 'class' inside a variant; the condition is the dynamism",
    );
    expect(errors[1][1]).toBe(
      "Expression bindings are not allowed on 'style' inside a variant; the condition is the dynamism",
    );
  });

  it("rejects one modifier named by the arms of two entries", () => {
    const errors = validationErrors(
      component(
        element([
          {
            prop: "size",
            values: {
              small: { modifier: "small" },
              large: { modifier: "large" },
            },
          },
          {
            prop: "tone",
            values: {
              large: { modifier: "large" },
              loud: { modifier: "small" },
            },
          },
          { condition: "disabled", modifier: "large" },
        ]),
      ),
    );
    expect(errors.map(([path]) => path)).toEqual([
      "children[0].variants[1].values.large",
      "children[0].variants[1].values.loud",
      "children[0].variants[2]",
    ]);
    expect(errors[0][1]).toContain(
      "The modifier 'large' is turned on by two variants, here and at children[0].variants[0].values.large",
    );
  });

  it("leaves two entries meeting in a prop variant's default modifier to processing", () => {
    // Whether the value keys are written as one class is the build's to say.
    expect(
      errorPaths(
        element([
          { prop: "size", values: { small: {}, large: {} } },
          { prop: "tone", values: { large: {}, loud: { modifier: "small" } } },
          { condition: "disabled", modifier: "large" },
        ]),
      ),
    ).toEqual([]);
  });

  it("lets the arms of one entry share a modifier, and entries share a state", () => {
    expect(
      errorPaths(
        element([
          {
            prop: "tone",
            values: {
              small: { modifier: "compact" },
              tiny: { modifier: "compact" },
            },
          },
          { condition: "disabled", state: "off" },
          { condition: "interactive", otherwise: { state: "off" } },
        ]),
      ),
    ).toEqual([]);
  });

  describe("a style with no class to hang its rule on", () => {
    const style = { opacity: 0.5 };
    const unnamed = (variants: Variant[]) =>
      errorPaths(element(variants, { naming: undefined }));

    it("is accepted on a node without a name, its rule carried by a marker", () => {
      expect(
        unnamed([
          { condition: "disabled", style },
          { condition: "disabled", state: "disabled", style },
          { prop: "size", values: { large: { style } } },
        ]),
      ).toEqual([]);
    });

    it("is accepted on a named node for an arm with no modifier, state or class", () => {
      expect(errorPaths(element([{ condition: "disabled", style }]))).toEqual(
        [],
      );
    });

    it("is accepted on a node without a name below a named block", () => {
      const child = element(
        [
          { prop: "size", values: { large: { style } } },
          { condition: "disabled", state: "disabled", style },
        ],
        { naming: undefined, tag: "span" },
      );
      expect(
        validationErrors(
          component({
            type: "element",
            tag: "div",
            naming: {},
            children: [child],
          }),
        ),
      ).toEqual([]);
    });

    it("is accepted with a literal class, whatever the name", () => {
      expect(unnamed([{ condition: "disabled", class: "off", style }])).toEqual(
        [],
      );
    });

    it("is accepted for a modifier or a state on a node inheriting a block", () => {
      expect(
        validationErrors({
          type: "component",
          name: "Card",
          props: defaultProps,
          children: [
            {
              type: "element",
              tag: "div",
              extensions: { bem: { block: "card" } },
              children: [
                {
                  type: "fragment",
                  children: [
                    element(
                      [
                        { condition: "disabled", state: "disabled", style },
                        { prop: "size", values: { large: { style } } },
                      ],
                      { naming: { part: "action" } },
                    ),
                  ],
                },
              ],
            },
          ],
        }),
      ).toEqual([]);
    });

    it("is accepted for an otherwise arm, named or not", () => {
      const otherwise: Variant[] = [
        {
          condition: "interactive",
          modifier: "interactive",
          otherwise: { style },
        },
      ];
      expect(errorPaths(element(otherwise))).toEqual([]);
      expect(unnamed(otherwise)).toEqual([]);
    });
  });

  it("reads a variant condition and prop as expressions the template holds", () => {
    const errors = validationErrors({
      type: "component",
      name: "Total",
      props: { amount: { type: "number" } },
      derived: { large: "amount > 100" },
      children: [
        element([{ condition: "large = true", class: "big" }], {
          naming: undefined,
        }),
      ],
    });
    expect(errors.map(([path]) => path)).toEqual([
      "children[0].variants[0].condition",
    ]);
  });
});

describe("how an element carries a class", () => {
  /** Asks the context about each class while the element is styled. */
  function carried(
    node: ElementNode,
    classNames: string[],
    before: StylingExtension[] = [names],
  ): Array<"always" | readonly string[] | undefined> {
    const answers: Array<"always" | readonly string[] | undefined> = [];
    const probe: StylingExtension = {
      key: "probe",
      kind: "styling",
      classKind: "utility",
      contributeClasses(_element, context) {
        answers.push(
          ...classNames.map((name) => context.classConditions?.(name)),
        );
        return [];
      },
    };
    lowered(node, [...before, probe]);
    return answers;
  }

  it("answers always for a static class and one an earlier extension contributes", () => {
    expect(
      carried(element([], { attributes: { class: "plain" } }), [
        "plain",
        "button",
        "other",
      ]),
    ).toEqual(["always", "always", undefined]);
  });

  it("answers with the conditions of the entries and arms that give the class", () => {
    expect(
      carried(
        element(
          [
            { prop: "size", values: { small: {}, large: { class: "big" } } },
            { condition: "disabled", state: "disabled" },
            {
              condition: "interactive",
              class: "big",
              otherwise: { class: "still" },
            },
          ],
          {
            conditionalAttributes: [
              { condition: " tone ", attributes: { class: "big toned" } },
              { condition: "tone === 'x'", attributes: { title: "x" } },
            ],
          },
        ),
        ["button--small", "big", "is-disabled", "still", "toned", "title"],
      ),
    ).toEqual([
      ["size === 'small'"],
      ["tone", "size === 'large'", "interactive"],
      ["disabled"],
      ["!(interactive)"],
      ["tone"],
      undefined,
    ]);
  });

  it("asks each extension for an arm’s classes once, however often the question is put", () => {
    let calls = 0;
    const counting: StylingExtension = {
      ...names,
      contributeVariantClasses(element, arm, context) {
        calls += 1;
        return names.contributeVariantClasses?.(element, arm, context) ?? [];
      },
    };
    carried(
      element([{ prop: "size", values: { small: {}, large: {} } }]),
      ["button--small", "button--large", "button--small"],
      [counting],
    );
    expect(calls).toBe(2);
  });

  it("answers a self-compound class from the build's extensions", () => {
    let answers: unknown;
    const declaring: StylingExtension = {
      ...names,
      selfCompoundClassReader: () => (className) =>
        className.startsWith("button--")
          ? { form: "single-class", ownerClass: "button", className }
          : { form: "as-written" },
    };
    const reading: StylingExtension = {
      key: "reading",
      kind: "styling",
      classKind: "utility",
      contributeClasses(_element, context) {
        answers = ["button--large", "is-open"].map((className) =>
          context.selfCompoundClass?.(className),
        );
        return [];
      },
    };
    lowered(element([]), [reading, declaring]);
    expect(answers).toEqual([
      {
        form: "single-class",
        ownerClass: "button",
        className: "button--large",
      },
      { form: "as-written" },
    ]);
  });
});

describe("converting the styles of arms to classes", () => {
  /** Turns every declaration of an arm into a class named after it. */
  const converting: StylingExtension = {
    key: "converting",
    kind: "styling",
    classKind: "utility",
    contributeClasses: () => [],
    contributeVariantClasses: (_element, arm) =>
      arm.modifier === undefined ? [] : [`own-${arm.modifier}`],
    convertStyleToClasses(_element, context) {
      const arms = (context.variantArms ?? []).filter(
        (arm) => arm.style !== undefined,
      );
      if (arms.length === 0) {
        return undefined;
      }
      return {
        classes: ["base"],
        variants: arms.map((arm) => ({
          arm,
          classes: Object.keys(arm.style ?? {}).filter(
            (key) => key !== "color",
          ),
          ...("color" in (arm.style ?? {})
            ? { remainingStyle: { color: arm.style?.color } }
            : {}),
        })),
        conditional: [
          { condition: "!(disabled)", classes: ["enabled"] },
          { condition: "never", classes: [] },
        ],
      };
    },
  };

  const node = element(
    [
      {
        prop: "size",
        values: {
          small: { style: { height: "1rem" } },
          large: { class: "big", style: { height: "2rem", color: "red" } },
        },
      },
      { condition: "disabled", state: "disabled" },
    ],
    {
      conditionalAttributes: [
        { condition: "tone", attributes: { class: "toned" } },
      ],
    },
  );

  it("carries the classes on the arm, after its own, and drops the converted style", () => {
    expect(lowered(node, [names, converting]).conditionalAttributes).toEqual([
      { condition: "tone", attributes: { class: "toned" } },
      { condition: "!(disabled)", attributes: { class: ["enabled"] } },
      {
        condition: "size === 'small'",
        attributes: { class: ["button--small", "own-small", "height"] },
      },
      {
        condition: "size === 'large'",
        attributes: {
          class: ["big", "button--large", "own-large", "height"],
          style: { color: "red" },
        },
      },
      { condition: "disabled", attributes: { class: ["is-disabled"] } },
    ]);
    expect(lowered(node, [names, converting]).attributes).toEqual({
      class: ["button", "base"],
    });
  });

  it("needs no class for an arm whose whole style became classes", () => {
    const unnamed = element(
      [{ condition: "disabled", class: "off", style: { height: "1rem" } }],
      { naming: undefined },
    );
    const withoutLiteral = element([
      { prop: "size", values: { small: { style: { height: "1rem" } } } },
    ]);
    expect(lowered(unnamed, [converting]).conditionalAttributes).toEqual([
      { condition: "!(disabled)", attributes: { class: ["enabled"] } },
      { condition: "disabled", attributes: { class: ["off", "height"] } },
    ]);
    // Without a naming extension the arm has no class for a rule; it needs
    // none once its style is converted.
    expect(lowered(withoutLiteral, [converting]).conditionalAttributes).toEqual(
      [
        { condition: "!(disabled)", attributes: { class: ["enabled"] } },
        {
          condition: "size === 'small'",
          attributes: { class: ["own-small", "height"] },
        },
      ],
    );
  });

  it("marks an arm without a class whose style only an extension gives", () => {
    const node = element([
      {
        condition: "disabled",
        modifier: "off",
        extensions: { utilities: { style: { opacity: 0.5 } } },
      },
    ]);
    expect(lowered(node, [utilities]).conditionalAttributes).toEqual([
      {
        condition: "disabled",
        attributes: { "data-jte-button-0": "Button", style: { opacity: 0.5 } },
      },
    ]);
    expect(html(node, [utilities])).toContain(
      '[data-jte-button-0="Button"] {\n  opacity: 0.5;\n}',
    );
  });
});

describe("the values a prop always holds one of", () => {
  it("reads them from a union of string literals on a prop that is required or has a default", () => {
    expect(
      closedPropValuesOf(
        { props: { tone: { type: "'plain' | 'loud'", default: "plain" } } },
        "tone",
      ),
    ).toEqual(["plain", "loud"]);
    expect(
      closedPropValuesOf(
        { props: { tone: { type: '"plain" | "loud"', required: true } } },
        "tone",
      ),
    ).toEqual(["plain", "loud"]);
  });

  it("gives none where the prop may hold another value or no value", () => {
    for (const props of [
      { tone: { type: "'plain' | 'loud'" } },
      { tone: { type: "'plain' | 'loud' | undefined", default: "plain" } },
      { tone: { type: "'plain' | (string & {})", default: "plain" } },
      { tone: { type: "string", default: "plain" } },
      { tone: { type: "1 | 2", default: 1 } },
      { other: { type: "'plain' | 'loud'", default: "plain" } },
    ]) {
      expect(closedPropValuesOf({ props }, "tone"), JSON.stringify(props)).toBe(
        undefined,
      );
    }
    // A name declared somewhere else too has no type to rely on.
    expect(
      closedPropValuesOf(
        {
          props: { tone: { type: "'plain' | 'loud'", default: "plain" } },
          derived: { tone: "loud" },
        },
        "tone",
      ),
    ).toBe(undefined);
  });

  it("reaches a styling extension through its context", () => {
    let values: readonly string[] | undefined;
    process(
      {
        type: "component",
        name: "Probe",
        props: { tone: { type: "'plain' | 'loud'", default: "plain" } },
        children: [{ type: "element", tag: "div" }],
      },
      {
        extensions: [
          {
            key: "reader",
            kind: "styling",
            classKind: "utility",
            contributeClasses: (_element: unknown, context: StylingContext) => {
              values = context.closedPropValues?.("tone");
              return [];
            },
          } as StylingExtension,
        ],
      },
    );
    expect(values).toEqual(["plain", "loud"]);
  });
});
