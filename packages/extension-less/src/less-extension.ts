import type { StylesheetLanguageExtension } from "@js-template-engine/types";

import { LESS_WRITER } from "./less-writer";

/** The Less extension: a stylesheet language extension. */
export type LessExtension = StylesheetLanguageExtension;

/**
 * Creates the Less extension, which writes a component's stylesheet as
 * nested Less blocks in a `.less` file, for the consumer's own Less build.
 * The stylesheet compiles to the CSS the `css` language writes for the same
 * template. Passing the extension selects the language.
 *
 * Less needs a compile step, so a target that does not compile its own
 * style blocks takes it with the `separate-file` placement.
 *
 * @returns The extension.
 *
 * @example
 * process(template, {
 *   extensions: [react(), bem(), less()],
 *   styling: { placement: 'separate-file' },
 * });
 * // files: Button.tsx, Button.less
 */
export function less(): LessExtension {
  return {
    key: "less",
    kind: "stylesheet-language",
    writer: LESS_WRITER,
  };
}
