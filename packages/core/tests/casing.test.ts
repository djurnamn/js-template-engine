import { describe, expect, it } from "vitest";

import {
  applyCasing,
  CASE_NAMES,
  resolveCasing,
  resolveCasings,
  splitWords,
  type NameCasing,
} from "../src/casing";

const cased = (name: string, casing: NameCasing): string =>
  applyCasing(name, resolveCasing(casing, "casing"));

describe("splitWords", () => {
  it.each([
    ["iconLabel", ["icon", "Label"]],
    ["icon-label", ["icon", "label"]],
    ["IconLabel", ["Icon", "Label"]],
    ["icon_label", ["icon", "label"]],
    ["icon label", ["icon", "label"]],
    ["HTMLParser", ["HTML", "Parser"]],
    ["parseHTML", ["parse", "HTML"]],
    ["XMLHttpRequest", ["XML", "Http", "Request"]],
    ["IS_LARGE", ["IS", "LARGE"]],
    ["SIZE2XL", ["SIZE2XL"]],
    ["h2", ["h2"]],
    ["2xl", ["2xl"]],
    ["size2xl", ["size2xl"]],
    ["heading2Large", ["heading2", "Large"]],
    ["Level2A", ["Level2", "A"]],
    ["--leading__and-trailing-", ["leading", "and", "trailing"]],
    ["mixed_Case-nameHere", ["mixed", "Case", "name", "Here"]],
    ["ÅngströmUnit", ["Ångström", "Unit"]],
    ["a", ["a"]],
    ["A", ["A"]],
    ["", []],
    ["-_ ", []],
  ])("splits %j", (name, words) => {
    expect(splitWords(name)).toEqual(words);
  });
});

describe("applyCasing", () => {
  it.each([
    ["iconLabel", "kebab", "icon-label"],
    ["IconLabel", "kebab", "icon-label"],
    ["icon_label", "kebab", "icon-label"],
    ["HTMLParser", "kebab", "html-parser"],
    ["iconLabel", "snake", "icon_label"],
    ["icon-label", "camel", "iconLabel"],
    ["IconLabel", "camel", "iconLabel"],
    ["icon-label", "pascal", "IconLabel"],
    ["HTMLParser", "pascal", "HtmlParser"],
    ["HTMLParser", "camel", "htmlParser"],
    ["Icon-Label", "verbatim", "Icon-Label"],
    ["heading2Large", "kebab", "heading2-large"],
    ["2xl", "pascal", "2xl"],
    ["size-2xl", "camel", "size2xl"],
    ["mk-alert", "pascal", "MkAlert"],
    ["DjuiBadge", "kebab", "djui-badge"],
  ] as const)("writes %j in %s case as %j", (name, casing, expected) => {
    expect(cased(name, casing)).toBe(expected);
  });

  it("keeps an acronym in capitals under acronyms: upper", () => {
    const pascal = { case: "pascal", acronyms: "upper" } as const;
    const camel = { case: "camel", acronyms: "upper" } as const;
    expect(cased("HTMLParser", pascal)).toBe("HTMLParser");
    expect(cased("parseHTML", pascal)).toBe("ParseHTML");
    expect(cased("HTMLParser", camel)).toBe("htmlParser");
    expect(cased("parseHTML", camel)).toBe("parseHTML");
    // A word not given in capitals is no acronym.
    expect(cased("html-parser", pascal)).toBe("HtmlParser");
    expect(cased("ATitle", pascal)).toBe("ATitle");
  });

  it("writes kebab and snake case in capitals under letters: upper", () => {
    expect(cased("isLarge", { case: "snake", letters: "upper" })).toBe(
      "IS_LARGE",
    );
    expect(cased("iconLabel", { case: "kebab", letters: "upper" })).toBe(
      "ICON-LABEL",
    );
    expect(cased("IS_LARGE", { case: "snake", letters: "lower" })).toBe(
      "is_large",
    );
  });

  it("returns a name with no word in it as given", () => {
    expect(cased("--", "pascal")).toBe("--");
    expect(cased("", "kebab")).toBe("");
  });

  describe("idempotence", () => {
    // Words of two letters or more: a camel or pascal name cannot tell two
    // one-letter words, or two words of one letter and digits (`H2H2`), from
    // a word in capitals.
    const words = ["icon", "label", "html", "parser", "size2xl", "ab"];
    const names: string[] = [];
    for (const first of words) {
      names.push(first);
      for (const second of words) {
        names.push(`${first}-${second}`, `${first}_${second}-${first}`);
      }
    }
    const casings: NameCasing[] = [
      "kebab",
      "snake",
      "camel",
      "pascal",
      "verbatim",
      { case: "kebab", letters: "upper" },
      { case: "snake", letters: "upper" },
      { case: "camel", acronyms: "upper" },
      { case: "pascal", acronyms: "upper" },
    ];

    it.each(casings)("casing a name already in %j gives it back", (casing) => {
      for (const name of names) {
        const once = cased(name, casing);
        expect(cased(once, casing), `${name} -> ${once}`).toBe(once);
      }
    });

    it("does not hold in camel and pascal case for neighboring one-letter words", () => {
      // Two one-letter words join into capitals alone, which read back as
      // one word: the documented exception.
      expect(cased("aB", "pascal")).toBe("AB");
      expect(cased("AB", "pascal")).toBe("Ab");
      expect(cased("x1Y2", "pascal")).toBe("X1Y2");
      expect(cased("X1Y2", "pascal")).toBe("X1y2");
      expect(cased("myAB", "camel")).toBe("myAb");
      // Kebab and snake case hold for the same names.
      for (const name of ["aB", "x1Y2"]) {
        for (const casing of ["kebab", "snake"] as const) {
          const once = cased(name, casing);
          expect(cased(once, casing)).toBe(once);
        }
      }
      // Verbatim keeps any name.
      expect(cased("aB", "verbatim")).toBe("aB");
    });

    it("gives one name from any spelling of the same words", () => {
      for (const casing of ["kebab", "snake", "camel", "pascal"] as const) {
        const expected = cased("icon-label", casing);
        for (const spelling of ["iconLabel", "IconLabel", "icon_label"]) {
          expect(cased(spelling, casing)).toBe(expected);
        }
      }
    });

    it("keeps acronyms through a second pass under acronyms: upper", () => {
      const pascal = { case: "pascal", acronyms: "upper" } as const;
      for (const name of ["HTMLParser", "parseHTML", "XMLHttpRequest"]) {
        const once = cased(name, pascal);
        expect(cased(once, pascal)).toBe(once);
      }
    });
  });
});

describe("resolveCasing", () => {
  it("fills every option of a case given by name or as an object", () => {
    for (const name of CASE_NAMES) {
      expect(resolveCasing(name, "casing.block")).toEqual({
        case: name,
        acronyms: "word",
        letters: "lower",
      });
    }
    expect(
      resolveCasing({ case: "pascal", acronyms: "upper" }, "casing.block"),
    ).toEqual({ case: "pascal", acronyms: "upper", letters: "lower" });
  });

  it.each([
    ["title", /'casing.block' must be a case, one of 'kebab'/],
    [{ case: "title" }, /'casing.block' must be a case/],
    [{}, /'casing.block' must be a case/],
    [42, /'casing.block' must be a case/],
    [{ case: "kebab", acronyms: "upper" }, /'casing.block.acronyms' applies/],
    [{ case: "snake", acronyms: "word" }, /'casing.block.acronyms' applies/],
    [{ case: "verbatim", acronyms: "upper" }, /acronyms' applies/],
    [{ case: "pascal", letters: "upper" }, /'casing.block.letters' applies/],
    [{ case: "camel", letters: "lower" }, /'casing.block.letters' applies/],
    [{ case: "verbatim", letters: "upper" }, /letters' applies/],
    [{ case: "pascal", acronyms: "caps" }, /must be 'word' or 'upper'/],
    [{ case: "kebab", letters: "caps" }, /must be 'lower' or 'upper'/],
    [{ case: "kebab", separator: "." }, /has no 'separator' option/],
  ])("rejects %j", (casing, message) => {
    expect(() => resolveCasing(casing, "casing.block")).toThrow(message);
  });
});

describe("resolveCasings", () => {
  const defaults = { block: "kebab", element: "kebab" } as const;

  it("gives each part its casing, or its default", () => {
    expect(resolveCasings(undefined, defaults).block.case).toBe("kebab");
    const casings = resolveCasings({ element: "camel" }, defaults);
    expect(casings.block.case).toBe("kebab");
    expect(casings.element.case).toBe("camel");
  });

  it("rejects a value that is no object, an unknown part and a bad casing", () => {
    expect(() => resolveCasings("pascal", defaults)).toThrow(
      /'casing' must be an object/,
    );
    expect(() => resolveCasings({ component: "pascal" }, defaults)).toThrow(
      "'casing' has no 'component' part; it takes 'block', 'element'",
    );
    expect(() => resolveCasings({ block: "title" }, defaults)).toThrow(
      /'casing.block' must be a case/,
    );
  });
});
