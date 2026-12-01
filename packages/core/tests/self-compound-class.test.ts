import type {
  NestedStyleObject,
  SelfCompoundClassReader,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { SCSS_DIALECT } from "@js-template-engine/extension-sass";

import { serializeRules } from "../src/html/writers/css";
import { serializeNestedRules } from "../src/html/writers/nested-blocks";
import { answerSelfCompoundClass } from "../src/self-compound-class";

/*
 * A reader says what a class is, never where: one that calls every class
 * the node's own, without a thought for the selector around the key, must
 * still not take a key out of that selector.
 */
const naive: SelfCompoundClassReader = (className) => ({
  form: "single-class",
  ownerClass: "card",
  className,
});
const dropping: SelfCompoundClassReader = () => ({
  form: "dropped",
  ownerClass: "card",
});

const style: NestedStyleObject = {
  "&.big": { color: "red", "&.alias": { color: "blue" } },
  ":hover": { "&.big": { color: "green" } },
  "@media print": { "&.big": { color: "black" } },
  ".dark &": { "&.big": { color: "white" } },
};

describe("a reader that answers for every class", () => {
  it("collapses only where & is the owner class, in flat css", () => {
    expect(serializeRules(".card", style, [naive])).toEqual([
      ".big {\n  color: red;\n}",
      ".big.alias {\n  color: blue;\n}",
      ".card:hover.big {\n  color: green;\n}",
      "@media print {\n  .big {\n    color: black;\n  }\n}",
      ".dark .card.big {\n  color: white;\n}",
    ]);
  });

  it("keeps every compound where the rule is written under another class", () => {
    expect(
      serializeRules(".other", { "&.big": { color: "red" } }, [naive]),
    ).toEqual([".other.big {\n  color: red;\n}"]);
  });

  it("writes the same selectors as nested blocks", () => {
    const nested = serializeNestedRules(
      ".card",
      style,
      [naive],
      SCSS_DIALECT,
    ).join("\n");
    expect(nested).toContain("&:hover {\n    &.big {");
    expect(nested).toContain(".dark & {\n    &.big {");
    expect(nested).not.toMatch(/^\s*\.big \{[^}]*green/m);
  });

  it("drops a rule only where & is the owner class", () => {
    expect(
      serializeRules(
        ".card",
        { "&.x": { color: "red" }, ":hover": { "&.x": { color: "blue" } } },
        [dropping],
      ),
    ).toEqual([".card:hover.x {\n  color: blue;\n}"]);
  });
});

describe("answerSelfCompoundClass", () => {
  it("counts an answer only for the owner class it names", () => {
    expect(answerSelfCompoundClass([naive], "big", ".card").form).toBe(
      "single-class",
    );
    expect(answerSelfCompoundClass([naive], "big", ".card:hover").form).toBe(
      "as-written",
    );
    expect(answerSelfCompoundClass([naive], "big", ".card, .x").form).toBe(
      "as-written",
    );
    expect(answerSelfCompoundClass([naive], "big").form).toBe("single-class");
    expect(answerSelfCompoundClass(undefined, "big", ".card").form).toBe(
      "as-written",
    );
  });

  it("lets a dropped answer win over a single class", () => {
    expect(
      answerSelfCompoundClass([naive, dropping], "big", ".card").form,
    ).toBe("dropped");
  });
});
