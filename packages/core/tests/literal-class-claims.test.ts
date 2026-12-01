import type { ElementNode, Template } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { normalizeClassList, normalizeTemplate } from "../src/normalize";
import {
  applyStylingExtensions,
  type LiteralClassClaim,
  type StylingExtension,
} from "../src/styling-extensions";

/*
 * `StylingExtension.claimLiteralClasses`: an extension that can tell its
 * classes from the author's by name takes them out of the element's own
 * `class` and out of its `conditionalAttributes` entries. The extension
 * here takes every class starting with `u-`.
 */

const isOwn = (className: string): boolean => className.startsWith("u-");

function claiming(
  rendered: boolean,
  overrides: Partial<StylingExtension> = {},
): StylingExtension {
  return {
    key: "utilities",
    kind: "styling",
    classKind: "utility",
    contributeClasses: () => [],
    claimLiteralClasses: (element): LiteralClassClaim => ({
      classes: normalizeClassList(element.attributes?.class).filter(isOwn),
      conditional: (element.conditionalAttributes ?? []).flatMap(
        (entry, index) => {
          const classes = normalizeClassList(entry.attributes.class).filter(
            isOwn,
          );
          return classes.length === 0
            ? []
            : [
                {
                  index,
                  classes,
                  ...(rendered ? {} : { style: { color: "red" } }),
                },
              ];
        },
      ),
      rendered,
    }),
    ...overrides,
  };
}

const template = (element: Partial<ElementNode>): Template => ({
  type: "component",
  name: "Card",
  props: { wide: { type: "boolean", default: false } },
  children: [{ type: "element", tag: "div", ...element }],
});

const apply = (source: Template, extensions: StylingExtension[]) => {
  const application = applyStylingExtensions(
    normalizeTemplate(source, "Card"),
    extensions,
  );
  return {
    application,
    element: application.component.children[0] as ElementNode,
  };
};

describe("claimLiteralClasses", () => {
  const card = template({
    attributes: {
      class: ["u-pad", "card", "u-gap", { $expression: "extra" }],
      style: { color: "blue" },
    },
    conditionalAttributes: [
      { condition: "wide", attributes: { class: "card--wide u-wide" } },
      { condition: "!wide", attributes: { class: "card--narrow" } },
    ],
  });

  it("leaves the classes where they are written when they stay rendered, and stops reading them as the author's", () => {
    const { application, element } = apply(card, [claiming(true)]);
    expect(element.attributes?.class).toEqual([
      "u-pad",
      "card",
      "u-gap",
      { $expression: "extra" },
    ]);
    expect(element.conditionalAttributes).toEqual([
      { condition: "wide", attributes: { class: "card--wide u-wide" } },
      { condition: "!wide", attributes: { class: "card--narrow" } },
    ]);
    // A taken class of a utility extension is no selector of the element.
    expect(application.component.selectorClasses?.get(element)).toEqual([
      "card",
    ]);
  });

  it("passes the taken classes through the extension's class list function, a conditional entry's included", () => {
    const merge = { importSource: "class-merge", name: "merge" };
    const { application, element } = apply(card, [
      claiming(true, { classListFunction: merge }),
    ]);
    expect([
      ...application.component.classListFunctions!.get(element)!.classes,
    ]).toEqual(["u-pad", "u-gap", "u-wide"]);
    // Without a claim the same classes are the author's and stay outside.
    const unclaimed = apply(card, [
      claiming(true, {
        classListFunction: merge,
        claimLiteralClasses: undefined,
      }),
    ]);
    expect(unclaimed.application.component.classListFunctions).toBeUndefined();
  });

  it("takes the classes out of the class list when they are not rendered, and writes an entry's style as the rule of its remaining class", () => {
    const { application, element } = apply(card, [claiming(false)]);
    expect(element.attributes?.class).toEqual([
      "card",
      { $expression: "extra" },
    ]);
    expect(element.conditionalAttributes).toEqual([
      {
        condition: "wide",
        attributes: { class: ["card--wide"], style: { color: "red" } },
      },
      { condition: "!wide", attributes: { class: "card--narrow" } },
    ]);
    expect(application.elementClasses?.[0]).toMatchObject({
      classes: ["card"],
      selectorClasses: ["card"],
      conditional: [
        { condition: "wide", classes: ["card--wide"] },
        { condition: "!wide", classes: ["card--narrow"] },
      ],
    });
  });

  it("removes a class attribute and an entry left with nothing", () => {
    const { element } = apply(
      template({
        attributes: { class: "u-pad", id: "card" },
        conditionalAttributes: [
          { condition: "wide", attributes: { class: "u-wide" } },
        ],
      }),
      [
        claiming(false, {
          claimLiteralClasses: (element) => ({
            classes: normalizeClassList(element.attributes?.class),
            conditional: [{ index: 0, classes: ["u-wide"] }],
            rendered: false,
          }),
        }),
      ],
    );
    expect(element.attributes).toEqual({ id: "card" });
    expect(element.conditionalAttributes).toEqual([]);
  });

  it("passes an entry's style to the extension's component css, with the styles it contributed", () => {
    const seen: unknown[] = [];
    apply(card, [
      claiming(false, {
        contributeComponentCss: (styles) => {
          seen.push(...styles);
          return undefined;
        },
      }),
    ]);
    expect(seen).toEqual([{ color: "red" }]);
  });

  it("marks an entry whose style no class of it is left to carry", () => {
    const { application, element } = apply(
      template({
        attributes: { class: "card" },
        conditionalAttributes: [
          {
            condition: "wide",
            attributes: { class: "u-wide u-tall", title: "Wide" },
          },
        ],
      }),
      [claiming(false)],
    );
    const entry = element.conditionalAttributes?.[0];
    expect(entry).toEqual({
      condition: "wide",
      attributes: {
        title: "Wide",
        "data-jte-card-0": "Card",
        style: { color: "red" },
      },
    });
    expect(application.component.conditionalRuleSelectors?.get(entry!)).toBe(
      '[data-jte-card-0="Card"]',
    );
  });

  it("marks an entry whose own style is left without a class to carry it", () => {
    const { application, element } = apply(
      template({
        attributes: { class: "card" },
        conditionalAttributes: [
          {
            condition: "wide",
            attributes: { class: "u-wide", style: { color: "blue" } },
          },
        ],
      }),
      [claiming(false)],
    );
    // The taken classes' rule first, the entry's own style over it.
    const entry = element.conditionalAttributes?.[0];
    expect(entry).toEqual({
      condition: "wide",
      attributes: { "data-jte-card-0": "Card", style: { color: "blue" } },
    });
    expect(application.component.conditionalRuleSelectors?.get(entry!)).toBe(
      '[data-jte-card-0="Card"]',
    );
  });

  it("is an error for two entries that hang different styles on one class under different conditions", () => {
    const entries = (second: {
      condition: string;
      classes: string;
    }): Template =>
      template({
        attributes: { class: "card" },
        conditionalAttributes: [
          { condition: "wide", attributes: { class: "on u-wide" } },
          {
            condition: second.condition,
            attributes: { class: second.classes },
          },
        ],
      });
    // Each entry's style is its taken classes, so two entries differ.
    const styled = claiming(false, {
      claimLiteralClasses: (element) => ({
        classes: [],
        conditional: (element.conditionalAttributes ?? []).map(
          (entry, index) => {
            const classes = normalizeClassList(entry.attributes.class).filter(
              isOwn,
            );
            return { index, classes, style: { content: classes.join(" ") } };
          },
        ),
        rendered: false,
      }),
    });
    expect(() =>
      apply(entries({ condition: "!wide", classes: "on u-tall" }), [styled]),
    ).toThrow(
      /The conditionalAttributes entries for 'wide' \(conditionalAttributes\[0\]\) and for '!wide' both turn on the class 'on', and 'utilities' writes the classes it takes from each \(here 'u-tall'\) as the rule of that class, so either condition would apply both entries' styles\. Give each entry a class of its own, or write the conditions as arms of the node's variants/,
    );
    // The same condition, the same style, or a class of its own each.
    expect(() =>
      apply(entries({ condition: "wide", classes: "on u-tall" }), [styled]),
    ).not.toThrow();
    expect(() =>
      apply(entries({ condition: "!wide", classes: "on u-wide" }), [styled]),
    ).not.toThrow();
    expect(() =>
      apply(entries({ condition: "!wide", classes: "off u-tall" }), [styled]),
    ).not.toThrow();
  });

  it("adds a path below the element to an error an extension records with one", () => {
    expect(() =>
      apply(card, [
        claiming(true, {
          claimLiteralClasses: (_element, context) => {
            context.error?.("about the entry", "conditionalAttributes[1]");
            return undefined;
          },
        }),
      ]),
    ).toThrow(/about the entry.*children\[0\]\.conditionalAttributes\[1\]/s);
  });

  it("is an error for a class another extension gives the element, on the element or on an arm", () => {
    const naming = (name: string): StylingExtension => ({
      key: "naming",
      kind: "styling",
      classKind: "semantic",
      contributeClasses: () => [name],
    });
    for (const rendered of [true, false]) {
      expect(() => apply(card, [naming("u-pad"), claiming(rendered)])).toThrow(
        /The class 'u-pad' is written on the node and taken by 'utilities' as a class of its own, and 'naming' gives the node a class of the same name/,
      );
    }
    expect(() => apply(card, [naming("card"), claiming(true)])).not.toThrow();
  });

  it("is an error for a class two extensions take", () => {
    expect(() =>
      apply(card, [claiming(true), { ...claiming(true), key: "others" }]),
    ).toThrow(
      /The class 'u-pad' is taken by 'utilities' and by 'others' as a class of their own/,
    );
  });

  it("ignores a class the claim names that the element does not hold", () => {
    const { element } = apply(card, [
      claiming(false, {
        claimLiteralClasses: () => ({ classes: ["missing"], rendered: false }),
      }),
    ]);
    expect(normalizeClassList(element.attributes?.class)).toEqual([
      "u-pad",
      "card",
      "u-gap",
    ]);
  });
});
