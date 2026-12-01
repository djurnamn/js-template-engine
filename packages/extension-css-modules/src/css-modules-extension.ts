import { classStringLiteral } from "@js-template-engine/core/emitter";
import type {
  ClassScope,
  ClassScopeExtension,
  ClassScopeWarningContext,
  Warning,
} from "@js-template-engine/types";

/** The CSS Modules extension: a class scope extension. */
export type CssModulesExtension = ClassScopeExtension;

/**
 * The expression reading one class from the object a CSS Modules
 * stylesheet's classes are imported as, in bracket form: an index signature
 * is all a consumer's declaration of the module gives, and a bracket access
 * reads one under every TypeScript option.
 *
 * @param binding - The object's name.
 * @param className - The class name.
 * @returns The lookup expression.
 *
 * @example
 * classLookup('styles', 'button'); // "styles['button']"
 * classLookup('$style', 'button--large'); // "$style['button--large']"
 */
export function classLookup(binding: string, className: string): string {
  return `${binding}[${classStringLiteral(className, { allowDoubleQuote: false })}]`;
}

/**
 * The warnings of the CSS Modules scope: what a bundler renames with the
 * classes, and what cannot be read ahead of the stylesheet's build.
 *
 * - A class the stylesheet names and none of the component's nodes carries
 *   as a literal (an ancestor class such as `.theme-dark &`, set by another
 *   component or the page) is local to the stylesheet and matches nothing
 *   outside it.
 * - An id a selector names is renamed while the element's `id` keeps its
 *   value.
 * - An animation name with no `@keyframes` in the stylesheet is renamed
 *   away from the keyframes another stylesheet defines. Left unchecked
 *   where a later build still expands the stylesheet, since a module it
 *   loads may define them.
 * - A class a node carries that only a selector the stylesheet's language
 *   cannot promise is built could define (one holding interpolation, or
 *   lying in a block written only where something else decides) is written
 *   as a plain string, since its rule is not certain to be built under that
 *   name.
 */
function warnings(context: ClassScopeWarningContext): Warning[] {
  const names = context.stylesheet.names();
  const described = "under the 'module' class scope";
  const stylesheet = `the stylesheet of '${context.componentName}'`;
  const found: Warning[] = [];
  for (const className of names.classes) {
    if (!context.carriedClasses.has(className)) {
      found.push({
        message:
          `The class '${className}' is named by ${stylesheet} and carried by none of its nodes; ` +
          `${described} it is local to that stylesheet, so a selector naming it matches no element that takes the class elsewhere. ` +
          `Write it as ':global(.${className})' to keep it a global class`,
      });
    }
  }
  for (const id of names.ids) {
    found.push({
      message:
        `The id '${id}' is named by a selector in ${stylesheet}; ` +
        `${described} it is renamed with the classes while the element's id keeps its value, so the selector stops matching. ` +
        `Write it as ':global(#${id})', or select the element by a class`,
    });
  }
  if (context.stylesheet.resolved) {
    for (const animation of names.animations) {
      if (!names.keyframes.has(animation)) {
        found.push({
          message:
            `The animation '${animation}' has no @keyframes in ${stylesheet}; ` +
            `${described} an animation name is renamed with the stylesheet's own keyframes, so it stops reading keyframes another stylesheet defines. ` +
            "Define the keyframes in the component's style",
        });
      }
    }
  }
  for (const className of context.carriedClasses) {
    if (names.classes.has(className)) {
      continue;
    }
    const uncertain = names.uncertain.find((entry) => entry.matches(className));
    if (uncertain !== undefined) {
      found.push({
        message:
          `The class '${className}' may be defined by '${uncertain.selector}' in ${stylesheet}, ` +
          `${uncertain.description}; ` +
          `${described} the class is written as a plain string, which does not match the name the stylesheet's build gives it. ` +
          `Write the selector out in the component's style or the node's style, or keep the class global with ':global(.${className})'`,
      });
    }
  }
  return found;
}

/**
 * The CSS Modules scope: the stylesheet is `<Name>.module.<extension>`, the
 * consumer's bundler renames every class it defines, and the component
 * reads each renamed class from the object the stylesheet's default export
 * is imported as, or from the binding of a `module` style block where the
 * target writes one. A class is read in bracket form whatever its name,
 * which type-checks against an index signature under
 * `noPropertyAccessFromIndexSignature`.
 */
const CLASS_SCOPE: ClassScope = {
  name: "module",
  links: [
    { kind: "scoped-block", block: "module" },
    { kind: "binding", form: "default", name: "styles" },
  ],
  stylesheetFileName: (name, fileExtension) =>
    `${name}.module.${fileExtension}`,
  importSpecifier: (name, fileExtension) => `./${name}.module.${fileExtension}`,
  lookup: classLookup,
  scopedClasses: (stylesheet) => stylesheet.names().classes,
  warnings,
};

/**
 * Creates the CSS Modules extension, a class scope passed beside whichever
 * stylesheet language the build writes. The stylesheet is named
 * `<Name>.module.<extension>`, and each class the component's own
 * stylesheet defines is read from the stylesheet's exported names:
 * `styles['button']` where the component imports the stylesheet as an
 * object, and the binding of the style block where the target writes a
 * `module` block. A class the stylesheet does not define (a utility, a
 * consumer's class, the value of a class expression) stays a plain string.
 * The consumer's bundler resolves the module.
 *
 * @returns The extension.
 *
 * @example
 * process(template, {
 *   extensions: [react(), bem(), cssModules()],
 *   styling: { placement: 'separate-file' },
 * });
 * // files: Button.tsx, Button.module.css
 */
export function cssModules(): CssModulesExtension {
  return {
    key: "css-modules",
    kind: "class-scope",
    classScope: CLASS_SCOPE,
  };
}
