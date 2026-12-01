/** The cases a name can be written in. */
export const CASE_NAMES = [
  "kebab",
  "snake",
  "camel",
  "pascal",
  "verbatim",
] as const;

/**
 * A case, by name: `'kebab'` (`icon-label`), `'snake'` (`icon_label`),
 * `'camel'` (`iconLabel`), `'pascal'` (`IconLabel`), or `'verbatim'`, the
 * name exactly as given.
 */
export type CaseName = (typeof CASE_NAMES)[number];

/** A case with what that case can vary. */
export interface CasingOptions {
  /** The case. */
  case: CaseName;
  /**
   * How `'camel'` and `'pascal'` write a word given in capitals: `'word'`
   * (the default) as any other word (`HtmlParser`), `'upper'` in capitals
   * (`HTMLParser`; lower case at the start of camel case, `htmlParser`).
   */
  acronyms?: "word" | "upper";
  /**
   * Which letters `'kebab'` and `'snake'` write: `'lower'` (the default,
   * `icon-label`) or `'upper'` (`ICON-LABEL`, `ICON_LABEL`).
   */
  letters?: "lower" | "upper";
}

/**
 * How one part of a name is cased: a case by name, or an object naming the
 * case and what it varies.
 *
 * @example
 * const block: NameCasing = 'pascal';
 * const modifier: NameCasing = { case: 'snake', letters: 'upper' };
 */
export type NameCasing = CaseName | CasingOptions;

/** A casing with every option filled, as {@link resolveCasing} returns it. */
export interface ResolvedCasing {
  readonly case: CaseName;
  readonly acronyms: "word" | "upper";
  readonly letters: "lower" | "upper";
}

/**
 * Splits a name into its words: at hyphens, underscores and spaces, and at
 * case boundaries. A lower-case letter or a digit followed by a capital
 * starts a word (`iconLabel`, `heading2Large`), and a run of capitals is one
 * word, ending before the capital that starts a lower-case word
 * (`HTMLParser` is `HTML`, `Parser`). A digit never starts a word, so `h2`
 * and `2xl` are one word each, and a piece written in capitals alone
 * (`SIZE2XL`) is one word. Each word keeps its letters as given.
 *
 * @param name - The name.
 * @returns Its words, in order; none for a name of separators alone.
 *
 * @example
 * splitWords('iconLabel'); // ['icon', 'Label']
 * splitWords('HTMLParser'); // ['HTML', 'Parser']
 * splitWords('is_large-2xl'); // ['is', 'large', '2xl']
 */
export function splitWords(name: string): string[] {
  return name
    .split(/[-_\s]+/)
    .flatMap((piece) =>
      // A piece with no lower-case letter has no case boundary to read.
      /\p{Ll}/u.test(piece)
        ? piece
            .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
            .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
            .split(" ")
        : [piece],
    )
    .filter((word) => word !== "");
}

/**
 * Reads a casing into its full form, checking it as a convention's factory
 * does.
 *
 * @param casing - The casing as written, a name or an object.
 * @param label - What the casing belongs to, for an error naming it, such
 *   as `casing.block`.
 * @returns The casing with every option filled.
 * @throws When the case is none of {@link CASE_NAMES}, an option holds a
 *   value it does not take, the object has a key that is no option, or an
 *   option is set on a case it does not apply to: `acronyms` applies to
 *   `'camel'` and `'pascal'`, `letters` to `'kebab'` and `'snake'`.
 *
 * @example
 * resolveCasing('kebab', 'casing.block');
 * // { case: 'kebab', acronyms: 'word', letters: 'lower' }
 * resolveCasing({ case: 'kebab', acronyms: 'upper' }, 'casing.block'); // throws
 */
export function resolveCasing(casing: unknown, label: string): ResolvedCasing {
  const options: Record<string, unknown> =
    typeof casing === "object" && casing !== null && !Array.isArray(casing)
      ? (casing as Record<string, unknown>)
      : { case: casing };
  const caseName = options.case;
  if (!CASE_NAMES.includes(caseName as CaseName)) {
    throw new Error(
      `'${label}' must be a case, one of ${quotedList(CASE_NAMES)}, or an object with a 'case' of one of them; got ${described(casing)}`,
    );
  }
  for (const key of Object.keys(options)) {
    if (key !== "case" && key !== "acronyms" && key !== "letters") {
      throw new Error(
        `'${label}' has no '${key}' option; a casing takes 'case', 'acronyms' and 'letters'`,
      );
    }
  }
  const { acronyms, letters } = options;
  if (acronyms !== undefined) {
    if (acronyms !== "word" && acronyms !== "upper") {
      throw new Error(
        `'${label}.acronyms' must be 'word' or 'upper'; got ${described(acronyms)}`,
      );
    }
    if (caseName !== "camel" && caseName !== "pascal") {
      throw new Error(
        `'${label}.acronyms' applies to the cases 'camel' and 'pascal', and the case is '${String(caseName)}'; remove the option, or use 'letters' for a kebab or snake case in capitals`,
      );
    }
  }
  if (letters !== undefined) {
    if (letters !== "lower" && letters !== "upper") {
      throw new Error(
        `'${label}.letters' must be 'lower' or 'upper'; got ${described(letters)}`,
      );
    }
    if (caseName !== "kebab" && caseName !== "snake") {
      throw new Error(
        `'${label}.letters' applies to the cases 'kebab' and 'snake', and the case is '${String(caseName)}'; remove the option, or use 'acronyms' for how a camel or pascal case writes a word in capitals`,
      );
    }
  }
  return {
    case: caseName as CaseName,
    acronyms: acronyms ?? "word",
    letters: letters ?? "lower",
  };
}

/**
 * Reads a convention's `casing` option: an object giving some of the
 * convention's parts a casing, each of the others taking its default.
 *
 * @param casing - The option as written; `undefined` gives every default.
 * @param defaults - The convention's parts, each with its default case.
 * @returns The casing of each part, every option filled.
 * @throws When the option is not an object, names a part the convention
 *   does not have, or gives a part a casing {@link resolveCasing} rejects.
 *
 * @example
 * resolveCasings({ block: 'pascal' }, { block: 'kebab', element: 'kebab' });
 * // { block: { case: 'pascal', ... }, element: { case: 'kebab', ... } }
 */
export function resolveCasings<Part extends string>(
  casing: unknown,
  defaults: Readonly<Record<Part, CaseName>>,
): Record<Part, ResolvedCasing> {
  const parts = Object.keys(defaults) as Part[];
  if (
    casing !== undefined &&
    (typeof casing !== "object" || casing === null || Array.isArray(casing))
  ) {
    throw new Error(
      `'casing' must be an object giving a part its casing, such as { ${parts[0]}: 'pascal' }; got ${described(casing)}`,
    );
  }
  const written = (casing ?? {}) as Record<string, unknown>;
  for (const key of Object.keys(written)) {
    if (!parts.includes(key as Part)) {
      throw new Error(
        `'casing' has no '${key}' part; it takes ${quotedList(parts)}`,
      );
    }
  }
  return Object.fromEntries(
    parts.map((part) => [
      part,
      resolveCasing(written[part] ?? defaults[part], `casing.${part}`),
    ]),
  ) as Record<Part, ResolvedCasing>;
}

/**
 * Writes a name in a case: split into words ({@link splitWords}) and joined
 * as the case says. `'verbatim'` returns the name as given, and so does a
 * name with no word in it.
 *
 * A name already in the case comes back unchanged, with one exception in
 * camel and pascal case: words of one letter, or of one letter and digits,
 * that follow each other are joined into capitals alone (`a-b` is `AB`,
 * `x1-y2` is `X1Y2` in pascal case), and capitals alone read back as one
 * word (`Ab`, `X1y2`). Give such a part the `'verbatim'` case, or names of
 * two letters or more.
 *
 * @param name - The name, in any case.
 * @param casing - The case, as {@link resolveCasing} returns it.
 * @returns The name in that case.
 *
 * @example
 * const pascal = resolveCasing({ case: 'pascal', acronyms: 'upper' }, 'casing');
 * applyCasing('icon-label', pascal); // 'IconLabel'
 * applyCasing('HTMLParser', pascal); // 'HTMLParser'
 * applyCasing('HTMLParser', resolveCasing('kebab', 'casing')); // 'html-parser'
 */
export function applyCasing(name: string, casing: ResolvedCasing): string {
  if (casing.case === "verbatim") {
    return name;
  }
  const words = splitWords(name);
  if (words.length === 0) {
    return name;
  }
  if (casing.case === "kebab" || casing.case === "snake") {
    const joined = words.join(casing.case === "kebab" ? "-" : "_");
    return casing.letters === "upper"
      ? joined.toUpperCase()
      : joined.toLowerCase();
  }
  return words
    .map((word, index) => {
      const leadsCamel = index === 0 && casing.case === "camel";
      if (leadsCamel) {
        return word.toLowerCase();
      }
      return casing.acronyms === "upper" && isAcronym(word)
        ? word
        : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join("");
}

/**
 * Whether a word is given in capitals: it has two letters or more and no
 * lower-case one.
 */
function isAcronym(word: string): boolean {
  return /\p{Lu}.*\p{Lu}/u.test(word) && !/\p{Ll}/u.test(word);
}

function quotedList(values: readonly string[]): string {
  return values.map((value) => `'${value}'`).join(", ");
}

function described(value: unknown): string {
  if (typeof value === "string") return `'${value}'`;
  if (value === undefined) return "no value";
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
