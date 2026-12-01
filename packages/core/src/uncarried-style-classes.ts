import type { Extension } from "@js-template-engine/types";

import { componentClassesOf } from "./component-classes";
import { namedClassesOf } from "./named-classes";
import type { NormalizedComponent } from "./normalize";
import { visitNodes } from "./traverse";
import { variantStylings } from "./variants";

/** A class a style names that no node carries in a build. */
export interface UncarriedStyleClass {
  /**
   * Where the style is: a node's path (`children[0].children[1]`), an arm's
   * or a `conditionalAttributes` entry's below it, or `''` for the
   * component's own `style`.
   */
  path: string;
  /**
   * The key naming the class (`'&.card--raised'`, `'.card--large &'`), or,
   * in the component's `style`, the selector of the rule naming it.
   */
  key: string;
  /** The class, without the dot. */
  className: string;
}

/** A class name in a selector: a dot and a CSS identifier. */
const CLASS_IN_SELECTOR = /\.(-?[_a-zA-Z\u00a0-\uffff][-\w\u00a0-\uffff]*)/g;

/**
 * What was read of a component under an extension set, kept while both
 * live: a kit reads each of its components once per styling, however many
 * templates ask.
 */
const readings = new WeakMap<
  NormalizedComponent,
  WeakMap<Extension[], { carried?: Set<string>; naming?: Set<string> }>
>();

function readingOf(
  component: NormalizedComponent,
  extensions: Extension[],
): { carried?: Set<string>; naming?: Set<string> } {
  let byExtensions = readings.get(component);
  if (byExtensions === undefined) {
    byExtensions = new WeakMap();
    readings.set(component, byExtensions);
  }
  let reading = byExtensions.get(extensions);
  if (reading === undefined) {
    reading = {};
    byExtensions.set(extensions, reading);
  }
  return reading;
}

/** Every class a component's nodes, arms and entries carry in a build. */
function carriedClassesOf(
  component: NormalizedComponent,
  extensions: Extension[],
): Set<string> {
  const reading = readingOf(component, extensions);
  if (reading.carried !== undefined) {
    return reading.carried;
  }
  const carried = new Set<string>();
  for (const element of componentClassesOf(component, extensions)) {
    for (const className of element.classes) carried.add(className);
    for (const arm of element.arms) {
      for (const className of arm.classes) carried.add(className);
      for (const className of arm.rule?.classes ?? []) carried.add(className);
    }
    for (const entry of element.conditional) {
      for (const className of entry.classes) carried.add(className);
    }
  }
  reading.carried = carried;
  return carried;
}

/**
 * The classes that name another component's nodes in a build: each
 * element's base class and the classes beginning with it (its part's,
 * modifiers', and states' that hold it), never a class every component may
 * carry, such as a state's `is-open`.
 */
function namingClassesOf(
  component: NormalizedComponent,
  extensions: Extension[],
): Set<string> {
  const reading = readingOf(component, extensions);
  if (reading.naming !== undefined) {
    return reading.naming;
  }
  const names = namedClassesOf(component, extensions);
  const found = new Set<string>();
  componentClassesOf(component, extensions).forEach((element, index) => {
    const base = names[index]?.classes.find(({ role }) => role === "base");
    if (base === undefined) {
      return;
    }
    const all = [
      ...element.classes,
      ...element.arms.flatMap((arm) => arm.classes),
    ];
    for (const className of all) {
      if (className.startsWith(base.className)) {
        found.add(className);
      }
    }
  });
  reading.naming = found;
  return found;
}

function classesIn(selector: string): string[] {
  return [...selector.matchAll(CLASS_IN_SELECTOR)].map((match) => match[1]);
}

/** The selectors of a CSS text's rules, at-rule preludes left out. */
function selectorsOfCss(css: string): string[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...text.matchAll(/([^{};]+)\{/g)]
    .map((match) => match[1].trim())
    .filter((prelude) => prelude !== "" && !prelude.startsWith("@"));
}

/** Each nested key of a style object, at any depth. */
function keysOf(style: unknown): string[] {
  if (typeof style !== "object" || style === null || Array.isArray(style)) {
    return [];
  }
  return Object.entries(style).flatMap(([key, value]) =>
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? [key, ...keysOf(value)]
      : [],
  );
}

/**
 * Finds the classes a component's styles name that its nodes carry in the
 * build its styles are written for and that no node carries in this one:
 * a key of a node's style, of an arm's or of a `conditionalAttributes`
 * entry's (`'&.card--raised'`, `'.card--large &'`, `'& .card__title'`), or
 * a selector in the component's own `style`. Built with another naming
 * convention, such a selector matches nothing. A class no node carries in
 * either build, such as a state another script sets (`'&.is-open'`) or a
 * theme class on an ancestor (`'.dark &'`), is not one of them.
 *
 * With `otherComponents`, a class naming one of those components in the
 * build the styles are written for (`'& .mk-button'`, its base, part,
 * modifier or state class) and naming none of them in this build is one
 * too; a class every component may carry, such as a state's `is-open`, is
 * not. A class no build gives any node, such as a misspelled one, cannot
 * be told from a class another script sets, and is not one either.
 *
 * @param component - The normalized component; it is not changed.
 * @param extensions - The extensions of the build.
 * @param writtenFor - The extensions of the build the styles are written for.
 * @param otherComponents - The other components of the kit, normalized,
 *   whose classes the styles may name.
 * @returns Each such class with the key naming it, in template order.
 *
 * @example
 * uncarriedStyleClassesOf(component, [suit()], [bem()]);
 * // [{ path: 'children[0]', key: '&.card--raised', className: 'card--raised' }]
 */
export function uncarriedStyleClassesOf(
  component: NormalizedComponent,
  extensions: Extension[],
  writtenFor: Extension[],
  otherComponents: readonly NormalizedComponent[] = [],
): UncarriedStyleClass[] {
  const others = otherComponents.filter(
    (other) => other.name !== component.name,
  );
  const carried = new Set(carriedClassesOf(component, extensions));
  for (const other of others) {
    for (const className of carriedClassesOf(other, extensions)) {
      carried.add(className);
    }
  }
  const named = new Set(
    [
      ...carriedClassesOf(component, writtenFor),
      ...others.flatMap((other) => [...namingClassesOf(other, writtenFor)]),
    ].filter((className) => !carried.has(className)),
  );
  if (named.size === 0) {
    return [];
  }
  const found: UncarriedStyleClass[] = [];
  const check = (path: string, keys: readonly string[]): void => {
    for (const key of keys) {
      for (const className of new Set(classesIn(key))) {
        if (named.has(className)) {
          found.push({ path, key, className });
        }
      }
    }
  };
  if (component.style !== undefined) {
    check("", selectorsOfCss(component.style));
  }
  visitNodes(component.children, "children", (node, path) => {
    if (node.type !== "element") {
      return;
    }
    check(path, keysOf(node.attributes?.style));
    for (const { styling, path: armPath } of variantStylings(node)) {
      check(`${path}.${armPath}`, keysOf(styling.style));
    }
    (node.conditionalAttributes ?? []).forEach((entry, index) => {
      check(
        `${path}.conditionalAttributes[${index}]`,
        keysOf(entry.attributes?.style),
      );
    });
  });
  return found;
}
