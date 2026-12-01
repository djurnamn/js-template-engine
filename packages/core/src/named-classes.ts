import type { ElementNode, Extension } from "@js-template-engine/types";

import { componentClassesOf } from "./component-classes";
import { namingScopeOf, resolveNaming } from "./naming";
import type { NamingExtension } from "./naming-extension";
import type { NormalizedComponent } from "./normalize";
import { visitNodes } from "./traverse";

/** One class of a node's name, with what it names. */
export interface NamedClass {
  /** The class. */
  readonly className: string;
  /**
   * What the class names: `base` for the node's own name (the component's,
   * or its part's), `modifier` or `state` for one it always carries.
   */
  readonly role: "base" | "modifier" | "state";
  /** For a modifier or a state: its name, as the convention reads it. */
  readonly name?: string;
}

/** The classes a naming convention gives one element of a component. */
export interface ElementNamedClasses {
  /** The component the element's name belongs to. */
  readonly component: string;
  /** The classes of its name: base first, then modifiers, then states. */
  readonly classes: readonly NamedClass[];
}

function isNamingExtension(extension: Extension): extension is NamingExtension {
  return (
    (extension as { kind?: string }).kind === "styling" &&
    typeof (extension as { naming?: unknown }).naming === "object" &&
    (extension as { naming?: unknown }).naming !== null
  );
}

/**
 * Reads which of the classes a build gives each element of a component
 * are its name, and what each one names: the base class, then one class
 * per modifier and per state the element always carries, by their names.
 * Two builds' classes can then be paired by what they name instead of by
 * their place in the list.
 *
 * An element the build gives no name is `undefined`: the build has no
 * naming extension, or the element has no name. One whose classes cannot be
 * read so is `null`: the build has more than one naming extension, or the
 * element's classes do not end in the classes of its name.
 *
 * @param component - The normalized component; it is not changed.
 * @param extensions - The build's extensions.
 * @returns For each element in document order, its named classes,
 *   `undefined` or `null`.
 *
 * @example
 * namedClassesOf(component, [bem()])[0];
 * // { component: 'Card', classes: [{ className: 'card', role: 'base' }, { className: 'card--raised', role: 'modifier', name: 'raised' }] }
 */
export function namedClassesOf(
  component: NormalizedComponent,
  extensions: Extension[],
): (ElementNamedClasses | null | undefined)[] {
  const built = componentClassesOf(component, extensions);
  const naming = extensions.filter(isNamingExtension);
  const scope = namingScopeOf(component, extensions);
  const elementPaths: { path: string; element: ElementNode }[] = [];
  visitNodes(component.children, "children", (node, path) => {
    if (node.type === "element") {
      elementPaths.push({ path, element: node });
    }
  });
  return elementPaths.map(({ path, element }, index) => {
    if (naming.length === 0) {
      return undefined;
    }
    if (naming.length > 1) {
      return null;
    }
    const [extension] = naming;
    const ancestors = elementPaths
      .filter((other) => path.startsWith(`${other.path}.`))
      .map((other) => other.element);
    const resolved = resolveNaming(element, ancestors, scope, {
      key: extension.key,
      root: extension.naming.root,
    });
    if (resolved === undefined) {
      return undefined;
    }
    const roles: Omit<NamedClass, "className">[] = [
      { role: "base" },
      ...resolved.modifiers.map((name) => ({
        role: "modifier" as const,
        name,
      })),
      ...resolved.states.map((name) => ({ role: "state" as const, name })),
    ];
    const classes = built[index]?.selectorClasses ?? [];
    if (classes.length < roles.length) {
      return null;
    }
    const tail = classes.slice(classes.length - roles.length);
    return {
      component: resolved.component,
      classes: roles.map((role, roleIndex) => ({
        ...role,
        className: tail[roleIndex],
      })),
    };
  });
}
