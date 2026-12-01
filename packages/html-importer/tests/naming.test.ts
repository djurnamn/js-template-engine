import { process } from "@js-template-engine/core";
import type { ElementNode } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { importHtml, type ImportHtmlOptions } from "../src/import-html";

const card = `<article class="media-card media-card--featured promo">
  <h2 class="media-card__title media-card__title--large">Title</h2>
  <p class="media-card__body-text">Text</p>
</article>`;

const suitCard = `<article class="MediaCard MediaCard--featured is-open promo">
  <h2 class="MediaCard-title MediaCard-title--large">Title</h2>
  <p class="MediaCard-bodyText">Text</p>
</article>`;

/** Each element's class attribute in the html output, in order. */
function classesOf(html: string): string[] {
  return [...html.matchAll(/class="([^"]*)"/g)].map((match) =>
    match[1].split(" ").sort().join(" "),
  );
}

/** Imports HTML and renders the template with the extension it names. */
function renderedBack(html: string, options: ImportHtmlOptions = {}): string[] {
  const result = importHtml(html, options);
  return classesOf(
    process(result.template, { extensions: result.extensions }).files[0]
      .content,
  );
}

describe("BEM, read in reverse", () => {
  const result = importHtml(card, { fileName: "media-card.html" });
  const root = result.template.children[0] as ElementNode;
  const [title, text] = root.children as ElementNode[];

  it("reads the root as the component, with its static modifiers", () => {
    expect(root.naming).toEqual({ modifiers: ["featured"] });
  });

  it("keeps a class the convention cannot explain as a literal class", () => {
    expect(root.attributes).toEqual({ class: "promo" });
    expect(result.report.entries).toContainEqual(
      expect.objectContaining({
        kind: "inferred",
        topic: "naming",
        path: "children[0]",
        message: expect.stringContaining("The class 'promo'"),
      }),
    );
  });

  it("reads parts and their modifiers, names in camel case", () => {
    expect(title.naming).toEqual({ part: "title", modifiers: ["large"] });
    expect(title.attributes).toBeUndefined();
    expect(text.naming).toEqual({ part: "bodyText" });
  });

  it("reports the convention and its score", () => {
    expect(result.convention).toEqual({
      name: "bem",
      options: {},
      required: {},
      explained: 5,
      total: 6,
      chosen: true,
    });
  });

  it("renders back exactly the classes of the input", () => {
    expect(renderedBack(card, { fileName: "media-card.html" })).toEqual(
      classesOf(card),
    );
  });
});

describe("SUIT CSS, read in reverse", () => {
  const result = importHtml(suitCard, { name: "MediaCard" });
  const root = result.template.children[0] as ElementNode;

  it("is chosen by score, with states read as states", () => {
    expect(result.convention).toMatchObject({
      name: "suit",
      options: {},
      explained: 6,
      total: 7,
      chosen: true,
    });
    expect(root.naming).toEqual({ modifiers: ["featured"], states: ["open"] });
    expect((root.children?.[1] as ElementNode).naming).toEqual({
      part: "bodyText",
    });
  });

  it("renders back exactly the classes of the input", () => {
    expect(renderedBack(suitCard, { name: "MediaCard" })).toEqual(
      classesOf(suitCard),
    );
  });
});

describe("the options a convention needs", () => {
  it("reports the casing of a block written in pascal case", () => {
    const html =
      '<div class="UserMenu"><a class="UserMenu__item UserMenu__item--active">x</a></div>';
    const result = importHtml(html, { convention: "bem" });
    expect(result.convention?.options).toEqual({ casing: { block: "pascal" } });
    expect(result.report.entries).toContainEqual(
      expect.objectContaining({
        kind: "left",
        topic: "naming",
        message: expect.stringContaining('{"casing":{"block":"pascal"}}'),
      }),
    );
    expect(renderedBack(html, { convention: "bem" })).toEqual(classesOf(html));
  });

  it("reads a state class under BEM as a state, with the option that writes it", () => {
    const html = '<nav class="menu is-open"><a class="menu__item">x</a></nav>';
    const result = importHtml(html, { convention: "bem" });
    expect((result.template.children[0] as ElementNode).naming).toEqual({
      states: ["open"],
    });
    expect(result.convention?.options).toEqual({ state: "class" });
    expect(renderedBack(html, { convention: "bem" })).toEqual(classesOf(html));
  });

  it("reads a namespace when the name is known", () => {
    const html = '<div class="mk-alert"><p class="mk-alert__title">x</p></div>';
    const named = importHtml(html, { name: "Alert", convention: "bem" });
    expect(named.convention?.options).toEqual({ namespace: "mk" });
    expect((named.template.children[0] as ElementNode).naming).toBeUndefined();
    expect(named.report.entries).toContainEqual(
      expect.objectContaining({ kind: "guessed", topic: "naming" }),
    );
    expect(renderedBack(html, { name: "Alert", convention: "bem" })).toEqual(
      classesOf(html),
    );
  });

  it("invents no namespace when the name comes from the class", () => {
    const html = '<div class="mk-alert"><p class="mk-alert__title">x</p></div>';
    const result = importHtml(html, { convention: "bem" });
    expect(result.name).toBe("MkAlert");
    expect(result.convention?.options).toEqual({});
  });

  it("uses the options it is given and nothing else", () => {
    const html = '<div class="mk-alert"><p class="mk-alert__title">x</p></div>';
    const options: ImportHtmlOptions = {
      name: "Alert",
      convention: { convention: "bem", options: { namespace: "mk" } },
    };
    const result = importHtml(html, options);
    expect(result.convention).toMatchObject({
      options: { namespace: "mk" },
      required: {},
      chosen: false,
    });
    expect(renderedBack(html, options)).toEqual(classesOf(html));
  });

  it("names the component on the root when the given name does not give its class", () => {
    const html = '<div class="tile"><p class="tile__text">x</p></div>';
    const result = importHtml(html, { name: "Card", convention: "bem" });
    expect((result.template.children[0] as ElementNode).naming).toEqual({
      component: "Tile",
    });
    expect(renderedBack(html, { name: "Card", convention: "bem" })).toEqual(
      classesOf(html),
    );
  });
});

describe("what is never invented", () => {
  it("names nothing when the root has no class", () => {
    const result = importHtml('<div><p class="text">x</p></div>');
    expect(result.convention).toBeUndefined();
    expect(JSON.stringify(result.template)).not.toContain("naming");
  });

  it("keeps every class with convention none", () => {
    const result = importHtml(card, { convention: "none" });
    expect(result.convention).toBeUndefined();
    expect(result.extensions).toEqual([]);
    expect(
      (result.template.children[0] as ElementNode).attributes?.class,
    ).toEqual(["media-card", "media-card--featured", "promo"]);
  });

  it("keeps a class of another component literal, and says so", () => {
    const html =
      '<div class="card"><button class="button button--small card__action">x</button></div>';
    const result = importHtml(html, { convention: "bem" });
    const button = (result.template.children[0] as ElementNode)
      .children?.[0] as ElementNode;
    expect(button.naming).toEqual({ part: "action" });
    expect(button.attributes?.class).toEqual(["button", "button--small"]);
    expect(
      result.report.entries.filter((entry) =>
        entry.message.includes("looks like another component's"),
      ),
    ).toHaveLength(2);
    expect(renderedBack(html, { convention: "bem" })).toEqual(classesOf(html));
  });

  it("gives a root the convention does not name no name", () => {
    const html =
      '<div class="tabs"><a class="tabs__tab">a</a></div><div class="note">n</div>';
    const result = importHtml(html, { convention: "bem" });
    expect((result.template.children[1] as ElementNode).naming).toBe(false);
    expect(renderedBack(html, { convention: "bem" })).toEqual(classesOf(html));
  });

  it("reads a conditional modifier class of the engine output as a variant arm", () => {
    const html =
      '<!-- if size === \'lg\': class="chip--lg" --><!-- if size === \'sm\': class="chip--sm" --><span class="chip">x</span>';
    const result = importHtml(html, {
      convention: "bem",
      engineAnnotations: true,
    });
    const chip = result.template.children[0] as ElementNode;
    expect(chip.variants).toEqual([
      { condition: "size === 'lg'", modifier: "lg" },
      { condition: "size === 'sm'", modifier: "sm" },
    ]);
    expect(chip.conditionalAttributes).toBeUndefined();
    expect(
      process(result.template, { extensions: result.extensions }).files[0]
        .content,
    ).toBe(`${html}\n`);
  });

  it("keeps conditional classes as written where arms would change their order", () => {
    const html =
      '<!-- if size === \'lg\': class="chip--lg" --><!-- if on: class="other" --><span class="chip">x</span>';
    const chip = importHtml(html, {
      convention: "bem",
      engineAnnotations: true,
    }).template.children[0] as ElementNode;
    expect(chip.variants).toBeUndefined();
    expect(chip.conditionalAttributes).toHaveLength(2);
  });
});
