import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { process as processTemplate } from "@js-template-engine/core";
import { bem } from "@js-template-engine/extension-bem";
import { sass } from "@js-template-engine/extension-sass";
import { suit } from "@js-template-engine/extension-suit";
import type {
  ComponentNode,
  ElementNode,
  Extension,
  Template,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { attachStylesheetSource, StylesheetError } from "../src";
import { sourceCompilers } from "./support";

/** A card: a root with a declared modifier and a variant, an icon and a label. */
const card: ComponentNode = {
  type: "component",
  name: "Card",
  props: { tone: { type: "'plain' | 'loud'", default: "plain" } },
  children: [
    {
      type: "element",
      tag: "article",
      naming: { modifiers: ["dense"] },
      variants: [{ prop: "tone", values: { plain: {}, loud: {} } }],
      children: [
        { type: "element", tag: "i", naming: { part: "icon" } },
        { type: "element", tag: "span", naming: { part: "label" } },
      ],
    },
  ],
};

/** A source naming the component's classes with tokens, under a root class. */
const sourceFor = (rootClass: string): string => `${rootClass} {
  display: flex;

  &:--modifier(dense) {
    gap: 0;
  }

  &:--modifier(loud):hover {
    color: red;
  }

  :--part(icon) {
    width: 1em;
  }

  &:--part(label) {
    margin: 0;
  }

  &:not(:--modifier(dense)) {
    padding: 1rem;
  }

  &:--modifier(dense) > :--part(label) {
    padding: 0;
  }
}
`;

function write(text: string): string {
  const directory = mkdtempSync(join(tmpdir(), "stylesheet-tokens-"));
  const path = join(directory, "card.styles.scss");
  writeFileSync(path, text);
  return path;
}

function attach(
  text: string,
  extension: Extension,
  language: "scss" | "css",
  template: Template = card,
): Promise<Template> {
  return attachStylesheetSource(template, write(text), {
    extensions: [extension],
    stylesheetLanguage: language,
    compilers: sourceCompilers,
  });
}

async function errorsOf(run: () => Promise<unknown>): Promise<string[]> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(StylesheetError);
    return [...(error as StylesheetError).errors];
  }
  throw new Error("expected a StylesheetError");
}

function root(template: Template): ElementNode {
  return (template as ComponentNode).children[0] as ElementNode;
}

/** The selectors of the stylesheet a build writes from a template, as CSS. */
function builtSelectors(
  template: Template,
  extension: Extension,
  language: "scss" | "css",
): string[] {
  const { files } = processTemplate(template, {
    extensions: language === "scss" ? [extension, sass()] : [extension],
    styling: { placement: "separate-file" },
  });
  const written = files[files.length - 1].content;
  const css =
    language === "scss"
      ? sourceCompilers.scss({ text: written, language: "scss", loadPaths: [] })
      : written;
  return [...css.matchAll(/^([^\s{}@][^{}\n]*) \{$/gm)].map(
    (match) => match[1],
  );
}

const CONVENTIONS = [
  {
    name: "bem",
    extension: bem(),
    rootClass: ".card",
    selectors: [
      ".card",
      ".card--dense",
      ".card:not(.card--dense)",
      ".card--dense > .card__label",
      ".card .card__icon",
      ".card__label",
      ".card--loud:hover",
    ],
  },
  {
    name: "suit",
    extension: suit(),
    rootClass: ".Card",
    selectors: [
      ".Card",
      ".Card--dense",
      ".Card:not(.Card--dense)",
      ".Card--dense > .Card-label",
      ".Card .Card-icon",
      ".Card-label",
      ".Card--loud:hover",
    ],
  },
] as const;

describe("naming tokens in a stylesheet source", () => {
  for (const { name, extension, rootClass, selectors } of CONVENTIONS) {
    for (const language of ["scss", "css"] as const) {
      it(`reads a rule's node through its tokens under ${name}, writing ${language}`, async () => {
        const styled = await attach(sourceFor(rootClass), extension, language);
        // The keys keep the tokens, for the build to write as classes.
        expect(root(styled).attributes?.style).toEqual({
          display: "flex",
          "&:--modifier(dense)": { gap: "0" },
          ":not(:--modifier(dense))": { padding: "1rem" },
        });
        const [icon, label] = root(styled).children as ElementNode[];
        expect(icon.attributes?.style).toEqual({
          [`${rootClass} &`]: { width: "1em" },
        });
        expect(label.attributes?.style).toEqual({
          margin: "0",
          [`${rootClass}:--modifier(dense) > &`]: { padding: "0" },
        });
        // A token an arm stands for is the arm itself.
        expect(root(styled).variants?.[0]).toEqual({
          prop: "tone",
          values: {
            plain: {},
            loud: { style: { ":hover": { color: "red" } } },
          },
        });
        expect(builtSelectors(styled, extension, language).sort()).toEqual(
          [...selectors].sort(),
        );
      });
    }
  }

  it("keeps a token of a rule in the component-level style", async () => {
    const styled = await attach(
      ":root:has(.card:--modifier(dense)) { color: red; }\n",
      bem(),
      "css",
    );
    expect((styled as ComponentNode).style).toBe(
      ":root:has(.card:--modifier(dense)) {\n  color: red;\n}",
    );
    expect(builtSelectors(styled, bem(), "css")).toEqual([
      ":root:has(.card--dense)",
    ]);
  });

  for (const language of ["scss", "css"] as const) {
    it(`names the source line of a token that names nothing, writing ${language}`, async () => {
      const path = write(`.card {
  color: red;

  &:--modifier(huge) {
    gap: 0;
  }

  & > :--part(title) {
    margin: 0;
  }
}
`);
      const label = relative(process.cwd(), path);
      const errors = await errorsOf(() =>
        attachStylesheetSource(card, label, {
          extensions: [bem()],
          stylesheetLanguage: language,
          compilers: sourceCompilers,
        }),
      );
      expect(errors).toEqual([
        `The rule '.card:--modifier(huge)' (line 4 of ${label}) holds a naming token that cannot be written: the naming token ':--modifier(huge)' names a modifier that is not declared for '.card'; the modifiers declared there are 'dense', 'plain', 'loud'`,
        `The rule '.card > :--part(title)' (line 8 of ${label}) holds a naming token that cannot be written: the naming token ':--part(title)' names a part that no node of '.card' has; its parts are 'icon', 'label'`,
      ]);
    });
  }

  it("refuses a token in a build without a naming extension", async () => {
    const literal: Template = [
      { type: "element", tag: "article", attributes: { class: "card" } },
    ];
    const errors = await errorsOf(() =>
      attachStylesheetSource(
        literal,
        { text: ".card:--modifier(dense) { gap: 0; }", language: "css" },
        { extensions: [] },
      ),
    );
    expect(errors).toEqual([
      "The rule '.card:--modifier(dense)' (line 1) holds a naming token, and the build has no naming extension to write it as a class; add a naming extension, or write the class itself",
    ]);
  });
});
