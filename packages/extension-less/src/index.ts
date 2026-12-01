/**
 * Less extension for the JS Template Engine.
 *
 * Writes a component's stylesheet as nested Less blocks:
 * `process(template, { extensions: [react(), less()] })`.
 */
export { less, type LessExtension } from "./less-extension";
export { lessComponentStyle, lessValue } from "./less-writer";
export { lessSourceCompilers, type LessSource } from "./compile-source";
