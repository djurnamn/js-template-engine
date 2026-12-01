/**
 * Sass extension for the JS Template Engine.
 *
 * Writes a component's stylesheet as SCSS, resolves Sass source to CSS for
 * a build that writes another language, and gives `@include` style keys
 * their meaning:
 * `process(template, { extensions: [react(), sass({ loadPaths })] })`.
 */
export {
  sass,
  SASS_LAYER_ORDER_FILE,
  type SassExtension,
  type SassOptions,
  type SassSourceExtension,
} from "./sass-extension";
export { SCSS_DIALECT, SCSS_SOURCE_SYNTAX, scssWriter } from "./scss-writer";
export {
  sassSourceCompilers,
  type SassSource,
  type SassSourceCompilerOptions,
} from "./compile-source";
