/**
 * Tailwind extension for the JS Template Engine.
 *
 * Contributes Tailwind utility classes to element nodes -
 * `process(template, { extensions: [tailwind()] })` - or, with
 * `tailwind({ output: 'styles' })`, converts the utilities into
 * self-contained CSS through the engine's styling pipeline, with the
 * built-in table or, given a compiler from `loadTailwindCompiler`, through
 * the installed `tailwindcss` and the kit's theme. With
 * `tailwind({ output: 'apply' })` the utilities are written as `@apply`
 * statements under each element's own class, for a project's Tailwind build
 * to resolve. `fromCva` turns a cva configuration into the same template
 * data written by hand, also importable on its own from
 * `@js-template-engine/extension-tailwind/cva`.
 */
export {
  isClassMerge,
  isClassSource,
  tailwind,
  type TailwindClassMerge,
  type TailwindClassSource,
  type TailwindExtension,
  type TailwindOptions,
} from "./tailwind-extension";
export {
  loadTailwindCompiler,
  type CompiledUtilities,
  type TailwindCompiler,
  type TailwindCompilerOptions,
} from "./compiler/load-tailwind-compiler";
export type { ResetElement } from "./compiler/preflight-reset";
export { isDarkSelector } from "./conversion/variants";
export {
  fromCva,
  type CvaClassValue,
  type CvaCompoundVariant,
  type CvaConfiguration,
  type CvaNodeFields,
  type CvaPropDefinition,
  type CvaTemplate,
  type CvaValue,
  type CvaVariantShape,
  type CvaVariantValue,
} from "./cva";
export type {
  TailwindNodeOverrides,
  TailwindVariantOverrides,
} from "./overrides";
