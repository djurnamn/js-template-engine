import { process } from "@js-template-engine/core";
import prettier from "prettier";
import { describe, expect, it } from "vitest";

import { importHtml } from "../src/import-html";
import { writeTemplateModule } from "../src/write-template-module";

/** Whether Prettier, with its default options, leaves a file's text as it is. */
const unchangedByPrettier = async (
  source: string,
  filepath: string,
): Promise<boolean> => (await prettier.format(source, { filepath })) === source;

const card = importHtml(
  `<article class="media-card media-card--featured promo" data-long="${"x".repeat(90)}">
    <h2 class="media-card__title" style="--gap: 4px; color: red" title="It's &quot;quoted&quot;">Tom &amp; Jerry's</h2>
    <p class="media-card__text">One <b>two</b>\n<i>three</i></p>
    <ul class="a b c d e f g h i j k l m n o p q r s t u v w x y z aa bb cc dd"></ul>
  </article>`,
  {
    stylesheet:
      ".media-card { display: grid }\n.media-card--compact { gap: 0 }\n.missing { color: red }\n.other { margin: 0 }",
  },
);

const engineOutput = importHtml(
  process({
    type: "component",
    name: "List",
    children: [
      {
        type: "element",
        tag: "ul",
        attributes: { class: ["list", { $expression: "tone" }] },
        conditionalAttributes: [
          { condition: "dense", attributes: { class: "list--dense" } },
        ],
        events: [{ name: "click", handler: "() => select(item)" }],
        children: [
          {
            type: "iteration",
            items: "items",
            item: "item",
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
  }).files[0].content,
  { name: "List" },
);

describe("a TypeScript module", () => {
  it.each([
    ["a static card", card],
    ["the engine's output", engineOutput],
  ])("is formatted as Prettier formats it: %s", async (_, result) => {
    const source = writeTemplateModule(result.template, {
      report: result.report,
    });
    expect(await unchangedByPrettier(source, "template.ts")).toBe(true);
  });

  it("exports the template through defineTemplate, keys in reading order", () => {
    const source = writeTemplateModule(card.template);
    expect(
      source.startsWith(
        'import { defineTemplate } from "@js-template-engine/types";\n\nexport default defineTemplate({\n  type: "component",\n  name: "MediaCard",\n',
      ),
    ).toBe(true);
    expect(source.indexOf("naming:")).toBeLessThan(
      source.indexOf("attributes:"),
    );
    expect(source.indexOf("attributes:")).toBeLessThan(
      source.indexOf("children: [", source.indexOf("attributes:")),
    );
    expect(source.endsWith("});\n")).toBe(true);
  });

  it("writes a required edit as a TODO comment above its place", () => {
    const source = writeTemplateModule(card.template, { report: card.report });
    expect(source).toContain(
      [
        "      variants: [",
        "        // TODO: set the condition that turns on '.media-card--compact', and declare the prop it reads",
        "        {",
        '          condition: "",',
        '          modifier: "compact",',
        "        },",
        "      ],",
      ].join("\n"),
    );
    expect(writeTemplateModule(card.template)).not.toContain("TODO");
  });

  it("writes text of several lines as a template literal, and quotes by content", () => {
    const source = writeTemplateModule(card.template);
    expect(source).toContain(
      "  style: `.media-card { display: grid }\n.media-card--compact { gap: 0 }\n.missing { color: red }\n.other { margin: 0 }`,",
    );
    expect(source).toContain(`title: 'It\\'s "quoted"',`);
    expect(source).toContain(`content: "Tom & Jerry's",`);
    expect(source).toContain('"--gap": "4px",');
  });

  it("evaluates back to the template", async () => {
    const source = writeTemplateModule(engineOutput.template);
    const body = source
      .replace(/^import .*\n\nexport default defineTemplate\(/, "return (")
      .replace(/;\n$/, ";");
    expect(new Function(body)()).toEqual(engineOutput.template);
  });
});

describe("JSON", () => {
  it("is the template as data", () => {
    const source = writeTemplateModule(card.template, { format: "json" });
    expect(JSON.parse(source)).toEqual(card.template);
    expect(source.endsWith("}\n")).toBe(true);
  });

  it.each([
    ["a static card", card],
    ["the engine's output", engineOutput],
  ])("is formatted as Prettier formats it: %s", async (_, result) => {
    const source = writeTemplateModule(result.template, { format: "json" });
    expect(JSON.parse(source)).toEqual(result.template);
    expect(await unchangedByPrettier(source, "template.json")).toBe(true);
  });
});
