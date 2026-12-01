import { describe, expect, it } from "vitest";

import { isClassMerge, tailwind } from "../src/tailwind-extension";

const classMerge = { importSource: "tailwind-merge", name: "twMerge" };

describe("tailwind({ classMerge })", () => {
  it("declares the function as the class list function under output: classes", () => {
    expect(tailwind({ classMerge }).classListFunction).toEqual({
      ...classMerge,
      description:
        "the function the Tailwind extension's classMerge option names",
    });
    expect(
      tailwind({ output: "classes", classMerge }).classListFunction,
    ).toMatchObject(classMerge);
  });

  it("declares none without the option", () => {
    expect(tailwind()).not.toHaveProperty("classListFunction");
  });

  it("takes a path or an alias as the module, for a function of the kit", () => {
    expect(
      tailwind({
        classMerge: { importSource: "@/lib/class-names", name: "cn" },
      }).classListFunction,
    ).toMatchObject({ importSource: "@/lib/class-names", name: "cn" });
  });

  it.each(["styles", "apply"] as const)(
    "is an error under output: %s, where the class list holds no utility",
    (output) => {
      expect(() => tailwind({ output, classMerge })).toThrow(
        `tailwind({ output: '${output}', classMerge }) has no class to merge`,
      );
    },
  );

  it.each([
    { importSource: "", name: "twMerge" },
    { importSource: "tailwind'merge", name: "twMerge" },
    { importSource: "tailwind-merge", name: "tw-merge" },
    { importSource: "tailwind-merge", name: "default" },
    { importSource: "tailwind-merge", name: "class" },
    { importSource: "tailwind-merge", name: "twMerge", extra: true },
    { importSource: "tailwind-merge" },
    "tailwind-merge",
  ])("rejects %j", (value) => {
    expect(() => tailwind({ classMerge: value as never })).toThrow(
      "tailwind({ classMerge }) takes the module a function is imported from",
    );
  });

  it("offers its check of the option to the callers that word their own error", () => {
    expect(isClassMerge(classMerge)).toBe(true);
    expect(isClassMerge({ ...classMerge, name: "class" })).toBe(false);
    expect(isClassMerge(undefined)).toBe(false);
  });
});
