import { bem } from "@js-template-engine/extension-bem";
import { suit } from "@js-template-engine/extension-suit";
import type { ComponentNode } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { writeStylesheetTokens } from "../src";

/** The markup a Select driver renders: its root named for the driver. */
const selectVisual: ComponentNode = {
  type: "component",
  name: "SelectVisual",
  children: [
    {
      type: "element",
      tag: "div",
      naming: {
        component: "Select",
        modifiers: ["compact"],
        setElsewhere: { states: ["open"] },
      },
      children: [
        { type: "element", tag: "button", naming: { part: "trigger" } },
        { type: "element", tag: "ul", naming: { part: "content" } },
      ],
    },
  ],
};

/** A template of another component, whose names a Select token never uses. */
const badge: ComponentNode = {
  type: "component",
  name: "Badge",
  children: [
    {
      type: "element",
      tag: "span",
      children: [{ type: "element", tag: "i", naming: { part: "icon" } }],
    },
  ],
};

const templates = [
  { template: badge, componentName: "Badge" },
  { template: selectVisual, componentName: "SelectVisual" },
];

const source = `/* The open list. */
:--part(content) {
  display: none;
}

:--state(open) > :--part(content) {
  display: block;
}

.app :--modifier(compact) {
  gap: 0;

  &:hover {
    gap: 1px;
  }
}

@media (min-width: 40rem) {
  :--part(trigger) {
    padding: 1rem;
  }
}
`;

describe("writeStylesheetTokens", () => {
  it("writes each token as the class of the build's naming convention", () => {
    const written = writeStylesheetTokens(source, {
      component: "Select",
      templates,
      extensions: [bem()],
    });
    expect(written.problems).toEqual([]);
    expect(written.holdsTokens).toBe(true);
    expect(written.text).toBe(`/* The open list. */
.select__content {
  display: none;
}

.select--open > .select__content {
  display: block;
}

.app .select--compact {
  gap: 0;

  &:hover {
    gap: 1px;
  }
}

@media (min-width: 40rem) {
  .select__trigger {
    padding: 1rem;
  }
}
`);
  });

  it("writes the same tokens in another convention", () => {
    const written = writeStylesheetTokens(source, {
      component: "Select",
      templates,
      extensions: [suit()],
    });
    expect(written.problems).toEqual([]);
    expect(written.text).toContain(".Select-content {");
    expect(written.text).toContain(
      ":where(.Select).is-open > .Select-content {",
    );
    expect(written.text).toContain(".app .Select--compact {");
    expect(written.text).toContain(".Select-trigger {");
  });

  it("returns a stylesheet without tokens as it is", () => {
    const text = ".select__content { display: none; }\n";
    expect(
      writeStylesheetTokens(text, {
        component: "Select",
        templates: [],
        extensions: [],
      }),
    ).toEqual({ holdsTokens: false, text, problems: [] });
  });

  it("reports a name the component does not declare, with its line", () => {
    const written = writeStylesheetTokens(
      ".app {\n  color: red;\n}\n\n:--part(lsit) {\n  margin: 0;\n}\n\n:--modifier(huge) {\n  gap: 0;\n}\n",
      { component: "Select", templates, extensions: [bem()] },
    );
    expect(written.problems).toEqual([
      "The rule ':--part(lsit)' (line 5) holds a naming token that cannot be written: the naming token ':--part(lsit)' names a part that no node of '.select' has; its parts are 'trigger', 'content'",
      "The rule ':--modifier(huge)' (line 9) holds a naming token that cannot be written: the naming token ':--modifier(huge)' names a modifier that is not declared for '.select'; the modifiers declared there are 'compact'",
    ]);
  });

  it("reads no token in a comment or a string", () => {
    const text =
      '/* Was :--part(trigger). */\n// :--part(trigger) too\n.select__trigger::after { content: ":--part(trigger)"; }\n';
    expect(
      writeStylesheetTokens(text, {
        component: "Select",
        templates,
        extensions: [bem()],
      }),
    ).toEqual({ holdsTokens: false, text, problems: [] });
    // Beside a token that is written, the comment stays as it is.
    expect(
      writeStylesheetTokens(`/* :--part(trigger) */\n:--part(trigger) {}\n`, {
        component: "Select",
        templates,
        extensions: [bem()],
      }),
    ).toEqual({
      holdsTokens: true,
      text: "/* :--part(trigger) */\n.select__trigger {}\n",
      problems: [],
    });
  });

  it("gives the rule's own line, past a comment naming the same token", () => {
    const written = writeStylesheetTokens(
      "/* :--part(lsit) is a typo */\n\n.app {}\n:--part(lsit) { margin: 0; }\n",
      { component: "Select", templates, extensions: [bem()] },
    );
    expect(written.problems).toEqual([
      "The rule ':--part(lsit)' (line 4) holds a naming token that cannot be written: the naming token ':--part(lsit)' names a part that no node of '.select' has; its parts are 'trigger', 'content'",
    ]);
  });

  it("reports each of two identical rules, each with its line", () => {
    const written = writeStylesheetTokens(
      ":--part(lsit) { margin: 0; }\n\n:--part(lsit) { padding: 0; }\n\n:--state(open) {\n  & > :--part(lsit) {}\n}\n",
      { component: "Select", templates, extensions: [bem()] },
    );
    expect(
      written.problems.map((problem) => problem.split(" holds ")[0]),
    ).toEqual([
      "The rule ':--part(lsit)' (line 1)",
      "The rule ':--part(lsit)' (line 3)",
      "The rule '& > :--part(lsit)' (line 6)",
    ]);
  });

  describe("with several templates naming the component", () => {
    /** Another template naming Select, with a part of its own. */
    const selectList: ComponentNode = {
      type: "component",
      name: "SelectList",
      children: [
        {
          type: "element",
          tag: "ul",
          naming: { component: "Select", modifiers: ["dense"] },
          children: [{ type: "element", tag: "li", naming: { part: "row" } }],
        },
      ],
    };
    const both = [
      ...templates,
      { template: selectList, componentName: "SelectList" },
    ];

    it("writes a flat selector naming the parts of both, one compound at a time", () => {
      const written = writeStylesheetTokens(
        ":--part(trigger), :--part(row) { a: b }\n:--state(open) :--part(row) { a: b }\n:--modifier(dense) > :--part(trigger):hover { a: b }\n",
        { component: "Select", templates: both, extensions: [bem()] },
      );
      expect(written.problems).toEqual([]);
      expect(written.text).toBe(
        ".select__trigger, .select__row { a: b }\n.select--open .select__row { a: b }\n.select--dense > .select__trigger:hover { a: b }\n",
      );
    });

    it("lists the names of every template where none declares a token", () => {
      const written = writeStylesheetTokens(
        ":--part(lsit) { a: b }\n:--modifier(huge) { a: b }\n:--state(open) :--part(lsit) { a: b }\n",
        { component: "Select", templates: both, extensions: [bem()] },
      );
      expect(written.problems).toEqual([
        "The rule ':--part(lsit)' (line 1) holds a naming token that cannot be written: the naming token ':--part(lsit)' names a part that no node of '.select' has; its parts are 'trigger', 'content', 'row'",
        "The rule ':--modifier(huge)' (line 2) holds a naming token that cannot be written: the naming token ':--modifier(huge)' names a modifier that is not declared for '.select'; the modifiers declared there are 'compact', 'dense'",
        "The rule ':--state(open) :--part(lsit)' (line 3) holds a naming token that cannot be written: the naming token ':--part(lsit)' names a part that no node of '.select' has; its parts are 'trigger', 'content', 'row'",
      ]);
    });
  });

  it("refuses tokens for a component no template names at its root", () => {
    const written = writeStylesheetTokens(":--part(icon) { margin: 0; }", {
      component: "Gamma",
      templates,
      extensions: [bem()],
    });
    expect(written.problems).toEqual([
      "The stylesheet holds naming tokens for the component 'Gamma', and no template names it at its root, so nothing declares its parts, modifiers and states; give the root of a template 'naming: { component: 'Gamma' }', or write the classes themselves",
    ]);
  });

  it("refuses tokens in a build without a naming extension", () => {
    const written = writeStylesheetTokens(":--part(trigger) { margin: 0; }", {
      component: "Select",
      templates,
      extensions: [],
    });
    expect(written.problems).toEqual([
      "The stylesheet holds a naming token, and the build has no naming extension to write it as a class; add a naming extension, or write the class itself",
    ]);
  });

  it("refuses a token in a Sass mixin", () => {
    const written = writeStylesheetTokens(
      "@mixin open {\n  &:--state(open) { display: block; }\n}\n",
      { component: "Select", templates, extensions: [bem()] },
    );
    expect(written.problems).toEqual([
      "The stylesheet holds a naming token in a Sass mixin or function, or in the prelude of an at-rule other than '@scope', where nothing says which class it is; write the class itself there, or the rule outside the mixin",
    ]);
  });
});
