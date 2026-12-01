import { TemplateError } from "@js-template-engine/core";
import {
  NESTABLE_AT_RULE,
  parseStylesheet,
  type CssItem,
} from "@js-template-engine/core/emitter";
import type {
  NestingDialect,
  StylesheetWriter,
} from "@js-template-engine/types";

/**
 * A value token Less reads as plain CSS and writes back unchanged: an
 * identifier, a number with an optional unit, a hex color, `!important`, or a
 * quoted string holding no `@`, `$`, backslash or backtick.
 */
const PLAIN_TOKEN =
  /^(?:-{0,2}[A-Za-z_][\w-]*|-?\d+(?:\.\d+)?(?:%|[A-Za-z]+)?|#[0-9A-Fa-f]+|!important|"[^"\\@$`]*"|'[^'\\@$`]*')$/;

/** A value's tokens: quoted strings whole, the rest split at spaces and commas. */
const VALUE_TOKENS = /"[^"]*"|'[^']*'|[^\s,"']+|["']/g;

/** Less interpolation: `@{name}` reads a variable, `${name}` a property. */
const INTERPOLATION = /[@$]\{/;

/**
 * Less syntax a selector key could hold that plain CSS never does: an
 * `:extend()`, a guard (`when (...)`), a mixin call or definition
 * (`.name(...)`), and an escape (`~"..."`).
 */
const LESS_SELECTOR_SYNTAX: readonly (readonly [RegExp, string])[] = [
  [/:extend\(/i, "an :extend()"],
  [/\swhen\s*(?:not\s*)?\(/i, "a guard (when ...)"],
  [/(?:^|[\s>+~,(&])[.#][\w-]+\s*\(/, "a mixin call or definition"],
  [/~\s*["'`]/, 'a Less escape (~"...")'],
];

/** An at-rule prelude Less could read as arithmetic under some `math` mode. */
const ARITHMETIC = /[/*+]|\s-\s/;

/**
 * Writes a declaration value so Less compiles it to the value as written.
 *
 * Less evaluates arithmetic (`2vw + 1rem` becomes `3vw`), runs functions of
 * its own in place of CSS ones (`max()`, `round()`, `rgb()`, `percentage()`),
 * reads `@name` as a variable and `e()` and `~"..."` as its own forms, and
 * rewrites some numbers (`.2s` becomes `0.2s`). A value made only of tokens it
 * leaves alone (see {@link PLAIN_TOKEN}) is written as it stands; any other is
 * written as a Less escape, `~"..."`, which Less writes out verbatim. The
 * escape is quoted with whichever quote the value does not hold, and a line
 * break inside it is written as a space, as CSS reads it.
 *
 * @throws TemplateError When the value holds `@{` or `${`, which Less
 *   interpolates even inside an escape, or needs an escape and holds both
 *   quotes.
 */
export function lessValue(value: string, property: string): string {
  const interpolation = INTERPOLATION.exec(value);
  if (interpolation !== null) {
    throw new TemplateError(
      `The value '${value}' of '${property}' holds '${interpolation[0]}', which Less reads as interpolation, so the 'less' styling language cannot write it; write it without it, or use the 'css' or 'scss' styling language`,
    );
  }
  const tokens = value.match(VALUE_TOKENS) ?? [];
  if (tokens.every((token) => PLAIN_TOKEN.test(token))) {
    return value;
  }
  return escaped(
    value,
    `The value '${value}' of '${property}' needs a Less escape to compile as written, and holds both quote characters, which no Less escape can carry; write it with one kind of quote, or use the 'css' or 'scss' styling language`,
  );
}

/** Writes text as a Less escape, quoted with the quote it does not hold. */
function escaped(text: string, bothQuotes: string): string {
  const quote = !text.includes('"') ? '"' : !text.includes("'") ? "'" : "";
  if (quote === "") {
    throw new TemplateError(bothQuotes);
  }
  return `~${quote}${text.replace(/\s*[\r\n]+\s*/g, " ")}${quote}`;
}

/**
 * Checks a selector or at-rule prelude for Less interpolation and for Less
 * syntax plain CSS never holds.
 *
 * @throws TemplateError When the prelude holds either.
 */
function checkLessPrelude(prelude: string): void {
  const kind = prelude.startsWith("@") ? "at-rule" : "selector";
  const interpolation = INTERPOLATION.exec(prelude);
  if (interpolation !== null) {
    throw new TemplateError(
      `The ${kind} '${prelude}' holds '${interpolation[0]}', which Less reads as interpolation, so the 'less' styling language cannot write it; write it without it, or use the 'css' or 'scss' styling language`,
    );
  }
  if (kind === "at-rule") {
    if (/^@[\w-]+\s*:/.test(prelude)) {
      throw new TemplateError(
        `The key '${prelude}' is a Less variable or detached ruleset, not CSS; a template's styles are CSS, so the 'less' styling language cannot write it`,
      );
    }
    if (/^@(?:plugin|import)\b/i.test(prelude)) {
      throw new TemplateError(
        `The key '${prelude}' is not a block at-rule of CSS, so the 'less' styling language cannot write it`,
      );
    }
    return;
  }
  for (const [pattern, name] of LESS_SELECTOR_SYNTAX) {
    if (pattern.test(prelude)) {
      throw new TemplateError(
        `The selector '${prelude}' holds ${name}, which is Less syntax, not CSS; a template's styles are CSS, so the 'less' styling language cannot write it`,
      );
    }
  }
}

/**
 * A short, stable name for an at-rule prelude's Less variable, the same for
 * the same prelude wherever it is written.
 */
function preludeVariable(prelude: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < prelude.length; i += 1) {
    hash ^= prelude.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `@prelude-${hash.toString(16).padStart(8, "0")}`;
}

/**
 * The header an at-rule opens with under Less. A conditional group rule
 * (`@media`, `@supports`, `@container`) whose prelude Less could read as
 * arithmetic (`(min-aspect-ratio: 16/9)` under `math: 'always'`) takes its
 * prelude from a variable holding it as an escape, defined just ahead of it,
 * which every `math` mode leaves alone. Any other prelude is written as it
 * stands.
 *
 * @throws TemplateError When a prelude Less could read as arithmetic belongs
 *   to an at-rule that cannot take a variable, or holds both quotes.
 */
function lessAtRuleHeader(atRule: string): {
  header: string;
  definition?: string;
} {
  const match = /^(@[\w-]+)\s*([\s\S]*)$/.exec(atRule.trim());
  const name = match?.[1] ?? atRule;
  const prelude = match?.[2] ?? "";
  if (!ARITHMETIC.test(prelude)) {
    return { header: atRule };
  }
  if (!/^@(?:media|supports|container)$/i.test(name)) {
    throw new TemplateError(
      `The at-rule '${atRule}' has a prelude Less can read as arithmetic, and Less takes no escape there, so the 'less' styling language cannot write it; use the 'css' or 'scss' styling language`,
    );
  }
  const variable = preludeVariable(prelude);
  return {
    header: `${name} ${variable}`,
    definition: `${variable}: ${escaped(
      prelude,
      `The at-rule '${atRule}' needs a Less escape and holds both quote characters, which no Less escape can carry; use the 'css' or 'scss' styling language`,
    )};`,
  };
}

/**
 * Writes a statement at-rule so Less compiles it to the statement as
 * written. Less reads the prelude of an at-rule it does not know as a
 * value: it splits numbers (`py-0.5`), detaches a bracket from the word
 * before it (`rotate-[30deg]`), evaluates what is inside brackets and reads
 * `@name` as a variable. The prelude is therefore always written as a Less
 * escape, `~"..."`, which every `math` mode writes out as it stands.
 *
 * @throws TemplateError When the statement is one Less runs itself (a
 *   variable, `@import`, `@plugin`), holds `@{` or `${`, holds both quotes,
 *   or has no prelude, which Less reads as a variable call.
 */
function lessNestedStatement(statement: string): string {
  checkLessPrelude(statement);
  const match = /^(@[\w-]+)\s*([\s\S]*)$/.exec(statement.trim());
  const name = match?.[1] ?? statement;
  const prelude = match?.[2] ?? "";
  if (prelude === "") {
    throw new TemplateError(
      `The statement '${statement}' has no prelude, and Less reads a bare '${name};' in a rule as a call of a variable, so the 'less' styling language cannot write it; use the 'css' or 'scss' styling language`,
    );
  }
  return `${name} ${escaped(
    prelude,
    `The statement '${statement}' needs a Less escape and holds both quote characters, which no Less escape can carry; use the 'css' or 'scss' styling language`,
  )}`;
}

/** What the `less` writer makes of a style object. */
const LESS_DIALECT: NestingDialect = {
  statement: lessNestedStatement,
  unspellable: "suffix",
  nestsUnderComplexParent: true,
  nestsAtRule: (atRule) => NESTABLE_AT_RULE.test(atRule),
  atRuleHeader: lessAtRuleHeader,
  value: lessValue,
  checkPrelude: checkLessPrelude,
};

/**
 * Writes the component-level style as Less that compiles to it as written:
 * parsed as CSS, each value written as {@link lessValue} writes it, each
 * selector and at-rule checked and written as the node rules' are, and an
 * `@import` kept a plain CSS import (`@import (css) ...`) rather than one Less
 * resolves. Comments are left out.
 *
 * @param css - The component-level style.
 * @returns The Less.
 * @throws TemplateError When the style cannot be read as CSS, or holds what
 *   Less cannot be made to keep.
 */
export function lessComponentStyle(css: string): string {
  return writeItems(parseStylesheet(css, "The component style"), 0, false).join(
    "\n\n",
  );
}

/** Writes parsed items at a depth. */
function writeItems(
  items: readonly CssItem[],
  depth: number,
  inBlock: boolean,
): string[] {
  const indent = "  ".repeat(depth);
  const lines: string[] = [];
  for (const item of items) {
    if (item.type === "declaration") {
      if (!inBlock) {
        throw new TemplateError(
          `The component style declares '${item.property}' outside any rule, which the 'less' styling language cannot write`,
        );
      }
      lines.push(
        `${indent}${item.property}: ${lessValue(item.value, item.property)};`,
      );
    } else if (item.type === "rule") {
      checkLessPrelude(item.selector);
      const body = writeItems(item.children, depth + 1, true).join("\n");
      lines.push(`${indent}${item.selector} {\n${body}\n${indent}}`);
    } else if (item.children === undefined) {
      lines.push(`${indent}${lessStatement(item.header)}`);
    } else {
      checkLessPrelude(item.header);
      const { header, definition } = lessAtRuleHeader(item.header);
      const body = writeItems(item.children, depth + 1, true).join("\n");
      const block = `${indent}${header} {\n${body}\n${indent}}`;
      lines.push(
        definition === undefined ? block : `${indent}${definition}\n${block}`,
      );
    }
  }
  return lines;
}

/**
 * Writes an at-rule statement: an `@import` as a plain CSS import, an
 * `@layer`, `@charset` or `@namespace` statement as it stands.
 *
 * @throws TemplateError For a Less variable or any other statement.
 */
function lessStatement(statement: string): string {
  const interpolation = INTERPOLATION.exec(statement);
  if (interpolation !== null || /^@[\w-]+\s*:/.test(statement)) {
    checkLessPrelude(statement);
  }
  const importMatch = /^@import\s+([\s\S]+)$/i.exec(statement);
  if (importMatch !== null) {
    return `@import (css) ${importMatch[1]};`;
  }
  if (/^@(?:layer|charset|namespace)\b/i.test(statement)) {
    return `${statement};`;
  }
  throw new TemplateError(
    `The component style holds the statement '${statement}', which the 'less' styling language cannot write as CSS`,
  );
}

/**
 * The `less` stylesheet writer: nested style objects written as nested Less
 * blocks, for the consumer's own Less build. Pseudo-selector keys nest as
 * `&:hover`, parent-modifier keys (`.ancestor &`) and the conditional group
 * at-rules (`@media`, `@supports`, `@container`, `@layer`) nest verbatim, a
 * vocabulary collapse is written `&--featured`, which Less joins to the
 * parent selector, and any other at-rule is written at the top level around
 * the node's selector, since Less does not lift it out of the rule. A value
 * Less would otherwise read as its own syntax is written as a Less escape
 * (see {@link lessValue}), and the component-level style is written through
 * the same escapes (see {@link lessComponentStyle}). The cascade layer
 * order is the `@layer` statement itself.
 */
export const LESS_WRITER: StylesheetWriter = {
  language: "less",
  fileExtension: "less",
  styleBlockLanguage: "less",
  needsCompilation: true,
  carriesStatements: true,
  write: (stylesheet, tools) =>
    tools.textStylesheet(stylesheet, {
      rule: (rule) => tools.nestedRules(rule, LESS_DIALECT),
      componentStyle: lessComponentStyle,
    }),
};
