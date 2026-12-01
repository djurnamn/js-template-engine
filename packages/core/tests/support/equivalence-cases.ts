import type { ElementNode, NestedStyleObject } from "@js-template-engine/types";

import { createNamingExtension } from "../../src/naming-extension";
import {
  normalizeTemplate,
  type CollapseVocabulary,
} from "../../src/normalize";
import {
  applyStylingExtensions,
  type StylingExtension,
} from "../../src/styling-extensions";
import { STYLE_FIXTURES } from "./style-fixtures";

/*
 * The style objects every stylesheet writer is held to the flat css output
 * for: the shared fixtures, the rules variants lower to, and the shapes
 * where a nesting language could read a selector or a value another way.
 */

export interface EquivalenceCase {
  style: NestedStyleObject;
  collapse?: readonly CollapseVocabulary[];
  /** The selector the style is the rule of; `.card` when left out. */
  selector?: string;
}

export const BEM: readonly CollapseVocabulary[] = [
  { baseClass: "card", modifierSeparator: "--" },
];

/** A naming extension in miniature: `block`, `block--modifier`, `is-state`. */
const NAMES: StylingExtension = createNamingExtension(
  {
    key: "names",
    component: "component",
    part: "part",
    modifiers: "modifiers",
  },
  {
    component: (name) => name.toLowerCase(),
    part: (componentClass, part) => `${componentClass}__${part}`,
    modifier: (baseClass, modifier) => `${baseClass}--${modifier}`,
    state: (_baseClass, state) => `is-${state}`,
  },
);

/**
 * A node with variants as styling leaves it: its own style, which holds a
 * state arm's rule and an `otherwise` rule as nested blocks, and the
 * conditional entry of a modifier arm, whose style is the rule of the arm's
 * class.
 */
export const LOWERED = applyStylingExtensions(
  normalizeTemplate(
    {
      type: "component",
      name: "Card",
      props: { size: { type: "'small' | 'large'" } },
      children: [
        {
          type: "element",
          tag: "div",
          naming: {},
          attributes: {
            style: { padding: "1rem", ":hover": { color: "blue" } },
          },
          variants: [
            {
              prop: "size",
              values: {
                large: {
                  style: {
                    padding: "2rem",
                    ":hover": { color: "red" },
                    ".dark &": { color: "white" },
                    "@media (min-width: 40rem)": {
                      padding: "3rem",
                      "&::before": { content: '""' },
                    },
                  },
                },
              },
            },
            {
              condition: "disabled",
              state: "disabled",
              style: {
                opacity: 0.5,
                ":hover": { opacity: 0.6 },
                "@media (hover: none)": { opacity: 0.4 },
              },
            },
            {
              condition: "interactive",
              modifier: "interactive",
              style: { cursor: "pointer" },
              otherwise: {
                style: {
                  cursor: "default",
                  ":focus-visible, :hover": { outline: "0" },
                  ".dark &": { color: "gray" },
                  "@media (min-width: 40rem)": { cursor: "auto" },
                },
              },
            },
          ],
        },
      ],
    },
    "Card",
  ),
  [NAMES],
).component.children[0] as ElementNode;

/** The style objects every writer is held to, the shared fixtures first. */
export const EQUIVALENCE_CASES: Record<string, EquivalenceCase> = {
  ...Object.fromEntries(
    Object.entries(STYLE_FIXTURES)
      .filter(([name]) => name !== "include")
      .map(([name, fixture]) => [
        name,
        {
          style: fixture.style,
          collapse: "collapse" in fixture ? fixture.collapse : undefined,
        },
      ]),
  ),
  variantStateAndOtherwiseRules: {
    collapse: BEM,
    style: LOWERED.attributes!.style!,
  },
  variantModifierRule: {
    selector: ".card--large",
    style: LOWERED.conditionalAttributes![0].attributes.style!,
  },
  pseudoElementParent: {
    style: {
      "&::placeholder": { color: "gray", ".dark &": { color: "white" } },
    },
  },
  listParent: {
    style: {
      "&:hover, &:focus-visible": { color: "blue", "& span": { color: "red" } },
    },
  },
  combinatorParent: {
    style: {
      "& > li": { margin: "0", ".rtl &": { marginRight: "1rem" } },
    },
  },
  atRuleUnderCombinator: {
    style: {
      "& > li": {
        margin: "0",
        "@media (min-width: 40rem)": { margin: "1rem" },
      },
    },
  },
  atRuleUnderPseudoElement: {
    style: {
      "&::before": {
        content: '""',
        "@media (min-width: 40rem)": { content: '"x"' },
      },
    },
  },
  parentModifierParent: {
    style: { ".dark &": { color: "white", "&:hover": { color: "gray" } } },
  },
  listInList: {
    style: {
      "&.a, &.b": { color: "blue", "&:hover, &:focus": { color: "red" } },
    },
  },
  scope: {
    style: { padding: "1rem", "@scope (.a) to (.b)": { color: "red" } },
  },
  startingStyle: {
    style: { opacity: "1", "@starting-style": { opacity: "0" } },
  },
  mediaRange: {
    style: { "@media (400px <= width <= 700px)": { color: "red" } },
  },
  mediaRatio: {
    style: {
      color: "black",
      "@media (min-aspect-ratio: 16/9)": {
        color: "red",
        "&:hover": { color: "blue" },
      },
    },
  },
  container: {
    style: {
      "@container card (min-width: 20rem)": { gap: "1rem" },
      "@container (aspect-ratio > 16/9)": { gap: "2rem" },
    },
  },
  supportsAndLayer: {
    style: {
      "@supports (display: grid)": {
        display: "grid",
        "&:hover": { gap: "1px" },
      },
      "@layer kit.base": { color: "black" },
    },
  },
  collapseInList: {
    collapse: BEM,
    style: {
      color: "black",
      "&.card--featured, &:hover": {
        color: "red",
        "&:focus": { outline: "0" },
      },
      "@media (min-width: 40rem)": {
        "&.card--featured": { padding: "1rem" },
      },
      "&--dense": { gap: "0" },
      ".dark &": { color: "white" },
    },
  },
  values: {
    style: {
      width: "clamp(1rem, 2vw + 1rem, 3rem)",
      height: "max(1px, 2px)",
      margin: "1px -2px",
      font: "12px/1.5 sans-serif",
      color: "rgb(0 0 0 / 50%)",
      "--token": "@brand",
      ":hover": { width: "10px + 5px" },
    },
  },
};
