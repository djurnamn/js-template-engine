import type {
  ElementNode,
  Extension,
  NestedStyleObject,
  Template,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { createNamingExtension } from "../src/naming-extension";
import { namingTokenViolations } from "../src/naming-token-rules";
import { process } from "../src/process";
import type { StylingExtension } from "../src/styling-extensions";
import { TemplateError } from "../src/TemplateError";
import { validateTemplate } from "../src/validate";

const keys = (key: string) =>
  ({
    key,
    component: "block",
    part: "element",
    modifiers: "modifiers",
    states: "states",
  }) as const;

const naming = createNamingExtension(keys("blocks"), {
  component: (name) => name.toLowerCase(),
  part: (componentClass, part) => `${componentClass}__${part}`,
  modifier: (baseClass, modifier) => `${baseClass}--${modifier}`,
  state: (_baseClass, state) => `is-${state}`,
  separators: { part: "__", modifier: "--" },
});
const other = createNamingExtension(keys("others"), {
  component: (name) => name,
  part: (componentClass, part) => `${componentClass}-${part}`,
  modifier: (baseClass, modifier) => `${baseClass}--${modifier}`,
  state: (_baseClass, state) => `is-${state}`,
});

/** A styling extension that converts styles to classes, and names nothing. */
const converting: StylingExtension = {
  key: "utilities",
  kind: "styling",
  classKind: "utility",
  contributeClasses: () => [],
  convertStyleToClasses: () => undefined,
};

const badge = (
  style: NestedStyleObject,
  rest: Partial<ElementNode> = {},
): Template => ({
  type: "component",
  name: "Badge",
  props: { size: { type: "'small' | 'large'", default: "small" } },
  children: [
    {
      type: "element",
      tag: "span",
      naming: { modifiers: ["dense"] },
      variants: [
        { prop: "size", values: { small: {}, large: {} } },
        { condition: "open", state: "open" },
      ],
      attributes: { style },
      children: [
        {
          type: "element",
          tag: "i",
          naming: { part: "icon", modifiers: ["spinning"] },
        },
        { type: "element", tag: "b", naming: { part: "label" } },
      ],
      ...rest,
    },
  ],
});

/** The validation errors of a build, each as `path: message`. */
const errorsOf = (
  template: Template,
  extensions: Extension[] = [naming],
  wholeBuild = true,
): string[] => {
  try {
    validateTemplate(template, { extensions, wholeBuild });
  } catch (error) {
    if (error instanceof TemplateError) {
      return (
        error.errors ?? [
          {
            message: error.message.replace(/ \(at .*\)$/, ""),
            nodePath: error.nodePath ?? "",
          },
        ]
      ).map((detail) => `${detail.nodePath}: ${detail.message}`);
    }
    throw error;
  }
  return [];
};

const STYLE = "children[0].attributes.style";

describe("naming tokens that name something", () => {
  it("passes a key whose names all exist for their base", () => {
    expect(
      errorsOf(
        badge({
          "&:--modifier(dense):--modifier(large):--state(open)": { gap: "0" },
          ":--part(icon):--modifier(spinning)": { gap: "0" },
          "& > :--part(label), &:not(:--modifier(small))": { gap: "0" },
          ":--modifier(large) &": { gap: "0" },
          "@media print": { ":--part(icon)": { gap: "0" } },
          "@scope (:--part(icon)) to (:--part(label))": { gap: "0" },
          ":hover": { "& :--part(icon)": { gap: "0" } },
        }),
      ),
    ).toEqual([]);
  });

  it("reads no template without tokens", () => {
    expect(
      namingTokenViolations(badge({ ":hover": { gap: "0" } }), [], true),
    ).toEqual([]);
  });
});

describe("a token that names nothing that exists", () => {
  it("refuses an empty or malformed argument", () => {
    expect(
      errorsOf(
        badge({
          "&:--modifier()": { gap: "0" },
          "&:--state( )": { gap: "0" },
          "& :--part(a b)": { gap: "0" },
          "&:--modifier(.dense)": { gap: "0" },
          "&:--state": { gap: "0" },
        }),
      ),
    ).toEqual([
      `${STYLE}['&:--modifier()']: The naming token ':--modifier()' names nothing; give it the modifier's name, as ':--modifier(name)' does`,
      `${STYLE}['&:--state( )']: The naming token ':--state( )' names nothing; give it the state's name, as ':--state(name)' does`,
      `${STYLE}['& :--part(a b)']: The naming token ':--part(a b)' is malformed: a naming token holds one name between its parentheses, as ':--part(name)' does`,
      `${STYLE}['&:--modifier(.dense)']: The naming token ':--modifier(.dense)' is malformed: a naming token holds one name between its parentheses, as ':--modifier(name)' does`,
      `${STYLE}['&:--state']: The naming token ':--state' is malformed: a naming token holds its name between parentheses, as ':--state(name)' does`,
    ]);
  });

  it("names the parts the component has", () => {
    expect(errorsOf(badge({ "& > :--part(icn)": { gap: "0" } }))).toEqual([
      `${STYLE}['& > :--part(icn)']: The naming token ':--part(icn)' names a part that no node of '.badge' has; its parts are 'icon', 'label'`,
    ]);
  });

  it("names the modifiers and states declared for the token's base", () => {
    expect(
      errorsOf(
        badge({
          "&:--modifier(spinning)": { gap: "0" },
          "&:--state(busy)": { gap: "0" },
          ":--part(icon):--modifier(dense)": { gap: "0" },
          "& :--part(label):--modifier(dense)": { gap: "0" },
          "&:has(:--part(icon):--state(open))": { gap: "0" },
        }),
      ),
    ).toEqual([
      `${STYLE}['&:--modifier(spinning)']: The naming token ':--modifier(spinning)' names a modifier that is not declared for '.badge'; the modifiers declared there are 'dense', 'small', 'large'`,
      `${STYLE}['&:--state(busy)']: The naming token ':--state(busy)' names a state that is not declared for '.badge'; the states declared there are 'open'`,
      `${STYLE}[':--part(icon):--modifier(dense)']: The naming token ':--modifier(dense)' names a modifier that is not declared for '.badge__icon'; the modifiers declared there are 'spinning'`,
      `${STYLE}['& :--part(label):--modifier(dense)']: The naming token ':--modifier(dense)' names a modifier that is not declared for '.badge__label'; no modifier is declared there`,
      `${STYLE}['&:has(:--part(icon):--state(open))']: The naming token ':--state(open)' names a state that is not declared for '.badge__icon'; no state is declared there`,
    ]);
  });

  it("checks a token of a variant arm's style and of a conditionalAttributes entry's", () => {
    const template = badge(
      {},
      {
        variants: [
          {
            prop: "size",
            values: { large: { style: { "& :--part(x)": { gap: "0" } } } },
          },
        ],
        conditionalAttributes: [
          {
            condition: "open",
            attributes: {
              class: "on",
              style: { "&:--modifier(y)": { gap: "0" } },
            },
          },
        ],
      },
    );
    expect(errorsOf(template)).toEqual([
      "children[0].variants[0].values.large.style['& :--part(x)']: The naming token ':--part(x)' names a part that no node of '.badge' has; its parts are 'icon', 'label'",
      "children[0].conditionalAttributes[0].attributes.style['&:--modifier(y)']: The naming token ':--modifier(y)' names a modifier that is not declared for '.badge'; the modifiers declared there are 'dense', 'large'",
    ]);
  });

  it("refuses a modifier written from a node without a name", () => {
    const template = badge({});
    const [root] = (template as { children: ElementNode[] }).children;
    root.children = [
      {
        type: "element",
        tag: "em",
        attributes: {
          style: {
            "&:--modifier(dense)": { gap: "0" },
            ":--modifier(dense) &": { gap: "1px" },
          },
        },
      },
    ];
    expect(errorsOf(template)).toEqual([
      "children[0].children[0].attributes.style['&:--modifier(dense)']: The naming token ':--modifier(dense)' is written from the node, which has no name, so it has no modifiers; give the node a 'naming', or write the token after the part it belongs to",
    ]);
  });

  it("matches a name exactly, not by the class it spells", () => {
    const template = badge({ "& > :--part(iconLabel)": { gap: "0" } });
    const [root] = (template as { children: ElementNode[] }).children;
    root.children = [
      { type: "element", tag: "i", naming: { part: "icon-label" } },
    ];
    const message =
      "The naming token ':--part(iconLabel)' names a part that no node of '.badge' has; its parts are 'icon-label'";
    expect(errorsOf(template)).toEqual([
      `${STYLE}['& > :--part(iconLabel)']: ${message}`,
    ]);
    expect(errorsOf(template, [], false)).toHaveLength(1);
  });

  it("checks the tokens of a component none of whose nodes is named", () => {
    const template: Template = {
      type: "component",
      name: "Badge",
      style: ".badge:--modifier(large) { gap: 0 }",
      children: [
        {
          type: "element",
          tag: "span",
          attributes: { style: { "& > :--part(icon)": { gap: "0" } } },
          children: [{ type: "element", tag: "i" }],
        },
      ],
    };
    expect(errorsOf(template)).toEqual([
      `${STYLE}['& > :--part(icon)']: The naming token ':--part(icon)' names a part that no node of '.badge' has; it has no parts`,
      "style: The naming token ':--modifier(large)' names a modifier that is not declared for '.badge'; no modifier is declared there",
    ]);
    expect(errorsOf(template, [], false)).toEqual([
      `${STYLE}['& > :--part(icon)']: The naming token ':--part(icon)' names a part that no node of the component has; it has no parts`,
    ]);
  });

  it("refuses a token in the prelude of an at-rule of the component-level style", () => {
    const template = badge({});
    (template as { style?: string }).style =
      "@media (:--part(icon)) { .badge { gap: 0 } }";
    expect(errorsOf(template)).toEqual([
      "style: A naming token stands in the prelude of '@media', which holds no selector; a token stands in a selector, or in the prelude of '@scope'",
    ]);
  });

  it("reads '&' in the rule of a part's class in the component-level style as that part", () => {
    const template = badge({});
    (template as { style?: string }).style = [
      ":--part(icon) { &:--modifier(spinning):hover { gap: 0 } }",
      ".badge__icon { &:--modifier(spinning) { gap: 1px } }",
      ":--part(icon) { &:--modifier(dense) { gap: 2px } }",
    ].join("\n");
    expect(errorsOf(template)).toEqual([
      "style: The naming token ':--modifier(dense)' names a modifier that is not declared for '.badge__icon'; the modifiers declared there are 'spinning'",
    ]);
    expect(errorsOf(template, [], false)).toEqual([
      "style: The naming token ':--modifier(dense)' names a modifier that is not declared for its base; the modifiers declared there are 'spinning'",
    ]);
    (template as { style?: string }).style = [
      ":--part(icon) { &:--modifier(spinning):hover { gap: 0 } }",
      ".badge__icon { &:--modifier(spinning) { gap: 1px } }",
    ].join("\n");
    const html = process(template, { extensions: [naming] }).files[0].content;
    expect(html).toContain(
      ".badge__icon { :where(&).badge__icon--spinning:hover { gap: 0 } }\n.badge__icon { :where(&).badge__icon--spinning { gap: 1px } }",
    );
  });

  it("checks the tokens of the component-level style", () => {
    const template = badge({});
    (template as { style?: string }).style =
      ".badge:--modifier(dense) :--part(icn) { gap: 0 }";
    expect(errorsOf(template)).toEqual([
      "style: The naming token ':--part(icn)' names a part that no node of '.badge' has; its parts are 'icon', 'label'",
    ]);
  });
});

describe("a token that stands where it cannot be written", () => {
  const MISPLACED =
    "in its compound, where it would name the element the compound matches; a part token opens its compound, alone or right after '&', so write what qualifies the part after the token, or put a space before the token for a part inside that element";

  it("refuses a part token after anything else in its compound", () => {
    expect(
      errorsOf(
        badge({
          "&:--modifier(dense):--part(icon)": { gap: "0" },
          "& > :--part(icon):--part(label)": { gap: "0" },
          "&:hover:--part(icon)": { gap: "0" },
          "&:not(:--modifier(dense)):--part(icon)": { gap: "0" },
          ":focus-within": { "&:hover:--part(icon)": { gap: "0" } },
        }),
      ),
    ).toEqual([
      `${STYLE}['&:--modifier(dense):--part(icon)']: The naming token ':--part(icon)' follows '&:--modifier(dense)' ${MISPLACED}`,
      `${STYLE}['& > :--part(icon):--part(label)']: The naming token ':--part(label)' follows ':--part(icon)' ${MISPLACED}`,
      `${STYLE}['&:hover:--part(icon)']: The naming token ':--part(icon)' follows '&:hover' ${MISPLACED}`,
      `${STYLE}['&:not(:--modifier(dense)):--part(icon)']: The naming token ':--part(icon)' follows '&:not(:--modifier(dense))' ${MISPLACED}`,
      `${STYLE}[':focus-within']['&:hover:--part(icon)']: The naming token ':--part(icon)' follows '&:hover' ${MISPLACED}`,
    ]);
  });

  it("refuses a misplaced part token in an arm's style too", () => {
    const template = badge(
      {},
      {
        variants: [
          {
            prop: "size",
            values: {
              large: { style: { "&:hover:--part(icon)": { gap: "0" } } },
            },
          },
        ],
      },
    );
    expect(errorsOf(template)).toEqual([
      `children[0].variants[0].values.large.style['&:hover:--part(icon)']: The naming token ':--part(icon)' follows '&:hover' ${MISPLACED}`,
    ]);
  });

  it("refuses a token inside another functional pseudo-class", () => {
    expect(
      errorsOf(
        badge({
          "&:nth-child(2 of :--part(icon))": { gap: "0" },
          "&:host(:--modifier(dense))": { gap: "0" },
        }),
      ),
    ).toEqual([
      `${STYLE}['&:nth-child(2 of :--part(icon))']: The pseudo-class ':nth-child()' holds a naming token; a naming token stands only inside ':not()', ':is()', ':where()' and ':has()'`,
      `${STYLE}['&:host(:--modifier(dense))']: The pseudo-class ':host()' holds a naming token; a naming token stands only inside ':not()', ':is()', ':where()' and ':has()'`,
    ]);
  });

  it("reads no token inside a string or an attribute selector", () => {
    expect(
      errorsOf(
        badge({
          '&[data-x=":--part"]': { gap: "0" },
          "&[data-y=':--state']::after": { content: "':--modifier'" },
        }),
      ),
    ).toEqual([]);
  });
});

describe("what '&' stands for", () => {
  const css = (template: Template): string =>
    process(template, { extensions: [naming] }).files[0].content;
  const withStyle = (style: string): Template => {
    const template = badge({});
    (template as { style?: string }).style = style;
    return template;
  };
  const AFTER_NESTED =
    "follows '&', which here stands for more than the node, so no part's class can be written from it; write the part as a descendant ('& :--part(icon)') or a child ('& > :--part(icon)'), or write the part's own rule at the top of the node's style";
  const IN_STYLESHEET =
    "The naming token ':--part(icon)' follows '&' in the component-level style, where '&' is the selector of the rule around it, so no part's class can be written from it; write the part's own rule at the top level (':--part(icon) { ... }'), or the part inside that rule as a descendant ('& :--part(icon)')";

  it("refuses a part token right after an '&' that is more than the node, in validation as in the build", () => {
    const template = badge({
      ":hover": {
        "& + &:--part(icon)": { gap: "0" },
        "&:has(&:--part(icon))": { gap: "1px" },
      },
    });
    const expected = [
      `${STYLE}[':hover']['& + &:--part(icon)']: The naming token ':--part(icon)' ${AFTER_NESTED}`,
      `${STYLE}[':hover']['&:has(&:--part(icon))']: The naming token ':--part(icon)' ${AFTER_NESTED}`,
    ];
    expect(errorsOf(template)).toEqual(expected);
    expect(errorsOf(template, [], false)).toEqual(expected);
    expect(() => css(template)).toThrow(AFTER_NESTED);
  });

  it("writes a part token right after '&' where '&' is the node, as Sass's '&__x'", () => {
    const template = badge({ "& + &:--part(icon)": { gap: "0" } });
    expect(errorsOf(template)).toEqual([]);
    expect(css(template)).toContain(".badge + .badge__icon {\n  gap: 0;\n}");
  });

  it("refuses a part token right after '&' in the component-level style", () => {
    for (const style of [
      ".badge { &:--part(icon) { gap: 0 } }",
      "&:--part(icon) { gap: 0 }",
    ]) {
      expect(errorsOf(withStyle(style))).toEqual([`style: ${IN_STYLESHEET}`]);
      expect(errorsOf(withStyle(style), [], false)).toEqual([
        `style: ${IN_STYLESHEET}`,
      ]);
    }
  });

  it("writes a rule nested in the component's class as one class, as in a part's", () => {
    expect(
      css(withStyle(".badge { &:--modifier(dense) { gap: 0 } }")),
    ).toContain(".badge { :where(&).badge--dense { gap: 0 } }");
  });

  it("reads '&' as the part the last compound of the rules around it names, at any depth", () => {
    const style = [
      ":--part(icon) { &:hover { &:--modifier(spinning) { gap: 0 } } }",
      ".badge .badge__icon { &:--modifier(spinning) { gap: 1px } }",
    ].join("\n");
    expect(errorsOf(withStyle(style))).toEqual([]);
    expect(css(withStyle(style))).toContain(
      [
        ".badge__icon { &:hover { &.badge__icon--spinning { gap: 0 } } }",
        // The class takes the place of the last compound's, as in a node's style.
        ".badge .badge__icon { .badge :where(&).badge__icon--spinning { gap: 1px } }",
      ].join("\n"),
    );
    expect(
      errorsOf(
        withStyle(
          ":--part(icon) { &:hover { &:--modifier(dense) { gap: 0 } } }",
        ),
      ),
    ).toEqual([
      "style: The naming token ':--modifier(dense)' names a modifier that is not declared for '.badge__icon'; the modifiers declared there are 'spinning'",
    ]);
  });

  it("reads '&' under a nested selector of a part's own rule as that part", () => {
    const template = badge({
      "&:--part(icon)": {
        ":hover": { "&:--modifier(spinning)": { gap: "0" } },
      },
    });
    expect(errorsOf(template)).toEqual([]);
    expect(errorsOf(template, [], false)).toEqual([]);
    expect(css(template)).toContain(
      ".badge__icon:hover.badge__icon--spinning {\n  gap: 0;\n}",
    );
  });

  it("refuses a token written from '&' where '&' is a list naming different classes", () => {
    const message =
      "The selector '&:--modifier(spinning)' writes a naming token from '&', which here stands for a list of selectors that name different classes ('.badge__icon', '.badge__label'), and one rule cannot write a class from each; nest it under each selector on its own";
    expect(
      errorsOf(
        withStyle(
          ":--part(icon), :--part(label) { &:--modifier(spinning) { gap: 0 } }",
        ),
      ),
    ).toEqual([`style: ${message}`]);
    expect(
      errorsOf(
        badge({
          "&:--part(icon), &:--part(label)": {
            "&:--modifier(spinning)": { gap: "0" },
          },
        }),
      ),
    ).toEqual([
      `${STYLE}['&:--part(icon), &:--part(label)']['&:--modifier(spinning)']: ${message}`,
    ]);
    // A token not written from '&' takes no class from it.
    expect(
      errorsOf(
        withStyle(
          ":--part(icon), :--part(label) { & > :--part(icon) { gap: 0 } }",
        ),
      ),
    ).toEqual([]);
  });

  it("leaves an '&' inside an attribute value as it stands", () => {
    const template = badge({
      ':--part(icon)[data-x="&"]': { gap: "0" },
      '&[data-y="&"]:--modifier(dense)': { gap: "1px" },
      ":hover": { '&[data-z="&"]': { gap: "2px" } },
    });
    expect(errorsOf(template)).toEqual([]);
    const written = css(template);
    expect(written).toContain('.badge__icon[data-x="&"] {\n  gap: 0;\n}');
    expect(written).toContain('.badge--dense[data-y="&"] {\n  gap: 1px;\n}');
    expect(written).toContain('.badge:hover[data-z="&"] {\n  gap: 2px;\n}');
  });
});

describe("where a token stands", () => {
  it("refuses one in the prelude of an at-rule other than @scope", () => {
    expect(
      errorsOf(badge({ "@container (:--part(icon))": { gap: "0" } })),
    ).toEqual([
      `${STYLE}['@container (:--part(icon))']: A naming token stands in the prelude of '@container', which holds no selector; a token stands in a selector, or in the prelude of '@scope'`,
    ]);
  });

  it("refuses a part key under a nested selector", () => {
    expect(
      errorsOf(
        badge({
          ":hover": { ":--part(icon)": { gap: "0" } },
          "@media print": { "&:hover": { "&:--part(icon)": { gap: "0" } } },
        }),
      ),
    ).toEqual([
      `${STYLE}[':hover'][':--part(icon)']: The selector ':--part(icon)' opens with ':--part(icon)', which makes it the rule of that part's own class, and such a selector stands only at the top of a node's own style or under at-rules there; under a nested selector, write the part as a descendant ('& :--part(icon)') or a child ('& > :--part(icon)'), or write '&' where the node stands in the selector (':--part(icon):has(> &)')`,
      `${STYLE}['@media print']['&:hover']['&:--part(icon)']: The selector '&:--part(icon)' opens with ':--part(icon)', which makes it the rule of that part's own class, and such a selector stands only at the top of a node's own style or under at-rules there; under a nested selector, write the part as a descendant ('& :--part(icon)') or a child ('& > :--part(icon)'), or write '&' where the node stands in the selector (':--part(icon):has(> &)')`,
    ]);
  });

  it("refuses a part key in a variant arm's style", () => {
    const template = badge(
      {},
      {
        variants: [
          {
            prop: "size",
            values: { large: { style: { ":--part(icon)": { gap: "0" } } } },
          },
        ],
      },
    );
    expect(errorsOf(template)).toHaveLength(1);
    expect(errorsOf(template)[0]).toContain(
      "in the style of a variant arm or of a conditionalAttributes entry, write the part as a descendant ('& :--part(icon)')",
    );
  });

  it("reads a leading part token as the part's class where the selector writes '&' itself", () => {
    const template: Template = {
      type: "component",
      name: "Splitter",
      children: [
        {
          type: "element",
          tag: "div",
          naming: {},
          attributes: {
            style: {
              "&:--part(handle)": {
                "&:active, &:focus-visible, :--part(grid):has(> &:active) > &:--modifier(crossed)":
                  { cursor: "grabbing" },
              },
              ":hover": { ":--part(grid):has(&) ~ &": { gap: "0" } },
            },
          },
          children: [
            {
              type: "element",
              tag: "i",
              naming: { part: "handle", modifiers: ["crossed"] },
            },
            { type: "element", tag: "b", naming: { part: "grid" } },
          ],
        },
      ],
    };
    expect(errorsOf(template)).toEqual([]);
    expect(errorsOf(template, [], false)).toEqual([]);
    const html = process(template, { extensions: [naming] }).files[0].content;
    expect(html).toContain(
      ".splitter__handle:active, .splitter__handle:focus-visible, .splitter__grid:has(> .splitter__handle:active) > .splitter__handle--crossed {\n  cursor: grabbing;\n}",
    );
    expect(html).toContain(
      ".splitter__grid:has(.splitter:hover) ~ .splitter:hover {\n  gap: 0;\n}",
    );
  });
});

describe("the build a token is written in", () => {
  const template = badge({ "&:--modifier(dense)": { gap: "0" } });
  const path = `${STYLE}['&:--modifier(dense)']`;

  it("refuses a token in a build with two naming extensions", () => {
    expect(errorsOf(template, [naming, other])).toEqual([
      `${path}: The build has 2 naming extensions ('blocks', 'others'), and nothing says which convention's class a naming token is; write the class itself, or build with one naming extension`,
    ]);
  });

  it("refuses a token in a build that neither names nor converts", () => {
    expect(errorsOf(template, [])).toEqual([
      `${path}: The build has no naming extension to write a naming token as a class, so the token would reach the stylesheet as it stands; add a naming extension, or write the class itself`,
    ]);
    expect(() => process(template, {})).toThrow(
      "The build has no naming extension",
    );
  });

  it("checks the names a template declares where the extensions are not a whole build", () => {
    expect(errorsOf(template, [], false)).toEqual([]);
    expect(
      errorsOf(badge({ "&:--modifier(huge)": { gap: "0" } }), [], false),
    ).toEqual([
      `${STYLE}['&:--modifier(huge)']: The naming token ':--modifier(huge)' names a modifier that is not declared for its base; the modifiers declared there are 'dense', 'small', 'large'`,
    ]);
  });

  it("checks the names alone in a build that converts styles to classes", () => {
    expect(errorsOf(template, [converting])).toEqual([]);
    expect(
      errorsOf(badge({ "& :--part(icn)": { gap: "0" } }), [converting]),
    ).toEqual([
      `${STYLE}['& :--part(icn)']: The naming token ':--part(icn)' names a part that no node of the component has; its parts are 'icon', 'label'`,
    ]);
  });
});

describe("names set elsewhere", () => {
  /** A visual that styles parts another template renders. */
  const visual = (
    setElsewhere: unknown,
    style: NestedStyleObject,
    naming: Record<string, unknown> = {},
  ): Template =>
    ({
      type: "component",
      name: "Sortable",
      children: [
        {
          type: "element",
          tag: "ul",
          naming: { ...naming, setElsewhere },
          attributes: { style },
          children: [{ type: "element", tag: "li", naming: { part: "row" } }],
        },
      ],
    }) as Template;

  it("passes tokens naming parts, modifiers and states listed as set elsewhere", () => {
    const template = visual(
      {
        modifiers: ["dragging"],
        states: ["busy"],
        parts: { place: { modifiers: ["target"], states: ["over"] } },
      },
      {
        "&:--modifier(dragging) > :--part(row)": { gap: "0" },
        "&:--state(busy)": { gap: "0" },
        ":--part(place):--modifier(target)": { gap: "0" },
        ":--part(place):--state(over)": { gap: "0" },
      },
    );
    expect(errorsOf(template)).toEqual([]);
    expect(errorsOf(template, [], false)).toEqual([]);
  });

  it("writes the listed names as the convention would, and no class for them", () => {
    const html = process(
      visual(
        { parts: { place: { modifiers: ["target"] } } },
        { ":--part(place):--modifier(target)": { gap: "0" } },
      ),
      { extensions: [naming] },
    ).files[0].content;
    expect(html).toContain(".sortable__place--target {\n  gap: 0;\n}");
    expect(html).toContain('<ul class="sortable"\n');
  });

  it("still refuses a name that is listed nowhere", () => {
    expect(
      errorsOf(
        visual(
          { parts: { place: { modifiers: ["target"] } } },
          { ":--part(place):--modifier(targt)": { gap: "0" } },
        ),
      ),
    ).toEqual([
      `${STYLE}[':--part(place):--modifier(targt)']: The naming token ':--modifier(targt)' names a modifier that is not declared for '.sortable__place'; the modifiers declared there are 'target'`,
    ]);
  });

  it("refuses a name the template declares itself", () => {
    expect(
      errorsOf(
        visual(
          { modifiers: ["dense"], parts: { row: {} } },
          { gap: "0" },
          { modifiers: ["dense"] },
        ),
      ),
    ).toEqual([
      "children[0].naming.setElsewhere.modifiers[0]: The modifier 'dense' is listed as set elsewhere, but the node of the template declares it; leave it out of 'setElsewhere'",
      "children[0].naming.setElsewhere.parts['row']: The part 'row' is listed as set elsewhere, but a node of the template is that part; leave it out of 'setElsewhere'",
    ]);
  });

  it("checks a token after a listed part that lists no modifiers", () => {
    expect(
      errorsOf(
        visual(
          { parts: { place: {} } },
          { "& :--part(place):--modifier(anything)": { gap: "0" } },
        ),
      ),
    ).toEqual([
      `${STYLE}['& :--part(place):--modifier(anything)']: The naming token ':--modifier(anything)' names a modifier that is not declared for '.sortable__place'; no modifier is declared there`,
    ]);
  });

  it("refuses a name listed twice", () => {
    expect(
      errorsOf(visual({ modifiers: ["drag", "drag"] }, { gap: "0" })),
    ).toEqual([
      "children[0].naming.setElsewhere.modifiers[1]: The modifier 'drag' is listed as set elsewhere more than once; list it once",
    ]);
  });

  it("refuses parts listed on a node that is itself a part", () => {
    expect(
      errorsOf(
        visual({ parts: { place: {} } }, { gap: "0" }, { part: "list" }),
      ),
    ).toEqual([
      "children[0].naming.setElsewhere.parts: A naming's 'setElsewhere.parts' lists parts of the component, so it belongs on a node that is the component itself, not on the part 'list'; move it to the component's node",
    ]);
  });

  it("refuses an empty name and an unknown key", () => {
    expect(
      errorsOf(
        visual({ modifiers: [""], parts: { place: { states: [" "] } } }, {}),
      ),
    ).toEqual([
      "children[0].naming.setElsewhere.modifiers[0]: Each entry of a naming's 'setElsewhere.modifiers' must be a non-empty string; got an empty string",
      "children[0].naming.setElsewhere.parts['place'].states[0]: Each entry of a naming's 'setElsewhere.parts['place'].states' must be a non-empty string; got an empty string",
    ]);
    expect(errorsOf(visual({ classes: ["x"] }, {})).join("\n")).toContain(
      "classes",
    );
  });
});

describe("a variant arm's name on an element without one", () => {
  it("warns that the arm gives no class", () => {
    const { warnings } = process(
      {
        type: "component",
        name: "Card",
        props: { open: { type: "boolean", default: false } },
        children: [
          {
            type: "element",
            tag: "div",
            naming: {},
            children: [
              {
                type: "element",
                tag: "span",
                variants: [{ condition: "open", modifier: "open" }],
              },
            ],
          },
        ],
      } as Template,
      { extensions: [naming] },
    );
    expect(warnings.map(({ message }) => message).join("\n")).toContain(
      "The variant arm's modifier 'open' gives no class: the element has no name",
    );
  });
});

describe("a token key that holds Sass's '#{&}'", () => {
  const stylesheet = (template: Template, language: string): string => {
    const { files } = process(template, {
      extensions: [naming],
      styling: { placement: "separate-file", language },
    });
    return files[files.length - 1].content;
  };
  const select = (style: NestedStyleObject): Template =>
    badge(style, { naming: { modifiers: ["dense", "flush", "boxed"] } });

  it("nests a key whose tokens leave only '#{&}' as '&<rest>', so Sass reads '#{&}' as the parent", () => {
    const template = select({
      "&:--modifier(flush):where(:not(&:--modifier(boxed))):where(:not(#{&}--dense)) > :--part(icon)":
        { gap: "0" },
    });
    expect(errorsOf(template)).toEqual([]);
    expect(stylesheet(template, "scss")).toContain(
      ".badge {\n  &--flush:where(:not(.badge--boxed)):where(:not(#{&}--dense)) > .badge__icon {\n    gap: 0;\n  }\n}",
    );
    // A language Sass does not write keeps the key as the build wrote it.
    expect(stylesheet(template, "css")).toContain(
      ".badge--flush:where(:not(.badge--boxed)):where(:not(#{.badge}--dense)) > .badge__icon {\n  gap: 0;\n}",
    );
  });

  it("keeps a key whose bare '&' survives as it stood", () => {
    const template = select({
      ":hover": { "&:--modifier(flush):not(#{&}--dense)": { gap: "0" } },
    });
    expect(stylesheet(template, "scss")).toContain(
      "&:hover {\n    &.badge--flush:not(#{&}--dense) {",
    );
  });

  it("refuses a key no nested rule can write, in validation as in the build", () => {
    const template = select({
      "&:--state(open):not(#{&}--dense)": { gap: "0" },
    });
    const message =
      "The selector '&:--state(open):not(#{&}--dense)' mixes naming tokens with Sass's '#{&}', and its tokens write it as a selector that is no suffix of the parent's, so it would be written at the top level, where '#{&}' is empty, or nested, where Sass reads it as the parent's descendant; write the class '#{&}' builds with a naming token instead ('&:--modifier(dense)')";
    expect(errorsOf(template)).toEqual([
      `${STYLE}['&:--state(open):not(#{&}--dense)']: ${message}`,
    ]);
    expect(() => stylesheet(template, "scss")).toThrow(message);
  });
});

describe("a modifier token under a modifier of a part's own rule", () => {
  const table: Template = {
    type: "component",
    name: "Table",
    props: {
      value: { type: "boolean", default: false },
      padded: { type: "boolean", default: false },
    },
    children: [
      {
        type: "element",
        tag: "table",
        attributes: {
          style: {
            "&:--part(cell)": {
              "&:--modifier(value)": {
                gap: "0",
                "&:--modifier(padded)": { gap: "1px" },
              },
            },
          },
        },
        children: [
          {
            type: "element",
            tag: "td",
            naming: { part: "cell" },
            variants: [
              { condition: "value", modifier: "value" },
              { condition: "padded", modifier: "padded" },
            ],
          },
        ],
      },
    ],
  };

  it("is written from the part, as the flat key is, in validation as in the build", () => {
    expect(errorsOf(table)).toEqual([]);
    expect(errorsOf(table, [], false)).toEqual([]);
    const css = process(table, { extensions: [naming] }).files[0].content;
    expect(css).toContain(".table__cell--value {\n  gap: 0;\n}");
    expect(css).toContain(
      ".table__cell--value.table__cell--padded {\n  gap: 1px;\n}",
    );
  });
});

describe("a token written from an '&' whose last compound is one class of the component", () => {
  const tabs = (
    style: NestedStyleObject,
    componentStyle?: string,
  ): Template => ({
    type: "component",
    name: "Tabs",
    props: {
      selected: { type: "boolean", default: false },
      wide: { type: "boolean", default: false },
      active: { type: "boolean", default: false },
    },
    ...(componentStyle === undefined ? {} : { style: componentStyle }),
    children: [
      {
        type: "element",
        tag: "div",
        attributes: { style },
        children: [
          {
            type: "element",
            tag: "ul",
            naming: { part: "list" },
            children: [
              {
                type: "element",
                tag: "li",
                naming: { part: "tab" },
                variants: [
                  { condition: "selected", modifier: "selected" },
                  { condition: "wide", modifier: "wide" },
                  { condition: "active", state: "active" },
                ],
              },
            ],
          },
        ],
      },
    ],
  });
  const stylesheet = (template: Template, language = "css"): string => {
    const { files } = process(template, {
      extensions: [naming],
      styling: { placement: "separate-file", language },
    });
    return files[files.length - 1].content;
  };
  const style: NestedStyleObject = {
    ":--part(list) > :--part(tab)": {
      "&:--modifier(selected)": {
        gap: "0",
        "&:--modifier(wide)": { gap: "1px" },
      },
      "&:--state(active)": { gap: "2px" },
      "&:not(&:--modifier(wide))": { gap: "3px" },
    },
    ":--part(list) > :--part(tab):hover": {
      "&:--modifier(selected)": { gap: "4px" },
    },
  };

  it("writes the token's class in that class's place, what stands before it kept", () => {
    expect(errorsOf(tabs(style))).toEqual([]);
    expect(errorsOf(tabs(style), [], false)).toEqual([]);
    expect(stylesheet(tabs(style))).toContain(
      [
        ".tabs__list > .tabs__tab--selected {\n  gap: 0;\n}",
        // A modifier class read to its base takes the next class after it.
        ".tabs__list > .tabs__tab--selected.tabs__tab--wide {\n  gap: 1px;\n}",
        // A state whose class leaves the base out keeps it in ':where()'.
        ".tabs__list > :where(.tabs__tab).is-active {\n  gap: 2px;\n}",
        ".tabs__list > .tabs__tab:not(.tabs__list > .tabs__tab--wide) {\n  gap: 3px;\n}",
        // A last compound of more than one class takes the class after it.
        ".tabs__list > .tabs__tab:hover.tabs__tab--selected {\n  gap: 4px;\n}",
      ].join("\n\n"),
    );
  });

  it("nests it in scss as Sass's '&--x', which compiles to the same selector", () => {
    expect(stylesheet(tabs(style), "scss")).toContain(
      ".tabs {\n  &__list > .tabs__tab {\n    &--selected {\n      gap: 0;\n\n      &.tabs__tab--wide {\n        gap: 1px;\n      }\n    }\n  }\n}",
    );
  });

  it("writes it in the component-level style after the selector before the class and ':where(&)'", () => {
    const template = tabs(
      {},
      ".tabs__list > .tabs__tab { &:--modifier(selected) { gap: 0 } &:--state(active) { gap: 1px } }",
    );
    expect(errorsOf(template)).toEqual([]);
    expect(stylesheet(template)).toContain(
      ".tabs__list > .tabs__tab { .tabs__list > :where(&).tabs__tab--selected { gap: 0 } .tabs__list > :where(&).is-active { gap: 1px } }",
    );
  });

  it("refuses a token written from a list whose selectors end in the class after different selectors", () => {
    const template = tabs({
      ":--part(list) > :--part(tab), :--part(list) + :--part(tab)": {
        "&:--modifier(selected)": { gap: "0" },
      },
    });
    const message =
      "The selector '&:--modifier(selected)' writes a naming token from '&', which here stands for a list of selectors that end in '.tabs__tab' after different selectors, and one rule cannot write the class in the place of each; nest it under each selector on its own";
    expect(errorsOf(template)).toEqual([
      `children[0].attributes.style[':--part(list) > :--part(tab), :--part(list) + :--part(tab)']['&:--modifier(selected)']: ${message}`,
    ]);
    expect(() => stylesheet(template, "scss")).toThrow(message);
  });
});
