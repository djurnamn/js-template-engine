import { process } from "@js-template-engine/core";
import { parseFragment } from "parse5";
import { describe, expect, it } from "vitest";

import { importHtml } from "../src/import-html";

// What a browser renders of markup, as far as whitespace decides it: the
// text, the tags it sits in, and one space wherever collapsible whitespace
// separates two pieces of a line. Written without the importer, from the
// CSS rules for `white-space: normal`: a run of spaces, tabs and line
// breaks is one space, and none at the start or the end of a line. A line
// starts and ends at a block. A non-breaking space is no such whitespace.

const BLOCKS = new Set([
  "div",
  "p",
  "section",
  "ul",
  "li",
  "h2",
  "br",
  "table",
  "tbody",
  "tr",
  "td",
  "pre",
]);

interface Parsed {
  nodeName: string;
  tagName?: string;
  value?: string;
  childNodes?: Parsed[];
}

const textOf = (node: Parsed): string =>
  node.nodeName === "#text"
    ? (node.value ?? "")
    : (node.childNodes ?? []).map(textOf).join("");

function rendered(html: string): string {
  const out: string[] = [];
  // Whether a collapsible space may still be written on the current line.
  let pendingSpace = false;
  let lineHasContent = false;
  const endLine = (): void => {
    pendingSpace = false;
    lineHasContent = false;
  };
  const visit = (nodes: Parsed[]): void => {
    for (const node of nodes) {
      if (node.nodeName === "#comment") {
        continue;
      }
      if (node.nodeName === "#text") {
        for (const character of node.value ?? "") {
          if (" \t\n\r\f".includes(character)) {
            pendingSpace = lineHasContent;
          } else {
            if (pendingSpace) {
              out.push(" ");
            }
            pendingSpace = false;
            lineHasContent = true;
            out.push(character);
          }
        }
        continue;
      }
      const tag = node.tagName ?? "";
      if (tag === "pre") {
        // Every character of a pre is rendered.
        endLine();
        out.push(`[pre]${textOf(node)}[/pre]`);
        continue;
      }
      if (tag === "select") {
        // A select is one box in its line; each option shows its text.
        if (pendingSpace) {
          out.push(" ");
          pendingSpace = false;
        }
        out.push(
          `<select>${(node.childNodes ?? [])
            .filter((child) => child.tagName === "option")
            .map(
              (child) =>
                `(${textOf(child)
                  .replace(/[ \t\n\r\f]+/g, " ")
                  .trim()})`,
            )
            .join("")}</select>`,
        );
        lineHasContent = true;
        continue;
      }
      if (BLOCKS.has(tag)) {
        endLine();
        out.push(`[${tag}]`);
        visit(node.childNodes ?? []);
        endLine();
        out.push(`[/${tag}]`);
      } else {
        // An inline box: a space collapses across its edges, and is kept
        // on the side it was written.
        if (pendingSpace) {
          out.push(" ");
          pendingSpace = false;
        }
        out.push(`<${tag}>`);
        if ((node.childNodes ?? []).length === 0) {
          lineHasContent = true;
        }
        visit(node.childNodes ?? []);
        out.push(`</${tag}>`);
      }
    }
  };
  visit((parseFragment(html) as unknown as Parsed).childNodes ?? []);
  // Where a collapsed space sits against an inline tag does not show.
  return out
    .join("")
    .replace(/ ((?:<\/?[\w-]+>)+)/g, "$1 ")
    .replace(/ +/g, " ")
    .replace(/ ((?:<\/?[\w-]+>)*)\[/g, "$1[")
    .replace(/\](((?:<\/?[\w-]+>)*)) /g, "]$1");
}

/** The html output of the template an import writes, without its own breaks. */
function reimported(html: string): string {
  const { template } = importHtml(html, { convention: "none" });
  return process(template.children).files[0].content.replace(/\n$/, "");
}

/** A small generator with a seed, so a failure can be run again. */
function generator(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const INLINE = ["span", "b", "a", "del", "ins", "kbd", "em", "x-chip", "blink"];
const SPACES = ["", "", " ", "\n", "\n  ", " \n\t", "  "];
const WORDS = ["a", "word", "two words", " ", "x ", "&nbsp;y", "."];

function generate(random: () => number, depth: number, block: boolean): string {
  const pick = <Item>(items: Item[]): Item =>
    items[Math.floor(random() * items.length)];
  let html = pick(SPACES);
  const count = 1 + Math.floor(random() * 4);
  for (let index = 0; index < count; index += 1) {
    const kind = random();
    if (kind < 0.3) {
      html += pick(WORDS);
    } else if (kind < 0.4) {
      html += "<!-- note -->";
    } else if (kind < 0.45) {
      html += pick([
        "<br>",
        `<select>${pick(SPACES)}<option>${pick(SPACES)}one${pick(SPACES)}</option>${pick(SPACES)}<option>two</option>${pick(SPACES)}</select>`,
      ]);
    } else if (kind < 0.5 && block) {
      html += pick([
        `<table>${pick(SPACES)}<tbody>${pick(SPACES)}<tr>${pick(SPACES)}<td>${pick(SPACES)}${pick(WORDS)}${pick(SPACES)}</td>${pick(SPACES)}<td>${pick(SPACES)}<b>c</b>${pick(SPACES)}<i>d</i>${pick(SPACES)}</td>${pick(SPACES)}</tr>${pick(SPACES)}</tbody>${pick(SPACES)}</table>`,
        `<pre>${pick(SPACES)}  two\n   lines <b> b </b>${pick(SPACES)}</pre>`,
      ]);
    } else if (kind < 0.75 || depth === 0 || !block) {
      const tag = pick(INLINE);
      html += `<${tag}>${depth === 0 ? pick(WORDS) : generate(random, depth - 1, false)}</${tag}>`;
    } else {
      const tag = pick(["div", "section"]);
      html += `<${tag}>${generate(random, depth - 1, true)}</${tag}>`;
    }
    html += pick(SPACES);
  }
  return html;
}

describe("whitespace, as a browser renders it", () => {
  it.each([
    [
      "a space between two inline elements on two lines",
      "<p><del>a</del>\n<ins>b</ins></p>",
    ],
    ["the same for kbd", "<p><kbd>Ctrl</kbd>\n<kbd>C</kbd></p>"],
    ["the same beside a comment", "<p><b>a</b>\n<!-- note -->\n<i>b</i></p>"],
    [
      "the same for an unknown and a custom element",
      "<p><blink>a</blink>\n<x-chip>b</x-chip></p>",
    ],
    [
      "the same for tspan",
      "<svg><text><tspan>a</tspan>\n<tspan>b</tspan></text></svg>",
    ],
    [
      "a non-breaking space alone in a cell",
      "<table><tbody><tr><td>\n&nbsp;</td></tr></tbody></table>",
    ],
    [
      "a non-breaking space before a line break",
      "<p>Price:&nbsp;\n<b>4</b></p>",
    ],
    [
      "indentation in blocks",
      "<div>\n  <p>\n    text\n  </p>\n  <p>more</p>\n</div>",
    ],
    ["a line break before a block", "<div>text\n<p>block</p>\nafter</div>"],
    [
      "indentation inside an inline element",
      '<p>see <a href="#">\n  this\n</a> now</p>',
    ],
    ["a break element", "<p>one<br>\n  two</p>"],
  ])("keeps %s", (_, html) => {
    expect(rendered(reimported(html))).toBe(rendered(html));
  });

  it("keeps the non-breaking space itself", () => {
    expect(
      JSON.stringify(
        importHtml(
          "<table><tbody><tr><td>\n&nbsp;</td></tr></tbody></table><p>Price:&nbsp;\n<b>4</b></p>",
          {
            convention: "none",
          },
        ).template,
      ),
    ).toContain('"content":" "');
    expect(reimported("<p>Price:&nbsp;\n<b>4</b></p>")).toContain(
      "<p>Price:\u00a0 <b>4</b",
    );
  });

  it("holds for generated mixtures of inline and block content", () => {
    const random = generator(20261120);
    for (let run = 0; run < 400; run += 1) {
      const html = `<div>${generate(random, 3, true)}</div>`;
      expect(rendered(reimported(html)), html).toBe(rendered(html));
    }
  });

  it("writes no space where none renders", () => {
    expect(reimported("<div>\n  <p>\n    text\n  </p>\n</div>")).toBe(
      "<div\n  ><p>text</p\n></div>",
    );
  });

  it("follows the stylesheet's display where a rule plainly names the element, and lists it", () => {
    const html =
      '<div class="row">\n  <div class="row__chip">a</div>\n  <div class="row__chip">b</div>\n</div>';
    const plain = importHtml(html, { convention: "none" });
    expect(JSON.stringify(plain.template)).not.toContain('"content":" "');

    const styled = importHtml(html, {
      convention: "none",
      stylesheet: ".row__chip { display: inline-block }",
    });
    expect(
      (styled.template.children[0] as { children: unknown[] }).children,
    ).toHaveLength(3);
    expect(JSON.stringify(styled.template)).toContain('"content":" "');
    const listed = styled.report.entries.filter((entry) =>
      entry.message.includes("sets 'display: inline-block'"),
    );
    expect(listed).toHaveLength(2);
    expect(listed[0]).toMatchObject({
      kind: "guessed",
      topic: "whitespace",
      path: "children[0].children[0]",
    });
    expect(listed[0].message).toContain(
      "The stylesheet's rule '.row__chip' sets 'display: inline-block' on <div.row__chip>, which its tag alone lays out as a block",
    );
  });

  it("reads a span the stylesheet makes a block as one", () => {
    const styled = importHtml(
      '<p class="t"><span class="t__line">a</span>\n<span class="t__line">b</span></p>',
      { convention: "none", stylesheet: ".t__line { display: block }" },
    );
    expect(JSON.stringify(styled.template)).not.toContain('"content":" "');
    expect(styled.report.entries).toContainEqual(
      expect.objectContaining({ kind: "guessed", topic: "whitespace" }),
    );
  });

  it("lists a display set under a state or in a context, and reads the element by its tag", () => {
    const styled = importHtml(
      '<div class="row">\n  <div class="row__chip">a</div>\n  <div class="row__chip">b</div>\n</div>',
      {
        convention: "none",
        stylesheet: ".row--tight .row__chip { display: inline-block }",
      },
    );
    expect(JSON.stringify(styled.template)).not.toContain('"content":" "');
    expect(styled.report.entries).toContainEqual(
      expect.objectContaining({
        kind: "guessed",
        topic: "whitespace",
        message: expect.stringContaining(
          "under a state or in a context the import does not evaluate",
        ),
      }),
    );
  });

  it("reports a white-space declaration that makes whitespace significant", () => {
    const { report } = importHtml('<p class="code">a\n  b</p>', {
      stylesheet: ".code { white-space: pre-wrap }",
    });
    expect(report.entries).toContainEqual(
      expect.objectContaining({
        kind: "left",
        topic: "whitespace",
        message: expect.stringContaining(
          "The stylesheet sets 'white-space: pre-wrap'",
        ),
      }),
    );
  });
});
