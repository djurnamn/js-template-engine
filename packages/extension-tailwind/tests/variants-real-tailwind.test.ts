import {
  createNamingExtension,
  process,
  type StylingExtension,
  TemplateError,
} from "@js-template-engine/core";
import type {
  ElementNode,
  NestedStyleObject,
  Template,
  Variant,
} from "@js-template-engine/types";
import { beforeAll, describe, expect, it } from "vitest";

import {
  loadTailwindCompiler,
  type TailwindCompiler,
} from "../src/compiler/load-tailwind-compiler";
import { convertUtilityClasses } from "../src/conversion/convert";
import { tailwind } from "../src/tailwind-extension";
import { compareBuilds } from "./support/real-tailwind";

/**
 * Variants against the installed tailwindcss: a component built as CSS and
 * the same component built as utility classes, the classes compiled by
 * Tailwind itself, must show the same declarations for every combination of
 * props and states - or the utility build must say that it cannot (an
 * error from the style conversion, a warning for authored utilities).
 */

/** A naming extension in miniature: `btn`, `btn--modifier`, `is-state`. */
const naming: StylingExtension = createNamingExtension(
  {
    key: "naming",
    component: "component",
    part: "part",
    modifiers: "modifiers",
  },
  {
    component: (name) => name,
    part: (componentClass, part) => `${componentClass}__${part}`,
    modifier: (baseClass, modifier) => `${baseClass}--${modifier}`,
    state: (_baseClass, state) => `is-${state}`,
    separators: { part: "__", modifier: "--" },
  },
);

const PROPS = {
  tone: { type: "string" },
  size: { type: "string" },
  count: { type: "number" },
  open: { type: "boolean" },
  busy: { type: "boolean" },
  active: { type: "boolean" },
};
const SPACE = {
  tone: ["a", "b", "zz"],
  open: [false, true],
  busy: [false, true],
  active: [false, true],
};

/** The props with `tone` typed as the three values the comparison tries. */
const CLOSED_PROPS = {
  ...PROPS,
  tone: { type: "'a' | 'b' | 'zz'", default: "zz" },
};

function component(
  node: Partial<ElementNode>,
  props: Record<string, unknown> = PROPS,
): Template {
  return {
    type: "component",
    name: "Probe",
    props: props as never,
    children: [
      {
        type: "element",
        tag: "div",
        naming: { component: "btn" },
        ...node,
      } as ElementNode,
    ],
  };
}

interface Built {
  html?: string;
  warnings: string[];
  error?: string;
}

function build(template: Template, extensions: StylingExtension[]): Built {
  try {
    const result = process(template, { extensions });
    return {
      html: result.files[0].content,
      warnings: result.warnings.map((warning) => warning.message),
    };
  } catch (error) {
    if (error instanceof TemplateError) {
      return { warnings: [], error: error.message };
    }
    throw error;
  }
}

const utilities = (classes: string) => ({
  extensions: { tailwind: { classes } },
});

/** A small repeatable generator (a linear congruential one). */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// --- Styles converted to utilities ------------------------------------------

const MEDIUM = "@media (min-width: 48rem)";
const LARGE = "@media (min-width: 64rem)";
const DARK = "@media (prefers-color-scheme: dark)";
const STYLE_PROPERTIES = [
  "height",
  "color",
  "padding",
  "paddingLeft",
  "paddingInline",
  "opacity",
  "border",
  "borderColor",
  "borderWidth",
  "borderTopWidth",
  "gap",
  "rowGap",
  "top",
  "inset",
  "marginTop",
  "margin",
];
const STYLE_KEYS = [
  "",
  "",
  "",
  ":hover",
  ":focus",
  MEDIUM,
  LARGE,
  DARK,
  ":hover>:focus",
  `${MEDIUM}>:hover`,
];

function randomStyle(
  random: () => number,
  count: number,
  counter: { value: number },
): NestedStyleObject {
  const style: Record<string, unknown> = {};
  for (let index = 0; index < count; index += 1) {
    const property =
      STYLE_PROPERTIES[Math.floor(random() * STYLE_PROPERTIES.length)];
    const key = STYLE_KEYS[Math.floor(random() * STYLE_KEYS.length)];
    counter.value += 1;
    const number = counter.value;
    let value =
      property === "border"
        ? `${(number % 7) + 1}px solid #12${String(3400 + number).slice(-4)}`
        : /color/i.test(property)
          ? `#12${String(3400 + number).slice(-4)}`
          : property === "opacity"
            ? `0.${11 + (number % 80)}`
            : `${(number % 90) + 5}px`;
    if (random() < 0.05) {
      value += " !important";
    }
    let target = style;
    for (const part of key === "" ? [] : key.split(">")) {
      target[part] ??= {};
      target = target[part] as Record<string, unknown>;
    }
    if (typeof target[property] !== "object") {
      target[property] = value;
    }
  }
  return style as NestedStyleObject;
}

function styledShape(seed: number): Partial<ElementNode> {
  const random = generator(seed);
  const counter = { value: 10 + seed };
  const size = (): number => 1 + Math.floor(random() * 3);
  const base = randomStyle(
    random,
    2 + Math.floor(random() * 3),
    counter,
  ) as Record<string, unknown>;
  const variants: Variant[] = [];
  if (random() < 0.7) {
    variants.push({
      prop: "tone",
      values: {
        a: { style: randomStyle(random, size(), counter) as never },
        b: { style: randomStyle(random, size(), counter) as never },
      },
    });
  }
  for (const condition of ["open", "busy", "active"]) {
    if (random() >= 0.75) {
      continue;
    }
    const state = random() >= 0.45 && random() < 0.6;
    const variant: Record<string, unknown> = {
      condition,
      ...(state ? { state: condition } : { modifier: condition }),
      style: randomStyle(random, size(), counter),
    };
    if (random() < 0.3) {
      variant.otherwise = { style: randomStyle(random, size(), counter) };
    }
    if (!state && random() < 0.25) {
      base[`&.btn--${condition}`] = randomStyle(random, 1, counter);
    }
    variants.push(variant as unknown as Variant);
  }
  for (let index = variants.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [variants[index], variants[other]] = [variants[other], variants[index]];
  }
  return { attributes: { style: base as NestedStyleObject }, variants };
}

/** Compares a node's CSS build with its utility build. */
async function compareStyled(
  node: Partial<ElementNode>,
  space: Record<string, readonly unknown[]> = SPACE,
  props: Record<string, unknown> = PROPS,
): Promise<"same" | "error" | string[]> {
  const css = build(component(node, props), [naming]);
  const converted = build(component(node, props), [
    naming,
    tailwind({ convertStyles: true }),
  ]);
  if (css.html === undefined) {
    throw new Error(`The CSS build failed: ${css.error}`);
  }
  if (converted.html === undefined) {
    expect(converted.error).toContain("Cannot convert");
    return "error";
  }
  const differences = await compareBuilds(css.html, converted.html, space);
  return differences.length === 0 ? "same" : differences;
}

describe("styles built as utilities, against the installed tailwindcss", () => {
  it.each([
    [
      "a later shorthand of one style",
      { attributes: { style: { paddingLeft: "3px", padding: "5px" } } },
    ],
    [
      "a later shorthand of one style, under a breakpoint",
      {
        attributes: {
          style: { [LARGE]: { borderTopWidth: "16px", borderWidth: "17px" } },
        },
      },
    ],
    [
      "an inset after one of its sides",
      { attributes: { style: { top: "1px", inset: "2px" } } },
    ],
    [
      "a border shorthand with an arm’s border color",
      {
        attributes: { style: { border: "1px solid #123456" } },
        variants: [
          {
            condition: "open",
            modifier: "open",
            style: { borderColor: "#654321" },
          },
        ],
      },
    ],
    [
      "padding-inline with an arm’s padding-left",
      {
        attributes: { style: { paddingInline: "8px" } },
        variants: [
          {
            condition: "open",
            modifier: "open",
            style: { paddingLeft: "2px" },
          },
        ],
      },
    ],
    [
      "padding-left with an arm’s padding-inline",
      {
        attributes: { style: { paddingLeft: "8px" } },
        variants: [
          {
            condition: "open",
            modifier: "open",
            style: { paddingInline: "2px" },
          },
        ],
      },
    ],
    [
      "a prop arm and a condition arm on the same value, quoted differently",
      {
        variants: [
          { prop: "tone", values: { a: { style: { height: "33px" } } } },
          {
            condition: 'tone === "a"',
            modifier: "same",
            style: { height: "22px" },
          },
        ],
      },
    ],
    [
      "a carrier compared with the operands swapped",
      {
        naming: undefined,
        attributes: {
          class: "card",
          style: { height: "11px", "&.card--a": { height: "22px" } },
        },
        conditionalAttributes: [
          { condition: '("a" === tone)', attributes: { class: "card--a" } },
        ],
        variants: [
          {
            prop: "tone",
            values: { a: { class: "tone-a", style: { height: "33px" } } },
          },
        ],
      },
    ],
  ] as Array<[string, Partial<ElementNode>]>)(
    "shows the same declarations: %s",
    async (_name, node) => {
      expect(await compareStyled(node)).toBe("same");
    },
  );

  it("holds for generated components, or reports that no class list can", async () => {
    const tally = { same: 0, error: 0 };
    for (let seed = 1; seed <= 300; seed += 1) {
      const outcome = await compareStyled(styledShape(seed));
      expect(outcome, `seed ${seed}`).toBeTypeOf("string");
      tally[outcome as "same" | "error"] += 1;
    }
    expect(tally.same).toBeGreaterThan(150);
  }, 120_000);

  it("holds for generated components whose prop is a closed union, where a gate is written as the values that remain", async () => {
    const tally = { same: 0, error: 0 };
    let positive = 0;
    for (let seed = 1; seed <= 200; seed += 1) {
      const shape = styledShape(seed);
      const outcome = await compareStyled(shape, SPACE, CLOSED_PROPS);
      expect(outcome, `seed ${seed}`).toBeTypeOf("string");
      tally[outcome as "same" | "error"] += 1;
      const html = build(component(shape, CLOSED_PROPS), [
        naming,
        tailwind({ convertStyles: true }),
      ]).html;
      if (html !== undefined && /if tone (=== 'zz'|!== '[ab]')/.test(html)) {
        positive += 1;
      }
      expect(html ?? "", `seed ${seed}`).not.toContain("!(tone ===");
      // No gate names a value of the closed prop by its negation alone
      // where one value remains.
      expect(html ?? "", `seed ${seed}`).not.toMatch(
        /tone !== 'a' && tone !== 'b'|tone !== 'b' && tone !== 'a'/,
      );
    }
    expect(tally.same).toBeGreaterThan(100);
    expect(positive).toBeGreaterThan(10);
  }, 120_000);

  it.each([
    [
      "declarations that are one static utility, an arm overriding one of them",
      {
        attributes: {
          style: {
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          },
        },
        variants: [
          {
            condition: "open",
            modifier: "open",
            style: { whiteSpace: "normal" },
          },
        ],
      },
    ],
    [
      "a static utility of two declarations beside an arm setting one of them",
      {
        attributes: { style: { width: "100%", height: "100%" } },
        variants: [
          { prop: "tone", values: { a: { style: { height: "10px" } } } },
        ],
      },
    ],
    [
      "named utilities of Tailwind the conversion table does not map",
      {
        attributes: {
          style: {
            cursor: "pointer",
            marginInlineStart: "0.25rem",
            float: "left",
            flex: 1,
            ":hover": { cursor: "grab", opacity: "50%" },
          },
        },
        variants: [
          {
            condition: "busy",
            modifier: "busy",
            style: { cursor: "wait", marginInlineStart: "0.5rem" },
          },
        ],
      },
    ],
    [
      "a selector list, an arm overriding it",
      {
        attributes: {
          style: {
            color: "#111111",
            ":focus, :hover": { color: "#222222" },
          },
        },
        variants: [
          {
            condition: "open",
            state: "open",
            style: { color: "#333333" },
          },
        ],
      },
    ],
  ] as Array<[string, Partial<ElementNode>]>)(
    "shows the same declarations: %s",
    async (_name, node) => {
      expect(await compareStyled(node)).toBe("same");
      expect(await compareStyled(node, SPACE, CLOSED_PROPS)).toBe("same");
    },
  );
});

// --- Authored utilities -----------------------------------------------------

const UTILITIES = [
  "p-2",
  "p-4",
  "px-4",
  "pl-1",
  "h-8",
  "h-10",
  "size-4",
  "w-8",
  "gap-2",
  "gap-1.5",
  "gap-x-4",
  "inset-0",
  "top-2",
  "mx-auto",
  "ml-2",
  "bg-red-500",
  "bg-blue-500",
  "border",
  "border-2",
  "border-t",
  "border-transparent",
  "border-slate-200",
  "rounded-md",
  "rounded-t-none",
  "opacity-50",
  "opacity-100",
  "text-sm",
  "text-lg",
  "leading-none",
  "font-bold",
  "flex",
  "hidden",
  "hover:bg-red-500",
  "hover:bg-blue-500",
  "focus:bg-red-500",
  "md:p-4",
  "md:p-2",
  "lg:p-4",
  "dark:bg-red-500",
  "md:h-12",
];

function utilityShape(seed: number): Partial<ElementNode> {
  const random = generator(seed);
  const pick = (count: number): string =>
    Array.from(
      { length: count },
      () => UTILITIES[Math.floor(random() * UTILITIES.length)],
    ).join(" ");
  const size = (): number => 1 + Math.floor(random() * 3);
  const variants: Variant[] = [];
  if (random() < 0.6) {
    variants.push({
      prop: "tone",
      values: { a: utilities(pick(size())), b: utilities(pick(size())) },
    });
  }
  for (const condition of ["open", "busy", "active"]) {
    if (random() >= 0.7) {
      continue;
    }
    variants.push({
      condition,
      ...(random() < 0.3 ? { state: condition } : { modifier: condition }),
      ...utilities(pick(size())),
      ...(random() < 0.3 ? { otherwise: utilities(pick(size())) } : {}),
    } as Variant);
  }
  return { ...utilities(pick(1 + Math.floor(random() * 4))), variants };
}

describe("authored utilities as classes, against the installed tailwindcss", () => {
  let compiler: TailwindCompiler;
  beforeAll(async () => {
    compiler = await loadTailwindCompiler({ themeCss: "" });
  });

  /** Whether the class build shows what the CSS build shows, and its warnings. */
  async function compareAuthored(
    node: Partial<ElementNode>,
    withCompiler: boolean,
  ): Promise<{ same: boolean; warned: boolean; differences: string[] }> {
    const css = build(component(node), [
      naming,
      tailwind({ output: "styles", compiler }),
    ]);
    const classes = build(component(node), [
      naming,
      tailwind(withCompiler ? { compiler } : {}),
    ]);
    if (css.html === undefined || classes.html === undefined) {
      throw new Error(`A build failed: ${css.error ?? classes.error}`);
    }
    const differences = await compareBuilds(css.html, classes.html, SPACE);
    return {
      same: differences.length === 0,
      warned: classes.warnings.length > 0,
      differences,
    };
  }

  const arm = (classes: string, state = false): Variant =>
    ({
      condition: "open",
      ...(state ? { state: "open" } : { modifier: "open" }),
      ...utilities(classes),
    }) as Variant;

  it.each([
    ["px-4", [arm("p-2")]],
    ["top-2", [arm("inset-0")]],
    ["ml-2", [arm("mx-auto")]],
    ["gap-x-4", [arm("gap-2")]],
    ["h-10", [arm("h-8")]],
    ["md:p-4", [arm("p-2")]],
    [
      "",
      [
        arm("h-10"),
        { condition: "active", modifier: "active", ...utilities("h-8") },
      ],
    ],
  ] as Array<[string, Variant[]]>)(
    "warns where a class list differs from the CSS: %s",
    async (classes, variants) => {
      for (const withCompiler of [false, true]) {
        const outcome = await compareAuthored(
          { ...utilities(classes), variants },
          withCompiler,
        );
        expect(outcome.same).toBe(false);
        expect(outcome.warned).toBe(true);
      }
    },
  );

  it.each([
    ["p-2", [arm("px-4")]],
    ["inset-0", [arm("top-2")]],
    ["mx-auto", [arm("ml-2")]],
    ["h-8", [arm("h-10")]],
    ["hover:bg-red-500", [arm("bg-blue-500")]],
    ["p-2", [arm("md:p-4")]],
    ["shadow-md", [arm("ring-2")]],
    ["p-4", [arm("p-2!")]],
  ] as Array<[string, Variant[]]>)(
    "does not warn where the installed Tailwind applies the arm: %s",
    async (classes, variants) => {
      const outcome = await compareAuthored(
        { ...utilities(classes), variants },
        true,
      );
      expect(outcome.differences).toEqual([]);
      expect(outcome.warned).toBe(false);
    },
  );

  it("never differs from the CSS build without a warning, for generated components", async () => {
    const tally = { same: 0, warned: 0 };
    for (let seed = 1; seed <= 300; seed += 1) {
      for (const withCompiler of [false, true]) {
        const outcome = await compareAuthored(utilityShape(seed), withCompiler);
        expect(
          outcome.same || outcome.warned,
          `seed ${seed}: ${outcome.differences[0]}`,
        ).toBe(true);
        tally[outcome.same ? "same" : "warned"] += 1;
      }
    }
    expect(tally.same).toBeGreaterThan(100);
  }, 240_000);
});

// --- Styles and utilities together ------------------------------------------

describe("styles and utilities on one node, against the installed tailwindcss", () => {
  const mixed = async (
    node: Partial<ElementNode>,
  ): Promise<"same" | "error" | string[]> => {
    const css = build(component(node), [
      naming,
      tailwind({ output: "styles" }),
    ]);
    const converted = build(component(node), [
      naming,
      tailwind({ convertStyles: true }),
    ]);
    if (css.html === undefined) {
      throw new Error(`The CSS build failed: ${css.error}`);
    }
    if (converted.html === undefined) {
      expect(converted.error).toContain("Cannot convert");
      return "error";
    }
    const differences = await compareBuilds(css.html, converted.html, {
      open: [false, true],
    });
    return differences.length === 0 ? "same" : differences;
  };
  const open = (styling: object): Variant[] => [
    { condition: "open", modifier: "open", ...styling } as Variant,
  ];

  it("gates a converted declaration of the node an arm’s utility overrides", async () => {
    expect(
      await mixed({
        attributes: { style: { height: "30px" } },
        variants: open(utilities("h-[3px]")),
      }),
    ).toBe("same");
  });

  it("is an error where an authored utility would have to give way", async () => {
    for (const node of [
      { ...utilities("h-8"), variants: open({ style: { height: "3px" } }) },
      {
        ...utilities("h-[30px]"),
        variants: open({ style: { height: "3px" } }),
      },
      {
        variants: open({ ...utilities("h-[30px]"), style: { height: "3px" } }),
      },
      { ...utilities("h-8"), attributes: { style: { height: "3px" } } },
    ]) {
      expect(await mixed(node)).toBe("error");
    }
  });

  it("leaves utilities and styles of different properties alone", async () => {
    expect(
      await mixed({
        ...utilities("p-2 hover:bg-red-500"),
        attributes: { style: { height: "30px" } },
        variants: open({ ...utilities("w-8"), style: { color: "#123456" } }),
      }),
    ).toBe("same");
  });
});

// --- The round trip ---------------------------------------------------------

describe("a component with variants, round trip, against the installed tailwindcss", () => {
  /** The node with every list of utilities written as the style it converts to. */
  function asStyles(node: Partial<ElementNode>): Partial<ElementNode> {
    const styleOf = (block: unknown): NestedStyleObject | undefined => {
      const classes = (block as { tailwind?: { classes?: string } } | undefined)
        ?.tailwind?.classes;
      return classes === undefined || classes === ""
        ? undefined
        : convertUtilityClasses(classes.split(" "), (message) => {
            throw new Error(message);
          });
    };
    const styling = (arm: Record<string, unknown>): Record<string, unknown> => {
      const { extensions, otherwise, ...rest } = arm;
      const style = styleOf(extensions);
      return {
        ...rest,
        ...(style === undefined ? {} : { style }),
        ...(otherwise === undefined
          ? {}
          : { otherwise: styling(otherwise as Record<string, unknown>) }),
      };
    };
    const baseStyle = styleOf(node.extensions);
    return {
      ...(baseStyle === undefined ? {} : { attributes: { style: baseStyle } }),
      variants: (node.variants ?? []).map((variant) =>
        "prop" in variant
          ? {
              prop: variant.prop,
              values: Object.fromEntries(
                Object.entries(variant.values).map(([value, arm]) => [
                  value,
                  styling(arm as Record<string, unknown>),
                ]),
              ),
            }
          : styling(variant as unknown as Record<string, unknown>),
      ) as unknown as Variant[],
    };
  }

  it("shows the same declarations authored with utilities and built as CSS, and authored with those styles and built as utilities", async () => {
    const tally = { same: 0, error: 0 };
    for (let seed = 1; seed <= 200; seed += 1) {
      const authored = utilityShape(seed);
      const css = build(component(authored), [
        naming,
        tailwind({ output: "styles" }),
      ]);
      const converted = build(component(asStyles(authored)), [
        naming,
        tailwind({ convertStyles: true }),
      ]);
      if (css.html === undefined) {
        throw new Error(`The CSS build failed: ${css.error}`);
      }
      if (converted.html === undefined) {
        expect(converted.error).toContain("Cannot convert");
        tally.error += 1;
        continue;
      }
      const differences = await compareBuilds(css.html, converted.html, SPACE);
      expect(
        differences.slice(0, 2),
        `seed ${seed}: ${JSON.stringify(authored)}\n${converted.html}`,
      ).toEqual([]);
      tally.same += 1;
    }
    expect(tally.same).toBeGreaterThan(80);
  }, 120_000);
});
