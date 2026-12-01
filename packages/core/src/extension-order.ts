import type { Extension } from "@js-template-engine/types";

/**
 * The place of each kind of extension in a list built from a
 * configuration. An extension with no `kind`, which only claims at-rule
 * keys or declares names, has a place of its own, the last.
 */
const KIND_ORDER: readonly (string | undefined)[] = [
  "styling",
  "target",
  "framework",
  "stylesheet-language",
  "class-scope",
  undefined,
];

/**
 * Sorts extensions into the order a composition root hands them to
 * `process()` in, by kind: styling extensions first, in the order given,
 * which is the order their classes are contributed in; then the target
 * (`'target'`, or `'framework'`, its earlier name); then the stylesheet
 * language; then the class scope; then the extensions with no kind. The
 * order within a kind is kept, and an extension of a kind not listed here
 * goes after all of them.
 *
 * @param extensions - The extensions, in any order.
 * @returns A sorted copy.
 *
 * @example
 * sortExtensionsByKind([cssModules(), react(), bem()]).map(({ key }) => key);
 * // ['bem', 'react', 'css-modules']
 */
export function sortExtensionsByKind<Sorted extends Extension>(
  extensions: readonly Sorted[],
): Sorted[] {
  const rank = (extension: Extension): number => {
    const index = KIND_ORDER.indexOf((extension as { kind?: string }).kind);
    return index === -1 ? KIND_ORDER.length : index;
  };
  return extensions
    .map((extension, index) => ({ extension, index }))
    .sort(
      (first, second) =>
        rank(first.extension) - rank(second.extension) ||
        first.index - second.index,
    )
    .map(({ extension }) => extension);
}
