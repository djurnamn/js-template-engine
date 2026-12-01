import type {
  NestedSelectorBlock,
  NestedStyleObject,
} from "@js-template-engine/types";

import { appendInOrder, type AppendOptions } from "../conversion/convert";
import { astToCss } from "./css-text";
import type { TailwindAstNode } from "./tailwind-module";

/**
 * How the rules of compiled utilities merge: in emitted order, a
 * declaration staying after an earlier nested block it interacts with, and
 * an `!important` declaration winning over a later one that is not.
 */
export const COMPILED_MERGE: AppendOptions = {
  declarationsFollowBlocks: true,
  importantWins: true,
};

/** What one utility compiles to, relative to the element carrying it. */
export interface CandidateStyles {
  /**
   * One style object per rule Tailwind emits for the utility, in emitted
   * order, `&` standing for the element.
   */
  fragments: NestedStyleObject[];
  /** The `@property` rules the utility brings, each as CSS text. */
  propertyRules: string[];
  /**
   * The initial value of each custom property those rules register with
   * one, by property name.
   */
  initialValues: Map<string, string>;
  /** Every `animation` and `animation-name` value the utility declares. */
  animations: string[];
  /** Selectors that do not name the utility's own class. */
  unrelated: string[];
}

/**
 * Reads the rules Tailwind compiles one utility into as style objects
 * relative to the element: the utility's own class in each selector becomes
 * `&`, an at-rule becomes a nested block under its prelude, and the
 * `@property` rules are set aside as text.
 *
 * @param candidate - The utility class, as written.
 * @param nodes - The rules Tailwind's design system gives for it.
 * @returns The style fragments and the rules that travel beside them.
 * @example
 * readCandidateStyles('hover:underline', nodes).fragments;
 * // [{ '@media (hover: hover)': { '&:hover': { textDecorationLine: 'underline' } } }]
 */
export function readCandidateStyles(
  candidate: string,
  nodes: readonly TailwindAstNode[],
): CandidateStyles {
  const result: CandidateStyles = {
    fragments: [],
    propertyRules: [],
    initialValues: new Map(),
    animations: [],
    unrelated: [],
  };
  const ownClass = new RegExp(
    `${escapeRegExp(`.${escapeIdentifier(candidate)}`)}(?![\\w\\\\-])`,
    "g",
  );

  const body = (children: readonly TailwindAstNode[]): NestedSelectorBlock => {
    let block: NestedStyleObject = {};
    for (const child of children) {
      if (child.kind === "declaration") {
        if (child.property === undefined || child.value === undefined) {
          continue;
        }
        if (
          child.property === "animation" ||
          child.property === "animation-name"
        ) {
          result.animations.push(child.value);
        }
        block = appendInOrder(block, {
          [toStyleKey(child.property)]:
            child.important === true
              ? `${child.value} !important`
              : child.value,
        });
      } else if (child.kind === "rule") {
        const selector = singleLine(child.selector ?? "");
        block = appendInOrder(block, {
          [selector.includes("&") ? selector : `& ${selector}`]: body(
            child.nodes ?? [],
          ),
        });
      } else if (child.kind === "at-rule") {
        const inner = body(child.nodes ?? []);
        if (Object.keys(inner).length > 0) {
          block = appendInOrder(block, { [atRuleKey(child)]: inner });
        }
      } else if (child.kind === "context" || child.kind === "at-root") {
        block = appendInOrder(block, body(child.nodes ?? []));
      }
    }
    return block as NestedSelectorBlock;
  };

  const rule = (node: TailwindAstNode): NestedStyleObject | undefined => {
    if (node.kind === "rule") {
      const selector = singleLine(node.selector ?? "");
      const key = selector.replace(ownClass, "&");
      if (!key.includes("&")) {
        result.unrelated.push(selector);
        return undefined;
      }
      const block = body(node.nodes ?? []);
      return key === "&" ? block : { [key]: block };
    }
    if (node.kind === "at-rule") {
      let inner: NestedStyleObject = {};
      for (const child of node.nodes ?? []) {
        const converted = rule(child);
        if (converted !== undefined) {
          inner = appendInOrder(inner, converted);
        }
      }
      return Object.keys(inner).length > 0
        ? { [atRuleKey(node)]: inner as NestedSelectorBlock }
        : undefined;
    }
    return undefined;
  };

  const topLevel = (node: TailwindAstNode): void => {
    if (node.kind === "at-rule" && node.name === "@property") {
      result.propertyRules.push(astToCss(node));
      const initialValue = (node.nodes ?? []).find(
        (child) =>
          child.kind === "declaration" && child.property === "initial-value",
      )?.value;
      if (node.params !== undefined && initialValue !== undefined) {
        result.initialValues.set(node.params.trim(), initialValue);
      }
    } else if (node.kind === "context" || node.kind === "at-root") {
      (node.nodes ?? []).forEach(topLevel);
    } else {
      const fragment = rule(node);
      if (fragment !== undefined && Object.keys(fragment).length > 0) {
        result.fragments.push(fragment);
      }
    }
  };
  nodes.forEach(topLevel);
  return result;
}

function atRuleKey(node: TailwindAstNode): string {
  return singleLine(`${node.name} ${node.params ?? ""}`);
}

/**
 * A CSS property as a style object key: a standard property in camelCase,
 * a custom or vendor-prefixed one as written.
 *
 * @param property - The property, `border-top-width`.
 * @returns The key, `borderTopWidth`.
 */
export function toStyleKey(property: string): string {
  return property.startsWith("-")
    ? property
    : property.replace(/-([a-z])/g, (_match, letter: string) =>
        letter.toUpperCase(),
      );
}

function singleLine(text: string): string {
  return text.replace(/\s*\n\s*/g, " ").trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Escapes a class name as a CSS identifier, as `CSS.escape` does in a
 * browser and as Tailwind spells a utility's class in its selectors.
 *
 * @param value - The class name.
 * @returns The escaped identifier.
 * @example
 * escapeIdentifier('hover:bg-primary/90'); // 'hover\\:bg-primary\\/90'
 */
export function escapeIdentifier(value: string): string {
  let result = "";
  for (let index = 0; index < value.length; index += 1) {
    const character = value.charAt(index);
    const code = value.charCodeAt(index);
    if (code === 0) {
      result += "�";
    } else if (
      (code >= 1 && code <= 31) ||
      code === 127 ||
      (index === 0 && code >= 48 && code <= 57) ||
      (index === 1 && code >= 48 && code <= 57 && value.charAt(0) === "-")
    ) {
      result += `\\${code.toString(16)} `;
    } else if (index === 0 && value.length === 1 && character === "-") {
      result += `\\${character}`;
    } else if (
      code >= 128 ||
      character === "-" ||
      character === "_" ||
      (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122)
    ) {
      result += character;
    } else {
      result += `\\${character}`;
    }
  }
  return result;
}
