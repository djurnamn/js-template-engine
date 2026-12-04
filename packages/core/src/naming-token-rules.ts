import type {
  ElementNode,
  Extension,
  Template,
  TemplateNode,
} from "@js-template-engine/types";

import { isExpressionBinding } from "./expression-binding";
import {
  hasNamingToken,
  hasParentReference,
  interpolatedParentProblem,
  isPartKey,
  listMembers,
  mapScopeSelectors,
  maskStrings,
  resolveKey,
} from "./html/writers/style-keys";
import { isNamingExtension } from "./naming-extension";
import {
  mapStylesheetPreludes,
  namesOfNamingTokens,
  misplacedTokens,
  namingTokensOf,
  stylesheetPartProblem,
  type ComponentNamingTokens,
} from "./naming-tokens";
import type { TemplateErrorDetail } from "./TemplateError";
import { visitNodes } from "./traverse";
import { expandVariants } from "./variants";

/** A naming token with what stands between its parentheses. */
const TOKEN = /:--(part|modifier|state)\(([^()]*)(\)?)/g;

/** A token's name without the parentheses that hold what it names. */
const BARE_TOKEN = /:--(part|modifier|state)(?![\w(-])/g;

/** A name a token may hold: letters, digits, hyphens and underscores. */
const TOKEN_NAME = /^[A-Za-z0-9_-]+$/;

/** A selector `&` stands for that names no class of the component. */
const UNREAD_SELECTOR = "[data-naming-token-node]";

/** Whether a key holds a naming token, well formed or not. */
const namesToken = (key: string): boolean =>
  hasNamingToken(key) || maskStrings(key).search(BARE_TOKEN) !== -1;

/** The message for a token in the prelude of an at-rule other than `@scope`. */
const atRuleMessage = (prelude: string): string =>
  `A naming token stands in the prelude of '${/^@[\w-]+/.exec(prelude.trim())?.[0] ?? prelude.trim()}', which holds no selector; a token stands in a selector, or in the prelude of '@scope'`;

/** One style of a component that may hold tokens. */
interface TokenStyle {
  /** The element the style belongs to. */
  readonly element: ElementNode;
  /** The style object. */
  readonly style: unknown;
  /** The style's path. */
  readonly path: string;
  /**
   * Whether the style is the node's own, and not a variant arm's or a
   * `conditionalAttributes` entry's.
   */
  readonly own: boolean;
}

/**
 * Checks the naming tokens of a template's style keys (`:--part()`,
 * `:--modifier()`, `:--state()`): each has a name, names a part the
 * component has or a modifier or state declared for the class it is
 * written from, stands in a selector or an `@scope` prelude, and can be
 * written as a class by the build. A key that opens with a part token is
 * that part's own rule, and stands only at the top of a node's own style
 * or under at-rules there.
 *
 * @param template - The template.
 * @param extensions - The extensions the template is validated for.
 * @param wholeBuild - Whether the extensions are everything the template
 *   is built with, so a token none of them writes as a class is an error.
 * @returns One error per problem, each at its key's path.
 *
 * @example
 * namingTokenViolations(template, [bem()], true);
 * // [{ message: "The naming token ':--modifier(dens)' names a modifier ...",
 * //    nodePath: "children[0].attributes.style['&:--modifier(dens)']" }]
 */
export function namingTokenViolations(
  template: Template,
  extensions: readonly Extension[],
  wholeBuild: boolean,
): TemplateErrorDetail[] {
  const component = Array.isArray(template) ? { children: template } : template;
  const styles: TokenStyle[] = [];
  visitNodes(
    component.children,
    Array.isArray(template) ? "" : "children",
    (node, path) => {
      if (node.type !== "element") {
        return;
      }
      styles.push({
        element: node,
        style: node.attributes?.style,
        path: `${path}.attributes.style`,
        own: true,
      });
      for (const { arm, path: armPath } of expandVariants(node, component)) {
        styles.push({
          element: node,
          style: arm.style,
          path: `${path}.${armPath}.style`,
          own: false,
        });
      }
      (Array.isArray(node.conditionalAttributes)
        ? node.conditionalAttributes
        : []
      ).forEach((entry, index) => {
        styles.push({
          element: node,
          style: entry?.attributes?.style,
          path: `${path}.conditionalAttributes[${index}].attributes.style`,
          own: false,
        });
      });
    },
  );
  const componentStyle =
    !Array.isArray(template) && typeof template.style === "string"
      ? template.style
      : undefined;
  // A name listed as set elsewhere that the template declares itself is an
  // error whatever the build, and whether or not a key uses it.
  const listedTwice = listsSetElsewhere(component.children)
    ? namesOfNamingTokens(component).setElsewhereProblems.map(
        ({ message, nodePath }) => ({ message, nodePath }),
      )
    : [];
  if (
    !styles.some(({ style }) => holdsToken(style)) &&
    (componentStyle === undefined || !namesToken(componentStyle))
  ) {
    return listedTwice;
  }

  const naming = extensions.filter(isNamingExtension);
  const converts = extensions.some(
    (extension) =>
      typeof (extension as { convertStyleToClasses?: unknown })
        .convertStyleToClasses === "function",
  );
  let tokens: ComponentNamingTokens | undefined;
  let unwritten: string | undefined;
  if (naming.length > 1) {
    unwritten = `The build has ${naming.length} naming extensions (${naming.map((extension) => `'${extension.key}'`).join(", ")}), and nothing says which convention's class a naming token is; write the class itself, or build with one naming extension`;
  } else if (naming.length === 1) {
    tokens = namingTokensOf(component, extensions) ?? undefined;
    if (tokens === undefined) {
      unwritten = `The '${naming[0].key}' extension writes no naming tokens, so the token would reach the stylesheet as it stands; write the class itself`;
    }
  } else if (wholeBuild && !converts) {
    unwritten =
      "The build has no naming extension to write a naming token as a class, so the token would reach the stylesheet as it stands; add a naming extension, or write the class itself";
  } else {
    tokens = namesOfNamingTokens(component);
  }

  const errors: TemplateErrorDetail[] = [...listedTwice];
  const report = (problems: readonly string[], nodePath: string): void => {
    for (const problem of new Set(problems)) {
      errors.push({ message: problem, nodePath });
    }
  };

  const checkKey = (
    key: string,
    nodePath: string,
    { element, own }: TokenStyle,
    underSelector: boolean,
    ampersandSelector: string,
  ): void => {
    if (unwritten !== undefined) {
      report([unwritten], nodePath);
      return;
    }
    const malformed = malformedTokens(key);
    if (malformed.length > 0) {
      report(malformed, nodePath);
      return;
    }
    if (key.startsWith("@")) {
      if (!/^@scope\b/i.test(key)) {
        report([atRuleMessage(key)], nodePath);
        return;
      }
      const problems: string[] = [];
      mapScopeSelectors(key, (selectors) => {
        problems.push(
          ...(tokens?.problemsOf(selectors, element, ampersandSelector) ?? []),
        );
        return selectors;
      });
      report(problems, nodePath);
      return;
    }
    const reported = errors.length;
    checkMembers(
      key,
      nodePath,
      { element, own },
      underSelector,
      ampersandSelector,
    );
    if (errors.length > reported) {
      return;
    }
    // A key whose tokens leave `#{&}` as its only parent reference, in a
    // selector no nested rule can write, is refused, as the build refuses it.
    let problem: string | undefined;
    try {
      problem = interpolatedParentProblem(
        key,
        ampersandSelector,
        tokens?.resolverOf(element),
      );
    } catch {
      // A selector the resolver cannot write is the build's to report.
    }
    if (problem !== undefined) {
      report([problem], nodePath);
    }
  };

  /** Checks the tokens of each selector of a key's list. */

  const checkMembers = (
    key: string,
    nodePath: string,
    { element, own }: Pick<TokenStyle, "element" | "own">,
    underSelector: boolean,
    ampersandSelector: string,
  ): void => {
    for (const member of listMembers(key)) {
      if (!hasNamingToken(member)) {
        continue;
      }
      if (!isPartKey(member)) {
        report(
          tokens?.problemsOf(
            hasParentReference(member) ? member : `&${member}`,
            element,
            ampersandSelector,
          ) ?? [],
          nodePath,
        );
        continue;
      }
      const name = /^&?(:--part\([^()]*\))/.exec(member)?.[1] ?? member;
      if (underSelector || !own) {
        report(
          [
            `The selector '${member}' opens with '${name}', which makes it the rule of that part's own class, and such a selector stands only at the top of a node's own style or under at-rules there; ${
              underSelector
                ? "under a nested selector"
                : "in the style of a variant arm or of a conditionalAttributes entry"
            }, write the part as a descendant ('& ${name}') or a child ('& > ${name}'), or write '&' where the node stands in the selector ('${name}:has(> &)')`,
          ],
          nodePath,
        );
        continue;
      }
      report(
        tokens?.problemsOf(
          member.startsWith("&") ? member.slice(1) : member,
          element,
          ampersandSelector,
        ) ?? [],
        nodePath,
      );
    }
  };

  const walk = (
    style: unknown,
    path: string,
    source: TokenStyle,
    underSelector: boolean,
    ampersandSelector: string,
  ): void => {
    if (!isBlock(style)) {
      return;
    }
    const resolve = tokens?.resolverOf(source.element);
    for (const [key, value] of Object.entries(style)) {
      const nodePath = `${path}['${key}']`;
      if (namesToken(key)) {
        checkKey(key, nodePath, source, underSelector, ampersandSelector);
      }
      // What `&` stands for under the key, as the build resolves it: a
      // token under it is checked against the class that selector names.
      let nested = ampersandSelector;
      if (!key.startsWith("@")) {
        try {
          nested = resolveKey(key, ampersandSelector, undefined, resolve);
        } catch {
          // The key's own problem is reported above.
          nested = UNREAD_SELECTOR;
        }
      }
      walk(
        value,
        nodePath,
        source,
        underSelector || !key.startsWith("@"),
        nested,
      );
    }
  };
  for (const source of styles) {
    // The selector the build writes a node's own style under is its class;
    // that of an unnamed node, an arm's or an entry's names no class `&`
    // could be.
    walk(
      source.style,
      source.path,
      source,
      false,
      (source.own ? tokens?.selectorOf(source.element) : undefined) ??
        UNREAD_SELECTOR,
    );
  }

  if (componentStyle !== undefined && namesToken(componentStyle)) {
    if (unwritten !== undefined) {
      report([unwritten], "style");
    } else {
      const problems: string[] = [];
      const resolve = tokens?.resolverOf();
      mapStylesheetPreludes(
        componentStyle,
        (prelude, { kind, parent, inMixin }) => {
          if (!namesToken(prelude)) {
            return prelude;
          }
          const malformed = malformedTokens(prelude);
          if (malformed.length > 0) {
            problems.push(...malformed);
            return prelude;
          }
          if (kind === "at-rule") {
            problems.push(atRuleMessage(prelude));
            return prelude;
          }
          if (inMixin === true) {
            // A mixin's tokens are checked where it is included; here only
            // where they stand.
            problems.push(...misplacedTokens(prelude));
            return prelude;
          }
          if (kind === "scope") {
            mapScopeSelectors(prelude, (selectors) => {
              problems.push(...(tokens?.problemsOf(selectors) ?? []));
              return selectors;
            });
            return prelude;
          }
          const partProblem = stylesheetPartProblem(prelude);
          // A nested rule's `&` is checked as the selector it stands for.
          const found =
            partProblem === undefined
              ? (tokens?.problemsOf(prelude, undefined, parent) ?? [])
              : [partProblem];
          problems.push(...found);
          if (found.length > 0 || resolve === undefined) {
            return prelude;
          }
          try {
            return resolve(prelude, parent);
          } catch (error) {
            problems.push(
              `The naming tokens of '${prelude.trim()}' cannot be written as classes: ${(error as Error).message}`,
            );
            return prelude;
          }
        },
      );
      report(problems, "style");
    }
  }
  return errors;
}

/** The tokens of a key that name nothing or hold more than a name. */
function malformedTokens(key: string): string[] {
  const problems: string[] = [];
  const read = maskStrings(key);
  for (const [text, kind] of read.matchAll(BARE_TOKEN)) {
    problems.push(
      `The naming token '${text}' is malformed: a naming token holds its name between parentheses, as ':--${kind}(name)' does`,
    );
  }
  for (const [text, kind, argument, closed] of read.matchAll(TOKEN)) {
    const name = argument.trim();
    if (closed === "" || (name !== "" && !TOKEN_NAME.test(name))) {
      problems.push(
        `The naming token '${text}' is malformed: a naming token holds one name between its parentheses, as ':--${kind}(name)' does`,
      );
    } else if (name === "") {
      problems.push(
        `The naming token '${text}' names nothing; give it the ${kind}'s name, as ':--${kind}(name)' does`,
      );
    }
  }
  return problems;
}

/** Whether a value is a block of styles: a plain object that is no binding. */
/** Whether a node of the template lists names as set elsewhere. */
function listsSetElsewhere(children: readonly TemplateNode[]): boolean {
  let lists = false;
  visitNodes([...children], "children", (node) => {
    if (
      node.type === "element" &&
      typeof node.naming === "object" &&
      node.naming !== null &&
      node.naming.setElsewhere !== undefined
    ) {
      lists = true;
    }
  });
  return lists;
}

function isBlock(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    !isExpressionBinding(value)
  );
}

/** Whether a style object holds a naming token in a key at any depth. */
function holdsToken(style: unknown): boolean {
  return (
    isBlock(style) &&
    Object.entries(style).some(
      ([key, value]) => namesToken(key) || holdsToken(value),
    )
  );
}
