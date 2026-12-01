import type {
  AtRuleClaim,
  Extension,
  NestedSelectorBlock,
  NestedStyleObject,
  StylesheetTools,
  StylesheetWriter,
  Warning,
} from "@js-template-engine/types";

import { isAtRuleKeyOf, isStatementKey } from "./html/writers/style-keys";
import { deprecatedStatementAtRule } from "./sass-transition";
import { normalizeClassList, type NormalizedComponent } from "./normalize";
import { TemplateError } from "./TemplateError";
import { visitElements, visitNodes } from "./traverse";
import { variantStylings } from "./variants";

/*
 * At-rule keys of a style object that an extension owns. The engine carries
 * any at-rule key without knowing it; an extension that claims a name says
 * what a key under it means, and resolves it to CSS for a writer that does
 * not write it as it stands.
 */

/** A selector extending `&` with a name, as `&--brand` or `&__title` do. */
const SELECTOR_SUFFIX = /&[-_A-Za-z0-9]/;

/**
 * The at-rule claims of a build's extensions, in the order they were
 * passed.
 *
 * @param extensions - The build's extensions.
 * @returns Each claim.
 */
export function atRuleClaimsOf(
  extensions: readonly Extension[],
): AtRuleClaim[] {
  return extensions.flatMap((extension) =>
    extension.atRules === undefined ? [] : [extension.atRules],
  );
}

/**
 * Whether a template holds a style key an at-rule claim owns, at any
 * depth: an at-rule key under one of its names, or a deprecated statement
 * key that stands for one. An extension the engine brings itself takes
 * part in a build of such a template.
 *
 * @param template - The template, as authored.
 * @param claim - The claim.
 * @returns Whether some key of the template is the claim's.
 *
 * @example
 * carriesClaimedKeys(template, { names: ['apply'] });
 */
export function carriesClaimedKeys(
  template: unknown,
  claim: AtRuleClaim | undefined,
): boolean {
  if (claim === undefined) {
    return false;
  }
  const visit = (value: unknown): boolean => {
    if (Array.isArray(value)) {
      return value.some(visit);
    }
    if (typeof value !== "object" || value === null) {
      return false;
    }
    return Object.entries(value).some(([key, entry]) => {
      const deprecated = deprecatedStatementAtRule(key);
      return (
        isAtRuleKeyOf(key, claim.names) ||
        (deprecated !== undefined && claim.names.includes(deprecated)) ||
        visit(entry)
      );
    });
  };
  return visit(template);
}

/**
 * Checks that no at-rule name is claimed by two extensions of a build: a
 * key under it would have two meanings.
 *
 * @param extensions - The build's extensions.
 * @throws TemplateError Naming the at-rule and the extensions that claim
 *   it.
 */
export function assertOneClaimPerAtRule(
  extensions: readonly Extension[],
): void {
  const claimants = new Map<string, string[]>();
  for (const extension of extensions) {
    for (const name of extension.atRules?.names ?? []) {
      claimants.set(name, [...(claimants.get(name) ?? []), extension.key]);
    }
  }
  for (const [name, keys] of claimants) {
    if (keys.length > 1) {
      throw new TemplateError(
        `At most one extension may claim the at-rule '@${name}' per process() call; received: ${keys.join(", ")}`,
      );
    }
  }
}

/**
 * The claims a writer leaves to their extensions: every claim with a name
 * the writer does not pass through to its language's own build.
 */
function claimsToResolve(
  claims: readonly AtRuleClaim[],
  writer: StylesheetWriter,
): AtRuleClaim[] {
  const passed = writer.passesThrough ?? [];
  return claims.filter(
    (claim) => !claim.names.every((name) => passed.includes(name)),
  );
}

/**
 * The at-rule names the build's extensions resolve: the names of every
 * claim with a `resolve`. A key under one of them is written only by a
 * writer that passes it through.
 *
 * @param claims - The build's claims.
 * @returns The names, without the `@`.
 *
 * @example
 * resolvedAtRulesOf([{ names: ['mixin-call'], resolve }, { names: ['apply'] }]);
 * // ['mixin-call']
 */
export function resolvedAtRulesOf(claims: readonly AtRuleClaim[]): string[] {
  return claims
    .filter((claim) => claim.resolve !== undefined)
    .flatMap((claim) => claim.names);
}

/** Whether a value is a style object. */
function isStyleObject(style: unknown): style is NestedStyleObject {
  return typeof style === "object" && style !== null && !Array.isArray(style);
}

/**
 * Every style object of a component, in document order, each with the
 * function that puts another in its place: a node's own, then its
 * conditional attributes', then its variant arms'.
 */
function styleSlotsOf(children: NormalizedComponent["children"]): {
  style: NestedStyleObject;
  replace: (style: NestedStyleObject) => void;
}[] {
  const slots: {
    style: NestedStyleObject;
    replace: (style: NestedStyleObject) => void;
  }[] = [];
  visitElements(children, (element) => {
    const style = element.attributes?.style;
    if (style !== undefined) {
      slots.push({
        style,
        replace: (resolved) => {
          element.attributes!.style = resolved;
        },
      });
    }
    for (const conditional of element.conditionalAttributes ?? []) {
      const conditionalStyle = conditional.attributes.style;
      if (conditionalStyle !== undefined) {
        slots.push({
          style: conditionalStyle,
          replace: (resolved) => {
            conditional.attributes.style = resolved;
          },
        });
      }
    }
    // A variant arm's style is resolved where it is authored, before the
    // arm is lowered onto the element's conditional attributes.
    for (const { styling } of variantStylings(element)) {
      if (isStyleObject(styling.style)) {
        slots.push({
          style: styling.style,
          replace: (resolved) => {
            // The resolved style is literal: an arm's style holds no
            // expression.
            styling.style = resolved as NestedSelectorBlock;
          },
        });
      }
    }
  });
  return slots;
}

/**
 * Resolves the claimed at-rule keys of a component's styles to plain CSS,
 * for a writer that does not pass them through: each claim with a `resolve`
 * is handed every style object of the component and its component-level
 * style, and what it returns takes their place. The result re-enters the
 * pipeline as ordinary nested-`&` style objects.
 *
 * Never mutates the input component: when a claim resolves anything, it is
 * written into a deep clone of the children, so a template shared across
 * `process()` calls is untouched.
 *
 * @param component - The normalized component, before styling extensions.
 * @param claims - The build's at-rule claims.
 * @param writer - The build's stylesheet writer.
 * @param toolsFor - The build's serializers, writing the at-rule names
 *   given where they stand: a claim writes its own while it resolves.
 * @param onResolved - Told each claim that resolved the component's
 *   styles.
 * @returns The component with its claimed styles resolved, or the input
 *   unchanged.
 */
export function resolveClaimedStyles(
  component: NormalizedComponent,
  claims: readonly AtRuleClaim[],
  writer: StylesheetWriter,
  toolsFor: (passedThrough: readonly string[]) => StylesheetTools,
  onResolved?: (claim: AtRuleClaim) => void,
): NormalizedComponent {
  let current = component;
  for (const claim of claimsToResolve(claims, writer)) {
    const resolved = claim.resolve?.(
      {
        language: writer.language,
        componentStyle: current.style?.trim() ?? "",
        overrides: current.extensions,
        styles: styleSlotsOf(current.children).map(({ style }) => style),
      },
      toolsFor(claim.names),
    );
    if (resolved === undefined) {
      continue;
    }
    onResolved?.(claim);
    const children = structuredClone(
      current.children,
    ) as typeof current.children;
    styleSlotsOf(children).forEach(({ replace }, index) => {
      replace(resolved.styles[index]);
    });
    current = { ...current, children, style: resolved.componentStyle };
  }
  return current;
}

/**
 * Warns about each style key that reaches a stylesheet in a form nothing
 * resolves: a key a claim says is left unresolved (its
 * `unresolvedKeyWarning`), and a selector that adds a suffix to `&` on an
 * element with no class, which is addressed by an attribute selector the
 * suffix cannot extend. Silent under a writer whose stylesheet is source
 * its language's own build still expands, which reads the keys.
 *
 * @param component - The component, its claimed styles already resolved.
 * @param claims - The build's at-rule claims.
 * @param writer - The build's stylesheet writer.
 * @param rootPath - The path of the component's children.
 * @returns One warning per key, its path naming the node's style.
 *
 * @example
 * // style: { '&--dense': { gap: '1rem' } } on an element with no class
 * collectUnresolvedKeyWarnings(component, claims, writer, 'children');
 */
export function collectUnresolvedKeyWarnings(
  component: NormalizedComponent,
  claims: readonly AtRuleClaim[],
  writer: StylesheetWriter,
  rootPath: string,
): Warning[] {
  if (writer.unresolvedSource !== undefined) {
    return [];
  }
  const resolved = resolvedAtRulesOf(claims);
  const warnings: Warning[] = [];
  const visitStyle = (
    style: unknown,
    path: string,
    hasClass: boolean,
  ): void => {
    if (!isStyleObject(style)) {
      return;
    }
    for (const [key, value] of Object.entries(style)) {
      // A statement at-rule (`@apply [&_p]:m-0`) is no selector.
      if (isStatementKey(key, value, resolved)) {
        continue;
      }
      const claimed = claims
        .map((claim) => claim.unresolvedKeyWarning?.(key, { hasClass }))
        .find((message) => message !== undefined);
      if (claimed !== undefined) {
        warnings.push({ message: claimed, nodePath: path });
      } else if (!hasClass && SELECTOR_SUFFIX.test(key)) {
        warnings.push({
          message:
            `The selector '${key}' adds a suffix to '&', but the element has no class, so it is addressed by an ` +
            `attribute selector the suffix cannot extend: the rule is written as it stands and matches nothing. ` +
            `Give the element a class, or write the selector as a pseudo-class or an attribute`,
          nodePath: path,
        });
      }
      visitStyle(value, path, hasClass);
    }
  };
  visitNodes(component.children, rootPath, (node, path) => {
    if (node.type !== "element") {
      return;
    }
    const hasClass =
      (
        component.selectorClasses?.get(node) ??
        normalizeClassList(node.attributes?.class)
      ).length > 0;
    visitStyle(node.attributes?.style, `${path}.attributes.style`, hasClass);
    (node.conditionalAttributes ?? []).forEach((conditional, index) => {
      visitStyle(
        conditional.attributes.style,
        `${path}.conditionalAttributes[${index}].attributes.style`,
        hasClass,
      );
    });
  });
  return warnings;
}
