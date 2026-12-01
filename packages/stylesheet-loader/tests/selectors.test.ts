import { describe, expect, it } from "vitest";

import {
  canonicalSelector,
  resolveNestedSelector,
  specificityOf,
  splitSubject,
} from "../src/selectors";

describe("splitSubject", () => {
  it("splits a selector at its rightmost compound", () => {
    const { context, subject } = splitSubject(
      ".card--large  >  a.card__title:hover::before",
    );
    expect(context).toBe(".card--large > ");
    expect(subject.map((part) => [part.kind, part.text])).toEqual([
      ["type", "a"],
      ["class", ".card__title"],
      ["pseudo-class", ":hover"],
      ["pseudo-element", "::before"],
    ]);
  });

  it("reads a single-colon pseudo-element as one", () => {
    expect(splitSubject(".card:after").subject[1].kind).toBe("pseudo-element");
  });
});

describe("canonicalSelector", () => {
  it("orders the simple selectors of a compound", () => {
    expect(canonicalSelector(".card--large.card:hover")).toBe(
      canonicalSelector(".card.card--large:hover"),
    );
  });

  it("keeps what follows a pseudo-element in place", () => {
    expect(canonicalSelector(".b.a::before:hover")).toBe(".a.b::before:hover");
  });
});

describe("specificityOf", () => {
  it.each([
    [".card", [0, 1, 0]],
    ["a.card:hover", [0, 2, 1]],
    ["#hero .card::before", [1, 1, 1]],
    [".card:where(:not(.card--large))", [0, 1, 0]],
    [".card:is(.a, #b)", [1, 1, 0]],
    [".card:not(.a.b)", [0, 3, 0]],
    ["*", [0, 0, 0]],
  ])("%s", (selector, expected) => {
    expect(specificityOf(selector)).toEqual(expected);
  });
});

describe("resolveNestedSelector", () => {
  it.each([
    [[".card"], "&:hover", [".card:hover"]],
    [[".card"], ".title", [".card .title"]],
    [[".card"], "> .title", [".card > .title"]],
    [[".card"], ".theme-dark &", [".theme-dark .card"]],
    [[".card"], "&.is-open", [".card.is-open"]],
    [[".a .b"], "&:hover", [".a .b:hover"]],
    [[".a .b"], ".x &", [".x :is(.a .b)"]],
    [[".a", ".b"], "&:hover", [".a:hover", ".b:hover"]],
    [[".a", "#b"], "& .c", [":is(.a, #b) .c"]],
    [["div"], ".x&", [".x:is(div)"]],
    [[".card"], "& + &", [".card + .card"]],
  ])("%j with %s", (parents, nested, expected) => {
    expect(resolveNestedSelector(parents, nested)).toEqual(expected);
  });
});
