import type {
  Extension,
  NestedStyleObject,
  StylesheetLanguageExtension,
  Template,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { process } from "../src/process";
import { TemplateError } from "../src/TemplateError";

/*
 * An at-rule key of a style object belongs to the extension that claims its
 * name. Core carries the key without knowing it; the stand-ins here claim
 * `@token` and write a language that passes it through.
 */

const TOKENS: Record<string, NestedStyleObject> = {
  "@token ring": { outline: "2px solid" },
  "@token lift": { ":hover": { translate: "0 -1px" } },
};

/** Claims `@token <name>` keys and resolves each to the styles it names. */
function tokens(calls: unknown[] = []): Extension {
  const resolveStyle = (style: NestedStyleObject): NestedStyleObject =>
    Object.fromEntries(
      Object.entries(style).flatMap(([key, value]): [string, unknown][] =>
        key in TOKENS
          ? Object.entries(TOKENS[key])
          : [
              [
                key,
                typeof value === "object" && value !== null
                  ? resolveStyle(value as NestedStyleObject)
                  : value,
              ],
            ],
      ),
    ) as NestedStyleObject;
  return {
    key: "tokens",
    atRules: {
      names: ["token"],
      resolve: (styles, tools) => {
        calls.push(styles);
        if (
          styles.styles.some((style) => "@token missing" in style) ||
          styles.language === "strict"
        ) {
          tools.fail(`No token for the '${styles.language}' language`);
        }
        return {
          componentStyle:
            styles.componentStyle === "" ? undefined : styles.componentStyle,
          styles: styles.styles.map(resolveStyle),
        };
      },
      unresolvedKeyWarning: (key) =>
        key.includes("%")
          ? `The key '${key}' holds a token reference`
          : undefined,
    },
  };
}

/** A language that passes `@token` keys through for its own build. */
function tokenLanguage(language = "tokenized"): StylesheetLanguageExtension {
  return {
    key: language,
    kind: "stylesheet-language",
    writer: {
      language,
      fileExtension: "tok",
      needsCompilation: true,
      passesThrough: language === "strict" ? [] : ["token"],
      write: (stylesheet, tools) =>
        tools.textStylesheet(stylesheet, {
          rule: (rule) =>
            tools.nestedRules(rule, {
              unspellable: "suffix",
              nestsUnderComplexParent: true,
            }),
        }),
    },
  };
}

const card = (style: NestedStyleObject): Template => [
  {
    type: "element",
    tag: "div",
    attributes: { class: "card", style },
    conditionalAttributes: [
      {
        condition: "raised",
        attributes: { class: "card--raised", style: { "@token lift": true } },
      },
    ],
  },
];

const stylesheet = (
  template: Template,
  extensions: Extension[],
  extension = ".css",
): string =>
  process(template, {
    extensions,
    styling: { placement: "separate-file" },
  }).files.find((file) => file.path.endsWith(extension))?.content ?? "";

describe("an at-rule claim", () => {
  const style = { "@token ring": true, color: "red" } as const;

  it("is resolved to CSS before a writer that does not pass it through", () => {
    expect(stylesheet(card(style), [tokens()])).toBe(
      ".card {\n  outline: 2px solid;\n  color: red;\n}\n\n.card--raised:hover {\n  translate: 0 -1px;\n}\n",
    );
  });

  it("is handed every style of the component, the language and the component blocks", () => {
    const calls: unknown[] = [];
    process(
      {
        type: "component",
        name: "Card",
        style: " .x { color: blue; } ",
        extensions: { tokens: { theme: "dark" } },
        children: card(style) as never,
      } as Template,
      { extensions: [tokens(calls)] },
    );
    expect(calls).toEqual([
      {
        language: "css",
        componentStyle: ".x { color: blue; }",
        overrides: { tokens: { theme: "dark" } },
        styles: [style, { "@token lift": true }],
      },
    ]);
  });

  it("is written where it stands by a writer that passes it through", () => {
    const calls: unknown[] = [];
    expect(
      stylesheet(
        card({
          "@token ring": true,
          color: "red",
          "@token panel": { padding: "1rem" },
          margin: 0,
        }),
        [tokens(calls), tokenLanguage()],
        ".tok",
      ),
    ).toBe(
      ".card {\n  @token ring;\n  color: red;\n  @token panel {\n    padding: 1rem;\n  }\n  margin: 0;\n}\n\n.card--raised {\n  @token lift;\n}\n",
    );
    expect(calls).toEqual([]);
  });

  it("leaves a claimed key out of a stylesheet nothing resolved it for", () => {
    // A claim that resolves nothing leaves the key in the style; the css
    // writer writes no key an extension owns.
    const idle: Extension = {
      key: "idle",
      atRules: { names: ["token"], resolve: () => undefined },
    };
    expect(stylesheet(card(style), [idle])).toBe(".card {\n  color: red;\n}\n");
  });

  it("fails the build through the tools, as a processing error", () => {
    expect(() =>
      process(card({ "@token missing": true }), { extensions: [tokens()] }),
    ).toThrowError(new TemplateError("No token for the 'css' language"));
    expect(() =>
      process(card(style), {
        extensions: [tokens(), tokenLanguage("strict")],
        styling: { placement: "separate-file" },
      }),
    ).toThrowError("No token for the 'strict' language");
  });

  it("warns about a key it says is left unresolved", () => {
    const warnings = process(card({ "&%ring": { color: "red" } }), {
      extensions: [tokens()],
    }).warnings;
    expect(warnings).toEqual([
      {
        message: "The key '&%ring' holds a token reference",
        nodePath: "[0].attributes.style",
      },
    ]);
  });

  it("leaves every other template as it was", () => {
    const template = card(style);
    const before = structuredClone(template);
    process(template, { extensions: [tokens()] });
    expect(template).toEqual(before);
  });
});

describe("the claims of a build", () => {
  it("give one at-rule name to one extension", () => {
    expect(() =>
      process(card({ color: "red" }), {
        extensions: [tokens(), { ...tokens(), key: "other" }],
      }),
    ).toThrowError(
      "At most one extension may claim the at-rule '@token' per process() call; received: tokens, other",
    );
  });

  it("check the value of a claimed key, and a content block's styles", () => {
    const checked: Extension = {
      key: "checked",
      atRules: {
        names: ["token"],
        validateValue: (key, value) =>
          value === true || (typeof value === "object" && value !== null)
            ? undefined
            : `'${key}' takes true or a block`,
      },
    };
    expect(() =>
      process(card({ "@token ring": "on" } as never), {
        extensions: [checked],
      }),
    ).toThrowError("'@token ring' takes true or a block");
    expect(() =>
      process(
        card({
          "@token ring": { color: { $expression: "tone" } },
        } as never),
        { extensions: [checked] },
      ),
    ).toThrowError(
      "Expression values are not allowed inside nested selector blocks",
    );
    expect(() => process(card({ "@token ring": "on" } as never))).not.toThrow();
  });
});

describe("an at-rule nothing resolves", () => {
  it("is carried by every writer: a statement under true, a block under an object", () => {
    const claimed: Extension = {
      key: "utilities",
      atRules: { names: ["apply"] },
    };
    const style = {
      "@apply px-4": true,
      color: "red",
      "@media print": { display: "none" },
    } as const;
    const expected =
      ".card {\n  @apply px-4;\n  color: red;\n}\n\n@media print {\n  .card {\n    display: none;\n  }\n}\n";
    expect(stylesheet(card(style), []).startsWith(expected)).toBe(true);
    expect(stylesheet(card(style), [claimed]).startsWith(expected)).toBe(true);
    expect(
      stylesheet(card(style), [claimed, tokenLanguage()], ".tok"),
    ).toContain("  @apply px-4;\n  color: red;");
  });
});
