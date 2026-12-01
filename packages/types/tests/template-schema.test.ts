import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import Ajv from "ajv";
import { createGenerator } from "ts-json-schema-generator";
import { describe, expect, it } from "vitest";

const packageDirectory = fileURLToPath(new URL("..", import.meta.url));

const committedSchema = JSON.parse(
  readFileSync(
    join(packageDirectory, "schema", "template.schema.json"),
    "utf8",
  ),
);

const validateTemplate = new Ajv({ allErrors: true }).compile(committedSchema);

describe("template.schema.json", () => {
  it("matches a fresh generation from the types (no drift)", () => {
    const freshSchema = createGenerator({
      path: join(packageDirectory, "src", "index.ts"),
      tsconfig: join(packageDirectory, "tsconfig.json"),
      type: "Template",
      additionalProperties: false,
    }).createSchema("Template");
    expect(committedSchema).toEqual(JSON.parse(JSON.stringify(freshSchema)));
  });

  it("accepts a component-rooted template", () => {
    const template = {
      type: "component",
      name: "Button",
      props: { label: { type: "string", required: true } },
      children: [
        {
          type: "element",
          tag: "button",
          attributes: { class: ["button"], disabled: false },
          events: [{ name: "click", handler: "handleClick" }],
          children: [{ type: "text", expression: "label" }],
        },
      ],
    };
    expect(validateTemplate(template)).toBe(true);
  });

  it("accepts a bare node array", () => {
    const template = [
      {
        type: "element",
        tag: "img",
        attributes: {
          alt: "Avatar",
          width: 48,
          src: { $expression: "props.avatarUrl" },
        },
      },
    ];
    expect(validateTemplate(template)).toBe(true);
  });

  it("rejects unknown node types", () => {
    expect(validateTemplate([{ type: "banner" }])).toBe(false);
  });

  it("accepts the constrained $expression forms on class and style", () => {
    expect(
      validateTemplate([
        {
          type: "element",
          tag: "div",
          attributes: {
            class: ["card", { $expression: "className" }],
            style: {
              color: "blue",
              "--badge-size": { $expression: "size + 'rem'" },
            },
          },
        },
        {
          type: "element",
          tag: "div",
          attributes: {
            class: { $expression: "className" },
            style: { $expression: "computeStyleVariables(props)" },
          },
        },
      ]),
    ).toBe(true);
  });

  it("rejects $expression values inside nested selector blocks", () => {
    expect(
      validateTemplate([
        {
          type: "element",
          tag: "div",
          attributes: {
            style: {
              ":hover": { color: { $expression: "props.hoverColor" } },
            },
          },
        },
      ]),
    ).toBe(false);
  });

  it("accepts a whole-object style expression beside static and nested keys", () => {
    expect(
      validateTemplate([
        {
          type: "element",
          tag: "div",
          attributes: {
            style: {
              $expression: "computeStyleVariables(props)",
              color: "blue",
              "@media (max-width: 768px)": { color: "red" },
            },
          },
        },
      ]),
    ).toBe(true);
  });

  it("accepts a boolean scopeRequired on a slot and rejects any other value", () => {
    const slot = {
      type: "slot",
      name: "trigger",
      exposes: { triggerProps: "api.getTriggerProps()" },
      scopeRequired: true,
    };
    expect(validateTemplate([slot])).toBe(true);
    expect(validateTemplate([{ ...slot, scopeRequired: "yes" }])).toBe(false);
  });

  it("accepts a component description and rejects one that is not a string", () => {
    const template = {
      type: "component",
      name: "Badge",
      description: "A short label.\n\nSet beside a heading.",
      children: [],
    };
    expect(validateTemplate(template)).toBe(true);
    expect(validateTemplate({ ...template, description: 42 })).toBe(false);
  });

  it("accepts a documented default and rejects one beside a default or not a non-empty string", () => {
    const withProps = (props: Record<string, unknown>) => ({
      type: "component",
      name: "Callout",
      props,
      children: [],
    });
    expect(
      validateTemplate(
        withProps({
          side: { type: "'start' | 'end'", documentedDefault: "'start'" },
          tone: { type: "string", default: "neutral" },
        }),
      ),
    ).toBe(true);
    expect(
      validateTemplate(
        withProps({
          side: {
            type: "string",
            default: "start",
            documentedDefault: "'start'",
          },
        }),
      ),
    ).toBe(false);
    expect(
      validateTemplate(
        withProps({ open: { type: "boolean", documentedDefault: false } }),
      ),
    ).toBe(false);
    expect(
      validateTemplate(
        withProps({ open: { type: "boolean", documentedDefault: "" } }),
      ),
    ).toBe(false);
  });

  it("accepts an element's variants and rejects a malformed one", () => {
    const withVariants = (variants: unknown) => ({
      type: "component",
      name: "Button",
      children: [{ type: "element", tag: "button", variants }],
    });
    expect(
      validateTemplate(
        withVariants([
          {
            prop: "size",
            values: {
              small: {},
              large: {
                modifier: "big",
                class: ["roomy"],
                style: { fontSize: "2rem", ":hover": { color: "red" } },
                extensions: { tailwind: { classes: "px-6" } },
              },
            },
          },
          {
            condition: "disabled",
            state: "disabled",
            class: "off",
            otherwise: { class: "on", style: { cursor: "pointer" } },
          },
        ]),
      ),
    ).toBe(true);
    expect(validateTemplate(withVariants([]))).toBe(true);
    const rejected: unknown[] = [
      { prop: "size", values: {} },
      [{}],
      [{ prop: "size" }],
      [{ class: "off" }],
      [{ condition: "disabled", prop: "size", values: {} }],
      [{ prop: "size", values: {}, otherwise: {} }],
      [{ condition: "disabled", attributes: { class: "off" } }],
      [{ condition: "disabled", otherwise: { otherwise: {} } }],
      [{ prop: "size", values: { large: { classes: "big" } } }],
      [{ prop: "size", values: { large: "big" } }],
      [{ condition: "disabled", class: [{ $expression: "tone" }] }],
      [{ condition: "disabled", style: { $expression: "styles" } }],
      [{ condition: "disabled", style: { color: { $expression: "tone" } } }],
      [{ condition: "disabled", modifier: 1 }],
    ];
    for (const variants of rejected) {
      expect(
        validateTemplate(withVariants(variants)),
        JSON.stringify(variants),
      ).toBe(false);
    }
    expect(
      validateTemplate({
        type: "component",
        name: "Button",
        children: [{ type: "fragment", variants: [], children: [] }],
      }),
    ).toBe(false);
  });

  it("accepts an element's naming and rejects a malformed one", () => {
    const withNaming = (naming: unknown) => ({
      type: "component",
      name: "Card",
      children: [{ type: "element", tag: "div", naming }],
    });
    expect(
      validateTemplate(
        withNaming({
          component: "Card",
          part: "title",
          modifiers: ["large"],
          states: ["open"],
        }),
      ),
    ).toBe(true);
    expect(validateTemplate(withNaming({}))).toBe(true);
    expect(validateTemplate(withNaming(false))).toBe(true);
    expect(validateTemplate(withNaming(true))).toBe(false);
    expect(validateTemplate(withNaming({ block: "card" }))).toBe(false);
    expect(validateTemplate(withNaming({ element: "title" }))).toBe(false);
    expect(validateTemplate(withNaming("card"))).toBe(false);
    expect(validateTemplate(withNaming({ modifier: "large" }))).toBe(false);
    expect(validateTemplate(withNaming({ modifiers: "large" }))).toBe(false);
    expect(validateTemplate(withNaming({ states: [1] }))).toBe(false);
    expect(
      validateTemplate({
        type: "component",
        name: "Card",
        children: [
          { type: "fragment", naming: { part: "card" }, children: [] },
        ],
      }),
    ).toBe(false);
  });
});
