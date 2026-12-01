import { process } from "@js-template-engine/core";
import type {
  ElementNode,
  Template,
  TemplateNode,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import {
  isConditionalMarker,
  readEngineAnnotation,
} from "../src/engine-annotations";
import { importHtml } from "../src/import-html";
import { readPlaceholder, splitText } from "../src/placeholders";

const options = {
  convention: "none",
  whitespace: "preserve",
  engineAnnotations: true,
} as const;

/** The html output of a template, imported and rendered again. */
function roundTrip(template: Template): { first: string; second: string } {
  const first = process(template).files[0].content;
  const imported = importHtml(first, { ...options, name: "Component" });
  return { first, second: process(imported.template).files[0].content };
}

const childrenOf = (html: string) =>
  importHtml(html, options).template.children;

describe("placeholders", () => {
  it("reads an expression that holds closing braces", () => {
    expect(readPlaceholder("{{ open ? '}}' : `${count}}` }} rest", 0)).toEqual({
      expression: "open ? '}}' : `${count}}`",
      end: 31,
    });
    expect(
      readPlaceholder("{{ JSON.stringify({ nested: { count }}) }}", 0)
        ?.expression,
    ).toBe("JSON.stringify({ nested: { count }})");
  });

  it("splits text into static and dynamic nodes", () => {
    expect(splitText("Hi {{ name }}, {{ count }} new")).toEqual([
      { type: "text", content: "Hi " },
      { type: "text", expression: "name" },
      { type: "text", content: ", " },
      { type: "text", expression: "count" },
      { type: "text", content: " new" },
    ]);
    expect(splitText("{{ }} {{unspaced}}")).toEqual([
      { type: "text", content: "{{ }} {{unspaced}}" },
    ]);
  });

  it("reads placeholders in attributes, class and style", () => {
    const [element] = childrenOf(
      '<a class="link {{ tone }}" href="{{ url }}" title="see {{ url }}" style="margin: 0; {{ extra }}; color: {{ color }}">x</a>',
    ) as ElementNode[];
    expect(element.attributes).toEqual({
      class: ["link", { $expression: "tone" }],
      href: { $expression: "url" },
      // Only a whole value is a binding.
      title: "see {{ url }}",
      style: {
        $expression: "extra",
        color: { $expression: "color" },
        margin: "0",
      },
    });
  });

  it("leaves out a plain declaration a bound style written before it could override, and says so", () => {
    const result = importHtml(
      '<a style="{{ extra }}; color: {{ color }}; margin: 0">x</a>',
      options,
    );
    const [element] = result.template.children as ElementNode[];
    expect(element.attributes?.style).toEqual({
      $expression: "extra",
      color: { $expression: "color" },
    });
    const entries = result.report.entries.filter((entry) =>
      entry.message.startsWith("The style attribute"),
    );
    expect(entries).toEqual([
      expect.objectContaining({
        kind: "left",
        topic: "styles",
        message: expect.stringContaining(
          "The style attribute is left out of the template: style=\"{{ extra }}; color: {{ color }}; margin: 0\". 'margin: 0' comes after a bound declaration it could override",
        ),
      }),
    ]);
    expect(result.report.styleAttributes).toEqual({ written: 0, left: 1 });
  });

  it("reads them as text unless engineAnnotations is on", () => {
    const [paragraph] = importHtml("<!-- if: a --><p>{{ a }}</p><!-- /if -->", {
      convention: "none",
    }).template.children.filter((child) => child.type === "element");
    expect(paragraph).toMatchObject({
      children: [{ type: "text", content: "{{ a }}" }],
    });
  });
});

describe("comment grammar", () => {
  it.each([
    ["if: a ? b : c", { kind: "if", condition: "a ? b : c" }],
    ["else if: x > 1", { kind: "else-if", condition: "x > 1" }],
    ["for: user in users", { kind: "for", item: "user", items: "users" }],
    [
      "for: user, i in list.filter((u) => u.in) (key: user.id)",
      {
        kind: "for",
        item: "user",
        index: "i",
        items: "list.filter((u) => u.in)",
        key: "user.id",
      },
    ],
    ["slot", { kind: "slot" }],
    ["slot: icon", { kind: "slot", name: "icon" }],
    [
      "slot (exposes api = dialog.api, row = rows[i])",
      { kind: "slot", exposes: { api: "dialog.api", row: "rows[i]" } },
    ],
    [
      "slot: actions (scope: row, i)",
      { kind: "slot", name: "actions", scope: ["row", "i"] },
    ],
    [
      'component: Select.Root size="48" open (scope: api)',
      {
        kind: "component",
        tag: "Select.Root",
        attributes: [{ name: "size", value: "48" }, { name: "open" }],
        scope: ["api"],
      },
    ],
    [
      'tag: as ?? "div" (default: div)',
      { kind: "tag", expression: 'as ?? "div"', default: "div" },
    ],
    ["spread: api.props", { kind: "spread", expression: "api.props" }],
    [
      "property indeterminate: isMixed",
      { kind: "property", name: "indeterminate", value: "isMixed" },
    ],
    ["on click: save", { kind: "event", name: "click", handler: "save" }],
    [
      "on keydown (enter, prevent): () => go(1)",
      {
        kind: "event",
        name: "keydown",
        modifiers: ["enter", "prevent"],
        handler: "() => go(1)",
      },
    ],
    [
      'if a ? b : c: class="x--y" style="color: red; margin: 0"',
      {
        kind: "conditional-attributes",
        condition: "a ? b : c",
        attributes: [
          { name: "class", value: "x--y" },
          { name: "style", value: "color: red; margin: 0" },
        ],
      },
    ],
    [
      "if locked: disabled",
      {
        kind: "conditional-attributes",
        condition: "locked",
        attributes: [{ name: "disabled" }],
      },
    ],
  ])("reads %s", (text, annotation) => {
    expect(readEngineAnnotation(text)).toEqual(annotation);
  });

  it.each(["a note", "if only", "for: in users", "component: lower", "slots"])(
    'leaves "%s" a comment',
    (text) => {
      expect(readEngineAnnotation(text)).toBeUndefined();
    },
  );
});

describe("the engine's html output, read back", () => {
  it("reads conditionals, iterations and slots as their nodes", () => {
    const html = process({
      type: "component",
      name: "List",
      children: [
        {
          type: "conditional",
          conditions: [
            {
              statement: "if",
              condition: "items.length > 0",
              children: [
                {
                  type: "element",
                  tag: "ul",
                  children: [
                    {
                      type: "iteration",
                      items: "items",
                      item: "item",
                      index: "i",
                      key: "item.id",
                      children: [
                        {
                          type: "element",
                          tag: "li",
                          children: [
                            { type: "text", expression: "item.label" },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            {
              statement: "else-if",
              condition: "loading",
              children: [{ type: "text", content: "Loading" }],
            },
            {
              statement: "else",
              children: [
                {
                  type: "slot",
                  name: "empty",
                  fallback: [{ type: "text", content: "Nothing" }],
                },
              ],
            },
          ],
        },
        { type: "slot" },
      ],
    }).files[0].content;
    expect(childrenOf(html)).toEqual([
      {
        type: "conditional",
        conditions: [
          {
            statement: "if",
            condition: "items.length > 0",
            children: [
              {
                type: "element",
                tag: "ul",
                children: [
                  {
                    type: "iteration",
                    items: "items",
                    item: "item",
                    index: "i",
                    key: "item.id",
                    children: [
                      {
                        type: "element",
                        tag: "li",
                        children: [{ type: "text", expression: "item.label" }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            statement: "else-if",
            condition: "loading",
            children: [{ type: "text", content: "Loading" }],
          },
          {
            statement: "else",
            children: [
              {
                type: "slot",
                name: "empty",
                fallback: [{ type: "text", content: "Nothing" }],
              },
            ],
          },
        ],
      },
      { type: "slot" },
    ]);
  });

  it("reads the comments before an element onto it", () => {
    const [button] = childrenOf(
      '<!-- tag: as (default: button) --><!-- passthrough: the consumer\'s other attributes, class and style apply here --><!-- spread: api.props --><!-- if size === \'lg\': class="btn--lg" style="padding: 1rem" --><!-- if locked: disabled --><!-- on click (once): save --><button class="btn">Save</button>',
    ) as ElementNode[];
    expect(button).toEqual({
      type: "element",
      tag: { $expression: "as", default: "button" },
      passthrough: true,
      attributes: {
        class: "btn",
        disabled: { $expression: "locked" },
        $spread: { $expression: "api.props" },
      },
      conditionalAttributes: [
        {
          condition: "size === 'lg'",
          attributes: { class: "btn--lg", style: { padding: "1rem" } },
        },
      ],
      events: [{ name: "click", handler: "save", modifiers: ["once"] }],
      children: [{ type: "text", content: "Save" }],
    });
  });

  it("reads a bound boolean only where the element has the attribute", () => {
    const [div] = childrenOf(
      "<!-- if locked: disabled --><div>x</div>",
    ) as ElementNode[];
    expect(div.conditionalAttributes).toEqual([
      { condition: "locked", attributes: { disabled: true } },
    ]);
    expect(div.attributes).toBeUndefined();
  });

  it("reads a component reference with its content and named slots", () => {
    const [dialog] = childrenOf(
      '<!-- component: Dialog open="{{ isOpen }}" modal (scope: api) --><p>Body</p><!-- slot: footer (scope: close) --><button>Ok</button><!-- /slot --><!-- /component -->',
    ) as ElementNode[];
    expect(dialog).toEqual({
      type: "element",
      tag: "Dialog",
      attributes: { open: { $expression: "isOpen" }, modal: true },
      slotScope: ["api"],
      children: [
        {
          type: "element",
          tag: "p",
          children: [{ type: "text", content: "Body" }],
        },
      ],
      slots: {
        footer: {
          content: [
            {
              type: "element",
              tag: "button",
              children: [{ type: "text", content: "Ok" }],
            },
          ],
          slotScope: ["close"],
        },
      },
    });
  });

  it("reads a component reference with nothing projected as standing alone", () => {
    expect(childrenOf('<!-- component: Icon name="x" --><p>after</p>')).toEqual(
      [
        { type: "element", tag: "Icon", attributes: { name: "x" } },
        {
          type: "element",
          tag: "p",
          children: [{ type: "text", content: "after" }],
        },
      ],
    );
  });

  it("lists a named slot block inside a component reference as a guess", () => {
    const result = importHtml(
      "<!-- component: Card --><!-- slot: title -->T<!-- /slot --><!-- /component -->",
      options,
    );
    expect((result.template.children[0] as ElementNode).slots).toEqual({
      title: [{ type: "text", content: "T" }],
    });
    expect(result.report.entries).toContainEqual(
      expect.objectContaining({ kind: "guessed", topic: "annotation" }),
    );
  });

  it("keeps what it cannot read exactly as a comment, and lists it", () => {
    const result = importHtml(
      "<!-- if: open --><p>never closed</p><!-- /for --><!-- on click: go -->text<!-- passthrough: the consumer's aria-* attributes apply here --><input>",
      options,
    );
    expect(
      result.template.children
        .filter((child) => child.type === "comment")
        .map((child) => (child as { content: string }).content),
    ).toEqual([
      "if: open",
      "/for",
      "on click: go",
      "passthrough: the consumer's aria-* attributes apply here",
    ]);
    expect(
      result.report.entries.filter(
        (entry) => entry.topic === "annotation" && entry.kind === "left",
      ),
    ).toHaveLength(4);
  });

  it("reads declared ids and derived values from the head", () => {
    const { template, report } = importHtml(
      "<!-- listId = 'combo-list-1' (an id per instance) -->\n<!-- inputId = id ?? 'combo-input-1' (an id per instance) -->\n<!-- active = open ? listId : undefined -->\n<input id=\"combo-input-1\" aria-controls=\"combo-list-1\">",
      options,
    );
    expect(template.ids).toEqual({
      listId: "combo-list",
      inputId: { prefix: "combo-input", prop: "id" },
    });
    expect(template.props).toEqual({ id: { type: "string" } });
    expect(template.derived).toEqual({ active: "open ? listId : undefined" });
    expect(template.children).toHaveLength(1);
    expect(report.entries.filter((entry) => entry.topic === "id")).toHaveLength(
      2,
    );
  });

  it.each([
    [
      "a conditional attribute and events",
      {
        type: "element",
        tag: "button",
        attributes: {
          class: "btn",
          type: "button",
          disabled: { $expression: "busy" },
        },
        conditionalAttributes: [
          { condition: "primary", attributes: { class: "btn--primary" } },
        ],
        events: [{ name: "click", handler: "save" }],
        children: [
          { type: "slot", fallback: [{ type: "text", content: "Save" }] },
        ],
      },
    ],
    [
      "a slot without a fallback before one with a fallback",
      {
        type: "fragment",
        children: [
          { type: "slot", name: "first" },
          {
            type: "slot",
            name: "second",
            fallback: [{ type: "text", content: "x" }],
          },
        ],
      },
    ],
    [
      "a component reference holding a slot",
      {
        type: "element",
        tag: "Field",
        attributes: { label: { $expression: "label" } },
        children: [{ type: "slot", name: "suffix" }],
        slots: { suffix: [{ type: "slot", name: "suffix" }] },
      },
    ],
    [
      "a table",
      {
        type: "element",
        tag: "table",
        children: [
          {
            type: "element",
            tag: "tbody",
            children: [
              {
                type: "iteration",
                items: "rows",
                item: "row",
                children: [
                  {
                    type: "element",
                    tag: "tr",
                    children: [
                      {
                        type: "element",
                        tag: "td",
                        children: [{ type: "text", expression: "row.name" }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    [
      "text with special characters",
      {
        type: "element",
        tag: "p",
        attributes: { title: 'a "b" <c> & d' },
        children: [
          { type: "text", content: 'x < y && y > z -- "q"' },
          { type: "comment", content: "a --> b" },
        ],
      },
    ],
    [
      "a textarea and a pre",
      {
        type: "fragment",
        children: [
          {
            type: "element",
            tag: "textarea",
            attributes: { defaultValue: "\n two\nlines " },
          },
          {
            type: "element",
            tag: "pre",
            children: [{ type: "text", content: " a\n  b" }],
          },
        ],
      },
    ],
  ] as unknown as Array<[string, TemplateNode]>)(
    "renders %s back to the same html",
    (_, node) => {
      const { first, second } = roundTrip([node]);
      expect(second).toBe(first);
    },
  );
});

describe("generated markers", () => {
  it("knows a conditional entry's marker by its attribute and value", () => {
    expect(isConditionalMarker("data-jte-badge-0", "Badge")).toBe(true);
    expect(isConditionalMarker("data-jte-card-item-12", "CardItem")).toBe(true);
    expect(isConditionalMarker("data-jte-card_2d_item-0", "Card-Item")).toBe(
      true,
    );
    expect(isConditionalMarker("data-jte-card_20_item-0", "Card_20_Item")).toBe(
      true,
    );
    expect(isConditionalMarker("data-jte-component-0", "Component")).toBe(true);
    expect(isConditionalMarker("data-jte-badge-0", "Button")).toBe(false);
    expect(isConditionalMarker("data-jte-badge-01", "Badge")).toBe(false);
    expect(isConditionalMarker("data-jte-node", "Badge-0")).toBe(false);
    expect(isConditionalMarker("data-badge-0", "Badge")).toBe(false);
  });

  const css = [
    '[data-jte-node="Badge-0"] { display: inline-flex; }',
    '[data-jte-badge-0="Badge"] { color: #fff; }',
    '[data-jte-badge-1="Badge"] { cursor: pointer; }',
    '@media (hover: hover) { [data-jte-badge-1="Badge"]:hover { opacity: 80%; } }',
  ].join("\n\n");
  const html =
    `<style>\n${css}\n</style>\n\n` +
    `<!-- if variant === 'default': data-jte-badge-0="Badge" style="color: #fff" -->` +
    `<!-- if interactive: data-jte-badge-1="Badge" -->` +
    `<span data-jte-node="Badge-0">New</span>`;

  it("reads a conditional entry's marker and its rule back into the entry's style, inline", () => {
    const result = importHtml(html, {
      ...options,
      name: "Badge",
      styles: "inline",
    });
    const root = result.template.children[0] as ElementNode;
    expect(root.conditionalAttributes).toEqual([
      {
        condition: "variant === 'default'",
        attributes: { style: { color: "#fff" } },
      },
      {
        condition: "interactive",
        attributes: {
          style: {
            cursor: "pointer",
            "@media (hover: hover)": { ":hover": { opacity: "80%" } },
          },
        },
      },
    ]);
    // A build sets the markers again, each under its condition, and keys
    // the rules on them as the input did.
    const built = process(result.template).files[0].content;
    expect(built).toContain('[data-jte-badge-0="Badge"] {\n  color: #fff;\n}');
    expect(built).toContain('[data-jte-badge-1="Badge"]:hover');
    expect(built).toContain(
      `<!-- if variant === 'default': data-jte-badge-0="Badge" style="color: #fff" --><!-- if interactive: data-jte-badge-1="Badge" -->`,
    );
    expect(result.report.entries).toContainEqual(
      expect.objectContaining({
        kind: "inferred",
        topic: "styles",
        path: "children[0].conditionalAttributes[0]",
        message: expect.stringContaining(
          "the rule keyed on it is read back as the entry's style",
        ),
      }),
    );
  });

  it("keeps a conditional entry's marker as a literal attribute beside a sibling stylesheet", () => {
    const result = importHtml(html, {
      ...options,
      name: "Badge",
      styles: "sibling",
    });
    const root = result.template.children[0] as ElementNode;
    expect(root.conditionalAttributes).toEqual([
      {
        condition: "variant === 'default'",
        attributes: { "data-jte-badge-0": "Badge" },
      },
      {
        condition: "interactive",
        attributes: { "data-jte-badge-1": "Badge" },
      },
    ]);
    // The rules keyed on the markers still apply, under the condition.
    expect(result.stylesheet).toContain('[data-jte-badge-1="Badge"]:hover');
    expect(result.report.entries).toContainEqual(
      expect.objectContaining({
        kind: "left",
        topic: "styles",
        path: "children[0].conditionalAttributes[0]",
        message: expect.stringContaining(
          'sets data-jte-badge-0="Badge", the marker the engine generates',
        ),
      }),
    );
  });

  it("keeps a marker as written where reading its rule back is not sure", () => {
    const literal = (markup: string, styles: string) => {
      const result = importHtml(`<style>\n${styles}\n</style>\n\n${markup}`, {
        ...options,
        name: "Badge",
        styles: "inline",
      });
      const root = result.template.children[0] as ElementNode;
      return { result, root };
    };
    // A selector tests the marker another way: it stays, rule and all.
    const presence = literal(
      `<!-- if open: data-jte-badge-0="Badge" --><span></span>`,
      '[data-jte-badge-0="Badge"] { color: red; }\n[data-jte-badge-0] { cursor: pointer; }',
    );
    expect(presence.root.conditionalAttributes).toEqual([
      { condition: "open", attributes: { "data-jte-badge-0": "Badge" } },
    ]);
    // Two entries set one marker: neither is read back.
    const shared = literal(
      `<!-- if open: data-jte-badge-0="Badge" --><!-- if wide: data-jte-badge-0="Badge" --><span></span>`,
      '[data-jte-badge-0="Badge"] { color: red; }',
    );
    expect(shared.root.conditionalAttributes).toEqual([
      { condition: "open", attributes: { "data-jte-badge-0": "Badge" } },
      { condition: "wide", attributes: { "data-jte-badge-0": "Badge" } },
    ]);
    // A build would number the entry's marker otherwise, so the rule would
    // no longer apply: the check finds it, the marker stays and the
    // stylesheet is kept whole in the component.
    const renumbered = literal(
      `<!-- if open: data-jte-badge-1="Badge" --><span></span>`,
      '[data-jte-badge-1="Badge"] { color: red; }',
    );
    expect(renumbered.root.conditionalAttributes).toEqual([
      { condition: "open", attributes: { "data-jte-badge-1": "Badge" } },
    ]);
    expect(process(renumbered.result.template).files[0].content).toContain(
      '[data-jte-badge-1="Badge"] { color: red; }',
    );
    // A rule whose subject is another element, keyed on the marker, is
    // not the entry's style: read back, the entry would have none and a
    // build would set no marker, so the check refuses it and the marker
    // stays with its rule.
    const child = literal(
      `<!-- if open: data-jte-badge-0="Badge" --><span><i class="icon"></i></span>`,
      '[data-jte-badge-0="Badge"] > .icon { color: red; }',
    );
    expect(child.root.conditionalAttributes).toEqual([
      { condition: "open", attributes: { "data-jte-badge-0": "Badge" } },
    ]);
    expect(child.result.template.style).toBe(
      '[data-jte-badge-0="Badge"] > .icon { color: red; }',
    );
    for (const { result } of [presence, shared, renumbered, child]) {
      expect(result.report.entries).toContainEqual(
        expect.objectContaining({
          kind: "left",
          message: expect.stringContaining(
            "The rule could not be read back as the entry's style",
          ),
        }),
      );
    }
  });

  it("leaves out a previewed style no rule is keyed on, and says so", () => {
    const result = importHtml(
      `<!-- if open: data-jte-panel-0="Panel" style="color: red" --><div></div>`,
      { ...options, name: "Panel" },
    );
    const root = result.template.children[0] as ElementNode;
    expect(root.conditionalAttributes).toEqual([
      { condition: "open", attributes: { "data-jte-panel-0": "Panel" } },
    ]);
    expect(result.report.entries).toContainEqual(
      expect.objectContaining({
        kind: "left",
        message: expect.stringContaining("has no rule keyed on it"),
      }),
    );
  });

  it("keeps a marker another component's name does not explain as an ordinary attribute", () => {
    const result = importHtml(
      `<!-- if open: data-jte-panel-0="Badge" style="color: red" class="open" --><div></div>`,
      { ...options, name: "Panel" },
    );
    const root = result.template.children[0] as ElementNode;
    expect(root.conditionalAttributes).toEqual([
      {
        condition: "open",
        attributes: {
          "data-jte-panel-0": "Badge",
          style: { color: "red" },
          class: "open",
        },
      },
    ]);
  });

  it("reads a marker attribute as an ordinary attribute without engineAnnotations", () => {
    const result = importHtml(
      `<!-- if open: data-jte-panel-0="Panel" --><div data-jte-panel-1="Panel"></div>`,
      { convention: "none", whitespace: "preserve", name: "Panel" },
    );
    expect(result.template.children[0]).toEqual({
      type: "comment",
      content: 'if open: data-jte-panel-0="Panel"',
    });
    expect((result.template.children[1] as ElementNode).attributes).toEqual({
      "data-jte-panel-1": "Panel",
    });
  });

  it.each([
    ["=", "Badge-0"],
    ["~=", "Badge-0"],
    ["~=", "Card-0 Badge-0"],
  ])(
    "attaches a node marker's rule written with %s to a value of %s",
    (operator, value) => {
      const result = importHtml(`<span data-jte-node="${value}">New</span>`, {
        ...options,
        name: "Badge",
        styles: "inline",
        stylesheet: `[data-jte-node${operator}"Badge-0"] { display: inline-flex; }`,
      });
      expect(result.template.style).toBeUndefined();
      expect((result.template.children[0] as ElementNode).attributes).toEqual({
        style: { display: "inline-flex" },
      });
    },
  );

  it("does not attach a rule whose = test names one token of a token list", () => {
    const result = importHtml(
      `<span data-jte-node="Card-0 Badge-0">New</span>`,
      {
        ...options,
        name: "Badge",
        styles: "inline",
        stylesheet: '[data-jte-node="Badge-0"] { display: inline-flex; }',
      },
    );
    expect(
      (result.template.children[0] as ElementNode).attributes?.style,
    ).toBeUndefined();
  });

  it.each([
    [
      "a token two elements share",
      '<div><span data-jte-node="Card-0 Button-0">a</span><span data-jte-node="Card-1 Button-0">b</span></div>',
      '[data-jte-node~="Card-0"] { margin: 1px; } [data-jte-node~="Card-1"] { margin: 2px; } [data-jte-node~="Button-0"] { color: red; }',
    ],
    [
      "a token one element shares with another's whole mark",
      '<div><span data-jte-node="Card-0 Button-0">a</span><span data-jte-node="Button-0">b</span></div>',
      '[data-jte-node~="Card-0"] { margin: 1px; } [data-jte-node~="Button-0"] { color: red; }',
    ],
  ])(
    "keeps every mark as written where a rule tests %s",
    (_case, html, stylesheet) => {
      const result = importHtml(html, {
        ...options,
        name: "Card",
        styles: "inline",
        stylesheet,
      });
      expect(result.template.style).toBe(stylesheet);
      const spans = (result.template.children[0] as ElementNode)
        .children as ElementNode[];
      expect(spans.map((span) => span.attributes)).toEqual(
        [...html.matchAll(/data-jte-node="([^"]*)"/g)].map((match) => ({
          "data-jte-node": match[1],
        })),
      );
      expect(result.report.entries).toContainEqual(
        expect.objectContaining({
          kind: "left",
          message: expect.stringContaining(
            "[data-jte-node~=\"Button-0\"]' tests the engine's generated attribute",
          ),
        }),
      );
    },
  );
});
