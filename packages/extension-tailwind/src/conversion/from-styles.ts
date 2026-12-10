/**
 * Converts an authored nested style object into Tailwind utility classes -
 * the inverse of `convert.ts`. Each plain declaration becomes its canonical
 * named utility when the value lands on the Tailwind v4 default theme, an
 * arbitrary value (`p-[3px]`) when it does not, or an arbitrary property
 * (`[mask-type:luminance]`) when the property has no utility family - so
 * coverage is total. Nested selector and at-rule blocks invert to variant
 * prefixes: every key utility-to-style conversion writes reads back, an
 * attribute selector or `group-*`/`peer-*` key only when resolving the
 * variant writes exactly that key again. A key selecting the element
 * through `:has()`, `:not()`, `:is()` or `:where()` becomes the `has-[...]`
 * or `not-[...]` variant or an arbitrary variant, and a selector list one
 * set of utilities per member. A nested block with no Tailwind variant
 * equivalent, like a parent-modifier selector, is a processing error.
 *
 * Every named candidate is checked by converting it back: a candidate is
 * used only when it resolves to exactly the declaration it came from -
 * through the conversion table (`resolveBaseUtility`), or for a utility the
 * table does not map through the tables generated from tailwindcss - so
 * the reverse mapping can never emit a wrong utility; it falls back to an
 * arbitrary form instead.
 */

import {
  isExpressionBinding,
  toKebabCaseProperty,
} from "@js-template-engine/core";
import { propertiesInteract } from "@js-template-engine/core/emitter";
import type {
  NestedSelectorBlock,
  NestedStyleObject,
} from "@js-template-engine/types";

import {
  BREAKPOINTS,
  COLORS,
  EASINGS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  LEADING,
  RADII,
  SHADOWS,
  SPACING_UNIT_REM,
  TRACKING,
} from "./default-theme";
import { compareVariantSets, convertUtilityClasses } from "./convert";
import { addWhitespaceAroundMathOperators } from "./data-types";
import {
  arbitraryRootFor,
  COMPOSITE_STATIC_UTILITIES,
  namedUtilitiesFor,
  sameDeclarationValue,
} from "./named-utilities";
import { keptSegment, splitCandidate } from "./parse";
import {
  defaultThemeUtility,
  normalizeVariableReferences,
  type ThemeUtilities,
} from "./theme-tokens";
import {
  coversProperty,
  expandShorthand,
  propertiesOverlap,
  tailwindSortIndex,
} from "./property-order";
import {
  drawsBoxShadow,
  resolveBaseUtility,
  SIZING_KEYWORDS,
  STATIC_UTILITIES,
} from "./utilities";
import {
  attributeVariantSelector,
  darkSelectorKey,
  ownSelectorParts,
  resolveVariant,
  type ConversionFail,
  type VariantOptions,
} from "./variants";

/** The result of converting one element's authored style. */
export interface StyleConversion {
  /** The utility classes the style became. */
  classes: string[];
  /** The style that could not become classes (per-property expressions). */
  remainingStyle?: NestedStyleObject;
}

type DeclarationValue = string | number;

/**
 * Converts a top-level authored style object into utility classes, keeping
 * any per-property `$expression` values as the remaining style. Given
 * `options.darkSelector`, a nested key spelling that selector as `dark:`
 * composes it (`:where(:root:is(.dark)) &` for `.dark`) becomes `dark:`, and
 * the `prefers-color-scheme` media query no longer does.
 *
 * The result is checked by converting the utilities back to a style: every
 * utility must convert, and every pair of declarations that set the same
 * or an interacting property must apply in the order the authored style
 * applies them. A style the utilities would apply in another order, such
 * as a later `&` block overriding a media query, is a processing error.
 */
export function convertStyleToUtilities(
  style: NestedStyleObject,
  fail: ConversionFail,
  options: VariantOptions = {},
): StyleConversion {
  const convertible: NestedStyleObject = {};
  const remaining: NestedStyleObject = {};
  let hasRemaining = false;

  for (const [key, value] of Object.entries(style)) {
    if (value === undefined) {
      continue;
    }
    // The whole-object `$expression` is a runtime value, never a convertible
    // declaration; keep it in the remaining style for the dynamic mechanism.
    if (key === "$expression") {
      if (typeof value === "string") {
        remaining.$expression = value;
        hasRemaining = true;
      }
      continue;
    }
    if (isExpressionBinding(value)) {
      remaining[key] = value;
      hasRemaining = true;
      continue;
    }
    convertible[key] = value;
  }

  const { classes } = convertStyleDeclarations(convertible, fail, options);
  return { classes, remainingStyle: hasRemaining ? remaining : undefined };
}

/** One declaration of a converted style, with the utility it became. */
export interface ConvertedDeclaration {
  /**
   * The nested keys leading to the declaration, outermost first, a
   * selector list read as the member the declaration is converted for.
   */
  keyPath: readonly string[];
  /** The nested keys as authored, a selector list whole. */
  authoredKeyPath: readonly string[];
  /** The variant prefix its nested keys invert to, `hover:` or empty. */
  prefix: string;
  /**
   * Every property its utility declares, when the utility stands for
   * several declarations of the block (`truncate`).
   */
  utilityProperties?: readonly string[];
  /** The declaration as authored, by its nested keys and property. */
  sourceKey: string;
  /** The variants its nested keys invert to. */
  variants: readonly string[];
  /** Its distinct variants, in one spelling. */
  variantKey: string;
  /** The property, kebab-case: the authored one, or a longhand read from it. */
  property: string;
  /** Its value as authored, `!important` included. */
  value: string;
  important: boolean;
  /** The utility class. */
  token: string;
}

/** A converted style: its utilities, and its declarations as a stylesheet orders them. */
export interface StyleDeclarations {
  /** The utility classes, in written order. */
  classes: string[];
  /** The declarations that became them, a block's own before its nested blocks. */
  declarations: ConvertedDeclaration[];
  /** Whether a utility of several declarations stands for some of them. */
  combined: boolean;
}

/** How {@link convertStyleDeclarations} reports and what it may write. */
export interface StyleConversionSettings {
  /**
   * Records a processing error and lets the conversion carry on, so every
   * key and declaration of the style that does not convert is reported.
   * Without it the first one fails.
   */
  report?: (message: string) => void;
  /**
   * Whether declarations of one block that together are a static utility
   * of Tailwind's become that utility. Defaults to `true`.
   */
  combine?: boolean;
}

/**
 * Converts a style holding no expressions into utilities, with the
 * declarations they come from.
 *
 * Two declarations under the same nested keys that can set the same value
 * (`padding`, `padding-left`) become utilities of the same variants, which
 * Tailwind's stylesheet orders by their properties, not by the class list.
 * Where that order is not the authored one, the overridden declaration is
 * left out when the later one replaces it whole; else a `border` shorthand
 * among the two is written as its width, style and color; else the style is
 * a processing error naming both. Declarations of one block that together
 * are a static utility of Tailwind's become that utility.
 *
 * @param authoredStyle - The style, without expression values.
 * @param fail - Stops the conversion with a processing error.
 * @param options - The variant options of the build.
 * @param expand - Declarations to write as their longhands from the start,
 *   each by its {@link ConvertedDeclaration.sourceKey}.
 * @param settings - Where errors go, and whether several declarations may
 *   become one static utility.
 * @returns The utilities and the declarations.
 * @example
 * convertStyleDeclarations({ paddingLeft: '3px', padding: '5px' }, fail).classes;
 * // ['p-[5px]']
 */
export function convertStyleDeclarations(
  authoredStyle: NestedStyleObject,
  fail: ConversionFail,
  options: VariantOptions = {},
  expand: ReadonlySet<string> = new Set(),
  settings: StyleConversionSettings = {},
): StyleDeclarations {
  const context: WalkContext = {
    fail,
    darkKeys:
      options.darkSelector === undefined
        ? undefined
        : new Set([darkSelectorKey(options.darkSelector)]),
    ...(options.themeUtilities === undefined
      ? {}
      : { themeUtilities: options.themeUtilities }),
    ...(settings.report === undefined ? {} : { report: settings.report }),
  };
  // What does not convert is reported and left out, entry by entry, so the
  // rest of the style is still checked.
  const style = pruneBlock(authoredStyle, [], context, false);
  const written: string[] = [];
  const authoredClasses: string[] = [];
  walkBlock(style, "", [], context, "written", (declaration) => {
    written.push(sourceKeyOf(declaration));
    authoredClasses.push(
      declarationUtility(
        declaration.property,
        declaration.value,
        declaration.prefix,
        fail,
        options.themeUtilities,
      ),
    );
  });
  verifyCascade(style, authoredClasses, context, options);

  const emitted: WalkedDeclaration[] = [];
  walkBlock(style, "", [], context, "emitted", (declaration) => {
    emitted.push(declaration);
  });
  const expanded = new Set(expand);
  for (;;) {
    const declarations = emitted.flatMap((walked): ConvertedDeclaration[] => {
      const sourceKey = sourceKeyOf(walked);
      const variants = splitCandidate(`${walked.prefix}flex`).variants;
      const parts = expanded.has(sourceKey)
        ? expandShorthand(
            toKebabCaseProperty(walked.property),
            String(walked.value),
          )
        : undefined;
      return (
        parts ?? [
          [toKebabCaseProperty(walked.property), String(walked.value)] as const,
        ]
      ).map(([property, value]) => ({
        keyPath: walked.keyPath,
        authoredKeyPath: walked.authoredKeyPath,
        prefix: walked.prefix,
        sourceKey,
        variants,
        variantKey: [...new Set(variants)].sort().join(":"),
        property,
        value,
        important: /!important\s*$/.test(value),
        token: declarationUtility(
          parts === undefined ? walked.property : property,
          parts === undefined ? walked.value : value,
          walked.prefix,
          fail,
          options.themeUtilities,
        ),
      }));
    });
    const dropped = new Set<ConvertedDeclaration>();
    let grown = false;
    settle: for (const [index, earlier] of declarations.entries()) {
      for (const later of declarations.slice(index + 1)) {
        if (
          dropped.has(earlier) ||
          dropped.has(later) ||
          earlier.variantKey !== later.variantKey ||
          earlier.token === later.token ||
          (earlier.property === later.property &&
            earlier.value === later.value) ||
          earlier.important !== later.important ||
          !propertiesOverlap(earlier.property, later.property) ||
          tailwindSortIndex([earlier.property]) <
            tailwindSortIndex([later.property])
        ) {
          continue;
        }
        if (coversProperty(later.property, earlier.property)) {
          dropped.add(earlier);
          continue;
        }
        // The overridden declaration first; the overriding one only where
        // Tailwind lists no place for it.
        const expandable = [
          earlier,
          ...(tailwindSortIndex([later.property]) === Infinity ? [later] : []),
        ].find(
          (declaration) =>
            !expanded.has(declaration.sourceKey) &&
            expandsAsShorthand(declaration, emitted),
        );
        if (expandable === undefined) {
          miss(
            context,
            `Cannot convert the style to Tailwind utilities: '${later.property}' overrides '${earlier.property}'` +
              (later.keyPath.length === 0
                ? ""
                : ` under '${later.keyPath.join(" ")}'`) +
              ` in the authored style, and Tailwind's stylesheet does not place '${earlier.token}' before '${later.token}', whatever the order of the classes; write both with the same property, or the shorthand as the longhand properties it sets`,
          );
          dropped.add(earlier);
          continue;
        }
        expanded.add(expandable.sourceKey);
        grown = true;
        break settle;
      }
    }
    if (grown) {
      continue;
    }
    const kept = declarations.filter(
      (declaration) => !dropped.has(declaration),
    );
    const combined = settings.combine !== false && combineStaticUtilities(kept);
    return {
      classes: [
        ...new Set(
          written.flatMap((sourceKey) =>
            kept
              .filter((declaration) => declaration.sourceKey === sourceKey)
              .map((declaration) => declaration.token),
          ),
        ),
      ],
      declarations: kept,
      combined,
    };
  }
}

/**
 * Writes the declarations of one block that together are a static utility
 * of Tailwind's as that utility (`overflow: hidden`, `text-overflow:
 * ellipsis` and `white-space: nowrap` as `truncate`): each takes the
 * utility as its token, with the properties the utility declares. Tailwind
 * places such a utility by the earliest of its properties, so one is used
 * only where that leaves every declaration of its variants that can set
 * the same value on the side of the utility it was on.
 *
 * @param declarations - The declarations kept, in the order a stylesheet
 *   applies them; changed in place.
 * @returns Whether any utility was written.
 */
function combineStaticUtilities(declarations: ConvertedDeclaration[]): boolean {
  let combined = false;
  const sortIndexOf = (declaration: ConvertedDeclaration): number =>
    tailwindSortIndex(declaration.utilityProperties ?? [declaration.property]);
  const blocks = new Map<string, ConvertedDeclaration[]>();
  for (const declaration of declarations) {
    const key = `${declaration.keyPath.join("\u0000")}\u0001${declaration.important}`;
    blocks.set(key, [...(blocks.get(key) ?? []), declaration]);
  }
  for (const block of blocks.values()) {
    if (block.length < 2) {
      continue;
    }
    for (const [name, parts] of COMPOSITE_STATIC_UTILITIES) {
      const members = parts.map(([property, value]) =>
        block.find(
          (declaration) =>
            declaration.utilityProperties === undefined &&
            declaration.property === property &&
            sameDeclarationValue(
              property,
              stripImportant(declaration.value).value,
              value,
            ),
        ),
      );
      if (
        !members.every(
          (member): member is ConvertedDeclaration => member !== undefined,
        )
      ) {
        continue;
      }
      const properties = parts.map(([property]) => property);
      const utilityIndex = tailwindSortIndex(properties);
      const keepsOrder = members.every((member) =>
        declarations.every((other) => {
          if (
            members.includes(other) ||
            other.variantKey !== member.variantKey ||
            other.important !== member.important ||
            !propertiesOverlap(member.property, other.property)
          ) {
            return true;
          }
          return declarations.indexOf(other) < declarations.indexOf(member)
            ? sortIndexOf(other) < utilityIndex
            : utilityIndex < sortIndexOf(other);
        }),
      );
      if (!keepsOrder) {
        continue;
      }
      for (const member of members) {
        member.token = `${member.prefix}${name}${member.important ? "!" : ""}`;
        member.utilityProperties = properties;
      }
      combined = true;
    }
  }
  return combined;
}

/** A declaration as authored: its nested keys and its property. */
function sourceKeyOf(declaration: WalkedDeclaration): string {
  return [...declaration.keyPath, declaration.property].join("\u0000");
}

/** Whether the authored declaration a converted one comes from reads as longhands. */
function expandsAsShorthand(
  declaration: ConvertedDeclaration,
  emitted: readonly WalkedDeclaration[],
): boolean {
  const walked = emitted.find(
    (candidate) => sourceKeyOf(candidate) === declaration.sourceKey,
  );
  return (
    walked !== undefined &&
    expandShorthand(
      toKebabCaseProperty(walked.property),
      String(walked.value),
    ) !== undefined
  );
}

/** What a style walk carries: the failure channels and the dark keys. */
export interface WalkContext {
  fail: ConversionFail;
  darkKeys: ReadonlySet<string> | undefined;
  /** The theme whose variables convert to their named utilities. */
  themeUtilities?: ThemeUtilities;
  /**
   * Records an entry that does not convert, which is then left out, so
   * every such entry of a style is reported; without it the first fails.
   */
  report?: (message: string) => void;
}

/** One declaration a walk reaches, with the variant prefix it takes. */
export interface WalkedDeclaration {
  prefix: string;
  property: string;
  value: DeclarationValue;
  /**
   * The nested keys leading to the declaration, outermost first; of a
   * selector list, the member the declaration is reached through.
   */
  keyPath: readonly string[];
  /** The nested keys as authored, a selector list whole. */
  authoredKeyPath: readonly string[];
}

/**
 * The order a walk visits a block in: as written, or as the stylesheet
 * emits it - a block's own declarations first, then its nested blocks.
 */
export type WalkOrder = "written" | "emitted";

/** Whether a style value is a nested block, not a declaration's value. */
export function isSelectorBlock(value: unknown): value is NestedSelectorBlock {
  return (
    typeof value === "object" && value !== null && !isExpressionBinding(value)
  );
}

/** Reports an entry that does not convert, or fails where nothing collects. */
function miss(context: WalkContext, message: string): void {
  if (context.report === undefined) {
    context.fail(message);
  }
  context.report(message);
}

/**
 * A block without the entries that do not convert, each reported: a key
 * with no variant, a declaration with no utility, a Sass include, an
 * expression value. What is left converts entry by entry.
 */
function pruneBlock(
  block: NestedStyleObject | NestedSelectorBlock,
  keyPath: readonly string[],
  context: WalkContext,
  insideHoverMedia: boolean,
): NestedStyleObject {
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(block)) {
    if (value === undefined) {
      continue;
    }
    if (key === "$include" || key.startsWith("@include")) {
      miss(context, INCLUDE_MESSAGE);
      continue;
    }
    if (Array.isArray(value) || typeof value === "boolean") {
      kept[key] = value;
      continue;
    }
    if (isExpressionBinding(value)) {
      miss(context, nestedExpressionMessage(key, keyPath));
      continue;
    }
    if (!isSelectorBlock(value)) {
      if (insideHoverMedia) {
        miss(context, selectorMessage(HOVER_MEDIA));
        continue;
      }
      try {
        declarationUtility(
          key,
          value,
          "",
          throwingFail,
          context.themeUtilities,
        );
      } catch (error) {
        miss(
          context,
          (error as Error).message +
            (keyPath.length === 0
              ? ""
              : `, under style selector '${keyPath.join(" ")}'`),
        );
        continue;
      }
      kept[key] = value;
      continue;
    }
    const path = [...keyPath, key];
    if (isSelfKey(key)) {
      kept[key] = pruneBlock(value, path, context, insideHoverMedia);
    } else if (insideHoverMedia) {
      if (
        withoutLeadingAmpersand(key) !== ":hover" &&
        invertCompoundKey(key, [HOVER_MEDIA, key]) === undefined
      ) {
        miss(context, selectorMessage(HOVER_MEDIA));
        continue;
      }
      kept[key] = pruneBlock(value, path, context, false);
    } else if (key === HOVER_MEDIA) {
      kept[key] = pruneBlock(value, path, context, true);
    } else if (invertKey(key, context.darkKeys) === undefined) {
      miss(context, selectorMessage(key, keyPath));
    } else {
      kept[key] = pruneBlock(value, path, context, false);
    }
  }
  return kept as NestedStyleObject;
}

/**
 * Visits every declaration of a block, each with the variant prefix its
 * nested keys invert to. A key with no variant equivalent fails.
 */
export function walkBlock(
  block: NestedStyleObject | NestedSelectorBlock,
  prefix: string,
  keyPath: readonly string[],
  context: WalkContext,
  order: WalkOrder,
  visit: (declaration: WalkedDeclaration) => void,
  authoredKeyPath: readonly string[] = keyPath,
): void {
  const nested: Array<[string, NestedSelectorBlock]> = [];
  for (const [key, value] of Object.entries(block)) {
    if (value === undefined) {
      continue;
    }
    if (key === "$include" || key.startsWith("@include")) {
      context.fail(INCLUDE_MESSAGE);
    }
    // Array and boolean values belong to Sass-source keys (handled above);
    // any other is not a convertible declaration.
    if (Array.isArray(value) || typeof value === "boolean") {
      continue;
    }
    if (isExpressionBinding(value)) {
      context.fail(nestedExpressionMessage(key, keyPath));
    }
    if (isSelectorBlock(value)) {
      if (order === "written") {
        walkNested(
          key,
          value,
          prefix,
          keyPath,
          context,
          order,
          visit,
          authoredKeyPath,
        );
      } else {
        nested.push([key, value]);
      }
      continue;
    }
    visit({ prefix, property: key, value, keyPath, authoredKeyPath });
  }
  for (const [key, value] of nested) {
    walkNested(
      key,
      value,
      prefix,
      keyPath,
      context,
      order,
      visit,
      authoredKeyPath,
    );
  }
}

/**
 * Walks a nested selector block, adding its variant to the prefix. A self
 * key (`&`, or `&` wrapped in `:is()`) stands for the selector itself and
 * adds no variant; `@media (hover: hover)` holds the hover selectors
 * (`:hover`, a `group-hover`/`peer-hover` key) it wraps. A selector list is
 * walked once for each member, under that member's variant.
 */
function walkNested(
  selectorKey: string,
  block: NestedSelectorBlock,
  prefix: string,
  keyPath: readonly string[],
  context: WalkContext,
  order: WalkOrder,
  visit: (declaration: WalkedDeclaration) => void,
  authoredKeyPath: readonly string[],
): void {
  const authoredPath = [...authoredKeyPath, selectorKey];
  if (isSelfKey(selectorKey)) {
    walkBlock(
      block,
      prefix,
      [...keyPath, selectorKey],
      context,
      order,
      visit,
      authoredPath,
    );
    return;
  }
  if (selectorKey === HOVER_MEDIA) {
    walkHoverMedia(
      block,
      prefix,
      [...keyPath, selectorKey],
      context,
      order,
      visit,
      authoredPath,
    );
    return;
  }
  const members = invertKey(selectorKey, context.darkKeys);
  if (members === undefined) {
    context.fail(selectorMessage(selectorKey));
  }
  for (const { key, variant } of members) {
    walkBlock(
      block,
      `${prefix}${variant}:`,
      [...keyPath, key],
      context,
      order,
      visit,
      authoredPath,
    );
  }
}

/**
 * Walks the body of `@media (hover: hover)`, the at-rule `hover` and
 * `group-hover`/`peer-hover` wrap their selector in. Every entry must be a
 * hover selector, or a self key holding them; anything else has no variant
 * equivalent. An empty body converts to nothing, as an empty block does.
 */
function walkHoverMedia(
  block: NestedSelectorBlock,
  prefix: string,
  keyPath: readonly string[],
  context: WalkContext,
  order: WalkOrder,
  visit: (declaration: WalkedDeclaration) => void,
  authoredKeyPath: readonly string[],
): void {
  for (const [key, value] of Object.entries(block)) {
    if (value === undefined) {
      continue;
    }
    if (!isSelectorBlock(value)) {
      context.fail(selectorMessage(HOVER_MEDIA));
    }
    const path = [...keyPath, key];
    const authoredPath = [...authoredKeyPath, key];
    if (isSelfKey(key)) {
      walkHoverMedia(value, prefix, path, context, order, visit, authoredPath);
      continue;
    }
    const variant =
      withoutLeadingAmpersand(key) === ":hover"
        ? "hover"
        : invertCompoundKey(key, [HOVER_MEDIA, key]);
    if (variant === undefined) {
      context.fail(selectorMessage(HOVER_MEDIA));
    }
    walkBlock(
      value,
      `${prefix}${variant}:`,
      path,
      context,
      order,
      visit,
      authoredPath,
    );
  }
}

/** Whether a key is `&`, or `&` wrapped in `:is()`: the selector itself. */
function isSelfKey(key: string): boolean {
  let inner = key;
  while (inner.startsWith(":is(") && inner.endsWith(")")) {
    inner = inner.slice(4, -1);
  }
  return inner === "&";
}

/** A per-property expression is a runtime value, never a variant's utility. */
function nestedExpressionMessage(
  property: string,
  keyPath: readonly string[],
): string {
  return (
    `Cannot convert the expression value of '${property}' under style ` +
    `selector '${keyPath.join(" ")}' to a Tailwind utility: an expression ` +
    "is a runtime value and a nested block holds static declarations only"
  );
}

/** A declaration's place in the cascade: its variants, property and value. */
interface CascadeEntry {
  prefix: string;
  property: string;
  value: string;
  keyPath: readonly string[];
}

/**
 * The declarations of a style in the order its stylesheet applies them,
 * an earlier declaration of the same property under the same variants
 * dropped, as the later one always overrides it. The custom properties a
 * shadow utility composes through (`--tw-*`) are left out.
 */
function cascadeEntries(
  style: NestedStyleObject,
  context: WalkContext,
): CascadeEntry[] {
  const entries: CascadeEntry[] = [];
  walkBlock(style, "", [], context, "emitted", (declaration) => {
    const property = toKebabCaseProperty(declaration.property);
    if (!property.startsWith("--tw-")) {
      entries.push({
        prefix: declaration.prefix,
        property,
        value: String(declaration.value),
        keyPath: declaration.keyPath,
      });
    }
  });
  return entries.filter(
    (entry, index) =>
      !entries
        .slice(index + 1)
        .some(
          (later) =>
            later.prefix === entry.prefix && later.property === entry.property,
        ),
  );
}

/**
 * Checks that the utilities convert back to the authored style's cascade:
 * each converts, the same declarations survive, and every pair of
 * declarations setting interacting properties to different values applies
 * in the authored order. Each pair of blocks Tailwind's stylesheet would
 * apply the other way round is reported, naming both declarations.
 */
function verifyCascade(
  authoredStyle: NestedStyleObject,
  classes: readonly string[],
  context: WalkContext,
  options: VariantOptions,
): void {
  const reported: string[] = [];
  const written = convertUtilityClasses(
    classes,
    (message) => reported.push(message),
    { ...options, readBack: true },
  );
  if (reported.length > 0) {
    context.fail(
      `Cannot convert the style to Tailwind utilities: ${reported[0]}`,
    );
  }
  const authored = cascadeEntries(authoredStyle, context);
  const converted = cascadeEntries(written, context);
  const position = new Map(
    converted.map((entry, index) => [
      `${entry.prefix}|${entry.property}`,
      index,
    ]),
  );
  const reordered = new Set<string>();
  for (const [index, entry] of authored.entries()) {
    if (!position.has(`${entry.prefix}|${entry.property}`)) {
      failCascade(entry, context.fail);
    }
    for (const later of authored.slice(index + 1)) {
      if (
        declarationsConflict(entry.property, later.property) &&
        !(entry.property === later.property && entry.value === later.value) &&
        position.get(`${entry.prefix}|${entry.property}`)! >
          position.get(`${later.prefix}|${later.property}`)!
      ) {
        // Once for each pair of blocks, naming its first two declarations.
        const pair = `${entry.keyPath.join(" ")}\u0000${later.keyPath.join(" ")}`;
        if (!reordered.has(pair)) {
          reordered.add(pair);
          miss(
            context,
            reorderedMessage(
              entry,
              later,
              context.fail,
              context.themeUtilities,
            ),
          );
        }
      }
    }
  }
}

/**
 * Whether two declarations can set the same value where both apply, so
 * their order decides which wins: properties that interact, except
 * physical longhands of different sides (`margin-top`, `margin-bottom`).
 */
function declarationsConflict(first: string, second: string): boolean {
  if (!propertiesInteract(first, second)) {
    return false;
  }
  const firstSides = physicalSides(first);
  const secondSides = physicalSides(second);
  return (
    firstSides === undefined ||
    secondSides === undefined ||
    firstSides === secondSides
  );
}

/** The physical sides a property name spells (`border-top-left-radius` → `top left`). */
function physicalSides(property: string): string | undefined {
  const sides = property
    .split("-")
    .filter((word) => ["top", "right", "bottom", "left"].includes(word));
  return sides.length === 0 ? undefined : sides.join(" ");
}

function failCascade(entry: CascadeEntry, fail: ConversionFail): never {
  const selector = entry.keyPath.join(" ");
  fail(
    selector === ""
      ? `Cannot convert the style declaration '${entry.property}' to a ` +
          "Tailwind utility: the utilities would apply it in another order " +
          "than the authored style"
      : `Cannot convert style selector '${selector}' to a Tailwind variant: ` +
          "the utilities would apply its declarations in another order than " +
          "the authored style",
  );
}

/**
 * The error for two declarations the authored style applies in one order
 * and Tailwind's stylesheet in the other: both, with their keys and their
 * utilities, and the order Tailwind sorts their variants in.
 */
function reorderedMessage(
  earlier: CascadeEntry,
  later: CascadeEntry,
  fail: ConversionFail,
  themeUtilities: ThemeUtilities | undefined,
): string {
  const describe = (entry: CascadeEntry): string =>
    `'${entry.property}'` +
    (entry.keyPath.length === 0
      ? " in the style's own declarations"
      : ` under '${entry.keyPath.join(" ")}'`);
  const utility = (entry: CascadeEntry): string =>
    declarationUtility(
      entry.property,
      entry.value,
      entry.prefix,
      fail,
      themeUtilities,
    );
  const variants = (entry: CascadeEntry): string =>
    entry.prefix === "" ? "a utility without variants" : `'${entry.prefix}'`;
  const sorted =
    compareVariantSets(
      splitCandidate(`${earlier.prefix}flex`).variants,
      splitCandidate(`${later.prefix}flex`).variants,
    ) === 0
      ? "gives both the same variants and orders them by property"
      : `sorts ${variants(later)} before ${variants(earlier)}`;
  return (
    `Cannot convert the style to Tailwind utilities: ${describe(later)} is written after ${describe(earlier)} and overrides it where both apply, ` +
    `and the utilities would apply them in another order than the authored style: Tailwind's stylesheet ${sorted}, whatever the order of the classes, ` +
    `so '${utility(earlier)}' would override '${utility(later)}'. Only the order Tailwind applies converts: write ${describe(later)} first where that is what the style means, or keep the two as CSS in the component's own \`style\``
  );
}

/** A Sass include is not expressible as a Tailwind utility class. */
const INCLUDE_MESSAGE =
  "A Sass include cannot be converted to a Tailwind utility; remove " +
  "convertStyles or the include";

const REVERSE_PSEUDO_CLASS: Record<string, string> = {
  ":hover": "hover",
  ":focus": "focus",
  ":focus-visible": "focus-visible",
  ":focus-within": "focus-within",
  ":active": "active",
  ":visited": "visited",
  ":target": "target",
  ":first-child": "first",
  ":last-child": "last",
  ":only-child": "only",
  ":nth-child(odd)": "odd",
  ":nth-child(even)": "even",
  ":first-of-type": "first-of-type",
  ":last-of-type": "last-of-type",
  ":only-of-type": "only-of-type",
  ":empty": "empty",
  ":disabled": "disabled",
  ":enabled": "enabled",
  ":checked": "checked",
  ":indeterminate": "indeterminate",
  ":required": "required",
  ":optional": "optional",
  ":valid": "valid",
  ":invalid": "invalid",
  ":user-valid": "user-valid",
  ":user-invalid": "user-invalid",
  ":read-only": "read-only",
  ":placeholder-shown": "placeholder-shown",
  ":is([open], :popover-open, :open)": "open",
};

const REVERSE_PSEUDO_ELEMENT: Record<string, string> = {
  "::placeholder": "placeholder",
  "::selection": "selection",
  "::marker": "marker",
  "::backdrop": "backdrop",
  "::first-line": "first-line",
  "::first-letter": "first-letter",
};

const REVERSE_AT_RULE: Record<string, string> = {
  "@media (prefers-color-scheme: dark)": "dark",
  "@media (prefers-reduced-motion: no-preference)": "motion-safe",
  "@media (prefers-reduced-motion: reduce)": "motion-reduce",
  "@media print": "print",
};

const REVERSE_BREAKPOINTS: Record<string, string> = Object.fromEntries(
  Object.entries(BREAKPOINTS).map(([variant, width]) => [
    `@media (min-width: ${width})`,
    variant,
  ]),
);

const HOVER_MEDIA = "@media (hover: hover)";

/** One member of a nested key with the variant it inverts to. */
interface InvertedKey {
  /** The member: the key itself, or one selector of a selector list. */
  key: string;
  variant: string;
}

/**
 * Inverts a nested key to the variants its block is written under: one for
 * a key that is one selector or an at-rule, and one for each member of a
 * selector list (`':indeterminate, &[data-indeterminate]'`), whose block
 * becomes a set of utilities per member. `undefined` when the key, or a
 * member of the list, has no variant.
 */
function invertKey(
  key: string,
  darkKeys: ReadonlySet<string> | undefined,
): InvertedKey[] | undefined {
  const whole = invertSelector(key, darkKeys);
  if (whole !== undefined) {
    return [{ key, variant: whole }];
  }
  if (key.startsWith("@")) {
    return undefined;
  }
  const members = splitSelectorList(key);
  if (members.length < 2) {
    return undefined;
  }
  const inverted: InvertedKey[] = [];
  for (const member of members) {
    const variant =
      member === "" || isSelfKey(member)
        ? undefined
        : invertSelector(member, darkKeys);
    if (variant === undefined) {
      return undefined;
    }
    if (!inverted.some((known) => known.variant === variant)) {
      inverted.push({ key: member, variant });
    }
  }
  return inverted;
}

/** The members of a selector list, split at its top-level commas, trimmed. */
function splitSelectorList(selector: string): string[] {
  const members: string[] = [];
  let depth = 0;
  let quote: string | undefined;
  let current = "";
  for (let index = 0; index < selector.length; index += 1) {
    const character = selector[index];
    if (quote !== undefined) {
      current += character;
      if (character === "\\") {
        current += selector[index + 1] ?? "";
        index += 1;
      } else if (character === quote) {
        quote = undefined;
      }
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
    } else if (character === "(" || character === "[") {
      depth += 1;
    } else if (character === ")" || character === "]") {
      depth -= 1;
    } else if (character === "," && depth === 0) {
      members.push(current.trim());
      current = "";
      continue;
    }
    current += character;
  }
  members.push(current.trim());
  return members;
}

/** A naming token, which stands for a class and has no variant. */
const NAMING_TOKEN = /:--(?:part|modifier|state)\(/;

/**
 * Whether a style key holds a naming token (`:--part()`, `:--modifier()`,
 * `:--state()`).
 *
 * @param key - A style key.
 * @returns Whether a token stands in it.
 * @example
 * holdsNamingToken('& > :--part(icon)'); // true
 */
export function holdsNamingToken(key: string): boolean {
  return NAMING_TOKEN.test(key);
}

/**
 * A pseudo-class or pseudo-element key with the `&` it may be written with
 * left out: `'&:hover'` and `':hover'` select the same, and Sass writes a
 * nested `':hover'` back as `'&:hover'`.
 */
function withoutLeadingAmpersand(key: string): string {
  return key.startsWith("&:") ? key.slice(1) : key;
}

/** Inverts one nested selector or at-rule key to its variant prefix. */
function invertSelector(
  key: string,
  darkKeys: ReadonlySet<string> | undefined,
): string | undefined {
  // A naming token stands for a class of the component, as a class
  // selector does, so a key holding one is no variant.
  if (holdsNamingToken(key)) {
    return undefined;
  }
  // A dark selector stands for `dark:` in place of the media query.
  if (darkKeys !== undefined) {
    if (darkKeys.has(key)) {
      return "dark";
    }
    if (REVERSE_AT_RULE[key] === "dark") {
      return undefined;
    }
  }
  const pseudo = withoutLeadingAmpersand(key);
  return (
    REVERSE_PSEUDO_CLASS[pseudo] ??
    REVERSE_PSEUDO_ELEMENT[pseudo] ??
    REVERSE_BREAKPOINTS[key] ??
    REVERSE_AT_RULE[key] ??
    invertAttributeKey(key) ??
    invertCompoundKey(key, [key]) ??
    invertOwnSelectorKey(key)
  );
}

/**
 * The variant of a key that selects the element itself through `:has()`,
 * `:not()`, `:is()` or `:where()`: `&:has(<selector>)` is `has-[<selector>]`
 * and `&:not(<selector>)` `not-[<selector>]`, or the named form where the
 * selector is a pseudo-class with a variant (`has-checked`,
 * `not-disabled`); any other such key - `&:is(.a, .b)`, `&:where(.a)`,
 * several of the four in a row - is the arbitrary variant holding it
 * (`[&:is(.a,_.b)]`). The key may leave the `&` out, and a quoted
 * attribute value that is an identifier is written unquoted
 * (`&:not([data-state="open"])` is `not-[[data-state=open]]`); any other
 * quote leaves the key without a variant. A candidate is used only when
 * the variant writes exactly the key again.
 */
function invertOwnSelectorKey(key: string): string | undefined {
  // A quote has no place in a class attribute, so an attribute value that
  // is an identifier is written without its quotes, which selects the same.
  const selector = (key.startsWith(":") ? `&${key}` : key).replace(
    /=\s*(["'])(-?[A-Za-z_][\w-]*)\1/g,
    "=$2",
  );
  const parts = ownSelectorParts(selector);
  if (parts === undefined) {
    return undefined;
  }
  const candidates: string[] = [];
  if (parts.length === 1 && ["has", "not"].includes(parts[0].name)) {
    const { name, argument } = parts[0];
    const named = REVERSE_PSEUDO_CLASS[argument];
    if (named !== undefined && named !== "hover") {
      candidates.push(`${name}-${named}`);
    }
    const encoded = encodeArbitrary(selector.slice(`&:${name}(`.length, -1));
    if (encoded !== undefined) {
      candidates.push(`${name}-[${encoded}]`);
    }
  }
  const encoded = encodeArbitrary(selector);
  if (encoded !== undefined) {
    candidates.push(`[${encoded}]`);
  }
  return candidates.find((candidate) => writesKeys(candidate, [selector]));
}

/**
 * The `aria-*` or `data-*` variant whose attribute selector is `key`:
 * `&[aria-checked="true"]` is `aria-checked`, `&[data-active]` is
 * `data-active`, and any other attribute selector the bracketed form,
 * its quoted value unquoted where that reads back the same
 * (`&[data-state="open"]` → `data-[state=open]`, `&[lang|="en" i]` keeping
 * its operator and flag) and its spaces written as `_`. A candidate is
 * used only when the forward direction writes exactly `key` for it.
 */
function invertAttributeKey(key: string): string | undefined {
  const match = /^&\[(aria|data)-([^]*)\]$/.exec(key);
  if (match === null) {
    return undefined;
  }
  const [, prefix, body] = match;
  const candidates: string[] = [];
  const named =
    prefix === "aria"
      ? /^([A-Za-z0-9_-]+)="true"$/.exec(body)?.[1]
      : /^[A-Za-z0-9_-]+$/.test(body)
        ? body
        : undefined;
  if (named !== undefined) {
    candidates.push(`${prefix}-${named}`);
  }
  for (const text of [unquoteAttributeBody(body), body]) {
    const encoded = text === undefined ? undefined : encodeArbitrary(text);
    if (encoded !== undefined) {
      candidates.push(`${prefix}-[${encoded}]`);
    }
  }
  return candidates.find(
    (candidate) =>
      readsAsOneVariant(candidate) &&
      attributeVariantSelector(candidate) === key,
  );
}

/**
 * An attribute body with its double-quoted value unquoted, the case flag
 * kept after it (`state="open"` → `state=open`, `lang|="en" i` →
 * `lang|=en i`), or `undefined` when the body has no such value.
 */
function unquoteAttributeBody(body: string): string | undefined {
  const match = /^([^"'=]*=)"([^"\\]+)"( [iIsS])?$/.exec(body);
  if (match === null) {
    return undefined;
  }
  return `${match[1]}${match[2]}${match[3] ?? ""}`;
}

/** The `group` or `peer` marker the forward direction writes, `&` replaced. */
const COMPOUND_MARKER = /:where\(\.(group|peer)(?:\\\/([A-Za-z0-9_-]+))?\)/g;

/**
 * The `group-*` or `peer-*` variant whose keys are `expected`: `key` is
 * `&:is(<selector> *)` for a marked ancestor or `&:is(<selector> ~ *)` for
 * a marked earlier sibling, the selector naming the marker
 * (`:where(.group)`, `:where(.group\/card)` for a named one). The inner
 * variant is read back from the selector with the marker as `&`: `hover`
 * inside `@media (hover: hover)`, a pseudo-class, an attribute selector,
 * or else a bracketed selector. A candidate is used only when the forward
 * direction writes exactly `expected` for it.
 */
function invertCompoundKey(
  key: string,
  expected: readonly string[],
): string | undefined {
  if (!key.startsWith("&:is(")) {
    return undefined;
  }
  const root = key.endsWith(" ~ *)")
    ? "peer"
    : key.endsWith(" *)")
      ? "group"
      : undefined;
  if (root === undefined) {
    return undefined;
  }
  const selector = key.slice(
    "&:is(".length,
    -(root === "peer" ? " ~ *)" : " *)").length,
  );
  // A bracketed selector may name a marker of its own
  // (`peer-[:where(.group)]`), so each marker of this root is tried as the
  // one `&` stands for, every occurrence of it or only the first.
  const markers = new Map<string, string | undefined>();
  for (const [marker, markerRoot, name] of selector.matchAll(COMPOUND_MARKER)) {
    if (markerRoot === root) {
      markers.set(marker, name);
    }
  }
  for (const [marker, name] of markers) {
    const suffix = name === undefined ? "" : `/${name}`;
    const inners = new Set([
      selector.split(marker).join("&"),
      selector.replace(marker, "&"),
    ]);
    for (const inner of inners) {
      const candidates =
        expected.length > 1 ? ["hover"] : innerVariantCandidates(inner);
      for (const candidate of candidates) {
        const variant = `${root}-${candidate}${suffix}`;
        if (writesKeys(variant, expected)) {
          return variant;
        }
      }
    }
  }
  return undefined;
}

/** The inner variants that may select `inner` on the marked element (`&`). */
function innerVariantCandidates(inner: string): string[] {
  const candidates: string[] = [];
  if (inner.startsWith("&")) {
    const pseudoClass = REVERSE_PSEUDO_CLASS[inner.slice(1)];
    if (pseudoClass !== undefined) {
      candidates.push(pseudoClass);
    }
  }
  const attribute = invertAttributeKey(inner);
  if (attribute !== undefined) {
    candidates.push(attribute);
  }
  const selectors =
    inner.startsWith(":is(") && inner.endsWith(")")
      ? [inner.slice(4, -1), inner]
      : [inner];
  for (const selector of selectors) {
    const wrapped = /^&:is\(([^]*)\)$/.exec(selector)?.[1];
    for (const text of wrapped !== undefined && !wrapped.includes("&")
      ? [wrapped, selector]
      : [selector]) {
      const encoded = encodeArbitrary(text);
      if (encoded !== undefined) {
        candidates.push(`[${encoded}]`);
      }
    }
  }
  return candidates;
}

/**
 * Whether the forward direction writes exactly `expected` for `variant`,
 * read from a utility it prefixes.
 */
function writesKeys(variant: string, expected: readonly string[]): boolean {
  if (!readsAsOneVariant(variant)) {
    return false;
  }
  let keys: string[];
  try {
    keys = resolveVariant(variant, variant, throwingFail, { readBack: true });
  } catch {
    return false;
  }
  return (
    keys.length === expected.length &&
    keys.every((written, index) => written === expected[index])
  );
}

/**
 * Whether a utility the variant prefixes splits back into that variant and
 * the utility: a bracket the variant leaves open or closes early (a `]`
 * inside a quoted attribute value) would not.
 */
function readsAsOneVariant(variant: string): boolean {
  const { variants, base } = splitCandidate(`${variant}:flex`);
  return variants.length === 1 && variants[0] === variant && base === "flex";
}

/**
 * The error for a nested key with no variant.
 *
 * @param key - The key.
 * @param keyPath - The keys it is nested under.
 * @returns The message.
 */
export function selectorMessage(
  key: string,
  keyPath: readonly string[] = [],
): string {
  return (
    `Cannot convert style selector '${key}'` +
    (keyPath.length === 0 ? "" : ` under '${keyPath.join(" ")}'`) +
    " to a Tailwind variant: it has no utility-variant equivalent and is " +
    "outside the supported conversion subset"
  );
}

/**
 * The error for a nested key holding a naming token under
 * `unconvertedStyles: 'keep-style'`, in a build that writes no class for
 * the token: the key has no variant, and a rule kept under it would match
 * nothing.
 *
 * @param key - The key.
 * @param keyPath - The keys it is nested under.
 * @returns The message.
 * @example
 * keptTokenMessage('& :--part(icon)');
 * // "Cannot convert style selector '& :--part(icon)' to a Tailwind variant, and unconvertedStyles: 'keep-style' cannot keep it: ..."
 */
export function keptTokenMessage(
  key: string,
  keyPath: readonly string[] = [],
): string {
  return (
    `Cannot convert style selector '${key}'` +
    (keyPath.length === 0 ? "" : ` under '${keyPath.join(" ")}'`) +
    " to a Tailwind variant, and unconvertedStyles: 'keep-style' cannot " +
    "keep it: its naming token stands for a class, and the utility styling " +
    "writes no class for the token to match. Write the style on the element " +
    "it styles instead: in that node's own style or, for a style that holds " +
    "under a modifier or state, as a variant of that node, whose style " +
    "converts to the node's utilities"
  );
}

/**
 * Converts one declaration to a utility, prefixed with any accumulated
 * variants: the named utility of the conversion table, else the named
 * utility tailwindcss itself has for the declaration (`cursor-pointer`,
 * `ms-1`), else the utility of the theme variable the value refers to
 * (`bg-zinc-900` for `var(--color-zinc-900)`, `bg-primary` with a kit theme
 * declaring `--color-primary`), else an arbitrary value of a utility root
 * (`p-[3px]`, `tracking-[0.03em]`), else an arbitrary property. Each is
 * used only when it declares exactly the declaration.
 */
export function declarationUtility(
  property: string,
  rawValue: DeclarationValue,
  prefix: string,
  fail: ConversionFail,
  themeUtilities?: ThemeUtilities,
): string {
  const text = typeof rawValue === "number" ? String(rawValue) : rawValue;
  const { value, important } = stripImportant(text);
  const kebab = toKebabCaseProperty(property);
  const key = `${kebab}\u0000${value}`;
  const known = UTILITY_OF_DECLARATION.get(themeUtilities ?? DEFAULT_THEME);
  const cache = known ?? new Map<string, string | null>();
  if (known === undefined) {
    UTILITY_OF_DECLARATION.set(themeUtilities ?? DEFAULT_THEME, cache);
  }
  let token = cache.get(key);
  if (token === undefined) {
    token = baseUtility(kebab, value, themeUtilities);
    cache.set(key, token ?? null);
  }
  if (token === null || token === undefined) {
    fail(
      `Cannot convert CSS declaration '${kebab}: ${value}' to a Tailwind utility`,
    );
  }
  return `${prefix}${token}${important ? "!" : ""}`;
}

/** The key the default theme's conversions are kept under. */
const DEFAULT_THEME = {};

/**
 * The utility each declaration converts to, `null` for one with none, by
 * the theme it converts with.
 */
const UTILITY_OF_DECLARATION = new WeakMap<
  object,
  Map<string, string | null>
>();

/** The utility of one declaration, without variants and importance. */
function baseUtility(
  kebab: string,
  value: string,
  themeUtilities: ThemeUtilities | undefined,
): string | undefined {
  for (const candidate of namedCandidates(kebab, value)) {
    if (roundTrips(candidate, kebab, value)) {
      return candidate;
    }
  }
  for (const candidate of namedUtilitiesFor(kebab, value)) {
    if (readsBack(candidate, kebab, value)) {
      return candidate;
    }
  }
  // A theme variable's own utility, where it declares exactly the
  // declaration: a variable of the default theme, or of the kit's theme.
  const themeValue = normalizeVariableReferences(value);
  const themed =
    themeUtilities === undefined
      ? defaultThemeUtility(kebab, themeValue)?.utility
      : themeUtilities.utilityFor(kebab, themeValue);
  if (themed !== undefined) {
    return themed;
  }

  const encoded = encodeArbitrary(value);
  const root = ARBITRARY_VALUE_ROOTS[kebab];
  if (root !== undefined && encoded !== undefined) {
    const token = `${root}-[${encoded}]`;
    if (roundTrips(token, kebab, value)) {
      return token;
    }
    // A value whose type the utility cannot infer, such as a `var()`
    // reference, takes the utility's fallback property; the type hint
    // naming this property picks it instead.
    const typeHint = ARBITRARY_TYPE_HINTS[kebab];
    const hintedToken = `${root}-[${typeHint}:${encoded}]`;
    if (typeHint !== undefined && roundTrips(hintedToken, kebab, value)) {
      return hintedToken;
    }
  }
  // A root of Tailwind's that writes the property whatever the value.
  const generatedRoot = arbitraryRootFor(kebab);
  if (generatedRoot !== undefined && encoded !== undefined) {
    const token = `${generatedRoot}-[${encoded}]`;
    if (readsBack(token, kebab, value)) {
      return token;
    }
  }

  const propertyToken = `[${kebab}:${encoded}]`;
  if (encoded !== undefined && roundTrips(propertyToken, kebab, value)) {
    return propertyToken;
  }
  return undefined;
}

/**
 * True when `token`, read through the conversion table or else through
 * the tables generated from tailwindcss, is exactly the declaration
 * `kebab: value`, a zero in another unit included.
 */
function readsBack(token: string, kebab: string, value: string): boolean {
  let resolved;
  try {
    resolved = resolveBaseUtility(token, token, throwingFail, {
      readBack: true,
    });
  } catch {
    return false;
  }
  const entries = Object.entries(resolved.declarations);
  return (
    !resolved.important &&
    resolved.nested === undefined &&
    entries.length === 1 &&
    toKebabCaseProperty(entries[0][0]) === kebab &&
    sameDeclarationValue(kebab, value, entries[0][1])
  );
}

function stripImportant(value: string): { value: string; important: boolean } {
  const match = value.match(/^(.*?)\s*!important$/);
  return match === null
    ? { value: value.trim(), important: false }
    : { value: match[1].trim(), important: true };
}

/**
 * Encodes a CSS value for an arbitrary bracket, the inverse of
 * `decodeArbitraryValue`: spaces become `_` and a literal `_` is escaped,
 * except inside a `url()` and a `var()`'s property name, which are kept as
 * written. A `url()` holding a space has no bracket form, and neither has
 * a value holding whitespace other than a space (a tab, a line break):
 * Tailwind has no encoding for it, and a class cannot hold it.
 */
function encodeArbitrary(value: string): string | undefined {
  let encoded = "";
  let index = 0;
  while (index < value.length) {
    const segment = keptSegment(value, index);
    if (segment !== undefined) {
      const text = value.slice(index, segment.end);
      if (/\s/.test(text)) {
        return undefined;
      }
      encoded += text;
      index = segment.end;
      continue;
    }
    const character = value[index];
    if (character !== " " && /\s/.test(character)) {
      return undefined;
    }
    encoded += character === "_" ? "\\_" : character === " " ? "_" : character;
    index += 1;
  }
  return encoded;
}

/** A failure channel that throws, for probing whether a conversion succeeds. */
export const throwingFail: ConversionFail = (message) => {
  throw new Error(message);
};

/** True when `token` forward-resolves to exactly `{ kebab: value }`. */
function roundTrips(token: string, kebab: string, value: string): boolean {
  let resolved;
  try {
    resolved = resolveBaseUtility(token, token, throwingFail);
  } catch {
    return false;
  }
  if (resolved.important) {
    return false;
  }
  // A named shadow utility composes `box-shadow` from `--tw-shadow`,
  // drawing the authored shadow on a node that sets no ring. A shadow that
  // is no named one stays the arbitrary property, whose computed value is
  // the authored value alone: the arbitrary utility (`shadow-[...]`) would
  // compute to Tailwind's five composed layers.
  if (kebab === "box-shadow" && drawsBoxShadow(resolved.declarations, value)) {
    return !/[[(]/.test(token);
  }
  const entries = Object.entries(resolved.declarations);
  if (entries.length !== 1) {
    return false;
  }
  // The forward conversion spaces math operators as Tailwind does, which
  // a value written without that spacing round-trips to.
  return (
    toKebabCaseProperty(entries[0][0]) === kebab &&
    (entries[0][1] === value ||
      entries[0][1] === addWhitespaceAroundMathOperators(value))
  );
}

// --- Named-candidate generation -------------------------------------------

/** Single-property static utilities, keyed `kebab=value` → utility name. */
const STATIC_REVERSE: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const [name, declarations] of Object.entries(STATIC_UTILITIES)) {
    const entries = Object.entries(declarations);
    if (entries.length === 1) {
      map.set(`${toKebabCaseProperty(entries[0][0])}=${entries[0][1]}`, name);
    }
  }
  return map;
})();

/**
 * Color value → palette name. The first name declared for a value wins, so
 * the standard palettes take precedence over later same-valued additions.
 */
const REVERSE_COLORS: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const [name, value] of Object.entries(COLORS)) {
    if (!map.has(value)) {
      map.set(value, name);
    }
  }
  return map;
})();

/** Property → utility root, for arbitrary-value fallback and scale families. */
const SPACING_ROOTS: Record<string, string> = {
  padding: "p",
  "padding-inline": "px",
  "padding-block": "py",
  "padding-top": "pt",
  "padding-right": "pr",
  "padding-bottom": "pb",
  "padding-left": "pl",
  margin: "m",
  "margin-inline": "mx",
  "margin-block": "my",
  "margin-top": "mt",
  "margin-right": "mr",
  "margin-bottom": "mb",
  "margin-left": "ml",
  gap: "gap",
  "column-gap": "gap-x",
  "row-gap": "gap-y",
};

/** Spacing roots whose negative scale form (`-mt-2`) is meaningful. */
const NEGATIVE_SPACING = new Set(["m", "mx", "my", "mt", "mr", "mb", "ml"]);

const SIZING_ROOTS: Record<string, string> = {
  width: "w",
  height: "h",
  "min-width": "min-w",
  "max-width": "max-w",
  "min-height": "min-h",
  "max-height": "max-h",
  "flex-basis": "basis",
  inset: "inset",
  "inset-inline": "inset-x",
  "inset-block": "inset-y",
  top: "top",
  right: "right",
  bottom: "bottom",
  left: "left",
};

const COLOR_ROOTS: Record<string, string> = {
  color: "text",
  "background-color": "bg",
  "border-color": "border",
  "border-top-color": "border-t",
  "border-right-color": "border-r",
  "border-bottom-color": "border-b",
  "border-left-color": "border-l",
  "border-inline-color": "border-x",
  "border-block-color": "border-y",
};

const RADIUS_ROOTS: Record<string, string> = {
  "border-radius": "rounded",
  "border-top-left-radius": "rounded-tl",
  "border-top-right-radius": "rounded-tr",
  "border-bottom-right-radius": "rounded-br",
  "border-bottom-left-radius": "rounded-bl",
};

const BORDER_WIDTH_ROOTS: Record<string, string> = {
  "border-width": "border",
  "border-top-width": "border-t",
  "border-right-width": "border-r",
  "border-bottom-width": "border-b",
  "border-left-width": "border-l",
  "border-inline-width": "border-x",
  "border-block-width": "border-y",
};

/** The type hint each multi-type arbitrary-value property is written with. */
const ARBITRARY_TYPE_HINTS: Record<string, string> = {
  ...Object.fromEntries(
    Object.keys(COLOR_ROOTS).map((property) => [property, "color"]),
  ),
  ...Object.fromEntries(
    Object.keys(BORDER_WIDTH_ROOTS).map((property) => [property, "length"]),
  ),
  "font-size": "length",
};

/** Named enum families: property → { value → utility suffix }, joined to a root. */
const NAMED_FAMILIES: Record<
  string,
  { root: string; values: Record<string, string> }
> = {
  "justify-content": {
    root: "justify",
    values: {
      "flex-start": "start",
      "flex-end": "end",
      center: "center",
      "space-between": "between",
      "space-around": "around",
      "space-evenly": "evenly",
      stretch: "stretch",
      normal: "normal",
    },
  },
  "align-items": {
    root: "items",
    values: {
      "flex-start": "start",
      "flex-end": "end",
      center: "center",
      baseline: "baseline",
      stretch: "stretch",
    },
  },
  "align-content": {
    root: "content",
    values: {
      "flex-start": "start",
      "flex-end": "end",
      center: "center",
      "space-between": "between",
      "space-around": "around",
      "space-evenly": "evenly",
      stretch: "stretch",
      normal: "normal",
    },
  },
  "align-self": {
    root: "self",
    values: {
      auto: "auto",
      "flex-start": "start",
      "flex-end": "end",
      center: "center",
      stretch: "stretch",
      baseline: "baseline",
    },
  },
  "justify-items": {
    root: "justify-items",
    values: {
      start: "start",
      end: "end",
      center: "center",
      stretch: "stretch",
    },
  },
  "justify-self": {
    root: "justify-self",
    values: {
      auto: "auto",
      start: "start",
      end: "end",
      center: "center",
      stretch: "stretch",
    },
  },
  overflow: {
    root: "overflow",
    values: identityValues(["auto", "hidden", "clip", "visible", "scroll"]),
  },
  "overflow-x": {
    root: "overflow-x",
    values: identityValues(["auto", "hidden", "clip", "visible", "scroll"]),
  },
  "overflow-y": {
    root: "overflow-y",
    values: identityValues(["auto", "hidden", "clip", "visible", "scroll"]),
  },
  "white-space": {
    root: "whitespace",
    values: identityValues([
      "normal",
      "nowrap",
      "pre",
      "pre-line",
      "pre-wrap",
      "break-spaces",
    ]),
  },
  "list-style-type": {
    root: "list",
    values: identityValues(["none", "disc", "decimal"]),
  },
  "pointer-events": {
    root: "pointer-events",
    values: identityValues(["none", "auto"]),
  },
  "object-fit": {
    root: "object",
    values: identityValues(["contain", "cover", "fill", "none", "scale-down"]),
  },
  "transition-timing-function": {
    root: "ease",
    values: Object.fromEntries(
      Object.entries(EASINGS).map(([name, value]) => [value, name]),
    ),
  },
  "font-weight": {
    root: "font",
    values: Object.fromEntries(
      Object.entries(FONT_WEIGHTS).map(([name, value]) => [value, name]),
    ),
  },
  "font-family": {
    root: "font",
    values: Object.fromEntries(
      Object.entries(FONT_FAMILIES).map(([name, value]) => [value, name]),
    ),
  },
  "letter-spacing": {
    root: "tracking",
    values: Object.fromEntries(
      Object.entries(TRACKING).map(([name, value]) => [value, name]),
    ),
  },
};

const BORDER_STYLES = new Set([
  "solid",
  "dashed",
  "dotted",
  "double",
  "hidden",
  "none",
]);

/** Integer-valued roots: property → { root, named overrides, negatives allowed }. */
const INTEGER_ROOTS: Record<
  string,
  { root: string; named?: Record<string, string>; negative?: boolean }
> = {
  "z-index": { root: "z", named: { auto: "auto" }, negative: true },
  order: {
    root: "order",
    named: { "-9999": "first", "9999": "last", "0": "none" },
    negative: true,
  },
  "flex-grow": { root: "grow", named: { "1": "" } },
  "flex-shrink": { root: "shrink", named: { "1": "" } },
  "grid-column-start": { root: "col-start", named: { auto: "auto" } },
  "grid-column-end": { root: "col-end", named: { auto: "auto" } },
  "grid-row-start": { root: "row-start", named: { auto: "auto" } },
  "grid-row-end": { root: "row-end", named: { auto: "auto" } },
};

/** Properties that accept an arbitrary value (`root-[...]`) rather than only `[prop:...]`. */
const ARBITRARY_VALUE_ROOTS: Record<string, string> = {
  ...SPACING_ROOTS,
  ...SIZING_ROOTS,
  ...COLOR_ROOTS,
  ...RADIUS_ROOTS,
  ...BORDER_WIDTH_ROOTS,
  "font-size": "text",
  "line-height": "leading",
  "box-shadow": "shadow",
  opacity: "opacity",
  "transition-duration": "duration",
  "transition-delay": "delay",
  "aspect-ratio": "aspect",
  "object-position": "object",
  "grid-template-columns": "grid-cols",
  "grid-template-rows": "grid-rows",
};

function identityValues(values: readonly string[]): Record<string, string> {
  return Object.fromEntries(values.map((value) => [value, value]));
}

function namedCandidates(kebab: string, value: string): string[] {
  const out: string[] = [];

  const staticName = STATIC_REVERSE.get(`${kebab}=${value}`);
  if (staticName !== undefined) {
    out.push(staticName);
  }

  const spacingRoot = SPACING_ROOTS[kebab];
  if (spacingRoot !== undefined) {
    pushSpacing(out, spacingRoot, value, NEGATIVE_SPACING.has(spacingRoot));
  }

  const sizingRoot = SIZING_ROOTS[kebab];
  if (sizingRoot !== undefined) {
    pushSizing(out, sizingRoot, kebab, value);
  }

  const colorRoot = COLOR_ROOTS[kebab];
  if (colorRoot !== undefined) {
    const color = colorSuffix(value);
    if (color !== undefined) {
      out.push(`${colorRoot}-${color}`);
    }
  }

  const radiusRoot = RADIUS_ROOTS[kebab];
  if (radiusRoot !== undefined) {
    const named = reverseLookup(RADII, value);
    if (value === "0.25rem") {
      out.push(radiusRoot);
    }
    if (named !== undefined) {
      out.push(`${radiusRoot}-${named}`);
    }
  }

  const borderWidthRoot = BORDER_WIDTH_ROOTS[kebab];
  if (borderWidthRoot !== undefined) {
    if (value === "1px") {
      out.push(borderWidthRoot);
    }
    const pixels = value.match(/^(\d+)px$/);
    if (pixels !== null) {
      out.push(`${borderWidthRoot}-${pixels[1]}`);
    }
  }

  if (kebab === "border-style" && BORDER_STYLES.has(value)) {
    out.push(`border-${value}`);
  }

  const family = NAMED_FAMILIES[kebab];
  if (family !== undefined && family.values[value] !== undefined) {
    const suffix = family.values[value];
    out.push(suffix === "" ? family.root : `${family.root}-${suffix}`);
  }

  if (kebab === "line-height") {
    const named = reverseLookup(LEADING, value);
    if (named !== undefined) {
      out.push(`leading-${named}`);
    }
    const spacing = spacingScaleSuffix(value);
    if (spacing !== undefined) {
      out.push(`leading-${spacing}`);
    }
  }

  if (kebab === "box-shadow") {
    if (
      value === "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)"
    ) {
      out.push("shadow");
    }
    const named = reverseLookup(SHADOWS, value);
    if (named !== undefined) {
      out.push(`shadow-${named}`);
    }
  }

  if (kebab === "opacity") {
    const percent = value.match(/^(\d+(?:\.\d+)?)%$/);
    if (percent !== null) {
      out.push(`opacity-${percent[1]}`);
    }
  }

  if (kebab === "transition-duration" || kebab === "transition-delay") {
    const milliseconds = value.match(/^(\d+(?:\.\d+)?)ms$/);
    if (milliseconds !== null) {
      out.push(
        `${kebab === "transition-duration" ? "duration" : "delay"}-${milliseconds[1]}`,
      );
    }
  }

  const integer = INTEGER_ROOTS[kebab];
  if (integer !== undefined) {
    pushInteger(out, integer, value);
  }

  return out;
}

function pushSpacing(
  out: string[],
  root: string,
  value: string,
  allowNegative: boolean,
): void {
  const negative = value.startsWith("-");
  if (negative && !allowNegative) {
    return;
  }
  const suffix = spacingScaleSuffix(negative ? value.slice(1) : value);
  if (suffix === undefined) {
    return;
  }
  out.push(negative ? `-${root}-${suffix}` : `${root}-${suffix}`);
}

function pushSizing(
  out: string[],
  root: string,
  kebab: string,
  value: string,
): void {
  const keyword = reverseLookup(SIZING_KEYWORDS, value);
  if (keyword !== undefined) {
    out.push(`${root}-${keyword}`);
  }
  const fraction = value.match(/^calc\((\d+) \/ (\d+) \* 100%\)$/);
  if (fraction !== null) {
    out.push(`${root}-${fraction[1]}/${fraction[2]}`);
  }
  const allowNegative = [
    "inset",
    "inset-x",
    "inset-y",
    "top",
    "right",
    "bottom",
    "left",
  ].includes(root);
  pushSpacing(out, root, value, allowNegative);
}

function pushInteger(
  out: string[],
  {
    root,
    named,
    negative,
  }: { root: string; named?: Record<string, string>; negative?: boolean },
  value: string,
): void {
  if (named !== undefined && named[value] !== undefined) {
    const suffix = named[value];
    out.push(suffix === "" ? root : `${root}-${suffix}`);
  }
  const isNegative = value.startsWith("-");
  if (isNegative && negative !== true) {
    return;
  }
  const digits = isNegative ? value.slice(1) : value;
  if (/^\d+$/.test(digits)) {
    out.push(isNegative ? `-${root}-${digits}` : `${root}-${digits}`);
  }
}

/** The numeric spacing-scale suffix for a value (`1rem` → `4`, `1px` → `px`). */
function spacingScaleSuffix(value: string): string | undefined {
  if (value === "0") {
    return "0";
  }
  if (value === "1px") {
    return "px";
  }
  const rem = value.match(/^(\d+(?:\.\d+)?)rem$/);
  if (rem === null) {
    return undefined;
  }
  const units = parseFloat(rem[1]) / SPACING_UNIT_REM;
  return String(parseFloat(units.toFixed(4)));
}

/** A color value's utility suffix: palette name with an optional `/opacity`. */
function colorSuffix(value: string): string | undefined {
  const direct = REVERSE_COLORS.get(value);
  if (direct !== undefined) {
    return direct;
  }
  const mix = value.match(
    /^color-mix\(in oklab, (.+) (\d+(?:\.\d+)?)%, transparent\)$/,
  );
  if (mix !== null) {
    const name = REVERSE_COLORS.get(mix[1]);
    if (name !== undefined) {
      return `${name}/${mix[2]}`;
    }
  }
  return undefined;
}

function reverseLookup(
  table: Record<string, string>,
  value: string,
): string | undefined {
  for (const [name, candidate] of Object.entries(table)) {
    if (candidate === value) {
      return name;
    }
  }
  return undefined;
}
