import { answerSelfCompoundClass } from "@js-template-engine/core";

import type { ComponentElement, StyleCarrier } from "./component-classes";
import type { SimpleSelector, SubjectSelector } from "./selectors";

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
