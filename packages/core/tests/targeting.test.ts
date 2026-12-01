import type { TemplateNode } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import {
  conditionalMarker,
  generatedNodeValue,
  hasStatements,
  planTargets,
} from "../src/html/targeting";

describe("generatedNodeValue", () => {
  it("joins the component name and the counter", () => {
    expect(generatedNodeValue("StatGrid", 0)).toBe("StatGrid-0");
    expect(generatedNodeValue("StatGrid", 12)).toBe("StatGrid-12");
  });

  it("keeps the value safe as an attribute value and in a selector", () => {
    expect(generatedNodeValue('My "Card"', 1)).toBe("My_20__22_Card_22_-1");
    expect(generatedNodeValue("Card.Header", 0)).toBe("Card_2e_Header-0");
    expect(generatedNodeValue("Card Header", 0)).not.toBe(
      generatedNodeValue("Card.Header", 0),
    );
    expect(generatedNodeValue("Kort\u{1F600}", 0)).toBe("Kort_1f600_-0");
    expect(generatedNodeValue("", 0)).toBe("Component-0");
  });
});

describe("conditionalMarker", () => {
  it("names the attribute for the component and the entry's counter, and holds the component's name", () => {
    expect(conditionalMarker("Button", 0)).toEqual({
      attribute: "data-jte-button-0",
      value: "Button",
      selector: '[data-jte-button-0="Button"]',
    });
    expect(conditionalMarker("CardItem", 3).attribute).toBe(
      "data-jte-card-item-3",
    );
  });

  it("keeps the attribute names of distinct components apart", () => {
    const names = ["Card", "CardItem", "Card-Item", "Card2", "Card2Item", ""];
    const attributes = names.flatMap((name) =>
      [0, 1, 2].map((index) => conditionalMarker(name, index).attribute),
    );
    expect(new Set(attributes).size).toBe(attributes.length);
    expect(conditionalMarker("Card-Item", 0).attribute).toBe(
      "data-jte-card_2d_item-0",
    );
    expect(conditionalMarker("", 0).attribute).toBe("data-jte-component-0");
  });

  it("writes the value as the node marker writes the name", () => {
    expect(conditionalMarker('My "Card"', 1).value).toBe("My_20__22_Card_22_");
    expect(conditionalMarker('My "Card"', 1).attribute).toBe(
      "data-jte-my_20__22_card_22_-1",
    );
    expect(conditionalMarker("", 0).value).toBe("Component");
  });
});

describe("planTargets", () => {
  it("gives a node whose style holds only a statement at-rule a selector, under every placement", () => {
    const children: TemplateNode[] = [
      {
        type: "element",
        tag: "div",
        attributes: { class: "card", style: { "@apply px-4": true } },
      },
      {
        type: "element",
        tag: "p",
        attributes: { class: "note", style: { "@media print": false } },
      },
    ];
    for (const placement of ["in-file", "separate-file", "inline"]) {
      expect(
        [...planTargets(children, placement).values()].map(
          (target) => target.selector,
        ),
      ).toEqual([".card"]);
    }
  });

  it("binds a style holding a statement at-rule to a stylesheet", () => {
    expect(hasStatements({ color: "red", "@apply px-4": true })).toBe(true);
    expect(hasStatements({ "@include ring": true })).toBe(false);
    expect(hasStatements({ "@media print": { color: "red" } })).toBe(false);
  });

  it("binds nothing for a block at-rule whose value is true", () => {
    const style = {
      "@media print": true,
      "@supports (display: grid)": true,
      "@layer base": true,
      "@keyframes spin": true,
      "@font-face": true,
    };
    expect(hasStatements(style)).toBe(false);
    const children: TemplateNode[] = [
      { type: "element", tag: "div", attributes: { class: "card", style } },
    ];
    for (const placement of ["in-file", "separate-file", "inline"]) {
      expect(planTargets(children, placement).size).toBe(0);
    }
  });

  it("counts a component’s class-less elements under its name", () => {
    const children: TemplateNode[] = [
      { type: "element", tag: "div", attributes: { style: { color: "red" } } },
      {
        type: "element",
        tag: "p",
        attributes: { class: "note", style: { color: "blue" } },
      },
      { type: "element", tag: "em", attributes: { style: { color: "gray" } } },
    ];
    const targets = [
      ...planTargets(
        children,
        "in-file",
        undefined,
        undefined,
        "Note",
      ).values(),
    ];
    expect(targets).toEqual([
      {
        selector: '[data-jte-node~="Note-0"]',
        generatedNodeIndex: 0,
        generatedNodeValue: "Note-0",
      },
      { selector: ".note" },
      {
        selector: '[data-jte-node~="Note-1"]',
        generatedNodeIndex: 1,
        generatedNodeValue: "Note-1",
      },
    ]);
  });
});
