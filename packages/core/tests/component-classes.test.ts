import type { ElementNode, Template } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { componentClassesOf } from "../src/component-classes";
import { createNamingExtension } from "../src/naming-extension";
import { normalizeTemplate } from "../src/normalize";
import { answerSelfCompoundClass } from "../src/self-compound-class";
import type { StylingExtension } from "../src/styling-extensions";

/** A convention joining a part and a modifier with separators. */
const joined = createNamingExtension(
  {
    key: "joined",
    component: "component",
    part: "part",
    modifiers: "modifiers",
  },
  {
    separators: { part: "__", modifier: "--" },
    component: (name) => name.toLowerCase(),
    part: (component, part) => `${component}__${part}`,
    modifier: (base, modifier) => `${base}--${modifier}`,
    state: (_base, state) => `is-${state}`,
  },
);

const utility: StylingExtension = {
  key: "utility",
  kind: "styling",
  classKind: "utility",
  contributeClasses: () => ["p-4"],
  contributeVariantClasses: (_element, arm) =>
    arm.modifier === undefined ? [] : ["m-2"],
};

const template: Template = {
  type: "component",
  name: "Card",
  props: { open: { type: "boolean" } },
  children: [
    {
      type: "element",
      tag: "div",
      naming: {},
      attributes: { class: "js-card" },
      conditionalAttributes: [
        { condition: "busy", attributes: { class: "busy wait" } },
      ],
      variants: [
        { condition: "large", modifier: "large", style: { padding: "2rem" } },
        { condition: "open", state: "open" },
        { condition: "flat", class: "js-card" },
        { condition: "plain", class: "plain", otherwise: {} },
      ],
      children: [{ type: "element", tag: "span" }],
    },
  ],
};

describe("componentClassesOf", () => {
  const component = normalizeTemplate(template, "Card");
  const [card, inner] = componentClassesOf(component, [joined, utility]);

  it("returns the elements of the component it was given, in order", () => {
    const [root] = component.children as ElementNode[];
    expect(card.element).toBe(root);
    expect(inner.element).toBe(root.children?.[0]);
    expect(root.variants).toHaveLength(4);
  });

  it("tells the classes an element always carries from those a rule may be written under", () => {
    expect(card.classes).toEqual(["js-card", "card", "p-4"]);
    expect(card.selectorClasses).toEqual(["js-card", "card"]);
    expect(inner.classes).toEqual(["p-4"]);
    expect(inner.selectorClasses).toEqual([]);
  });

  it("gives each arm its classes and the selector of its rule", () => {
    const [large, open, flat, plain, otherwise] = card.arms;
    expect(large.classes).toEqual(["card--large", "m-2"]);
    expect(large.selectorClasses).toEqual(["card--large"]);
    expect(large.rule).toEqual({
      selector: ".card--large",
      parts: [".card--large"],
      classes: ["card--large"],
    });
    // A state's class is one other nodes share.
    expect(open.rule).toEqual({
      selector: ":where(.js-card).is-open",
      parts: [":where(.js-card)", ".is-open"],
      classes: ["js-card", "is-open"],
    });
    // A class the element always carries is no arm's to turn on.
    expect(flat.rule).toBeUndefined();
    expect(plain.rule?.selector).toBe(".plain");
    expect(otherwise.rule).toEqual({
      selector: ".js-card:where(:not(.plain))",
      parts: [".js-card", ":where(:not(.plain))"],
      classes: ["js-card", "plain"],
    });
  });

  it("gives each conditional entry its classes and the selector of its rule", () => {
    expect(card.conditional).toEqual([
      {
        condition: "busy",
        classes: ["busy", "wait"],
        rule: { selector: ".busy", parts: [".busy"], classes: ["busy"] },
      },
    ]);
  });

  it("carries the naming extension's answer for a self-compound class", () => {
    const readers = card.selfCompoundClasses;
    expect(answerSelfCompoundClass(readers, "card--large", ".card")).toEqual({
      form: "single-class",
      ownerClass: "card",
      className: "card--large",
    });
    expect(answerSelfCompoundClass(readers, "card--large", ".js-card")).toEqual(
      { form: "as-written" },
    );
    expect(answerSelfCompoundClass(readers, "is-open", ".card")).toEqual({
      form: "as-written",
    });
  });

  it("reads a component no styling extension touches", () => {
    const plain = normalizeTemplate(
      [
        {
          type: "element",
          tag: "div",
          attributes: { class: "a b" },
          conditionalAttributes: [
            { condition: "on", attributes: { class: "c" } },
            { condition: "off", attributes: { hidden: true } },
          ],
        },
      ],
      "Plain",
    );
    expect(componentClassesOf(plain, [])).toEqual([
      {
        element: plain.children[0],
        classes: ["a", "b"],
        selectorClasses: ["a", "b"],
        arms: [],
        conditional: [
          {
            condition: "on",
            classes: ["c"],
            rule: { selector: ".c", parts: [".c"], classes: ["c"] },
          },
          { condition: "off", classes: [] },
        ],
      },
    ]);
  });
});
