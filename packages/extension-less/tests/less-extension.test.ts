import type {
  Extension,
  ProcessResult,
  Template,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { process, type TargetExtension } from "@js-template-engine/core";

import { less } from "../src/index";

const template: Template = [
  {
    type: "element",
    tag: "div",
    children: [{ type: "text", content: "Hello" }],
  },
];

function fakeTarget(key: string): TargetExtension {
  return {
    key,
    kind: "target",
    render: (component): ProcessResult => ({
      files: [{ path: `${component.name}.${key}`, content: key }],
      warnings: [],
    }),
  };
}

function component(style: Record<string, unknown>, preamble: string): Template {
  return {
    type: "component",
    name: "Widget",
    style: preamble,
    children: [
      {
        type: "element",
        tag: "div",
        attributes: { class: ["Widget"], style },
      },
    ],
  } as Template;
}

describe("less", () => {
  it("is a stylesheet language extension that selects the less language", () => {
    const extension = less();
    expect(extension.key).toBe("less");
    expect(extension.kind).toBe("stylesheet-language");
    expect(extension.writer.language).toBe("less");
    expect(extension.classScope).toBeUndefined();
  });

  it("takes styling.language unset or as 'less', and nothing else", () => {
    expect(() =>
      process(template, {
        extensions: [less()],
        styling: { language: "less", placement: "separate-file" },
      }),
    ).not.toThrow();
    expect(() =>
      process(template, {
        extensions: [less()],
        styling: { language: "css", placement: "separate-file" },
      }),
    ).toThrow(
      "The 'less' extension writes the 'less' styling language, so 'styling.language' is left unset or set to 'less'; got the string 'css'. Remove the extension to write another language",
    );
  });

  it("is an error by name without the extension", () => {
    expect(() =>
      process(template, {
        styling: { language: "less", placement: "separate-file" },
      }),
    ).toThrow(
      "'styling.language' must be one of 'css', 'scss', or the language of a stylesheet language extension passed in 'extensions' (such as less() from '@js-template-engine/extension-less' for 'less'); got the string 'less'",
    );
  });

  describe("its reach", () => {
    for (const placement of ["in-file", "inline"] as const) {
      it(`rejects the html target + less + ${placement}`, () => {
        expect(() =>
          process(template, { extensions: [less()], styling: { placement } }),
        ).toThrow(
          `The 'html' target supports the 'less' styling language only with the 'separate-file' stylesheet placement; received '${placement}'`,
        );
      });

      it(`rejects a non-compiling target + less + ${placement}`, () => {
        expect(() =>
          process(template, {
            extensions: [fakeTarget("react"), less()],
            styling: { placement },
          }),
        ).toThrow(
          `The 'react' target supports the 'less' styling language only with the 'separate-file' stylesheet placement; received '${placement}'`,
        );
      });

      it(`allows a compiling target + less + ${placement}`, () => {
        const target: Extension = {
          ...fakeTarget("vue"),
          compilesInDocumentStyles: true,
        } as TargetExtension;
        expect(
          process(template, {
            extensions: [target, less()],
            styling: { placement },
          }).files[0].path,
        ).toBe("Component.vue");
      });
    }

    it("allows the html target + less + separate-file", () => {
      const result = process(template, {
        extensions: [less()],
        styling: { placement: "separate-file" },
      });
      expect(result.files.map((file) => file.path)).toContain("Component.html");
    });
  });

  it("rejects native nesting beside it", () => {
    expect(() =>
      process(template, {
        extensions: [less()],
        styling: { nesting: "native", placement: "separate-file" },
      }),
    ).toThrow(
      "The 'native' styling nesting applies to the 'css' styling language only; received the 'less' language, which writes nested blocks of its own",
    );
  });

  describe("Sass source in a template", () => {
    it("is resolved to CSS before the less writer writes it", () => {
      const result = process(
        component(
          {
            "@include focus-ring": true,
            gap: "math.div($gap, 2)",
          },
          `@use 'sass:math';
     $gap: 8px;
     @mixin focus-ring { outline: 2px solid; &:focus-visible { outline-offset: 2px; } }`,
        ),
        {
          componentName: "Widget",
          extensions: [less()],
          styling: { placement: "separate-file" },
        },
      );
      expect(
        result.files.find((file) => file.path === "Widget.less")?.content,
      ).toBe(
        ".Widget {\n  outline: 2px solid;\n  gap: 4px;\n\n  &:focus-visible {\n    outline-offset: 2px;\n  }\n}\n",
      );
    });

    it("names the language in a resolution failure", () => {
      expect(() =>
        process(component({ "@include missing": true }, ""), {
          componentName: "Widget",
          extensions: [less()],
          styling: { placement: "separate-file" },
        }),
      ).toThrow("Sass resolution failed (styling.language: 'less')");
    });
  });
});
