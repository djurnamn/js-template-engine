/**
 * CSS Modules extension for the JS Template Engine.
 *
 * A class scope passed beside the build's stylesheet language:
 * `process(template, { extensions: [react(), cssModules()] })`.
 */
export {
  classLookup,
  cssModules,
  type CssModulesExtension,
} from "./css-modules-extension";
