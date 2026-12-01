import type { ElementNode, Warning } from "@js-template-engine/types";

import type { TargetExtension } from "./extension";
import {
  classExpressions,
  normalizeClassList,
  type NormalizedComponent,
} from "./normalize";
import { visitElements } from "./traverse";

/** Whether an expression's text names a class as a whole word. */
function namesClass(expression: string, className: string): boolean {
  const escaped = className.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`).test(expression);
}

/**
 * Warns where a target's `class` override leaves out classes the styling
 * extensions give the node. The override replaces the node's unconditional
 * class, the extensions' classes included, so a class it does not write
 * itself is not rendered in that target, and the styles keyed on it (a
 * naming extension's rule, a utility converted from the node's style) do
 * not apply there. A class counts as written when the override lists it or
 * one of its expressions names it. A class a runtime class call renders
 * stays, as do the node's conditional classes, and an override of `null`
 * removes the class on purpose: none of those is warned about.
 *
 * @param component - The component after styling extensions have run.
 * @param contributedClasses - The unconditional classes the styling
 *   extensions gave each element.
 * @param target - The target rendered, whose override is read.
 * @returns One warning per node, naming the classes left out, in document
 *   order.
 *
 * @example
 * // extensions.react.attributes.className: { $expression: 'rest.className' }
 * // on a node bem() gives `box` and tailwind({ convertStyles: true }) `flex`:
 * // "<div>'s react override of its class leaves out the classes the styling
 * //  extensions give the node: box, flex. ..."
 */
export function collectClassOverrideWarnings(
  component: NormalizedComponent,
  contributedClasses: ReadonlyMap<ElementNode, readonly string[]>,
  target: Pick<TargetExtension, "key" | "restClassAndStyle">,
): Warning[] {
  const warnings: Warning[] = [];
  if (contributedClasses.size === 0) {
    return warnings;
  }
  // The key the target declares it spells the class with, beside `class`.
  const spelledClassKey =
    typeof target.restClassAndStyle === "object" &&
    target.restClassAndStyle.classKey !== "class"
      ? target.restClassAndStyle.classKey
      : undefined;
  visitElements(component.children, (element) => {
    const contributed = contributedClasses.get(element);
    if (contributed === undefined) {
      return;
    }
    const override = (
      element.extensions?.[target.key] as
        | { attributes?: Record<string, unknown> }
        | undefined
    )?.attributes;
    const overrideClass =
      override?.class !== undefined
        ? override.class
        : spelledClassKey !== undefined
          ? override?.[spelledClassKey]
          : undefined;
    if (overrideClass === undefined || overrideClass === null) {
      return;
    }
    const runtimeCall = component.classRuntimeCalls?.get(element);
    const kept = new Set([
      ...normalizeClassList(overrideClass as never).flatMap((entry) =>
        entry.split(/\s+/),
      ),
      ...(runtimeCall?.contributedClasses ?? []),
      ...(runtimeCall?.trailingClasses ?? []),
    ]);
    const expressions = classExpressions(overrideClass as never);
    const lost = [...new Set(contributed)].filter(
      (className) =>
        !kept.has(className) &&
        !expressions.some((expression) => namesClass(expression, className)),
    );
    if (lost.length === 0) {
      return;
    }
    const tag =
      typeof element.tag === "string" ? element.tag : element.tag.default;
    warnings.push({
      message:
        `<${tag}>'s ${target.key} override of its class leaves out the classes the styling extensions ` +
        `give the node: ${lost.join(", ")}. The override replaces the node's class, so their styles ` +
        `do not apply in ${target.key}. Write what the override adds as an expression entry of the ` +
        `node's own class, which keeps them, or write these classes in the override.`,
    });
  });
  return warnings;
}
