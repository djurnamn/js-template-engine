import {
  createNamingExtension,
  process,
  type StylingExtension,
  TemplateError,
} from "@js-template-engine/core";
import { propertiesInteract } from "@js-template-engine/core/emitter";
import type { ElementNode, Template, Variant } from "@js-template-engine/types";
import { beforeAll, describe, expect, it } from "vitest";

import {
  loadTailwindCompiler,
  type TailwindCompiler,
} from "../src/compiler/load-tailwind-compiler";
import { selectorSpecificity } from "../src/conversion/conditional-styles";
import { compareVariantSets } from "../src/conversion/convert";
import { splitCandidate } from "../src/conversion/parse";
import {
  literalOf,
  literalsExclusive,
  negationOf,
  renderCondition,
} from "../src/conversion/conditions";
import {
  coversProperty,
  expandShorthand,
  propertiesOverlap,
  TABLE_PROPERTIES,
  tailwindSortIndex,
} from "../src/conversion/property-order";
import { TAILWIND_PROPERTY_ORDER } from "../src/conversion/tailwind-property-order";
import { tailwind } from "../src/tailwind-extension";

/**
 * A naming extension in miniature: the block as the node's class, an arm's
 * modifier as `<block>--<modifier>` and its state as `is-<state>`, with the
 * vocabulary that makes `&.<block>--<modifier>` a single class.
 */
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

const utilities = (classes: string | string[]) => ({
  extensions: { tailwind: { classes } },
});

function component(node: Partial<ElementNode>): Template {
  return {
    type: "component",
    name: "Probe",
    props: {
      size: { type: "'small' | 'large'", default: "small" },
      tone: { type: "'plain' | 'loud'", default: "plain" },
      open: { type: "boolean", default: false },
      busy: { type: "boolean", default: false },
    },
    children: [
      {
        type: "element",
        tag: "div",
        naming: { component: "probe" },
        ...node,
      } as ElementNode,
    ],
  };
}

function html(template: Template, ...extensions: StylingExtension[]): string {
  return process(template, { extensions }).files[0].content;
}

/** The element's conditional comments and its tag, without the stylesheet. */
function markup(output: string): string {
  return output
    .slice(output.lastIndexOf("</style>") + 1)
    .replace(/^\/style>\s*/, "");
}

function errorsOf(run: () => unknown): string[] {
  try {
    run();
  } catch (error) {
    if (error instanceof TemplateError) {
      return (error.errors ?? [{ message: error.message }]).map((detail) =>
        detail.message.replace(/ \(at [^)]*\)$/, ""),
      );
    }
    throw error;
  }
  return [];
}

const sizes: Variant = {
  prop: "size",
  values: {
    small: utilities("px-3 py-1"),
    large: utilities("px-6 py-3 hover:underline"),
  },
};

describe("utilities on variant arms, output: 'classes'", () => {
  it("carries an arm’s utilities on its condition, after the node’s own", () => {
    const output = html(
      component({
        extensions: { tailwind: { classes: "inline-flex" } },
        variants: [
          sizes,
          {
            condition: "open",
            ...utilities(["ring-2"]),
            otherwise: utilities("opacity-50"),
          },
        ],
      }),
      tailwind(),
    );
    expect(output).toBe(
      "<!-- if size === 'small': class=\"px-3 py-1\" -->" +
        "<!-- if size === 'large': class=\"px-6 py-3 hover:underline\" -->" +
        '<!-- if open: class="ring-2" -->' +
        '<!-- if !(open): class="opacity-50" -->' +
        '<div class="inline-flex"></div>\n',
    );
  });

  it("orders an arm’s classes literal, semantic, utility", () => {
    const output = html(
      component({
        variants: [
          {
            condition: "open",
            class: "mine",
            modifier: "open",
            ...utilities("ring-2"),
          },
        ],
      }),
      tailwind(),
      naming,
    );
    expect(output).toContain(
      '<!-- if open: class="mine probe--open ring-2" -->',
    );
  });

  it("reads only the classes key from an arm", () => {
    const template = component({
      variants: [
        {
          condition: "open",
          extensions: { tailwind: { clases: "ring-2" } },
        } as never,
      ],
    });
    expect(errorsOf(() => html(template, tailwind()))).toEqual([
      "The tailwind extension reads no 'clases' key from a variant arm, so it would have no effect; on a variant arm it reads classes",
    ]);
  });

  it("warns, once for the node, where Tailwind would not apply an arm’s utility as the variants say", () => {
    const result = process(
      component({
        extensions: {
          tailwind: { classes: "px-4 bg-white hover:bg-slate-100 shadow-sm" },
        },
        variants: [
          {
            prop: "size",
            values: {
              small: utilities("px-2 text-sm"),
              large: utilities("pl-6 hover:bg-slate-200 md:px-8 bg-white"),
            },
          },
          { condition: "open", ...utilities("shadow-lg ring-2 px-1!") },
        ],
      }),
      { extensions: [tailwind()] },
    );
    // px-4 follows px-2 and shadow-sm follows shadow-lg in Tailwind's
    // stylesheet. pl-6 follows px-4, hover:bg-slate-200 follows
    // hover:bg-slate-100, md: follows no variant, a ring composes with a
    // shadow, and an important utility wins: none of those is named.
    expect(result.warnings).toEqual([
      {
        message:
          "Tailwind orders utilities by variant and by property, not by condition, so a variant arm's utility may never apply: 'px-2' of the variant arm for 'size === 'small'' is meant to override 'px-4' of the node (padding-inline), and Tailwind's stylesheet writes 'px-4' after it, so 'px-4' applies; 'shadow-lg' of the variant arm for 'open' is meant to override 'shadow-sm' of the node (box-shadow), and Tailwind's stylesheet writes 'shadow-sm' after it, so 'shadow-sm' applies. Both classes are on the element while both apply. Move the overridden utility into the variant's other arms or an 'otherwise', or build with output: 'styles', where an arm's rule follows the node's",
        nodePath: "children[0]",
      },
    ]);
  });

  it("with a class merge function, says the later utility applies in the scripted output and that the html output carries both", () => {
    const result = process(
      component({
        extensions: { tailwind: { classes: "px-4" } },
        variants: [{ prop: "size", values: { small: utilities("px-2") } }],
      }),
      {
        extensions: [
          tailwind({
            classMerge: { importSource: "tailwind-merge", name: "twMerge" },
          }),
        ],
      },
    );
    expect(result.warnings).toEqual([
      {
        message:
          "In the html output a variant arm's utility may never apply, since Tailwind orders utilities by variant and by property, not by condition: 'px-2' of the variant arm for 'size === 'small'' is meant to override 'px-4' of the node (padding-inline), and Tailwind's stylesheet writes 'px-4' after it, so 'px-4' applies. The React, Vue and Svelte output passes the element's utilities through the classMerge function, which keeps the later class, so the arm's utility applies there; the html output runs no function and carries both classes while both apply. For the html output, move the overridden utility into the variant's other arms or an 'otherwise'",
        nodePath: "children[0]",
      },
    ]);
  });

  it("compares shorthands, arms with each other and variants, as the CSS build settles them", () => {
    const warningFor = (
      classes: string,
      variants: Variant[],
    ): string | undefined =>
      process(component({ extensions: { tailwind: { classes } }, variants }), {
        extensions: [tailwind()],
      }).warnings[0]?.message;
    const open = (classes: string, state = false): Variant =>
      ({
        condition: "open",
        ...(state ? { state: "open" } : { modifier: "open" }),
        ...utilities(classes),
      }) as Variant;
    const busy: Variant = {
      condition: "busy",
      modifier: "busy",
      ...utilities("h-8"),
    };
    expect(warningFor("px-4", [open("p-2")])).toContain(
      "'p-2' of the variant arm for 'open' is meant to override 'px-4' of the node (padding), and Tailwind's stylesheet writes 'px-4' after it, so 'px-4' applies",
    );
    expect(warningFor("p-2", [open("px-4")])).toBeUndefined();
    expect(warningFor("top-2", [open("inset-0")])).toContain("'top-2' applies");
    expect(warningFor("ml-2", [open("mx-auto")])).toContain("'ml-2' applies");
    expect(warningFor("gap-x-4", [open("gap-2")])).toContain(
      "'gap-x-4' applies",
    );
    // Two arms that can hold together, the later meant to win.
    expect(warningFor("", [open("h-10"), busy])).toContain(
      "'h-8' of the variant arm for 'busy' is meant to override 'h-10' of the variant arm for 'open' (height), and Tailwind's stylesheet writes 'h-10' after it, so 'h-10' applies",
    );
    expect(warningFor("", [open("h-6"), busy])).toBeUndefined();
    // Arms of one prop, and an arm and its otherwise, never hold together.
    expect(
      warningFor("", [
        {
          prop: "size",
          values: { small: utilities("h-10"), large: utilities("h-8") },
        },
        { ...open("h-10"), otherwise: utilities("h-8") } as Variant,
      ]),
    ).toBeUndefined();
    // A state's rule weighs one class, as a modifier's does, so the node's
    // :hover rule outranks either, as hover: outranks a plain utility.
    expect(
      warningFor("hover:bg-red-500", [open("bg-blue-500", true)]),
    ).toBeUndefined();
    expect(
      warningFor("hover:bg-red-500", [open("bg-blue-500")]),
    ).toBeUndefined();
    expect(warningFor("md:p-4", [open("p-2")])).toContain(
      "'md:p-4' outranks it by its variants",
    );
    // Without a compiler, an arbitrary property's place among utilities of
    // its own property is not known.
    expect(warningFor("[height:3px]", [open("h-8")])).toContain(
      "and Tailwind's stylesheet may write '[height:3px]' after it",
    );
  });
  it("gives no such warning under output: styles, where the arm’s rule follows the node’s", () => {
    const result = process(
      component({
        extensions: { tailwind: { classes: "px-4" } },
        variants: [{ prop: "size", values: { small: utilities("px-2") } }],
      }),
      { extensions: [naming, tailwind({ output: "styles" })] },
    );
    expect(result.warnings).toEqual([]);
  });
});

describe("utilities on variant arms, output: 'styles'", () => {
  it("converts an arm’s utilities into the rule of the arm’s class", () => {
    const output = html(
      component({
        extensions: { tailwind: { classes: "inline-flex" } },
        variants: [sizes],
      }),
      naming,
      tailwind({ output: "styles" }),
    );
    expect(output).toBe(
      [
        "<style>",
        ".probe {",
        "  display: inline-flex;",
        "}",
        "",
        ".probe--small {",
        "  padding-inline: 0.75rem;",
        "  padding-block: 0.25rem;",
        "}",
        "",
        ".probe--large {",
        "  padding-inline: 1.5rem;",
        "  padding-block: 0.75rem;",
        "}",
        "",
        "@media (hover: hover) {",
        "  .probe--large:hover {",
        "    text-decoration-line: underline;",
        "  }",
        "}",
        "</style>",
        "",
        '<!-- if size === \'small\': class="probe--small" --><!-- if size === \'large\': class="probe--large" --><div class="probe"></div>',
        "",
      ].join("\n"),
    );
  });

  it("merges an arm’s utilities beneath its authored style, authored properties winning", () => {
    const output = html(
      component({
        variants: [
          {
            condition: "open",
            modifier: "open",
            style: { paddingInline: "5px", ":hover": { color: "red" } },
            ...utilities("px-3 py-1 hover:text-white hover:underline"),
          },
        ],
      }),
      naming,
      tailwind({ output: "styles" }),
    );
    expect(output).toContain(
      [
        ".probe--open {",
        "  padding-block: 0.25rem;",
        "  padding-inline: 5px;",
        "}",
        "",
        "@media (hover: hover) {",
        "  .probe--open:hover {",
        "    color: #fff;",
        "    text-decoration-line: underline;",
        "  }",
        "}",
        "",
        ".probe--open:hover {",
        "  color: red;",
        "}",
      ].join("\n"),
    );
  });

  it("keeps a group or peer marker of an arm as a conditional class", () => {
    const template = component({
      variants: [
        {
          condition: "open",
          modifier: "open",
          ...utilities("group/panel peer px-2"),
        },
      ],
    });
    expect(
      markup(html(template, naming, tailwind({ output: "styles" }))),
    ).toContain('<!-- if open: class="probe--open group/panel peer" -->');
    expect(html(template, tailwind())).toContain(
      '<!-- if open: class="group/panel peer px-2" -->',
    );
  });

  it("carries an arm’s utilities on a marker of its own when no class can", () => {
    const template = component({
      variants: [
        sizes,
        {
          condition: "open",
          ...utilities("group px-2"),
          otherwise: utilities("opacity-50"),
        },
      ],
    });
    const output = html(template, tailwind({ output: "styles" }));
    expect(output).toContain(
      [
        '[data-jte-probe-0="Probe"] {',
        "  padding-inline: 0.75rem;",
        "  padding-block: 0.25rem;",
        "}",
        "",
        '[data-jte-probe-1="Probe"] {',
        "  padding-inline: 1.5rem;",
        "  padding-block: 0.75rem;",
        "}",
        "",
        "@media (hover: hover) {",
        '  [data-jte-probe-1="Probe"]:hover {',
        "    text-decoration-line: underline;",
        "  }",
        "}",
        "",
        '[data-jte-probe-2="Probe"] {',
        "  padding-inline: 0.5rem;",
        "}",
        "",
        '[data-jte-probe-3="Probe"] {',
        "  opacity: 50%;",
        "}",
      ].join("\n"),
    );
    expect(markup(output)).toBe(
      "<!-- if size === 'small': data-jte-probe-0=\"Probe\" -->" +
        "<!-- if size === 'large': data-jte-probe-1=\"Probe\" -->" +
        '<!-- if open: class="group" data-jte-probe-2="Probe" -->' +
        '<!-- if !(open): data-jte-probe-3="Probe" -->' +
        "<div></div>\n",
    );
    expect(html(template, tailwind())).not.toContain("data-jte-node");
  });

  it("carries an authored style and the arm's utilities on a marker where no class can", () => {
    const template = component({
      variants: [
        {
          condition: "open",
          modifier: "open",
          style: { color: "red" },
          ...utilities("px-2"),
        },
      ],
    });
    const output = html(template, tailwind({ output: "styles" }));
    expect(output).toContain(
      '[data-jte-probe-0="Probe"] {\n  padding-inline: 0.5rem;\n  color: red;\n}',
    );
    expect(markup(output)).toContain('<!-- if open: data-jte-probe-0="Probe"');
  });

  it("reports an arm’s unconvertible utilities with the node’s", () => {
    const template = component({
      extensions: { tailwind: { classes: "no-such-thing" } },
      variants: [
        { condition: "open", modifier: "open", ...utilities("space-x-2") },
      ],
    });
    const messages = errorsOf(() =>
      html(template, naming, tailwind({ output: "styles" })),
    );
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain("'no-such-thing'");
    expect(messages[1]).toContain("'space-x-2'");
  });

  it("registers the properties an arm’s utilities compose through", () => {
    const output = html(
      component({
        variants: [
          { condition: "open", modifier: "open", ...utilities("shadow-md") },
        ],
      }),
      naming,
      tailwind({ output: "styles" }),
    );
    expect(output).toContain(".probe--open {\n  --tw-shadow:");
    expect(output).toContain("@property --tw-shadow {");
  });

  it("points the warning for utilities in conditional classes to variants", () => {
    const result = process(
      component({
        conditionalAttributes: [
          { condition: "open", attributes: { class: "ring-2" } },
        ],
      }),
      { extensions: [tailwind({ output: "styles" })] },
    );
    expect(result.warnings.map((warning) => warning.message)).toEqual([
      "Tailwind utilities in conditionalAttributes are not converted under output: 'styles' and stay class names with no CSS behind them: 'ring-2'. Write a condition's utilities as an arm of the node's variants instead, under the arm's extensions.tailwind.classes: on a node with a naming, in a build with a naming extension, they become the rule of the arm's class",
    ]);
  });

  describe("through the compiler", () => {
    let compiler: TailwindCompiler;
    beforeAll(async () => {
      compiler = await loadTailwindCompiler({
        themeCss: "@theme { --color-primary: #123456; }",
      });
    });

    it("converts an arm’s utilities with the kit’s theme and brings their rules", () => {
      const output = html(
        component({
          variants: [
            {
              prop: "tone",
              values: {
                plain: utilities("bg-primary"),
                loud: utilities("animate-spin shadow-md"),
              },
            },
          ],
        }),
        naming,
        tailwind({ output: "styles", compiler }),
      );
      expect(output).toContain(
        ".probe--plain {\n  background-color: var(--color-primary);\n}",
      );
      expect(output).toContain(".probe--loud {");
      expect(output).toContain("@property --tw-shadow {");
      expect(output).toContain("@keyframes spin {");
    });

    it("reports a class of an arm the compiler does not know", () => {
      const template = component({
        variants: [
          { condition: "open", modifier: "open", ...utilities("bg-nope") },
        ],
      });
      expect(
        errorsOf(() =>
          html(template, naming, tailwind({ output: "styles", compiler })),
        ),
      ).toEqual([
        "Cannot convert Tailwind utility 'bg-nope': its value is in neither the installed Tailwind's default theme nor the theme the compiler was loaded with; check its spelling, or add the token to that theme",
      ]);
    });
  });
});

describe("convertStyles through variants", () => {
  const converted = (
    node: Partial<ElementNode>,
    ...before: StylingExtension[]
  ) => html(component(node), ...before, tailwind({ convertStyles: true }));

  it("converts an arm’s style to utilities on the arm’s condition", () => {
    expect(
      converted({
        attributes: { style: { display: "flex" } },
        variants: [
          {
            prop: "size",
            values: {
              small: { style: { paddingInline: "0.75rem" } },
              large: {
                style: { paddingInline: "1.5rem", ":hover": { color: "#fff" } },
              },
            },
          },
        ],
      }),
    ).toBe(
      "<!-- if size === 'small': class=\"px-3\" -->" +
        "<!-- if size === 'large': class=\"px-6 hover:text-white\" -->" +
        '<div class="flex"></div>\n',
    );
  });

  it("carries a declaration of the node an arm overrides only while the arm does not hold", () => {
    expect(
      converted({
        attributes: { style: { height: "2.25rem", color: "#fff" } },
        variants: [
          {
            prop: "size",
            values: {
              small: { style: { width: "1rem" } },
              large: { style: { height: "3rem" } },
            },
          },
        ],
      }),
    ).toBe(
      "<!-- if size === 'small': class=\"h-9 w-4\" -->" +
        "<!-- if size === 'large': class=\"h-12\" -->" +
        '<div class="text-white"></div>\n',
    );
  });

  it("gates the node on every arm that overrides it, and an earlier arm on a later one", () => {
    expect(
      converted({
        attributes: { style: { opacity: "1" } },
        variants: [
          { condition: "open", modifier: "open", style: { opacity: "0.8" } },
          { condition: "busy", modifier: "busy", style: { opacity: "0.5" } },
        ],
      }),
    ).toBe(
      '<!-- if !(open) && !(busy): class="opacity-[1]" -->' +
        '<!-- if (open) && !(busy): class="opacity-[0.8]" -->' +
        '<!-- if busy: class="opacity-[0.5]" -->' +
        "<div></div>\n",
    );
  });

  it("does not gate arms that exclude each other", () => {
    expect(
      converted({
        variants: [
          {
            prop: "size",
            values: {
              small: { style: { height: "1rem" } },
              large: { style: { height: "2rem" } },
            },
          },
          {
            condition: "open",
            modifier: "open",
            style: { width: "1rem" },
            otherwise: { style: { width: "2rem" } },
          },
        ],
      }),
    ).toBe(
      "<!-- if size === 'small': class=\"h-4\" -->" +
        "<!-- if size === 'large': class=\"h-8\" -->" +
        '<!-- if open: class="w-4" -->' +
        '<!-- if !(open): class="w-8" -->' +
        "<div></div>\n",
    );
  });

  it("lets an otherwise arm’s rule, written inside the node’s, give way to a later arm", () => {
    expect(
      converted({
        variants: [
          {
            condition: "open",
            modifier: "open",
            otherwise: { style: { width: "2rem" } },
          },
          { condition: "busy", modifier: "busy", style: { width: "3rem" } },
        ],
      }),
    ).toBe(
      '<!-- if !(open) && !(busy): class="w-8" -->' +
        '<!-- if busy: class="w-12" -->' +
        "<div></div>\n",
    );
  });

  it("leaves a variant of the node above a state’s rule, which weighs one class", () => {
    // .probe:hover outranks :where(.probe).is-busy, as hover: outranks a
    // plain utility, so nothing is gated on the hover rule.
    expect(
      converted({
        attributes: {
          style: { cursor: "pointer", ":hover": { cursor: "grab" } },
        },
        variants: [
          { condition: "busy", state: "busy", style: { cursor: "wait" } },
        ],
      }),
    ).toBe(
      '<!-- if !(busy): class="cursor-pointer" -->' +
        '<!-- if busy: class="cursor-wait" -->' +
        '<div class="hover:cursor-grab"></div>\n',
    );
  });

  it("lets the later of a modifier arm and a state arm win, whichever comes first, as their rules in arm order do", () => {
    const modifier = {
      condition: "open",
      modifier: "open",
      style: { color: "red" },
    };
    const state = {
      condition: "busy",
      state: "busy",
      style: { color: "blue" },
    };
    // The state's rule, :where(.probe).is-busy, weighs what .probe--open
    // does, so the later arm's declaration applies while both hold.
    expect(markup(converted({ variants: [modifier, state] }, naming))).toBe(
      '<!-- if (open) && !(busy): class="text-[red]" -->' +
        '<!-- if open: class="probe--open" -->' +
        '<!-- if busy: class="is-busy text-[blue]" -->' +
        '<div class="probe"></div>\n',
    );
    expect(markup(converted({ variants: [state, modifier] }, naming))).toBe(
      '<!-- if (busy) && !(open): class="text-[blue]" -->' +
        '<!-- if busy: class="is-busy" -->' +
        '<!-- if open: class="probe--open text-[red]" -->' +
        '<div class="probe"></div>\n',
    );
  });

  it("leaves a variant of the node above a modifier arm’s plain rule, as the stylesheet does", () => {
    expect(
      converted({
        attributes: { style: { ":hover": { cursor: "grab" } } },
        variants: [
          { condition: "busy", modifier: "busy", style: { cursor: "wait" } },
        ],
      }),
    ).toBe(
      '<!-- if busy: class="cursor-wait" -->' +
        '<div class="hover:cursor-grab"></div>\n',
    );
  });

  it("gates a breakpoint rule of the node a later arm overrides", () => {
    expect(
      converted({
        attributes: {
          style: { "@media (min-width: 48rem)": { width: "4rem" } },
        },
        variants: [
          { condition: "busy", modifier: "busy", style: { width: "1rem" } },
        ],
      }),
    ).toBe(
      '<!-- if !(busy): class="md:w-16" -->' +
        '<!-- if busy: class="w-4" -->' +
        "<div></div>\n",
    );
  });

  it("converts a self-compound key naming an arm’s modifier class on the arm’s condition", () => {
    expect(
      converted(
        {
          attributes: {
            style: {
              height: "2rem",
              color: "#fff",
              "&.probe--large": { height: "3rem", ":hover": { color: "#000" } },
              "&.is-busy": { opacity: "0.5" },
            },
          },
          variants: [
            { prop: "size", values: { small: {}, large: {} } },
            { condition: "busy", state: "busy" },
          ],
        },
        naming,
      ),
    ).toBe(
      "<!-- if size === 'small': class=\"probe--small h-8\" -->" +
        "<!-- if size === 'large': class=\"probe--large h-12 hover:text-black\" -->" +
        '<!-- if busy: class="is-busy opacity-[0.5]" -->' +
        '<div class="probe text-white"></div>\n',
    );
  });

  it("converts a self-compound key naming a conditionalAttributes class on the entry’s condition, leaving the entry’s own style a rule", () => {
    const output = converted({
      naming: undefined,
      attributes: {
        class: "card",
        style: {
          height: "2rem",
          "&.card--tall": { height: "3rem" },
          "&.card": { color: "#fff" },
        },
      },
      conditionalAttributes: [
        {
          condition: "size === 'large' || open",
          attributes: { class: "card--tall", style: { width: "4rem" } },
        },
      ],
    });
    expect(output).toBe(
      [
        "<style>",
        ".card--tall {",
        "  width: 4rem;",
        "}",
        "</style>",
        "",
        '<!-- if size === \'large\' || open: class="card--tall" --><!-- if !(size === \'large\' || open): class="h-8" --><!-- if size === \'large\' || open: class="h-12" --><div class="card text-white"></div>',
        "",
      ].join("\n"),
    );
  });

  it("carries a class two entries add under either condition", () => {
    expect(
      converted({
        naming: undefined,
        attributes: {
          class: "card",
          style: { height: "2rem", "&.on": { height: "3rem" } },
        },
        conditionalAttributes: [
          { condition: "open", attributes: { class: "on" } },
          { condition: "busy", attributes: { class: "on" } },
        ],
      }),
    ).toBe(
      '<!-- if open: class="on" -->' +
        '<!-- if busy: class="on" -->' +
        '<!-- if !(open) && !(busy): class="h-8" -->' +
        '<!-- if open: class="h-12" -->' +
        '<!-- if busy: class="h-12" -->' +
        '<div class="card"></div>\n',
    );
  });

  it("keeps the error for a self-compound key naming a class the node never carries", () => {
    expect(
      errorsOf(() =>
        converted({
          attributes: { style: { "&.probe--huge": { height: "3rem" } } },
          variants: [{ prop: "size", values: { small: {}, large: {} } }],
        }),
      ),
    ).toEqual([
      "Cannot convert style selector '&.probe--huge' to a Tailwind variant: it has no utility-variant equivalent and is outside the supported conversion subset",
    ]);
  });

  it("gates a longhand of the node a shorthand of an arm replaces", () => {
    expect(
      converted({
        attributes: { style: { paddingLeft: "1rem" } },
        variants: [
          { condition: "busy", modifier: "busy", style: { padding: "0" } },
        ],
      }),
    ).toBe(
      '<!-- if !(busy): class="pl-4" -->' +
        '<!-- if busy: class="p-0" -->' +
        "<div></div>\n",
    );
  });

  it("leaves a shorthand of the node beside an arm’s longhand where Tailwind’s stylesheet orders them", () => {
    expect(
      converted({
        attributes: { style: { padding: "1rem", borderWidth: "1px" } },
        variants: [
          {
            condition: "busy",
            modifier: "busy",
            style: { paddingLeft: "0", borderTopWidth: "2px" },
          },
        ],
      }),
    ).toBe(
      '<!-- if busy: class="pl-0 border-t-2" -->' +
        '<div class="p-4 border"></div>\n',
    );
  });

  it("writes a shorthand as its longhands where only that gives the authored result", () => {
    // [border:...] follows border-[blue] in Tailwind's stylesheet, so the
    // border is written as width, style and color and its color gated.
    expect(
      converted({
        attributes: { style: { border: "1px solid red", color: "red" } },
        variants: [
          {
            condition: "busy",
            modifier: "busy",
            style: { borderColor: "blue" },
          },
        ],
      }),
    ).toBe(
      '<!-- if !(busy): class="border-[red]" -->' +
        '<!-- if busy: class="border-[blue]" -->' +
        '<div class="border border-solid text-[red]"></div>\n',
    );
    expect(
      converted({
        attributes: { style: { border: "1px solid var(--edge)" } },
        variants: [
          {
            condition: "busy",
            modifier: "busy",
            style: { borderTopWidth: "0" },
          },
        ],
      }),
    ).toBe(
      '<!-- if busy: class="border-t-[0]" -->' +
        '<div class="border border-solid border-[var(--edge)]"></div>\n',
    );
    // A border with nothing overriding it stays as written.
    expect(
      converted({ attributes: { style: { border: "1px solid red" } } }),
    ).toBe('<div class="[border:1px_solid_red]"></div>\n');
    // Inside one style too.
    expect(
      converted({
        attributes: { style: { border: "1px solid red", borderColor: "blue" } },
      }),
    ).toBe('<div class="border border-solid border-[blue]"></div>\n');
    expect(
      converted({
        attributes: { style: { paddingLeft: "3px", padding: "5px" } },
      }),
    ).toBe('<div class="p-[5px]"></div>\n');
  });

  it("converts padding-inline with padding-left, in either direction", () => {
    expect(
      converted({
        attributes: { style: { paddingInline: "1rem" } },
        variants: [
          { condition: "busy", modifier: "busy", style: { paddingLeft: "0" } },
        ],
      }),
    ).toBe('<!-- if busy: class="pl-0" --><div class="px-4"></div>\n');
    expect(
      converted({
        attributes: { style: { paddingLeft: "1rem" } },
        variants: [
          {
            condition: "busy",
            modifier: "busy",
            style: { paddingInline: "0" },
          },
        ],
      }),
    ).toBe(
      '<!-- if !(busy): class="pl-4" -->' +
        '<!-- if busy: class="px-0" -->' +
        "<div></div>\n",
    );
  });

  it("is an error naming both where no class list gives the authored result", () => {
    const messages = errorsOf(() =>
      converted({
        attributes: {
          style: {
            border: "var(--border)",
            paddingInlineStart: "1rem",
            ":focus": { color: "red" },
          },
        },
        variants: [
          {
            condition: "busy",
            state: "busy",
            style: {
              borderColor: "blue",
              paddingLeft: "0",
              ":hover": { color: "blue" },
            },
          },
        ],
      }),
    );
    expect(messages).toHaveLength(2);
    expect(messages[0]).toBe(
      "Cannot convert the styles to Tailwind utilities: 'border-color' in the variant arm for 'busy' overrides 'border' in the node's style in a stylesheet, and the utilities 'border-[blue]' and '[border:var(--border)]' cannot say so: both are on the element while both apply, Tailwind's stylesheet does not place '[border:var(--border)]' before 'border-[blue]', and 'border-color' does not replace 'border' whole; write both with the same property",
    );
    expect(messages[1]).toBe(
      "Cannot convert the styles to Tailwind utilities: 'color' under ':hover' in the variant arm for 'busy' overrides 'color' under ':focus' in the node's style in a stylesheet, and the utilities 'hover:text-[blue]' and 'focus:text-[red]' cannot say so: Tailwind's stylesheet lets 'focus:text-[red]' win while both apply, and 'focus:text-[red]' cannot be left out under the other condition, since 'hover:text-[blue]' applies only under its own variants; give both the same variants",
    );
  });

  it("reads conditions by what they compare, not by how they are written", () => {
    // A prop arm and a condition arm on the same value always hold
    // together, so the earlier one's declaration never applies.
    expect(
      converted({
        variants: [
          { prop: "size", values: { small: { style: { height: "33px" } } } },
          {
            condition: 'size === "small"',
            modifier: "same",
            style: { height: "22px" },
          },
        ],
      }),
    ).toBe('<!-- if size === "small": class="h-[22px]" -->' + "<div></div>\n");
    // A carrier written with double quotes and swapped operands is the arm's
    // own condition; one written with !== is its negation.
    expect(
      converted({
        naming: undefined,
        attributes: {
          class: "card",
          style: {
            height: "11px",
            "&.card--small": { height: "22px" },
            "&.card--other": { width: "5px" },
          },
        },
        conditionalAttributes: [
          {
            condition: '("small" === size)',
            attributes: { class: "card--small" },
          },
          {
            condition: "size !== 'small'",
            attributes: { class: "card--other" },
          },
        ],
        variants: [
          {
            prop: "size",
            values: { small: { class: "is-small", style: { width: "9px" } } },
          },
        ],
      }),
    ).toBe(
      '<!-- if ("small" === size): class="card--small" -->' +
        "<!-- if size !== 'small': class=\"card--other\" -->" +
        "<!-- if size === 'large': class=\"h-[11px]\" -->" +
        "<!-- if size !== 'small': class=\"w-[5px]\" -->" +
        "<!-- if size === 'small': class=\"is-small h-[22px] w-[9px]\" -->" +
        '<div class="card"></div>\n',
    );
  });

  it("is an error where a conditionalAttributes style that stays a rule meets a converted declaration", () => {
    const node = {
      naming: undefined,
      attributes: { class: "card", style: { height: "11px" } },
      conditionalAttributes: [
        {
          condition: "open",
          attributes: { class: "is-on", style: { height: "22px" } },
        },
      ],
      variants: [
        { condition: "busy", class: "is-busy", style: { height: "33px" } },
      ],
    } as Partial<ElementNode>;
    expect(errorsOf(() => converted(node))).toEqual([
      "Cannot convert the styles to Tailwind utilities: the conditionalAttributes entry for 'open' sets 'height' in its style, which stays a rule of the entry's class, and 'height' in the node's style becomes the utility 'h-[11px]'; a rule and a utility have no order between them that the template controls. Move the entry into the node's variants, where its style converts with the others",
    ]);
    // Without the overlap the entry's style stays a rule, as it does
    // without variants.
    const output = converted({
      ...node,
      conditionalAttributes: [
        {
          condition: "open",
          attributes: { class: "is-on", style: { width: "22px" } },
        },
      ],
    });
    expect(output).toContain(".is-on {\n  width: 22px;\n}");
    expect(markup(output)).toContain(
      '<!-- if !(busy): class="h-[11px]" --><!-- if busy: class="is-busy h-[33px]" --><div class="card"></div>',
    );
  });

  it("settles converted styles against utilities authored beside them", () => {
    // An arm's utility overrides the node's converted declaration.
    expect(
      converted({
        attributes: { style: { height: "30px" } },
        variants: [
          { condition: "busy", modifier: "busy", ...utilities("h-[3px]") },
        ],
      }),
    ).toBe(
      '<!-- if !(busy): class="h-[30px]" -->' +
        '<!-- if busy: class="h-[3px]" -->' +
        "<div></div>\n",
    );
    // An authored utility cannot be left out, so one that a style overrides
    // is an error naming both.
    expect(
      errorsOf(() =>
        converted({
          ...utilities("h-8"),
          variants: [
            { condition: "busy", modifier: "busy", style: { height: "3px" } },
          ],
        }),
      ),
    ).toEqual([
      "Cannot convert the styles to Tailwind utilities: 'height' in the variant arm for 'busy' overrides the utility 'h-8' of the node in a stylesheet, and the utilities 'h-[3px]' and 'h-8' cannot say so: 'h-8' is written as a utility and stays on the element while 'h-[3px]' does; write both as utilities or both as styles",
    ]);
    expect(
      errorsOf(() =>
        converted({
          variants: [
            {
              condition: "busy",
              modifier: "busy",
              ...utilities("h-[30px]"),
              style: { height: "3px" },
            },
          ],
        }),
      ),
    ).toHaveLength(1);
  });
  it("keeps the node’s per-property expressions as its style", () => {
    const output = converted({
      attributes: {
        style: { height: "2rem", width: { $expression: "width" } },
      },
      variants: [
        { condition: "busy", modifier: "busy", style: { height: "3rem" } },
      ],
    });
    expect(markup(output)).toContain('<!-- if !(busy): class="h-8" -->');
    expect(markup(output)).toContain('<!-- if busy: class="h-12" -->');
    expect(output).toContain("width");
  });

  it("keeps the warning for two nodes that share a class and style it differently", () => {
    const cell = (fontWeight: string): ElementNode => ({
      type: "element",
      tag: "td",
      attributes: { class: "cell", style: { fontWeight } },
    });
    const template: Template = {
      type: "component",
      name: "Row",
      children: [cell("600"), cell("400")],
    };
    const warnings = (...extensions: StylingExtension[]): string[] =>
      process(template, { extensions }).warnings.map(
        (warning) => warning.message,
      );
    expect(warnings()).toHaveLength(1);
    expect(warnings(tailwind({ convertStyles: true }))).toEqual([
      'The <td class="cell font-semibold"> at children[0] and the <td class="cell font-normal"> here both style .cell and give it different declarations, so in a stylesheet each one\'s rule styles the other too, while the classes their styles are converted to here stay each node\'s own, and the two builds differ; style the class on one node, or give the nodes classes of their own (a BEM modifier on one)',
    ]);
  });

  it("converts a node without variants or conditional classes as a plain style", () => {
    expect(
      converted({
        attributes: { style: { height: "2rem", ":hover": { color: "#fff" } } },
      }),
    ).toBe('<div class="h-8 hover:text-white"></div>\n');
  });
});

describe("the conditional conversion’s parts", () => {
  it("reads and writes conditions", () => {
    const same = (first: string, second: string): boolean => {
      const one = literalOf(first);
      const other = literalOf(second);
      return one.key === other.key && one.negated === other.negated;
    };
    expect(same("size === 'sm'", 'size === "sm"')).toBe(true);
    expect(same("size === 'sm'", '("sm" === size)')).toBe(true);
    expect(same("size !== 'sm'", "!(size === 'sm')")).toBe(true);
    expect(same("count === 1", "count === 1.0")).toBe(true);
    expect(same("!open", "!(open)")).toBe(true);
    expect(same("open", "!(!(open))")).toBe(true);
    expect(same("size === 'sm'", "size === 'md'")).toBe(false);
    const exclusive = (first: string, second: string): boolean =>
      literalsExclusive(literalOf(first), literalOf(second));
    expect(exclusive("size === 'sm'", 'size === "md"')).toBe(true);
    expect(exclusive("size === 'sm'", 'size === "sm"')).toBe(false);
    expect(exclusive("count === 1", "count === 1.0")).toBe(false);
    expect(exclusive("count === 1", "count === 2")).toBe(true);
    expect(exclusive("open", "!open")).toBe(true);
    expect(exclusive("size !== 'sm'", "size === 'sm'")).toBe(true);
    // Two names compared, or anything not read, may both hold.
    expect(exclusive("first === second", "first === third")).toBe(false);
    expect(exclusive("a > 1", "a < 1")).toBe(false);
    expect(exclusive("size === 'a\\'b'", "size === 'c'")).toBe(false);

    expect(renderCondition([literalOf("open")])).toBe("open");
    expect(renderCondition([negationOf(literalOf("open"))])).toBe("!(open)");
    expect(renderCondition([negationOf(literalOf("!(open)"))])).toBe("open");
    expect(
      renderCondition([
        literalOf("size === 'md'"),
        negationOf(literalOf("a || b")),
      ]),
    ).toBe("size === 'md' && !(a || b)");
    expect(negationOf(literalOf("size === 'md'")).text).toBe("size !== 'md'");
    expect(negationOf(literalOf('"md" === size')).text).toBe('"md" !== size');
    expect(negationOf(literalOf("size !== 'md'")).text).toBe("size === 'md'");
    expect(negationOf(literalOf("(open)")).text).toBe("!(open)");
    expect(
      renderCondition([
        negationOf(literalOf("tone === 'a'")),
        negationOf(literalOf("tone === 'b'")),
      ]),
    ).toBe("tone !== 'a' && tone !== 'b'");
    expect(
      renderCondition([literalOf("open"), negationOf(literalOf("busy"))]),
    ).toBe("(open) && !(busy)");
  });
  it("reads the specificity a nested key adds", () => {
    expect(selectorSpecificity(":hover")).toBe(100);
    expect(selectorSpecificity("::placeholder")).toBe(1);
    expect(selectorSpecificity("@media (min-width: 48rem)")).toBe(0);
    expect(selectorSpecificity('&[aria-invalid="true"]')).toBe(100);
    expect(selectorSpecificity("&:is(:where(.group):hover *)")).toBe(100);
    expect(selectorSpecificity(":where(:root:is(.dark)) &")).toBe(0);
    expect(selectorSpecificity(':root[data-mode="dark"] &')).toBe(200);
    expect(selectorSpecificity(":is([open], :popover-open, :open)")).toBe(100);
    expect(selectorSpecificity("&:is(:where(.peer\\/email):checked ~ *)")).toBe(
      100,
    );
  });

  it("tells a property that replaces another whole from one that overlaps it", () => {
    expect(coversProperty("border", "border-top-color")).toBe(true);
    expect(coversProperty("border", "border-radius")).toBe(false);
    expect(coversProperty("border-color", "border-top")).toBe(false);
    expect(coversProperty("padding", "padding-inline-start")).toBe(true);
    expect(coversProperty("padding-inline", "padding-left")).toBe(true);
    expect(coversProperty("padding-inline", "padding-inline-start")).toBe(true);
    expect(coversProperty("padding-inline-start", "padding-left")).toBe(false);
    expect(coversProperty("font", "line-height")).toBe(true);
    expect(propertiesOverlap("border-color", "border-top")).toBe(true);
    expect(propertiesOverlap("border-color", "border-width")).toBe(false);
    expect(propertiesOverlap("font-size", "font-weight")).toBe(false);
    expect(propertiesOverlap("padding-inline", "padding-left")).toBe(true);
    expect(propertiesOverlap("padding-inline", "padding-block")).toBe(false);
    expect(propertiesOverlap("width", "inline-size")).toBe(true);
    expect(propertiesOverlap("mask", "mask-image")).toBe(true);
    expect(propertiesOverlap("color", "color-scheme")).toBe(false);
    expect(propertiesOverlap("padding-inline-start", "padding-top")).toBe(
      false,
    );
    expect(expandShorthand("border", "1px solid red")).toEqual([
      ["border-width", "1px"],
      ["border-style", "solid"],
      ["border-color", "red"],
    ]);
    expect(expandShorthand("border-top", "dashed")).toEqual([
      ["border-top-width", "medium"],
      ["border-top-style", "dashed"],
      ["border-top-color", "currentcolor"],
    ]);
    expect(expandShorthand("border", "var(--a) var(--b)")).toBeUndefined();
    expect(expandShorthand("padding", "1px 2px !important")).toEqual([
      ["padding-top", "1px !important"],
      ["padding-right", "2px !important"],
      ["padding-bottom", "1px !important"],
      ["padding-left", "2px !important"],
    ]);
    expect(expandShorthand("padding", "var(--pad)")).toBeUndefined();
    expect(propertiesOverlap("overflow", "overflow-wrap")).toBe(false);
    expect(propertiesOverlap("--a", "--a-b")).toBe(false);
  });
});

describe("the property order table", () => {
  let compiler: TailwindCompiler;
  beforeAll(async () => {
    compiler = await loadTailwindCompiler({ themeCss: "" });
  });

  it("lists the properties in the order the installed tailwindcss writes their utilities", () => {
    // One arbitrary-property utility per listed property: Tailwind places a
    // utility by the property it declares.
    const listed = TAILWIND_PROPERTY_ORDER.filter(
      (property) => !property.startsWith("--"),
    );
    const classes = listed.map((property) => `[${property}:inherit]`);
    const ordered = compiler.classOrder([...classes].reverse());
    expect(ordered).toEqual(classes);
  });

  it("places an unlisted property after every listed one", () => {
    expect(TAILWIND_PROPERTY_ORDER).not.toContain("border");
    expect(
      compiler.classOrder([
        "[border:1px_solid_red]",
        "[forced-color-adjust:none]",
        "border-transparent",
      ]),
    ).toEqual([
      "border-transparent",
      "[forced-color-adjust:none]",
      "[border:1px_solid_red]",
    ]);
    expect(tailwindSortIndex(["border"])).toBe(Infinity);
    expect(tailwindSortIndex(["border-color"])).toBeLessThan(
      tailwindSortIndex(["forced-color-adjust"]),
    );
  });

  it("agrees with the installed tailwindcss on the utilities a style converts to", () => {
    for (const [first, second] of [
      ["p-4", "pl-0"],
      ["p-[5px]", "pl-[3px]"],
      ["px-4", "pl-0"],
      ["m-4", "mt-0"],
      ["inset-0", "top-2"],
      ["border", "border-t-2"],
      ["border", "border-solid"],
      ["border-solid", "border-[red]"],
      ["rounded-lg", "rounded-tl-none"],
      ["gap-4", "gap-x-2"],
      ["overflow-hidden", "overflow-x-auto"],
      ["h-8", "w-8"],
      ["bg-[red]", "text-[red]"],
    ]) {
      expect(compiler.classOrder([second, first])).toEqual([first, second]);
    }
  });
});

describe("how a gate is written", () => {
  const converted = (
    node: Partial<ElementNode>,
    _before?: undefined,
    props: Record<string, unknown> = {},
  ): string => {
    const template = component(node) as { props: Record<string, unknown> };
    return html(
      { ...template, props: { ...template.props, ...props } } as Template,
      tailwind({ convertStyles: true }),
    );
  };
  const alert = (props: Record<string, unknown>): Template => ({
    type: "component",
    name: "Alert",
    props: props as never,
    children: [
      {
        type: "element",
        tag: "div",
        naming: { component: "alert" },
        attributes: {
          style: {
            display: "flex",
            border: "1px solid transparent",
            background: "var(--light)",
            color: "var(--text)",
          },
        },
        variants: [
          {
            prop: "variant",
            values: {
              filled: {
                style: { background: "var(--color)", color: "var(--white)" },
              },
              light: {},
              outline: {
                style: {
                  background: "transparent",
                  borderColor: "var(--color)",
                },
              },
            },
          },
        ],
      },
    ],
  });
  const build = (template: Template): string =>
    markup(html(template, naming, tailwind({ convertStyles: true })));

  it("carries a utility under the one value that remains, with that value’s arm, where the prop’s type lists its values", () => {
    expect(
      build(
        alert({
          variant: { type: "'filled' | 'light' | 'outline'", default: "light" },
        }),
      ),
    ).toBe(
      // One value excluded and two remaining: the negation is the shorter.
      "<!-- if variant !== 'outline': class=\"border-transparent\" -->" +
        "<!-- if variant !== 'filled': class=\"text-[var(--text)]\" -->" +
        "<!-- if variant === 'filled': class=\"alert--filled [background:var(--color)] text-[var(--white)]\" -->" +
        // Two values excluded and one remaining: its arm carries the utility.
        "<!-- if variant === 'light': class=\"alert--light [background:var(--light)]\" -->" +
        "<!-- if variant === 'outline': class=\"alert--outline [background:transparent] border-[var(--color)]\" -->" +
        '<div class="alert flex border border-solid"></div>\n',
    );
  });

  it("keeps the negation, written with !==, where the prop may hold another value or none", () => {
    for (const variant of [
      { type: "string", default: "light" },
      { type: "'filled' | 'light' | 'outline'" },
      { type: "'filled' | 'light' | 'outline' | undefined", default: "light" },
      {
        type: "'filled' | 'light' | 'outline' | (string & {})",
        default: "light",
      },
    ]) {
      expect(build(alert({ variant }))).toBe(
        "<!-- if variant !== 'outline': class=\"border-transparent\" -->" +
          "<!-- if variant !== 'filled' && variant !== 'outline': class=\"[background:var(--light)]\" -->" +
          "<!-- if variant !== 'filled': class=\"text-[var(--text)]\" -->" +
          "<!-- if variant === 'filled': class=\"alert--filled [background:var(--color)] text-[var(--white)]\" -->" +
          "<!-- if variant === 'light': class=\"alert--light\" -->" +
          "<!-- if variant === 'outline': class=\"alert--outline [background:transparent] border-[var(--color)]\" -->" +
          '<div class="alert flex border border-solid"></div>\n',
      );
    }
  });

  it("carries a utility under a remaining value that has no arm as a condition of its own, and under several as one condition each", () => {
    expect(
      converted(
        {
          attributes: { style: { height: "1px", width: "1px" } },
          variants: [
            {
              prop: "level",
              values: {
                a: { style: { height: "2px", width: "2px" } },
                b: { style: { height: "3px", width: "3px" } },
                c: { style: { height: "4px" } },
              },
            },
          ],
        },
        undefined,
        { level: { type: "'a' | 'b' | 'c' | 'd' | 'e'", default: "e" } },
      ),
    ).toBe(
      // height: three values excluded, two remain, none of them an arm's.
      "<!-- if level === 'd': class=\"h-px\" -->" +
        "<!-- if level === 'e': class=\"h-px\" -->" +
        // width: two excluded, three remain, so the negation stays.
        "<!-- if level !== 'a' && level !== 'b': class=\"w-px\" -->" +
        "<!-- if level === 'a': class=\"h-[2px] w-[2px]\" -->" +
        "<!-- if level === 'b': class=\"h-[3px] w-[3px]\" -->" +
        "<!-- if level === 'c': class=\"h-[4px]\" -->" +
        "<div></div>\n",
    );
  });

  it("leaves out a utility every value of the prop overrides", () => {
    expect(
      converted(
        {
          attributes: { style: { height: "1px", color: "#fff" } },
          variants: [
            {
              prop: "size",
              values: {
                small: { style: { height: "2px" } },
                large: { style: { height: "3px" } },
              },
            },
          ],
        },
        undefined,
      ),
    ).toBe(
      "<!-- if size === 'small': class=\"h-[2px]\" -->" +
        "<!-- if size === 'large': class=\"h-[3px]\" -->" +
        '<div class="text-white"></div>\n',
    );
  });

  it("writes a utility several arms carry once, ahead of the arms, and keeps each arm’s own together", () => {
    expect(
      converted(
        {
          attributes: { style: { display: "flex" } },
          variants: [
            {
              prop: "level",
              values: {
                a: { style: { color: "#fff" } },
                b: { style: { color: "#000", height: "1px" } },
                c: { style: { width: "1px", color: "#000", height: "1px" } },
              },
            },
          ],
        },
        undefined,
        { level: { type: "string" } },
      ),
    ).toBe(
      // The shared utility, once for each arm carrying it: a scripted target
      // joins the two into one condition.
      "<!-- if level === 'b': class=\"text-black\" -->" +
        "<!-- if level === 'c': class=\"text-black\" -->" +
        "<!-- if level === 'a': class=\"text-white\" -->" +
        "<!-- if level === 'b': class=\"h-px\" -->" +
        "<!-- if level === 'c': class=\"size-px\" -->" +
        '<div class="flex"></div>\n',
    );
  });

  it("reads the prop as open where a condition compares it with a value outside its type", () => {
    expect(
      converted({
        attributes: { style: { height: "1px" } },
        conditionalAttributes: [
          {
            condition: "size === 'huge'",
            attributes: { class: "probe--huge" },
          },
        ],
        variants: [
          { prop: "size", values: { large: { style: { height: "3px" } } } },
          {
            condition: "size === 'huge'",
            class: "is-huge",
            style: { width: "9px" },
          },
        ],
      }),
    ).toContain("<!-- if size !== 'large': class=\"h-px\" -->");
  });
});

describe("the variants style conversion writes, against the installed tailwindcss", () => {
  let compiler: TailwindCompiler;
  beforeAll(async () => {
    compiler = await loadTailwindCompiler({ themeCss: "" });
  });

  it("sorts has-*, not-* and arbitrary variants where the installed tailwindcss sorts them", () => {
    const classes = [
      "flex",
      "not-disabled:flex",
      "not-checked:flex",
      "not-[.a]:flex",
      "not-[.x]:flex",
      "group-hover:flex",
      "peer-checked:flex",
      "first:flex",
      "checked:flex",
      "hover:flex",
      "hover:not-[.x]:flex",
      "focus:flex",
      "disabled:flex",
      "has-checked:flex",
      "has-disabled:flex",
      "has-[.a]:flex",
      "has-[.x]:flex",
      "has-[>_img]:flex",
      "has-[+_p]:flex",
      "aria-busy:flex",
      "data-x:flex",
      "motion-safe:flex",
      "md:flex",
      "md:has-[.x]:flex",
      "dark:flex",
      "print:flex",
      "[&:is(.a)]:flex",
      "dark:[&:is(.a)]:flex",
      "[&:is(.b)]:flex",
      "[&:where(.a)]:flex",
      "[&:not(.a):not(.b)]:flex",
    ];
    const sorted = [...classes]
      .reverse()
      .sort((first, second) =>
        compareVariantSets(
          splitCandidate(first).variants,
          splitCandidate(second).variants,
        ),
      );
    expect(sorted).toEqual(compiler.classOrder([...classes].reverse()));
  });

  it("writes the selectors the installed tailwindcss compiles those variants to, or their equal", () => {
    // Tailwind wraps the selector of has-[...] and not-[...] in :is(), which
    // selects the same elements with the same specificity.
    for (const [variant, authored, compiled] of [
      [
        "has-[>_input:checked]",
        "&:has(> input:checked)",
        "&:has( > input:checked)",
      ],
      ["has-[.x]", "&:has(.x)", "&:has(:is(.x))"],
      ["has-checked", "&:has(:checked)", "&:has(:checked)"],
      ["not-[.x,_.y]", "&:not(.x, .y)", "&:not(:is(.x, .y))"],
      ["not-disabled", "&:not(:disabled)", "&:not(:disabled)"],
      [
        "not-[[data-state=open]]",
        "&:not([data-state=open])",
        "&:not(:is([data-state=open]))",
      ],
      ["[&:is(.a,_.b)]", "&:is(.a, .b)", "&:is(.a, .b)"],
      ["[&:where(.a)]", "&:where(.a)", "&:where(.a)"],
      ["[&:not(.a):not(.b)]", "&:not(.a):not(.b)", "&:not(.a):not(.b)"],
    ]) {
      expect(
        compiler.convertUtilities([`${variant}:flex`]).style,
        variant,
      ).toEqual({ [compiled]: { display: "flex" } });
      expect(selectorSpecificity(authored), variant).toBe(
        selectorSpecificity(compiled),
      );
    }
  });

  it("compiles each generated named utility a style converts to to that declaration", () => {
    for (const [utility, declarations] of [
      ["cursor-pointer", { cursor: "pointer" }],
      ["flex-1", { flex: "1" }],
      ["place-items-center", { placeItems: "center" }],
      ["float-left", { float: "left" }],
      ["inset-e-px", { insetInlineEnd: "1px" }],
      ["tracking-[0.03em]", { letterSpacing: "0.03em" }],
      [
        "truncate",
        { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
      ],
    ] as const) {
      const style = compiler.convertUtilities([utility]).style;
      expect(
        Object.fromEntries(
          Object.entries(style).filter(([key]) => !key.startsWith("--tw-")),
        ),
        utility,
      ).toEqual(declarations);
    }
  });
});

describe("the conversion's shorthand table against core's property families", () => {
  it("has no two properties overlap that core's propertiesInteract tells apart", () => {
    const properties = [
      ...TABLE_PROPERTIES,
      ...["width", "inline-size", "min-height", "min-block-size", "color"],
    ];
    const missed = properties.flatMap((first) =>
      properties
        .filter(
          (second) =>
            propertiesOverlap(first, second) &&
            !propertiesInteract(first, second),
        )
        .map((second) => `${first} / ${second}`),
    );
    expect(missed).toEqual([]);
  });
});

describe("naming tokens under convertStyles", () => {
  const converted = (
    node: Partial<ElementNode>,
    ...before: StylingExtension[]
  ) => html(component(node), ...before, tailwind({ convertStyles: true }));
  const CANNOT_CONVERT = (key: string): string =>
    `Cannot convert style selector '${key}' to a Tailwind variant: it has no utility-variant equivalent and is outside the supported conversion subset`;
  const KEPT_TOKEN = (key: string): string =>
    `Cannot convert style selector '${key}' to a Tailwind variant, and unconvertedStyles: 'keep-style' cannot keep it: its naming token stands for a class, and the utility styling writes no class for the token to match. Write the style on the element it styles instead: in that node's own style or, for a style that holds under a modifier or state, as a variant of that node, whose style converts to the node's utilities`;

  it("converts a modifier or state token on the condition of the arm that turns the name on", () => {
    expect(
      converted({
        attributes: {
          style: {
            height: "2rem",
            color: "#fff",
            "&:--modifier(large)": {
              height: "3rem",
              ":hover": { color: "#000" },
            },
            "&:--state(busy)": { opacity: "0.5" },
          },
        },
        variants: [
          { prop: "size", values: { small: {}, large: {} } },
          { condition: "busy", state: "busy" },
        ],
      }),
    ).toBe(
      "<!-- if size === 'small': class=\"h-8\" -->" +
        "<!-- if size === 'large': class=\"h-12 hover:text-black\" -->" +
        '<!-- if busy: class="opacity-[0.5]" -->' +
        '<div class="text-white"></div>\n',
    );
  });

  it("converts the same with a naming extension in the build", () => {
    expect(
      converted(
        {
          attributes: {
            style: {
              height: "2rem",
              "&:--modifier(large)": { height: "3rem" },
            },
          },
          variants: [{ prop: "size", values: { small: {}, large: {} } }],
        },
        naming,
      ),
    ).toBe(
      "<!-- if size === 'small': class=\"probe--small h-8\" -->" +
        "<!-- if size === 'large': class=\"probe--large h-12\" -->" +
        '<div class="probe"></div>\n',
    );
  });

  it("converts a token of a name the node always carries with its own style", () => {
    expect(
      converted({
        naming: { component: "probe", modifiers: ["dense"] },
        attributes: {
          style: { height: "2rem", "&:--modifier(dense)": { width: "1rem" } },
        },
      }),
    ).toBe('<div class="h-8 w-4"></div>\n');
  });

  it("keeps the cannot-convert error for any other token key", () => {
    expect(
      errorsOf(() =>
        converted({
          attributes: {
            style: {
              "& > :--part(icon)": { height: "1rem" },
              "&:has(:--part(icon))": { height: "2rem" },
              ":--part(icon)": { height: "3rem" },
              "&:--modifier(large):hover": { height: "4rem" },
              ":hover": { "&:--modifier(large)": { height: "5rem" } },
            },
          },
          variants: [{ prop: "size", values: { small: {}, large: {} } }],
          children: [
            { type: "element", tag: "i", naming: { part: "icon" } },
          ] as never,
        }),
      ),
    ).toEqual([
      CANNOT_CONVERT("& > :--part(icon)"),
      CANNOT_CONVERT("&:has(:--part(icon))"),
      CANNOT_CONVERT(":--part(icon)"),
      CANNOT_CONVERT("&:--modifier(large):hover"),
      "Cannot convert style selector '&:--modifier(large)' under ':hover' to a Tailwind variant: it has no utility-variant equivalent and is outside the supported conversion subset",
    ]);
  });

  it("keeps the error under keep-style where no naming extension writes the token, saying why and where the style goes", () => {
    const kept = (...before: StylingExtension[]) =>
      html(
        component({
          attributes: {
            style: { height: "2rem", "& > :--part(icon)": { height: "1rem" } },
          },
          children: [
            { type: "element", tag: "i", naming: { part: "icon" } },
          ] as never,
        }),
        ...before,
        tailwind({ convertStyles: true, unconvertedStyles: "keep-style" }),
      );
    expect(errorsOf(() => kept())).toEqual([KEPT_TOKEN("& > :--part(icon)")]);
    expect(kept(naming)).toContain(".probe > .probe__icon {\n  height: 1rem;");
  });

  it("says the same of a modifier token outside a top-level self compound on a part", () => {
    expect(
      errorsOf(() =>
        html(
          component({
            variants: [{ prop: "size", values: { small: {}, large: {} } }],
            children: [
              {
                type: "element",
                tag: "i",
                naming: { part: "icon" },
                attributes: {
                  style: {
                    width: "1rem",
                    ":--modifier(large) &": { height: "1.5rem" },
                  },
                },
              },
            ] as never,
          }),
          tailwind({ convertStyles: true, unconvertedStyles: "keep-style" }),
        ),
      ),
    ).toEqual([KEPT_TOKEN(":--modifier(large) &")]);
  });

  it("refuses a token in a build that neither converts styles nor names", () => {
    expect(
      errorsOf(() =>
        html(
          component({
            attributes: { style: { "&:--modifier(large)": { gap: "0" } } },
            variants: [{ prop: "size", values: { small: {}, large: {} } }],
          }),
          tailwind(),
        ),
      ),
    ).toEqual([
      "The style selector '&:--modifier(large)' holds a naming token, and the build has no naming extension to write it as a class; add a naming extension, or write the class itself",
    ]);
  });
});
