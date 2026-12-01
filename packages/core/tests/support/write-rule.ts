import type {
  NestedStyleObject,
  Stylesheet,
  StylesheetRule,
  StylesheetWriter,
} from "@js-template-engine/types";

import { stylesheetToolsFor } from "../../src/html/stylesheet-tools";
import {
  selfCompoundClassReadersOf,
  type CollapseVocabulary,
} from "../../src/self-compound-class";

/** A stylesheet holding the rules given and nothing else. */
export function stylesheetOfRules(
  rules: readonly StylesheetRule[],
  rest: Partial<Stylesheet> = {},
): Stylesheet {
  return {
    componentName: "Card",
    rules,
    resolvedAtRules: ["include"],
    overrides: {},
    classNames: () => new Set(),
    carriedTogether: () => true,
    ...rest,
  };
}

/**
 * The blocks a writer of stylesheet text makes of one rule, before they are
 * assembled into a stylesheet.
 */
export function writeRule(
  writer: StylesheetWriter,
  selector: string,
  style: NestedStyleObject,
  collapse?: readonly CollapseVocabulary[],
): string[] {
  let blocks: string[] = [];
  writer.write(
    stylesheetOfRules([
      {
        selector,
        style,
        selfCompoundClasses: selfCompoundClassReadersOf(collapse),
      },
    ]),
    {
      ...stylesheetToolsFor(["include"], writer.passesThrough),
      textStylesheet: (stylesheet, format) => {
        blocks = stylesheet.rules.flatMap((rule) => format.rule(rule));
        return "";
      },
    },
  );
  return blocks;
}
