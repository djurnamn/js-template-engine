import {
  applyStylingExtensions,
  normalizeTemplate,
  process,
  type NormalizedComponent,
} from "@js-template-engine/core";
import type {
  ElementNode,
  Template,
  TemplateNode,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { bem, type BemOptions } from "../src/bem-extension";

/*
 * A component written with `extensions.bem` alone renders under bem() as
 * its keys say and no more: no class on a root without a key, no block
 * taken from the template's name, and the warning for a name without a
 * block. A `naming` object anywhere in the component is what turns on the
 * automatic root and the template's name as the block.
 */

const ORPHAN_WARNING =
  "The 'bem' override has no effective block: none is declared on the node or inherited from an ancestor element";

const keyed = (
  override: NonNullable<ElementNode["extensions"]>["bem"],
  rest: Partial<ElementNode> = {},
): ElementNode => ({
  type: "element",
  tag: "span",
  extensions: { bem: override },
  ...rest,
});

/** The markup on one line, whatever the line breaks between tags. */
const markupOf = (template: Template, options: BemOptions = {}) => {
  const result = process(template, { extensions: [bem(options)] });
  return {
    html: result.files[0].content.replace(/\n\s*>/g, ">").trim(),
    warnings: result.warnings,
  };
};

/** The component as runtime mode styles it. */
const runtimeOf = (template: Template): NormalizedComponent =>
  applyStylingExtensions(normalizeTemplate(template, "Component"), [
    bem({ mode: "runtime" }),
  ]).component;

const elementsOf = (nodes: TemplateNode[]): ElementNode[] =>
  nodes.flatMap((node) =>
    node.type === "element"
      ? [node, ...elementsOf(node.children ?? [])]
      : "children" in node && Array.isArray(node.children)
        ? elementsOf(node.children)
        : [],
  );

describe("a component-reference root without a key above a keyed child", () => {
  const picker = (rootNaming?: ElementNode["naming"]): Template => ({
    type: "component",
    name: "LanguagePicker",
    children: [
      {
        type: "element",
        tag: "ActionMenuDriver",
        ...(rootNaming === undefined ? {} : { naming: rootNaming }),
        children: [
          keyed(
            { block: "DjuiLanguagePicker" },
            {
              tag: "button",
              children: [
                keyed({ element: "flag" }),
                keyed({ element: "label", modifiers: ["current"] }),
              ],
            },
          ),
        ],
      },
    ],
  });

  it("gives the root no class in literal mode", () => {
    const { html, warnings } = markupOf(picker());
    expect(html).toBe(
      '<!-- component: ActionMenuDriver --><button class="DjuiLanguagePicker"><span class="DjuiLanguagePicker__flag"></span><span class="DjuiLanguagePicker__label DjuiLanguagePicker__label--current"></span></button><!-- /component -->',
    );
    expect(html).not.toContain("language-picker");
    expect(warnings).toEqual([]);
  });

  it("builds in runtime mode, with the one declared block", () => {
    const component = runtimeOf(picker());
    expect(component.classRuntime?.block).toBe("DjuiLanguagePicker");
    const [root, button, flag] = elementsOf(component.children);
    expect(component.classRuntimeCalls?.get(root)).toBeUndefined();
    expect(component.classRuntimeCalls?.get(button)).toMatchObject({
      block: "DjuiLanguagePicker",
      declaresBlock: true,
    });
    expect(component.classRuntimeCalls?.get(flag)).toMatchObject({
      block: "DjuiLanguagePicker",
      declaresBlock: false,
      elementName: "flag",
    });
  });

  it("gives the root no class under root: 'always' either: the class would enter another component", () => {
    expect(markupOf(picker(), { root: "always" }).html).toContain(
      '<!-- component: ActionMenuDriver --><button class="DjuiLanguagePicker">',
    );
  });

  it("names the root only by a naming object of its own", () => {
    expect(markupOf(picker({})).html).toContain(
      '<!-- component: ActionMenuDriver class="language-picker" -->',
    );
  });
});

describe("a bare node array with keyed children", () => {
  const nodes: Template = [
    {
      type: "element",
      tag: "div",
      children: [
        keyed({ block: "card" }, { children: [keyed({ element: "title" })] }),
        { type: "element", tag: "p" },
      ],
    },
  ];

  it("gains no class from the default component name", () => {
    const { html, warnings } = markupOf(nodes);
    expect(html).toBe(
      '<div><span class="card"><span class="card__title"></span></span><p></p></div>',
    );
    expect(html).not.toContain("component");
    expect(warnings).toEqual([]);
  });

  it("gains the automatic root once an element has a naming object", () => {
    const named: Template = [
      {
        type: "element",
        tag: "div",
        children: [
          keyed({ block: "card" }),
          { type: "element", tag: "p", naming: { part: "text" } },
        ],
      },
    ];
    expect(markupOf(named).html).toBe(
      '<div class="component"><span class="card"></span><p class="component__text"></p></div>',
    );
  });
});

describe("an element or modifiers with no block on the node or above it", () => {
  const orphans = (extra: TemplateNode[] = []): Template => ({
    type: "component",
    name: "IconButton",
    children: [
      {
        type: "element",
        tag: "button",
        children: [
          keyed({ element: "icon" }),
          keyed({ modifiers: ["large"] }),
          keyed({}),
          keyed({ modifiers: [] }),
          keyed({ element: "" }),
          ...extra,
        ],
      },
    ],
  });

  it("contribute nothing and warn, each at its node path", () => {
    const { html, warnings } = markupOf(orphans());
    expect(html).toBe(
      "<button><span></span><span></span><span></span><span></span><span></span></button>",
    );
    expect(warnings).toEqual([
      { message: ORPHAN_WARNING, nodePath: "children[0].children[0]" },
      { message: ORPHAN_WARNING, nodePath: "children[0].children[1]" },
    ]);
  });

  it("give no runtime call and no component block in runtime mode", () => {
    const component = runtimeOf(orphans());
    expect(component.classRuntime).toBeUndefined();
    expect(component.classRuntimeCalls).toBeUndefined();
  });

  it("take the template's name as the block once an element has a naming object", () => {
    const { html, warnings } = markupOf(
      orphans([{ type: "element", tag: "i", naming: { part: "spinner" } }]),
    );
    expect(html).toBe(
      '<button class="icon-button"><span class="icon-button__icon"></span><span class="icon-button icon-button--large"></span><span></span><span class="icon-button"></span><span class="icon-button"></span><i class="icon-button__spinner"></i></button>',
    );
    expect(warnings).toEqual([]);
  });

  it("take the template's name as the block under root: 'always'", () => {
    expect(markupOf(orphans(), { root: "always" }).html).toContain(
      '<button class="icon-button"><span class="icon-button__icon"></span>',
    );
  });
});

describe("runtime mode with one declared block below a plain root without a key", () => {
  const panel = (extra: TemplateNode[] = []): Template => ({
    type: "component",
    name: "Panel",
    children: [
      {
        type: "element",
        tag: "div",
        children: [
          keyed(
            { block: "AcmePanel", modifiers: ["wide"] },
            { tag: "section", children: [keyed({ element: "body" })] },
          ),
          ...extra,
        ],
      },
    ],
  });

  it("binds the one block and leaves the root out of it", () => {
    const component = runtimeOf(panel());
    expect(component.classRuntime).toMatchObject({
      block: "AcmePanel",
      elementSeparator: "__",
      modifierSeparator: "--",
      importSource: "use-bem",
    });
    const [root, section, body] = elementsOf(component.children);
    expect(component.classRuntimeCalls?.get(root)).toBeUndefined();
    expect(root.attributes?.class).toBeUndefined();
    expect(component.classRuntimeCalls?.get(section)).toMatchObject({
      block: "AcmePanel",
      declaresBlock: true,
      staticModifiers: ["wide"],
      contributedClasses: ["AcmePanel", "AcmePanel--wide"],
    });
    expect(component.classRuntimeCalls?.get(body)).toMatchObject({
      block: "AcmePanel",
      declaresBlock: false,
      elementName: "body",
    });
  });

  it("renders the same classes in literal mode", () => {
    const { html, warnings } = markupOf(panel());
    expect(html).toBe(
      '<div><section class="AcmePanel AcmePanel--wide"><span class="AcmePanel__body"></span></section></div>',
    );
    expect(warnings).toEqual([]);
  });

  it("meets a second block once a naming object names the root as the component", () => {
    expect(() =>
      runtimeOf(
        panel([{ type: "element", tag: "p", naming: { part: "note" } }]),
      ),
    ).toThrow(/BEM runtime mode supports one block per component/);
  });
});
