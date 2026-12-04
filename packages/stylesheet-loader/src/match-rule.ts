import { answerSelfCompoundClass } from "@js-template-engine/core";

import type { NamingTokenResolver } from "@js-template-engine/types";

import type { ComponentElement, StyleCarrier } from "./component-classes";
import {
  canonicalSelector,
  holdsNamingToken,
  type ReachingSelector,
  type SimpleSelector,
  type SubjectSelector,
} from "./selectors";

/** Where one rule goes on one element. */
export interface RuleMatch {
  element: ComponentElement;
  carrier: StyleCarrier;
  /**
   * The nested key the rule's declarations sit under in the carrier's
   * style, or `undefined` when they are the carrier's own declarations.
   */
  key?: string;
  /** The selector the build writes the rule under. */
  selector: string;
}

/** How a simple selector is compared with a carrier's anchor. */
function anchorKey(part: SimpleSelector): string {
  return part.kind === "class"
    ? `.${part.name ?? ""}`
    : part.text.replace(/\s+/g, "");
}

/** The carrier of an element a subject names most fully, if any. */
function carrierFor(
  element: ComponentElement,
  subjectKeys: ReadonlySet<string>,
): StyleCarrier | undefined {
  let best: StyleCarrier | undefined;
  for (const carrier of element.carriers) {
    if (!carrier.anchor.every((part) => subjectKeys.has(part))) {
      continue;
    }
    if (
      best === undefined ||
      carrier.anchor.length > best.anchor.length ||
      (carrier.anchor.length === best.anchor.length &&
        best.kind === "node" &&
        carrier.kind !== "node")
    ) {
      best = carrier;
    }
  }
  return best;
}

/** The elements carrying the most of the subject's classes. */
function mostCovering<Candidate extends { element: ComponentElement }>(
  candidates: Candidate[],
  classes: readonly string[],
): Candidate[] {
  const coverage = (candidate: Candidate): number =>
    classes.filter((name) => candidate.element.carried.has(name)).length;
  const most = Math.max(...candidates.map(coverage));
  return candidates.filter((candidate) => coverage(candidate) === most);
}

/** Removes the first simple selector with each given key. */
function without(
  subject: readonly SimpleSelector[],
  keys: readonly string[],
): SimpleSelector[] {
  const remaining = [...subject];
  for (const key of keys) {
    const index = remaining.findIndex((part) => anchorKey(part) === key);
    if (index !== -1) {
      remaining.splice(index, 1);
    }
  }
  return remaining;
}

/**
 * Builds the nested key for what a subject holds beyond the carrier, and
 * the selector the build resolves it to. A type selector of the subject is
 * written `:is(<type>)` after the carrier, which matches the same elements
 * with the same specificity and nests in every stylesheet language.
 */
function keyFor(
  context: string,
  rest: readonly SimpleSelector[],
  reference: string,
  carrierSelector: string,
  resolvedReference: string,
): { key?: string; selector: string } {
  const tail = rest
    .filter((part) => part.kind === "type")
    .map((part) => `:is(${part.text})`)
    .concat(
      rest.filter((part) => part.kind !== "type").map((part) => part.text),
    )
    .join("");
  if (context === "" && reference === "&") {
    if (tail === "") {
      return { selector: carrierSelector };
    }
    if (tail.startsWith(":")) {
      return { key: tail, selector: `${carrierSelector}${tail}` };
    }
  }
  return {
    key: `${context}${reference}${tail}`,
    selector: `${context}${resolvedReference}${tail}`,
  };
}

/**
 * Finds where one rule goes: the elements its subject names and, on each,
 * the carrier and the nested key.
 *
 * The subject is the selector's rightmost compound. An element takes the
 * rule through the carrier whose anchor the subject holds: its own selector
 * class, the class of an arm of its variants or of an entry of its
 * `conditionalAttributes`, or the compound a state arm or an `otherwise` arm
 * is written under. The carrier with the longest anchor wins, an arm or an
 * entry before the element itself. When no element has such a carrier, an
 * element carrying one of the subject's classes some other way takes the
 * rule on itself, keyed on that class. Among the elements found, those
 * carrying the most of the subject's classes keep the rule.
 *
 * @param selector - The rule's selector, split at its subject.
 * @param elements - The component's elements.
 * @returns The matches; `'component'` when the subject holds no class, so
 *   the rule belongs to the component as a whole; an empty list when the
 *   subject's classes are carried by no element.
 *
 * @example
 * matchRule(splitSubject('.card--large:hover'), elements);
 * // [{ carrier: the 'large' arm, key: ':hover', selector: '.card--large:hover' }]
 */
export function matchRule(
  selector: SubjectSelector,
  elements: readonly ComponentElement[],
): RuleMatch[] | "component" {
  const { context, subject } = selector;
  const classes = subject
    .filter((part) => part.kind === "class")
    .map((part) => part.name ?? "");
  if (classes.length === 0) {
    return "component";
  }
  const subjectKeys = new Set(subject.map(anchorKey));

  const anchored = elements.flatMap((element) => {
    const carrier = carrierFor(element, subjectKeys);
    return carrier === undefined ? [] : [{ element, carrier }];
  });
  if (anchored.length > 0) {
    return mostCovering(anchored, classes).map(({ element, carrier }) => ({
      element,
      carrier,
      ...keyFor(
        context,
        without(subject, carrier.anchor),
        "&",
        carrier.selector,
        carrier.selector,
      ),
    }));
  }

  const carrying = elements.flatMap((element) => {
    const carrier = element.carriers.find(({ kind }) => kind === "node");
    const named = subject.find(
      (part) => part.kind === "class" && element.carried.has(part.name ?? ""),
    );
    return carrier === undefined || named === undefined
      ? []
      : [
          {
            element,
            carrier,
            className: named.name ?? "",
            written: named.text,
          },
        ];
  });
  if (carrying.length === 0) {
    return [];
  }
  return mostCovering(carrying, classes).map(
    ({ element, carrier, className, written }) => {
      // A class the element's naming extension calls the element's own is
      // written as that class alone, so the rule is keyed on its compound.
      const answer = answerSelfCompoundClass(
        element.selfCompoundClasses,
        className,
        carrier.selector,
      );
      const collapses =
        answer.form === "single-class" && answer.className === className;
      return {
        element,
        carrier,
        ...keyFor(
          context,
          without(subject, [`.${className}`]),
          collapses ? `&${written}` : `:where(&)${written}`,
          carrier.selector,
          collapses ? written : `:where(${carrier.selector})${written}`,
        ),
      };
    },
  );
}

/** A nested key with what a rule reaches after its node. */
function reachingKey(key: string | undefined, reach: string): string {
  return key === undefined
    ? `&${reach}`
    : key.includes("&")
      ? `${key}${reach}`
      : `&${key}${reach}`;
}

/**
 * Gives a match the nested key that keeps the naming tokens the rule is
 * written with, where the rule was matched by the classes they stand for.
 * The key is written from the rule's selector as its source has it: its
 * context as it stands, and of its subject what the carrier does not name
 * already. A key is kept only when the build writes it as the selector the
 * rule resolves to; the match stays as it is otherwise, keyed on the
 * classes.
 *
 * @param match - Where the rule goes, found from its resolved selector.
 * @param source - The rule's selector with its tokens, split at the
 *   compound the match was found from.
 * @param resolved - The rule's selector with its tokens written as classes.
 * @param resolver - What writes the tokens of a key on the match's element.
 * @returns The match, keyed with the tokens where that holds.
 *
 * @example
 * keepNamingTokens(match, splitSubject('.card:not(:--modifier(dense))'),
 *   '.card:not(.card--dense)', resolver).key;
 * // ':not(:--modifier(dense))'
 */
export function keepNamingTokens(
  match: RuleMatch,
  source: ReachingSelector,
  resolved: string,
  resolver: NamingTokenResolver | undefined,
): RuleMatch {
  if (match.key === undefined || resolver === undefined) {
    return match;
  }
  const isToken = (part: SimpleSelector): boolean =>
    /^:--(?:part|modifier|state)\(/.test(part.text);
  const forms: SimpleSelector[][] = [];
  const sourceKeys = new Set(source.subject.map(anchorKey));
  if (match.carrier.anchor.every((part) => sourceKeys.has(part))) {
    forms.push(without(source.subject, match.carrier.anchor));
  }
  // The class the tokens are written from is the node, and the carrier may
  // stand for the first of them: an arm for its modifier, a part for its
  // part token.
  const classIndex = source.subject.findIndex((part) => part.kind === "class");
  const rest = source.subject.filter((_, index) => index !== classIndex);
  const tokens = rest.flatMap((part, index) => (isToken(part) ? [index] : []));
  for (let dropped = tokens.length; dropped >= 0; dropped -= 1) {
    const gone = new Set(tokens.slice(0, dropped));
    forms.push(rest.filter((_, index) => !gone.has(index)));
  }
  let wanted: string;
  try {
    wanted = canonicalSelector(resolved);
  } catch {
    return match;
  }
  for (const form of forms) {
    let { key } = keyFor(source.context, form, "&", "", "");
    if (source.reach !== "") {
      key = reachingKey(key, source.reach);
    }
    if (key?.startsWith(":--") === true) {
      key = `&${key}`;
    }
    if (key === match.key) {
      return match;
    }
    // A key that opens with a part token is that part's own rule.
    if (
      key === undefined ||
      !holdsNamingToken(key) ||
      /^&?:--part\(/.test(key)
    ) {
      continue;
    }
    try {
      const written = resolver(
        key.includes("&") ? key : `&${key}`,
        match.carrier.selector,
      ).replace(/&/g, match.carrier.selector);
      if (canonicalSelector(written) === wanted) {
        return { ...match, key, selector: resolved };
      }
    } catch {
      // The key cannot be written, so it is not the rule's.
    }
  }
  return match;
}

/**
 * Finds where a rule reaching past a node goes: a rule whose subject holds
 * no class, after a combinator from a compound naming a node's class
 * (`.list > :first-child`), sits on that node as a nested key
 * (`'& > :first-child'`), as the same key written in the template does.
 *
 * @param selector - The rule's selector, split at the compound it reaches
 *   from.
 * @param elements - The component's elements.
 * @returns The matches, each keyed on what the rule reaches; an empty list
 *   when no node carries the compound's classes.
 *
 * @example
 * matchReachingRule(splitAtReach('.card__list > :first-child'), elements);
 * // [{ carrier: the list node, key: '& > :first-child', selector: '.card__list > :first-child' }]
 */
export function matchReachingRule(
  selector: ReachingSelector,
  elements: readonly ComponentElement[],
): RuleMatch[] {
  const found = matchRule(selector, elements);
  if (found === "component") {
    return [];
  }
  const { reach } = selector;
  return found.map((match) => ({
    ...match,
    key: reachingKey(match.key, reach),
    selector: `${match.selector}${reach}`,
  }));
}
