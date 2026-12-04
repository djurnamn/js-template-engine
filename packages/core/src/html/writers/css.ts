import type {
  NamingTokenResolver,
  NestedStyleObject,
  NestingDialect,
  SelfCompoundClassReader,
  StylesheetWriter,
} from "@js-template-engine/types";

import { isExpressionBinding } from "../../expression-binding";
import {
  deprecatedStatementAtRule,
  transitionResolvedAtRules,
} from "../../sass-transition";
import {
  type CollapseVocabulary,
  selfCompoundClassReadersOf,
} from "../../self-compound-class";
import { NESTABLE_AT_RULE } from "./nested-blocks";
import {
  isAtRuleKeyOf,
  isStatementKey,
  resolveAtRuleKey,
  resolveKey,
  toKebabCaseProperty,
} from "./style-keys";

/**
 * Serializes a nested style object into CSS rule blocks for a selector.
 * Pseudo-selector keys append to the selector, keys containing `&`
 * substitute it, and at-rule keys (`@media ...`) wrap their rules; the
 * shapes compose recursively, at-rules wrapping outermost. An at-rule key
 * whose value is `true` is a statement, written among the declarations
 * where it stands (`@apply px-4;`). A key under an at-rule an extension
 * resolves is left out: it was resolved before the rule was written.
 * Expression values are runtime values and never enter generated CSS.
 *
 * @param selector - The node's stylesheet selector.
 * @param style - The node's style object.
 * @param collapse - What a naming extension makes of a class a key
 *   compounds with `&`: a readers, or separator vocabularies.
 * @param resolved - The at-rule names an extension of the build resolves.
 * @param namingTokens - Writes the naming tokens in the style's keys as
 *   classes; without it a token is written as it stands.
 * @returns The rule blocks, in order; none for a style with nothing to
 *   write.
 *
 * @example
 * serializeRules('.card', { color: 'red', ':hover': { color: 'blue' } });
 * // ['.card {\n  color: red;\n}', '.card:hover {\n  color: blue;\n}']
 */
export function serializeRules(
  selector: string,
  style: NestedStyleObject,
  collapse?: readonly SelfCompoundClassReader[] | readonly CollapseVocabulary[],
  resolved: readonly string[] = transitionResolvedAtRules(),
  namingTokens?: NamingTokenResolver,
): string[] {
  const readers = selfCompoundClassReadersOf(collapse);
  const rules: string[] = [];
  const declarations: string[] = [];
  // A key an extension owns never enters flattened CSS: the extension
  // resolved it ahead of this serializer.
  const owned = (key: string): boolean =>
    deprecatedStatementAtRule(key) !== undefined ||
    isAtRuleKeyOf(key, resolved);

  for (const [key, value] of Object.entries(style)) {
    // The whole-object `$expression` is a runtime value (dynamic
    // mechanism), never a stylesheet declaration. Array and boolean values
    // belong to owned keys; skip any other to stay defensive.
    if (key === "$expression" || owned(key) || value === undefined) {
      continue;
    }
    if (isStatementKey(key, value, resolved)) {
      declarations.push(`  ${key};`);
      continue;
    }
    if (typeof value === "object" || typeof value === "boolean") {
      continue;
    }
    declarations.push(`  ${toKebabCaseProperty(key)}: ${value};`);
  }

  if (declarations.length > 0) {
    rules.push(`${selector} {\n${declarations.join("\n")}\n}`);
  }

  for (const [key, value] of Object.entries(style)) {
    if (
      owned(key) ||
      typeof value !== "object" ||
      value === null ||
      Array.isArray(value) ||
      isExpressionBinding(value)
    ) {
      continue;
    }
    if (key.startsWith("@")) {
      const wrapped = serializeRules(
        selector,
        value,
        readers,
        resolved,
        namingTokens,
      )
        .join("\n\n")
        .split("\n")
        .map((line) => (line === "" ? line : `  ${line}`))
        .join("\n");
      rules.push(
        `${resolveAtRuleKey(key, selector, namingTokens)} {\n${wrapped}\n}`,
      );
    } else {
      const resolvedKey = resolveKey(key, selector, readers, namingTokens);
      if (resolvedKey !== "") {
        rules.push(
          ...serializeRules(
            resolvedKey,
            value,
            readers,
            resolved,
            namingTokens,
          ),
        );
      }
    }
  }

  return rules;
}

/**
 * What native CSS nesting makes of a style object.
 *
 * Native nesting has no form for a selector that extends `&` with a name
 * (`&--featured`), so such a selector, and a vocabulary collapse
 * (`&.card--featured` on the `card` node), is written as a rule of its own
 * at the top level under its resolved selector (`.card--featured`), inside
 * the at-rules around it: the specificity and the rule order the flat
 * output gives it. The node's block closes before that rule and opens again
 * after it.
 *
 * Native nesting reads `&` as `:is(<parent>)`, which equals the flat
 * selector only where the parent is one compound selector. Under a parent
 * that is a selector list, holds a combinator or names a pseudo-element,
 * each nested key is written the same way, as a top-level rule under its
 * flat selector. An at-rule other than `@media`, `@supports`, `@container`
 * and `@layer` is written at the top level around the node's selector.
 */
const NATIVE_NESTING_DIALECT: NestingDialect = {
  unspellable: "top-level",
  nestsUnderComplexParent: false,
  nestsAtRule: (atRule) => NESTABLE_AT_RULE.test(atRule),
};

/**
 * The `css` stylesheet writer: nested style objects flattened into separate
 * rules, plain CSS a browser reads as written.
 */
export const CSS_WRITER: StylesheetWriter = {
  language: "css",
  fileExtension: "css",
  needsCompilation: false,
  carriesStatements: true,
  write: (stylesheet, tools) =>
    tools.textStylesheet(stylesheet, {
      rule: (rule) => tools.flatRules(rule),
    }),
};

/**
 * The `css` stylesheet writer under `nesting: 'native'`: nested style
 * objects written as nested blocks a browser reads as written (CSS
 * nesting), with no compile step. Pseudo-selector keys nest as `&:hover`,
 * and parent-modifier keys (`.ancestor &`) and at-rules (`@media ...`) nest
 * verbatim.
 */
export const CSS_NATIVE_NESTING_WRITER: StylesheetWriter = {
  language: "css",
  fileExtension: "css",
  needsCompilation: false,
  carriesStatements: true,
  write: (stylesheet, tools) =>
    tools.textStylesheet(stylesheet, {
      rule: (rule) => tools.nestedRules(rule, NATIVE_NESTING_DIALECT),
    }),
};

/**
 * The built-in `css` writer for a `styling.nesting` value: flat rules, or
 * native CSS nesting.
 *
 * @param nesting - How nested style objects are written; `'flat'` when
 *   omitted.
 * @returns The writer.
 *
 * @example
 * cssWriter().language; // 'css'
 * cssWriter('native') === cssWriter('flat'); // false
 */
export function cssWriter(
  nesting: "flat" | "native" = "flat",
): StylesheetWriter {
  return nesting === "native" ? CSS_NATIVE_NESTING_WRITER : CSS_WRITER;
}
