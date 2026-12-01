import type {
  ElementNode,
  SelfCompoundClassAnswer,
  SelfCompoundClassReader,
} from "@js-template-engine/types";

import type { NormalizedComponent } from "./normalize";

/**
 * One element's names as a base class and the separators its modifier and
 * element names are joined with.
 *
 * @deprecated A styling extension answers
 * `StylingExtension.selfCompoundClassReader` instead, which assumes nothing about
 * how a name is built; removed in 3.0.0.
 */
export interface CollapseVocabulary {
  /** The node's effective base class, e.g. `'card'`. */
  baseClass: string;
  /** The modifier separator, e.g. `'--'`. */
  modifierSeparator: string;
  /**
   * The node's block, e.g. `'card'`, given with {@link elementSeparator}
   * when the node can carry no class of another element of its block. A
   * self-compound selector naming a modifier of another element of the
   * block (`&.card__footer--wide` on the `card__body` node) can then never
   * match the node, and is left out.
   */
  block?: string;
  /** The element separator, e.g. `'__'`, given with {@link block}. */
  elementSeparator?: string;
}

const AS_WRITTEN: SelfCompoundClassAnswer = { form: "as-written" };

/** Whether the class is a modifier of another element of the node's block. */
function namesForeignModifier(
  { baseClass, modifierSeparator, block, elementSeparator }: CollapseVocabulary,
  className: string,
): boolean {
  // The name as far as it is plain: letters, digits, `_` and `-`.
  const plain = /^-?[_a-zA-Z][\w-]*/.exec(className)?.[0];
  if (
    plain === undefined ||
    block === undefined ||
    elementSeparator === undefined
  ) {
    return false;
  }
  const elementPrefix = `${block}${elementSeparator}`;
  if (!plain.startsWith(elementPrefix)) {
    return false;
  }
  const separatorIndex = plain.indexOf(modifierSeparator, elementPrefix.length);
  return (
    separatorIndex > elementPrefix.length &&
    plain.slice(0, separatorIndex) !== baseClass
  );
}

/**
 * The reader of a node whose names are joined by separators: a class that
 * starts with the node's base class and the modifier separator is the
 * node's own, and a modifier of another element of the node's block is one
 * the node never carries.
 *
 * @param vocabulary - The node's base class and separators.
 * @returns The reader.
 *
 * @example
 * separatorJoinedReader({ baseClass: 'card', modifierSeparator: '--' })('card--large');
 * // { form: 'single-class', ownerClass: 'card', className: 'card--large' }
 */
export function separatorJoinedReader(
  vocabulary: CollapseVocabulary,
): SelfCompoundClassReader {
  const { baseClass, modifierSeparator } = vocabulary;
  return (className) =>
    namesForeignModifier(vocabulary, className)
      ? { form: "dropped", ownerClass: baseClass }
      : className.startsWith(`${baseClass}${modifierSeparator}`)
        ? { form: "single-class", ownerClass: baseClass, className }
        : AS_WRITTEN;
}

/**
 * Settles what a class compounded with `&` is, from the answers of a node's
 * readers: an answer counts only where `&` denotes exactly the class it
 * names as the owner, a class any reader drops is dropped, and otherwise
 * the first reader that calls it the node's own stands. A reader therefore
 * cannot take a key out of the selector around it: under `:hover`, or
 * nested in another key, `&` is not the owner's class and the compound is
 * written as it is.
 *
 * @param readers - The node's readers, in extension order.
 * @param className - The class the key compounds with `&`.
 * @param selector - The selector `&` denotes where the key stands. Left
 *   out to ask what the class is at the top of the node's own rule,
 *   whatever class that rule is written under.
 * @returns The form the rule takes.
 *
 * @example
 * answerSelfCompoundClass(readers, 'card--large', '.card:hover');
 * // { form: 'as-written' }
 */
export function answerSelfCompoundClass(
  readers: readonly SelfCompoundClassReader[] | undefined,
  className: string,
  selector?: string,
): SelfCompoundClassAnswer {
  const answers = (readers ?? [])
    .map((reader) => reader(className))
    .filter(
      (answer) =>
        answer.form !== "as-written" &&
        (selector === undefined || selector === `.${answer.ownerClass}`),
    );
  return (
    answers.find((answer) => answer.form === "dropped") ??
    answers.find((answer) => answer.form === "single-class") ??
    AS_WRITTEN
  );
}

/**
 * The readers a stylesheet serializer asks, from either form a caller may
 * hold: readers, or separator vocabularies.
 *
 * @param source - Readers, vocabularies, or neither.
 * @returns The readers; `undefined` when nothing has an answer.
 *
 * @example
 * selfCompoundClassReadersOf([{ baseClass: 'card', modifierSeparator: '--' }]);
 */
export function selfCompoundClassReadersOf(
  source:
    | readonly SelfCompoundClassReader[]
    | readonly CollapseVocabulary[]
    | undefined,
): readonly SelfCompoundClassReader[] | undefined {
  if (source === undefined || source.length === 0) {
    return undefined;
  }
  return source.map((entry) =>
    typeof entry === "function" ? entry : separatorJoinedReader(entry),
  );
}

/**
 * The readers of one element of a component: the ones styling extensions
 * gave it, else ones from the vocabularies a component built by hand holds.
 *
 * @param component - The component.
 * @param element - One of its elements.
 * @returns The readers; `undefined` when nothing has an answer.
 */
export function selfCompoundClassesOf(
  component: NormalizedComponent,
  element: ElementNode,
): readonly SelfCompoundClassReader[] | undefined {
  return (
    component.selfCompoundClasses?.get(element) ??
    selfCompoundClassReadersOf(component.collapseVocabulary?.get(element))
  );
}
