import { describe, expect, it } from "vitest";

import {
  conditionsAreExclusive,
  enclosedConditionGroup,
  readCondition,
} from "../src/condition-exclusivity";

describe("conditionsAreExclusive", () => {
  it.each<[string, string]>([
    ["size === 'small'", "size === 'large'"],
    ['size === "small"', "size === 'large'"],
    ["props.size === 1", "props.size === 2"],
    ["count === '1'", "count === 1"],
    ["  tone==='a' ", "tone  ===  'b'"],
    ["(tone === 'a')", "(tone === 'b')"],
    ["tone === 'a'", "'b' === tone"],
    ["tone === 'a'", "tone !== 'a'"],
    ["open", "!(open)"],
    ["open", "!open"],
    ["busy === true", "busy === false"],
    ["(open)", "(!(open))"],
    ["!(a && b)", "a && b"],
    ["props.open", "!props.open"],
    ["((tone === 'a'))", 'tone === "b"'],
    ["count === 1", "1.5 === count"],
    ["count !== 1e3", "count === 1000"],
    ["value === null", "value === undefined"],
  ])("proves %s and %s exclusive", (first, second) => {
    expect(conditionsAreExclusive(first, second)).toBe(true);
    expect(conditionsAreExclusive(second, first)).toBe(true);
  });

  it.each<[string, string]>([
    ["size === 'small'", "size === 'small'"],
    ["count === 1", "count === 1.0"],
    ["size === 'small'", "tone === 'large'"],
    ["force || tone === 'a'", "force || tone === 'b'"],
    ["tone === 'a' || force", "tone === 'b' || force"],
    ["flag ? tone === 'a' : true", "flag ? tone === 'b' : true"],
    ["tone !== 'a'", "tone !== 'b'"],
    ["open", "!(closed)"],
    ["a || b", "a"],
    ["a || b", "!a"],
    ["a && b", "!a"],
    ["size === 'a'", "tone === 'b'"],
    ["size !== 'a'", "tone === 'a'"],
    ["open ? size === 'a' : false", "size === 'b'"],
    ["!open", "!(open)"],
    ["(a) || (b)", "!(a) || (b)"],
    ["true === false", "false === true"],
    ["count === 1000", "count === 1e3"],
    ["size() === 'a'", "size() === 'b'"],
    ["sizes[0] === 'a'", "sizes[0] === 'b'"],
    ["size == 'a'", "size == 'b'"],
    ["size === 'a' && ready", "size === 'b'"],
    ["size === 'it\\'s'", "size === 'b'"],
    ["size === small", "size === large"],
  ])("does not take %s and %s for exclusive", (first, second) => {
    expect(conditionsAreExclusive(first, second)).toBe(false);
    expect(conditionsAreExclusive(second, first)).toBe(false);
  });
});

describe("readCondition", () => {
  it("reads a negation of anything as the negation of its subject", () => {
    expect(readCondition(" !( a && b ) ")).toEqual({
      subject: "a && b",
      negated: true,
    });
    expect(readCondition("!!open")).toEqual({
      subject: "!!open",
      negated: false,
    });
    expect(readCondition("(!(!(open)))")).toEqual({
      subject: "open",
      negated: false,
    });
  });

  it("reads a comparison in one spelling, whichever way it is written", () => {
    const reading = {
      subject: 'size === "sm"',
      negated: false,
      comparison: { name: "size", literal: '"sm"' },
    };
    expect(readCondition("size === 'sm'")).toEqual(reading);
    expect(readCondition('("sm"===size)')).toEqual(reading);
    expect(readCondition("!(size !== 'sm')")).toEqual(reading);
    expect(readCondition("size !== 'sm'")).toEqual({
      ...reading,
      negated: true,
    });
    expect(readCondition("count === 1.0").comparison).toEqual({
      name: "count",
      literal: "1",
    });
  });

  it("reads anything else as its text", () => {
    for (const condition of [
      "size == 'sm'",
      "size() === 'sm'",
      "sizes[0] === 'sm'",
      "size === other",
      "size === 'it\\'s'",
      "true === false",
      "a || size === 'sm'",
    ]) {
      expect(readCondition(condition)).toEqual({
        subject: condition,
        negated: false,
      });
    }
  });
});

describe("enclosedConditionGroup", () => {
  it("finds a group only where it spans the whole text", () => {
    expect(enclosedConditionGroup("(a || b)", "(")).toBe("a || b");
    expect(enclosedConditionGroup("(a) || (b)", "(")).toBeUndefined();
    expect(enclosedConditionGroup("(a === ')')", "(")).toBe("a === ')'");
    expect(enclosedConditionGroup("!(a)", "!(")).toBe("a");
    expect(enclosedConditionGroup("!(a) && b", "!(")).toBeUndefined();
  });
});
