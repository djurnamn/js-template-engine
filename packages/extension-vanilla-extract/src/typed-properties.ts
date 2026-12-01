import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

/*
 * The property names the types of `@vanilla-extract/css` accept as a style
 * object's keys are the ones `csstype` declares. They are read from the
 * `csstype` this package installs, so the list follows its version; a
 * declaration of any other property is written where no type is read.
 */

/** The `csstype` interfaces that together declare every typed property. */
const PROPERTY_INTERFACES = [
  "StandardLonghandProperties",
  "StandardShorthandProperties",
  "VendorLonghandProperties",
  "VendorShorthandProperties",
  "ObsoleteProperties",
  "SvgProperties",
];

/** The members an interface of the `csstype` declarations declares. */
function membersOf(declarations: string, name: string): string[] {
  const body = new RegExp(
    `^( *)export interface ${name}<[^\\n]*\\{\\n([\\s\\S]*?)\\n\\1\\}`,
    "m",
  ).exec(declarations);
  if (body === null) {
    return [];
  }
  const member = new RegExp(`^${body[1]}  ([A-Za-z]+)\\??:`, "gm");
  return [...body[2].matchAll(member)].map((match) => match[1]);
}

let declarations: string | undefined;

/** The text of the installed `csstype` declarations; `''` when unreadable. */
function csstypeDeclarations(): string {
  if (declarations === undefined) {
    try {
      const resolver = createRequire(__filename);
      declarations = readFileSync(
        join(dirname(resolver.resolve("csstype/package.json")), "index.d.ts"),
        "utf8",
      );
    } catch {
      declarations = "";
    }
  }
  return declarations;
}

let properties: ReadonlySet<string> | undefined;
let fontFaceDescriptors: ReadonlySet<string> | undefined;

/**
 * The property names a vanilla-extract style object is typed for, in camel
 * case: the standard, vendor-prefixed, obsolete and SVG properties of the
 * installed `csstype`.
 *
 * @returns The names; none when the declarations cannot be read, so every
 *   declaration is written untyped.
 *
 * @example
 * typedProperties().has('WebkitLineClamp'); // true
 * typedProperties().has('madeUpProperty'); // false
 */
export function typedProperties(): ReadonlySet<string> {
  properties ??= new Set(
    PROPERTY_INTERFACES.flatMap((name) =>
      membersOf(csstypeDeclarations(), name),
    ),
  );
  return properties;
}

/**
 * The `@font-face` descriptors a vanilla-extract font face is typed for, in
 * camel case, from the installed `csstype`.
 *
 * @returns The names; none when the declarations cannot be read.
 *
 * @example
 * typedFontFaceDescriptors().has('fontDisplay'); // true
 */
export function typedFontFaceDescriptors(): ReadonlySet<string> {
  fontFaceDescriptors ??= new Set(membersOf(csstypeDeclarations(), "FontFace"));
  return fontFaceDescriptors;
}
