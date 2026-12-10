import {
  namedClassesOf,
  namingTokensOf,
  normalizeTemplate,
  resolveStylesheetTokens,
  type ComponentNamingTokens,
} from "@js-template-engine/core";
import type { Extension, Template } from "@js-template-engine/types";

import { lineSuffix } from "./parse-stylesheet";
import { holdsNamingToken } from "./selectors";
import { blankCommentsAndStrings, endOfString } from "./source-text";

/** A template whose names a stylesheet's naming tokens may use. */
export interface StylesheetTokenTemplate {
  /** The template. */
  template: Template;
  /** Its component's name, for a template that is a bare node array. */
  componentName: string;
}

/** Options of {@link writeStylesheetTokens}. */
export interface WriteStylesheetTokensOptions {
  /**
   * The component the tokens are written for: a bare `:--modifier(x)` is
   * its own modifier, and `:--part(x)` one of its parts.
   */
  component: string;
  /**
   * The templates that may declare the component's names. Those whose
   * root names the component (`naming: { component: 'Select' }`, or a
   * root named so by its template's name) declare its parts, modifiers and
   * states; the others are passed over.
   */
  templates: readonly StylesheetTokenTemplate[];
  /** The extensions of the build, whose naming extension writes the classes. */
  extensions: readonly Extension[];
}

/** What {@link writeStylesheetTokens} wrote. */
export interface WrittenStylesheetTokens {
  /** Whether a selector of the text holds a naming token. */
  holdsTokens: boolean;
  /** The text with its tokens written as classes; as it came without any. */
  text: string;
  /** One message per token that could not be written; empty when all were. */
  problems: string[];
}

/** A selector's comments, which a token check does not read. */
const COMMENTS = /\/\*[\s\S]*?\*\//g;

/**
 * The comment the shared resolver puts before each `&` of a nested rule's
 * compound when it first tries to write the tokens in that compound's
 * place. Where that cannot be done, it asks for the same rule again without
 * the comment, so a rule is reported from that second asking alone.
 */
const IN_PLACE_MARKER = "/*\u0007*/";

/** What one template that names the component could not write. */
interface TemplateProblems {
  /** The template's component name. */
  componentName: string;
  /** One message per problem. */
  problems: string[];
}

/** A template that names the component, with its tokens. */
interface DeclaringTemplate {
  /** The template's component name. */
  componentName: string;
  /** Its naming tokens. */
  tokens: ComponentNamingTokens;
}

/**
 * Writes the naming tokens of a stylesheet that stands beside a component
 * rather than in a template (`:--part()`, `:--modifier()` and `:--state()`)
 * as the classes the build's naming convention gives the component, leaving
 * everything else of the text as it is: a CSS, SCSS or Less file is written
 * back in its own language. A token is checked against the names the
 * component's templates declare, as a template's own stylesheet source is,
 * and one that names nothing is reported with its rule and line. A token in
 * a comment or a string is no token, and is left as written.
 *
 * A rule nested in another has that rule's selector as its `&`. Where
 * several templates name the component, a selector is written by the first
 * that declares every name in it; a selector at the top of the stylesheet
 * whose compounds name the parts of different templates
 * (`:--part(trigger), :--part(row)`) is written one compound at a time. A
 * token in a Sass mixin or function, or in an at-rule's prelude other than
 * `@scope`, is reported, since nothing says which class it is there.
 *
 * @param text - The stylesheet's text.
 * @param options - The component, the templates declaring its names, and
 *   the build's extensions.
 * @returns The written text and the problems; the text comes back as it is
 *   when it holds no token.
 *
 * @example
 * writeStylesheetTokens(':--state(open) > :--part(trigger) { color: red }', {
 *   component: 'Select',
 *   templates: [{ template: selectVisual, componentName: 'SelectVisual' }],
 *   extensions: [bem()],
 * }).text;
 * // '.select--open > .select__trigger { color: red }'
 */
export function writeStylesheetTokens(
  text: string,
  options: WriteStylesheetTokensOptions,
): WrittenStylesheetTokens {
  const blank = blankCommentsAndStrings(text);
  if (!holdsNamingToken(blank)) {
    return { holdsTokens: false, text, problems: [] };
  }
  const refused = (problem: string): WrittenStylesheetTokens => ({
    holdsTokens: true,
    text,
    problems: [problem],
  });

  // The tokens of each template whose root names the component.
  const declaring: DeclaringTemplate[] = [];
  for (const { template, componentName } of options.templates) {
    const component = normalizeTemplate(template, componentName);
    const tokens = namingTokensOf(component, options.extensions);
    if (tokens === undefined) {
      return refused(
        "The stylesheet holds a naming token, and the build has no naming extension to write it as a class; add a naming extension, or write the class itself",
      );
    }
    if (tokens === null) {
      return refused(
        "The stylesheet holds a naming token, and the build has more than one naming extension, so nothing says which convention's class the token is; write the class itself, or build with one naming extension",
      );
    }
    const root = namedClassesOf(component, [...options.extensions])[0];
    if (root?.component === options.component) {
      declaring.push({ componentName, tokens });
    }
  }
  if (declaring.length === 0) {
    return refused(
      `The stylesheet holds naming tokens for the component '${options.component}', and no template names it at its root, so nothing declares its parts, modifiers and states; give the root of a template 'naming: { component: '${options.component}' }', or write the classes themselves`,
    );
  }

  const problems: string[] = [];
  // Where the last reported rule ends, so each one is looked for after it.
  let cursor = 0;
  const lineOf = (selector: string): number | undefined => {
    let found = blank.indexOf(selector, cursor);
    if (found === -1) {
      found = text.indexOf(selector, cursor);
    }
    if (found === -1) {
      return undefined;
    }
    cursor = found + selector.length;
    return text.slice(0, found).split("\n").length;
  };
  const report = (
    selector: string,
    failures: readonly TemplateProblems[][],
  ): void => {
    const line = lineOf(selector);
    for (const failed of failures) {
      for (const problem of problemsAcross(failed)) {
        problems.push(
          `The rule '${selector}'${lineSuffix(line === undefined ? undefined : { line })} holds a naming token that cannot be written: ${problem.replace(/^The /, "the ")}`,
        );
      }
    }
  };

  let written: string;
  try {
    written = resolveStylesheetTokens(text, (selector, ampersandSelector) => {
      const plain = selector.replace(COMMENTS, "").trim();
      const whole = writeWith(declaring, selector, plain, ampersandSelector);
      if (typeof whole === "string") {
        return whole;
      }
      if (selector.includes(IN_PLACE_MARKER)) {
        return selector;
      }
      // At the top of the stylesheet a compound's tokens are written from
      // that compound alone, so each compound can be written by the
      // template that declares its names.
      if (
        ampersandSelector !== undefined ||
        declaring.length === 1 ||
        plain.includes("&")
      ) {
        report(plain, [whole]);
        return selector;
      }
      const failures: TemplateProblems[][] = [];
      const pieces = compoundsOf(selector).map(({ text: piece, compound }) => {
        if (!compound || !holdsNamingToken(piece)) {
          return piece;
        }
        const one = writeWith(declaring, piece, piece, undefined);
        if (typeof one === "string") {
          return one;
        }
        failures.push(one);
        return piece;
      });
      if (failures.length === 0) {
        return pieces.join("");
      }
      report(plain, failures);
      return selector;
    });
  } catch (error) {
    return refused(error instanceof Error ? error.message : String(error));
  }
  if (problems.length > 0) {
    return { holdsTokens: true, text, problems };
  }
  if (holdsNamingToken(blankCommentsAndStrings(written))) {
    return refused(
      "The stylesheet holds a naming token in a Sass mixin or function, or in the prelude of an at-rule other than '@scope', where nothing says which class it is; write the class itself there, or the rule outside the mixin",
    );
  }
  return { holdsTokens: true, text: written, problems: [] };
}

/**
 * Writes a selector with the first template that declares every name in
 * it.
 *
 * @returns The written selector; each template's problems where none
 *   writes it.
 */
function writeWith(
  declaring: readonly DeclaringTemplate[],
  selector: string,
  plain: string,
  ampersandSelector: string | undefined,
): string | TemplateProblems[] {
  const failed: TemplateProblems[] = [];
  for (const { componentName, tokens } of declaring) {
    const found = tokens.problemsOf(plain, undefined, ampersandSelector);
    if (found.length === 0) {
      try {
        return tokens.resolverOf()!(selector, ampersandSelector);
      } catch (error) {
        failed.push({
          componentName,
          problems: [error instanceof Error ? error.message : String(error)],
        });
        continue;
      }
    }
    failed.push({ componentName, problems: [...new Set(found)] });
  }
  return failed;
}

/**
 * What a message about a part, modifier or state token says is declared:
 * the message before it, the kind of a modifier or state, and the names.
 */
const DECLARED =
  /^(.*; )(?:its parts are|it has no parts|the (modifier|state)s declared there are|no (modifier|state) is declared there)(.*)$/;

/**
 * The problems of a selector no template writes, as one list. Where every
 * template reports the same tokens, each message lists the names all the
 * templates declare; otherwise each template's problems are given under
 * its name.
 */
function problemsAcross(failed: readonly TemplateProblems[]): string[] {
  if (failed.length === 1) {
    return failed[0].problems;
  }
  const headsOf = (messages: readonly string[]): string[] =>
    messages.map((message) => DECLARED.exec(message)?.[1] ?? message);
  const heads = headsOf(failed[0].problems);
  const shared = failed.every(({ problems }) => {
    const own = headsOf(problems);
    return (
      own.length === heads.length &&
      own.every((head, index) => head === heads[index])
    );
  });
  if (!shared) {
    return failed.flatMap(({ componentName, problems }) =>
      problems.map(
        (problem) =>
          `under the template '${componentName}', ${problem.replace(/^The /, "the ")}`,
      ),
    );
  }
  return failed[0].problems.map((problem, index) => {
    const match = DECLARED.exec(problem);
    if (match === null) {
      return problem;
    }
    const names = [
      ...new Set(
        failed.flatMap(({ problems }) =>
          [
            ...(DECLARED.exec(problems[index])?.[4] ?? "").matchAll(
              /'([^']*)'/g,
            ),
          ].map((found) => found[1]),
        ),
      ),
    ];
    const kind = match[2] ?? match[3];
    const listed = names.map((name) => `'${name}'`).join(", ");
    const declared =
      kind === undefined
        ? names.length === 0
          ? "it has no parts"
          : `its parts are ${listed}`
        : names.length === 0
          ? `no ${kind} is declared there`
          : `the ${kind}s declared there are ${listed}`;
    return `${match[1]}${declared}`;
  });
}

/** A piece of a selector: a compound, or what stands between two. */
interface SelectorPiece {
  /** The piece as written. */
  text: string;
  /** Whether it is a compound, rather than a combinator, comma or comment. */
  compound: boolean;
}

/**
 * A selector cut into its compounds and what stands between them
 * (whitespace, `>`, `+`, `~`, commas and comments), each as written, so
 * joining the pieces gives the selector back. What stands in parentheses,
 * brackets or a string stays in its compound.
 */
function compoundsOf(selector: string): SelectorPiece[] {
  const pieces: SelectorPiece[] = [];
  let current = "";
  let compound = false;
  const add = (text: string, isCompound: boolean): void => {
    if (isCompound !== compound && current !== "") {
      pieces.push({ text: current, compound });
      current = "";
    }
    compound = isCompound;
    current += text;
  };
  let depth = 0;
  let i = 0;
  while (i < selector.length) {
    const character = selector[i];
    if (character === "\\") {
      add(selector.slice(i, i + 2), true);
      i += 2;
      continue;
    }
    if (character === '"' || character === "'") {
      const end = endOfString(selector, i);
      add(selector.slice(i, end), true);
      i = end;
      continue;
    }
    if (character === "/" && selector[i + 1] === "*") {
      const close = selector.indexOf("*/", i + 2);
      const end = close === -1 ? selector.length : close + 2;
      add(selector.slice(i, end), depth > 0);
      i = end;
      continue;
    }
    if (character === "(" || character === "[") {
      depth += 1;
    } else if ((character === ")" || character === "]") && depth > 0) {
      depth -= 1;
    }
    add(character, depth > 0 || !/[\s>+~,]/.test(character));
    i += 1;
  }
  if (current !== "") {
    pieces.push({ text: current, compound });
  }
  return pieces;
}
