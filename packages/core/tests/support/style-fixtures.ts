import type { NestedStyleObject, StyleLayer } from "@js-template-engine/types";

import type { CollapseVocabulary } from "../../src/normalize";

/** One node's style, written under its selector. */
export interface StyleFixture {
  selector: string;
  style: NestedStyleObject;
  /** The BEM vocabularies the node's modifier keys collapse against. */
  collapse?: readonly CollapseVocabulary[];
}

/**
 * The style objects every stylesheet writer is run against: each shape a
 * node style can take, so a writer's tests show what it makes of all of
 * them.
 */
export const STYLE_FIXTURES = {
  declarations: {
    selector: ".card",
    style: { display: "flex", borderRadius: "4px", "--card-gap": "1rem" },
  },
  pseudoSelector: {
    selector: ".card",
    style: { color: "black", ":hover": { color: "blue" } },
  },
  atRule: {
    selector: ".card",
    style: {
      padding: "1rem",
      "@media (min-width: 40rem)": { padding: "2rem" },
    },
  },
  selectorList: {
    selector: ".card",
    style: { "&:hover, &:focus-visible": { outline: "1px solid" } },
  },
  include: {
    selector: ".card",
    style: {
      "@include focus-ring": true,
      "@include breakpoint(md)": { padding: "2rem" },
      color: "black",
    },
  },
  collapse: {
    selector: ".card",
    collapse: [{ baseClass: "card", modifierSeparator: "--" }],
    style: {
      padding: "1rem",
      ":hover": { color: "blue" },
      "&.card--featured": { padding: "2rem", ":hover": { color: "red" } },
      "@media (min-width: 40rem)": {
        padding: "3rem",
        "&.card--featured": { padding: "4rem" },
      },
    },
  },
  statement: {
    selector: ".card",
    style: {
      "@apply px-4 hover:underline": true,
      color: "black",
      ":hover": { "@apply underline": true },
      "@media (min-width: 40rem)": { "@apply py-2": true, margin: "0" },
    },
  },
  empty: {
    selector: ".card",
    style: {},
  },
} satisfies Record<string, StyleFixture>;

/** The cascade layer the layer fixtures wrap their rules in. */
export const LAYER_FIXTURE: StyleLayer = {
  name: "kit.components",
  order: ["kit.base", "kit.components"],
};
