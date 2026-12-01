import type { Template } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { process } from "../src/process";
import { TemplateError } from "../src/TemplateError";

const template: Template = {
  type: "component",
  name: "Field",
  children: [
    {
      type: "element",
      tag: "div",
      attributes: { class: ["field"], style: { color: "red" } },
    },
  ],
};
const precedingStylesheets = ["../styles/base.css", "Hint.css"];

describe("styling.precedingStylesheets on the html target", () => {
  it("opens the page with one run of links, its own last", () => {
    const result = process(template, {
      styling: { placement: "separate-file", precedingStylesheets },
    });
    expect(result.files[0].content).toBe(
      [
        '<link rel="stylesheet" href="../styles/base.css">',
        '<link rel="stylesheet" href="Hint.css">',
        '<link rel="stylesheet" href="Field.css">',
        "",
        '<div class="field"></div>',
        "",
      ].join("\n"),
    );
  });

  it("links them ahead of the style block under in-file and inline", () => {
    const inFile = process(template, {
      styling: { placement: "in-file", precedingStylesheets },
    }).files[0].content;
    expect(inFile).toMatch(
      /^<link rel="stylesheet" href="\.\.\/styles\/base\.css">\n<link rel="stylesheet" href="Hint\.css">\n\n<style>\n/,
    );
    const inline = process(template, {
      styling: { placement: "inline", precedingStylesheets },
    }).files[0].content;
    expect(inline).toBe(
      [
        '<link rel="stylesheet" href="../styles/base.css">',
        '<link rel="stylesheet" href="Hint.css">',
        "",
        '<div class="field" style="color: red"></div>',
        "",
      ].join("\n"),
    );
  });

  it("links them from a page with no stylesheet of its own", () => {
    const result = process(
      {
        type: "component",
        name: "Plain",
        children: [{ type: "element", tag: "span" }],
      },
      { styling: { placement: "separate-file", precedingStylesheets } },
    );
    expect(result.files.map((file) => file.path)).toEqual(["Plain.html"]);
    expect(result.files[0].content).toBe(
      '<link rel="stylesheet" href="../styles/base.css">\n<link rel="stylesheet" href="Hint.css">\n\n<span></span>\n',
    );
  });

  it("renders as before with an empty list", () => {
    expect(
      process(template, {
        styling: { placement: "separate-file", precedingStylesheets: [] },
      }).files,
    ).toEqual(
      process(template, { styling: { placement: "separate-file" } }).files,
    );
  });
});

describe("styling.precedingStylesheets errors", () => {
  it("rejects a non-empty list beside the 'none' stylesheet link", () => {
    expect(() =>
      process(template, {
        styling: {
          placement: "separate-file",
          stylesheetLink: "none",
          precedingStylesheets,
        },
      }),
    ).toThrow(
      /The 'none' stylesheet link links no stylesheet, so it cannot be passed beside precedingStylesheets/,
    );
    expect(() =>
      process(template, {
        styling: {
          placement: "separate-file",
          stylesheetLink: "none",
          precedingStylesheets: [],
        },
      }),
    ).not.toThrow();
  });

  it("rejects a list that is not one of distinct specifiers", () => {
    const withList = (list: unknown) => () =>
      process(template, {
        styling: { precedingStylesheets: list as string[] },
      });
    expect(withList("base.css")).toThrow(
      /'precedingStylesheets' must be an array of stylesheet specifiers/,
    );
    expect(withList([""])).toThrow(/must be a non-empty stylesheet specifier/);
    expect(withList(['a".css'])).toThrow(/would end its link early/);
    expect(withList(["a.css", "a.css"])).toThrow(
      /The preceding stylesheet 'a.css' is listed twice/,
    );
  });
});

describe("stylesheetDependencies", () => {
  const cell: Template = {
    type: "component",
    name: "TableCell",
    children: [{ type: "element", tag: "td", attributes: { class: ["x"] } }],
  };

  it("is ignored by rendering", () => {
    expect(
      process({ ...cell, stylesheetDependencies: ["Table"] }).files,
    ).toEqual(process(cell).files);
  });

  it("rejects each entry that is no other component's name, at its path", () => {
    let rejection: unknown;
    try {
      process({
        ...cell,
        stylesheetDependencies: ["Table", "TableCell", "Table", ""],
      });
    } catch (error) {
      rejection = error;
    }
    expect(rejection).toBeInstanceOf(TemplateError);
    const message = (rejection as Error).message;
    expect(message).toMatch(
      /'TableCell' lists itself as one of its own stylesheet dependencies/,
    );
    expect(message).toMatch(
      /'Table' is listed twice in stylesheetDependencies/,
    );
    expect(message).toMatch(
      /A component's stylesheet dependencies are component names/,
    );
    expect(message).toContain("stylesheetDependencies[1]");
    expect(message).toContain("stylesheetDependencies[3]");
  });

  it("must be an array", () => {
    expect(() =>
      process({
        ...cell,
        stylesheetDependencies: "Table",
      } as unknown as Template),
    ).toThrow(/stylesheetDependencies/);
  });
});
