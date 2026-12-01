import { process } from "@js-template-engine/core";
import type { ElementNode, TemplateNode } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { importHtml } from "../src/import-html";

const literal = { convention: "none" } as const;

const rootOf = (html: string, options = {}): ElementNode =>
  importHtml(html, { ...literal, ...options }).template
    .children[0] as ElementNode;

const messages = (html: string, options = {}): string[] =>
  importHtml(html, { ...literal, ...options }).report.entries.map(
    (entry) => `${entry.kind} ${entry.topic} ${entry.path}: ${entry.message}`,
  );

/** The html output's markup for a template's nodes. */
const markupOf = (children: TemplateNode[]): string =>
  process(children).files[0].content.trimEnd();

describe("elements, text and comments", () => {
  it("reads an element with its text and attributes", () => {
    expect(rootOf('<a class="link" href="/home">Home</a>')).toEqual({
      type: "element",
      tag: "a",
      attributes: { class: "link", href: "/home" },
      children: [{ type: "text", content: "Home" }],
    });
  });

  it("reads several classes as a list", () => {
    expect(
      rootOf('<p class="note  note--big">x</p>').attributes?.class,
    ).toEqual(["note", "note--big"]);
  });

  it("reads a boolean attribute as true, and only where the element has it", () => {
    expect(rootOf("<button disabled>x</button>").attributes).toEqual({
      disabled: true,
    });
    expect(rootOf('<button disabled="disabled">x</button>').attributes).toEqual(
      { disabled: true },
    );
    // `disabled` is no boolean attribute of a div; `hidden` is one of all.
    expect(rootOf("<div disabled hidden data-open></div>").attributes).toEqual({
      disabled: "",
      hidden: true,
      "data-open": "",
    });
  });

  it("reads a style attribute as the node style, names and order as written", () => {
    expect(
      rootOf(
        '<p style="color: red; --gap: 4px; background: url(data:image/png;base64,AA==)">x</p>',
      ).attributes?.style,
    ).toEqual({
      color: "red",
      "--gap": "4px",
      background: "url(data:image/png;base64,AA==)",
    });
  });

  it("gives a void element no children", () => {
    const image = rootOf('<img src="a.png" alt="">');
    expect(image.children).toBeUndefined();
    expect(image.attributes).toEqual({ src: "a.png", alt: "" });
  });

  it("reads a comment as a comment node", () => {
    expect(
      importHtml("<!-- a note --><p>x</p>", literal).template.children[0],
    ).toEqual({ type: "comment", content: "a note" });
  });

  it("keeps entities and special characters in text exactly", () => {
    const paragraph = rootOf(
      '<p title="a &quot;b&quot; &amp; c">Tom &amp; Jerry &lt;3 &copy; &#x2211; {braces}</p>',
    );
    expect(paragraph.attributes?.title).toBe('a "b" & c');
    expect(paragraph.children).toEqual([
      { type: "text", content: "Tom & Jerry <3 © ∑ {braces}" },
    ]);
    expect(markupOf([paragraph])).toBe(
      '<p title="a &quot;b&quot; &amp; c">Tom &amp; Jerry &lt;3 © ∑ {braces}</p>',
    );
  });

  it("keeps SVG with the casing of its tags and attributes", () => {
    const svg = rootOf(
      '<svg viewbox="0 0 10 10" xmlns:xlink="http://www.w3.org/1999/xlink"><lineargradient id="g" gradientunits="userSpaceOnUse"></lineargradient><use xlink:href="#g"></use></svg>',
    );
    expect(svg.attributes?.viewBox).toBe("0 0 10 10");
    const [gradient, use] = svg.children as ElementNode[];
    expect(gradient.tag).toBe("linearGradient");
    expect(gradient.attributes).toMatchObject({
      gradientUnits: "userSpaceOnUse",
    });
    expect(use.attributes).toEqual({ "xlink:href": "#g" });
    expect(markupOf([svg])).toContain('<linearGradient id="g"');
  });

  it("keeps MathML", () => {
    const math = rootOf("<math><mi>x</mi><mo>=</mo><mn>1</mn></math>");
    expect((math.children as ElementNode[]).map((child) => child.tag)).toEqual([
      "mi",
      "mo",
      "mn",
    ]);
  });
});

describe("whitespace", () => {
  it("takes indentation out and keeps the spaces a browser renders", () => {
    const paragraph = rootOf(`<div>
      <p>
        Read <a href="/a">this</a>
        <em>now</em>.
      </p>
    </div>`).children?.[0] as ElementNode;
    expect(paragraph.children).toEqual([
      { type: "text", content: "Read " },
      {
        type: "element",
        tag: "a",
        attributes: { href: "/a" },
        children: [{ type: "text", content: "this" }],
      },
      { type: "text", content: " " },
      {
        type: "element",
        tag: "em",
        children: [{ type: "text", content: "now" }],
      },
      { type: "text", content: "." },
    ]);
  });

  it("lists the space written between two inline nodes as a guess", () => {
    expect(messages("<p><b>a</b>\n<i>b</i></p>")).toContainEqual(
      expect.stringMatching(
        /^guessed whitespace children\[0\]\.children\[1\]: /,
      ),
    );
  });

  it("writes no space between block elements", () => {
    expect(
      rootOf("<ul>\n  <li>a</li>\n  <li>b</li>\n</ul>").children,
    ).toHaveLength(2);
  });

  it("collapses a line break inside running text to one space", () => {
    expect(rootOf("<p>one\n   two</p>").children).toEqual([
      { type: "text", content: "one two" },
    ]);
  });

  it("keeps whitespace without a line break as written", () => {
    expect(rootOf("<p>a  b <b>c</b> </p>").children?.[0]).toEqual({
      type: "text",
      content: "a  b ",
    });
  });

  it("keeps every character inside pre", () => {
    expect(rootOf("<pre>  a\n    b\n</pre>").children).toEqual([
      { type: "text", content: "  a\n    b\n" },
    ]);
  });

  it("renders the same structure as the input", () => {
    const { template } = importHtml(
      `<nav class="menu">
        <ul>
          <li><a href="/a">A</a></li>
          <li><a href="/b">B</a> <span>new</span></li>
        </ul>
      </nav>`,
      literal,
    );
    expect(markupOf(template.children)).toBe(
      [
        '<nav class="menu"',
        "  ><ul",
        "    ><li",
        '      ><a href="/a">A</a',
        "    ></li",
        "    ><li",
        '      ><a href="/b">B</a> <span>new</span',
        "    ></li",
        "  ></ul",
        "></nav>",
      ].join("\n"),
    );
  });
});

describe("what the input is", () => {
  it("takes the body of a whole document, and says so", () => {
    const html =
      '<!doctype html><html><head><title>t</title><style>.a { color: red }</style></head><body><main class="a">x</main></body></html>';
    const result = importHtml(html, literal);
    expect(result.template.children).toHaveLength(1);
    expect((result.template.children[0] as ElementNode).tag).toBe("main");
    expect(result.stylesheet).toBe(".a { color: red }");
    expect(messages(html)).toContainEqual(
      expect.stringContaining("The HTML is a whole document"),
    );
  });

  it("takes the one element a selector names", () => {
    const html =
      '<header>h</header><main><section id="hero" class="card">x</section><section class="card">y</section></main>';
    expect(rootOf(html, { select: "main > #hero" }).attributes?.id).toBe(
      "hero",
    );
    expect(rootOf(html, { select: "main section.card" }).attributes?.id).toBe(
      "hero",
    );
    expect(messages(html, { select: ".card" })).toContainEqual(
      expect.stringContaining("matches 2 elements; the first is imported"),
    );
  });

  it("refuses a selector that matches nothing or that it does not read", () => {
    expect(() => importHtml("<p>x</p>", { select: ".none" })).toThrow(
      "The selector '.none' matches no element of the HTML",
    );
    expect(() => importHtml("<p>x</p>", { select: "p:first-child" })).toThrow(
      "which the importer does not read",
    );
  });

  it("refuses HTML with nothing to import", () => {
    expect(() => importHtml("<!-- only a comment -->")).toThrow(
      "The HTML holds no element to import",
    );
  });

  it("reads more than one root element as the roots of one component", () => {
    const html = "<dt>Term</dt>\n<dd>Meaning</dd>";
    const result = importHtml(html, literal);
    expect(result.template.children).toHaveLength(2);
    expect(messages(html)).toContainEqual(
      expect.stringContaining("The HTML has 2 root nodes"),
    );
  });
});

describe("the name", () => {
  it("comes from the option, then the file, then the root class", () => {
    const html = '<div class="media-card__x media-card"></div>';
    expect(importHtml(html, { name: "Tile", fileName: "a.html" }).name).toBe(
      "Tile",
    );
    expect(importHtml(html, { fileName: "pages/user-menu.html" }).name).toBe(
      "UserMenu",
    );
    expect(importHtml(html, { fileName: "button--large.html" }).name).toBe(
      "Button",
    );
    expect(importHtml('<div class="media-card"></div>').name).toBe("MediaCard");
  });

  it("is Component, and left for a person, when nothing names it", () => {
    expect(importHtml("<div></div>").name).toBe("Component");
    expect(messages("<div></div>")).toContainEqual(
      expect.stringMatching(/^left structure : The component has no name/),
    );
  });
});

describe("what is flagged", () => {
  it("drops scripts and inline event handlers, and lists them", () => {
    const html =
      '<div><button onclick="save()" class="b">Save</button><script src="app.js"></script></div>';
    const root = rootOf(html);
    expect(root.children).toHaveLength(1);
    expect((root.children?.[0] as ElementNode).attributes).toEqual({
      class: "b",
    });
    const listed = messages(html);
    expect(listed).toContainEqual(
      expect.stringMatching(
        /^left script children\[0\]\.children\[0\]: The inline event handler onclick="save\(\)" is dropped/,
      ),
    );
    expect(listed).toContainEqual(
      expect.stringMatching(
        /^left script : A <script> element is dropped \(src="app.js"\)/,
      ),
    );
  });

  it("keeps ids that other attributes refer to, and lists each", () => {
    const html =
      '<div><label for="name">Name</label><input id="name" aria-describedby="hint other"><p id="hint">h</p><p id="free">f</p></div>';
    const listed = messages(html).filter((line) => line.includes(" id "));
    expect(listed).toHaveLength(2);
    expect(listed[0]).toMatch(
      /^left id children\[0\]\.children\[1\]: The id 'name' is referred to by for and is kept as written.*Declare it under the component's 'ids'/,
    );
    expect(listed[1]).toMatch(
      /The id 'hint' is referred to by aria-describedby/,
    );
    expect((rootOf(html).children?.[1] as ElementNode).attributes?.id).toBe(
      "name",
    );
  });

  it("keeps custom elements, template and slot elements, and lists them", () => {
    const html =
      '<div><my-chip tone="loud" selected>x</my-chip><template><p>t</p></template><slot name="a"></slot></div>';
    const [chip, template, slot] = rootOf(html).children as ElementNode[];
    expect(chip).toMatchObject({
      tag: "my-chip",
      attributes: { tone: "loud", selected: "" },
    });
    expect(template.children).toHaveLength(1);
    expect(slot).toMatchObject({ type: "element", tag: "slot" });
    const listed = messages(html);
    expect(listed).toContainEqual(
      expect.stringContaining("<my-chip> is a custom element"),
    );
    expect(listed).toContainEqual(
      expect.stringContaining("A <template> element is kept as an element"),
    );
    expect(listed).toContainEqual(
      expect.stringContaining("replace it with a slot node: { type: 'slot' }"),
    );
  });

  it("writes a form control's static state as its default", () => {
    const html =
      '<form><input value="Ada"><input type="checkbox" value="yes" checked><select><option selected>a</option></select><textarea>Hi\nthere</textarea></form>';
    const [text, checkbox, select, textarea] = rootOf(html)
      .children as ElementNode[];
    expect(text.attributes).toEqual({ defaultValue: "Ada" });
    expect(checkbox.attributes).toEqual({
      type: "checkbox",
      value: "yes",
      defaultChecked: true,
    });
    expect((select.children?.[0] as ElementNode).attributes).toEqual({
      defaultSelected: true,
    });
    expect(textarea.attributes).toEqual({ defaultValue: "Hi\nthere" });
    expect(markupOf([rootOf(html)])).toContain(
      '<input value="Ada"\n  ><input type="checkbox" value="yes" checked',
    );
  });

  it("lists the names the expressions read and the component does not declare", () => {
    const html =
      "<!-- if: open --><p class=\"{{ tone }}\">{{ user.name }} {{ items.map((item) => item.id).join(', ') }}</p><!-- /if -->";
    expect(messages(html, { engineAnnotations: true })).toContainEqual(
      expect.stringMatching(
        /^left props : The expressions read names the component does not declare: open, tone, user, items\./,
      ),
    );
  });

  it("validates a plain import as written", () => {
    const result = importHtml('<p class="a">x</p>', literal);
    expect(result.report.entries.filter((entry) => entry.required)).toEqual([]);
  });
});
