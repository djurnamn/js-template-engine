import type { Extension } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { sortExtensionsByKind } from "../src/extension-order";

const of = (key: string, kind?: string): Extension =>
  ({ key, ...(kind === undefined ? {} : { kind }) }) as Extension;

describe("sortExtensionsByKind", () => {
  it("gives every kind its place and keeps the order within one", () => {
    const sorted = sortExtensionsByKind([
      of("unknown", "other"),
      of("source"),
      of("scope", "class-scope"),
      of("language", "stylesheet-language"),
      of("framework", "framework"),
      of("target", "target"),
      of("second", "styling"),
      of("first", "styling"),
      of("names"),
    ]);
    expect(sorted.map(({ key }) => key)).toEqual([
      "second",
      "first",
      "target",
      "framework",
      "language",
      "scope",
      "source",
      "names",
      "unknown",
    ]);
  });

  it("returns a copy", () => {
    const given = [of("a", "target"), of("b", "styling")];
    sortExtensionsByKind(given);
    expect(given.map(({ key }) => key)).toEqual(["a", "b"]);
  });
});
