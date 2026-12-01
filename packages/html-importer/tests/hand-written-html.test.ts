import type { ElementNode, TemplateNode } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { importHtml } from "../src/import-html";

// Hand-written HTML is the common input, and it can hold a comment or text
// of the form the engine's own html output writes. Unless the input is
// said to be that output, nothing in it is read as an annotation.

const AUTHORED = [
  "<!-- TODO = remove this -->",
  "<!-- on click: opens the modal -->",
  "<!-- spread: the love -->",
  "<!-- if IE: disabled -->",
  '<button class="b">Open</button>',
  "<!-- slot -->",
  "<!-- component: Button -->",
  "<!-- if: logged in -->",
  "<code>{{ user.name }}</code>",
  "<!-- /if -->",
].join("");

const flat = (nodes: TemplateNode[]): TemplateNode[] =>
  nodes.flatMap((node) =>
    node.type === "element" ? [node, ...flat(node.children ?? [])] : [node],
  );

describe("an author's own comments and braces", () => {
  const result = importHtml(AUTHORED, { convention: "none" });
  const nodes = flat(result.template.children);

  it("stay comments, each exactly as written", () => {
    expect(
      nodes
        .filter((node) => node.type === "comment")
        .map((node) => (node as { content: string }).content),
    ).toEqual([
      "TODO = remove this",
      "on click: opens the modal",
      "spread: the love",
      "if IE: disabled",
      "slot",
      "component: Button",
      "if: logged in",
      "/if",
    ]);
  });

  it("become no event, spread, binding, slot, component, condition or derived value", () => {
    const button = nodes.find(
      (node) => node.type === "element" && node.tag === "button",
    ) as ElementNode;
    expect(button).toEqual({
      type: "element",
      tag: "button",
      attributes: { class: "b" },
      children: [{ type: "text", content: "Open" }],
    });
    expect(nodes.map((node) => node.type)).not.toContain("slot");
    expect(nodes.map((node) => node.type)).not.toContain("conditional");
    expect(result.template.derived).toBeUndefined();
  });

  it("stay text: braces are no expression", () => {
    expect(nodes).toContainEqual({ type: "text", content: "{{ user.name }}" });
    expect(JSON.stringify(result.template)).not.toContain("expression");
  });

  it("are read as annotations only when the input is said to be the engine output, each listed", () => {
    const read = importHtml(AUTHORED, {
      convention: "none",
      engineAnnotations: true,
    });
    expect(read.template.derived).toEqual({ TODO: "remove this" });
    const listed = read.report.entries.filter(
      (entry) => entry.topic === "annotation",
    );
    for (const text of [
      "'on click: opens the modal' is read onto the element after it",
      "'spread: the love' is read onto the element after it",
      "'if IE: disabled' is read onto the element after it",
      "'slot' is read as a slot",
      "'component: Button' is read as a component reference",
      "'if: logged in' is read as a conditional",
      "'{{ user.name }}' is read as the expression",
      "declares the derived value 'TODO'",
    ]) {
      expect(listed.map((entry) => entry.message).join("\n")).toContain(text);
    }
  });

  it("lists a comment that only partly matches a marker, and keeps it", () => {
    const read = importHtml(
      "<!-- for: every user --><!-- component: lower --><!-- on click --><p>x</p>",
      { convention: "none", engineAnnotations: true },
    );
    expect(read.template.children.slice(0, 3)).toEqual([
      { type: "comment", content: "for: every user" },
      { type: "comment", content: "component: lower" },
      { type: "comment", content: "on click" },
    ]);
    expect(
      read.report.entries.filter((entry) =>
        entry.message.includes("does not read as one"),
      ),
    ).toHaveLength(3);
  });
});

describe("what the html output does not carry is listed when it is read back", () => {
  const read = (html: string): string[] =>
    importHtml(html, {
      convention: "none",
      engineAnnotations: true,
    }).report.entries.map(
      (entry) => `${entry.kind} ${entry.path}: ${entry.message}`,
    );

  it("a two-way head comment that stays a comment, and what follows it", () => {
    const listed = read(
      "<!-- isPressed: pressed, else defaultPressed -->\n<!-- label = pressed ? on : off -->\n<button>x</button>",
    );
    expect(listed).toContainEqual(
      expect.stringMatching(
        /^left children\[0\]: The head comment names the two-way value 'isPressed' of the prop 'pressed'/,
      ),
    );
    expect(listed).toContainEqual(
      expect.stringMatching(
        /^left children\[1\]: The head comment 'label = .*stays a comment/,
      ),
    );
  });

  it("a bound checked, value or selected that may have been a default", () => {
    const listed = read(
      '<!-- if on: checked --><input type="checkbox"><input value="{{ name }}"><select><!-- if a === b: selected --><option>a</option></select>',
    );
    const guessed = listed.filter((line) => line.startsWith("guessed "));
    expect(guessed).toHaveLength(3);
    expect(guessed[0]).toContain("'if on: checked' is read as 'checked' bound");
    expect(guessed.join("\n")).toContain(
      "The bound 'value' is read as 'value'",
    );
    expect(guessed.join("\n")).toContain(
      "'if a === b: selected' is read as 'selected' bound",
    );
  });

  it("a scoped slot's exposed values, whose types are gone", () => {
    expect(read("<p><!-- slot (exposes api = api) --></p>")).toContainEqual(
      expect.stringContaining(
        "The slot exposes api, and the html output does not carry the type",
      ),
    );
  });
});

describe("what the HTML parser changes is listed", () => {
  const listed = (html: string): string[] =>
    importHtml(html, { convention: "none" }).report.entries.map(
      (entry) => `${entry.kind} ${entry.path}: ${entry.message}`,
    );

  it("a tbody the parser adds", () => {
    expect(listed("<table><tr><td>x</td></tr></table>")).toContainEqual(
      "inferred children[0].children[0]: The <tbody> element is not written in the HTML: a browser adds it there, and so does the import",
    );
    expect(
      listed("<table><tbody><tr><td>x</td></tr></tbody></table>").filter(
        (line) => line.includes("<tbody>"),
      ),
    ).toEqual([]);
  });

  it("attributes of the body, which is not imported", () => {
    expect(
      listed(
        '<html><body class="dark" data-page="home"><main>x</main></body></html>',
      ),
    ).toContainEqual(
      expect.stringContaining(
        'its attributes are not either: class="dark" data-page="home"',
      ),
    );
  });

  it("the content of noscript, read as text", () => {
    expect(
      listed('<div><noscript><img src="a.png"></noscript></div>'),
    ).toContainEqual(
      expect.stringMatching(
        /^left children\[0\]\.children\[0\]: The content of the <noscript> element is read as text/,
      ),
    );
  });
});

describe("a component name", () => {
  it("is an identifier: path characters are refused", () => {
    expect(() => importHtml("<p>x</p>", { name: "../../evil" })).toThrow(
      "A component's name is an identifier, such as MediaCard; got '../../evil'",
    );
    expect(() => importHtml("<p>x</p>", { name: "a/b" })).toThrow();
    expect(importHtml("<p>x</p>", { name: "Fine_1" }).name).toBe("Fine_1");
  });
});

describe("a namespace given beside a convention named alone", () => {
  it("is honored, with or without the convention", () => {
    const html = '<div class="mk-alert"><p class="mk-alert__title">x</p></div>';
    for (const convention of [undefined, "bem"] as const) {
      const result = importHtml(html, {
        name: "Alert",
        namespace: "mk",
        convention,
      });
      expect(result.convention).toMatchObject({
        name: "bem",
        options: { namespace: "mk" },
        required: {},
      });
      expect(JSON.stringify(result.template)).not.toContain("mk");
    }
  });
});
