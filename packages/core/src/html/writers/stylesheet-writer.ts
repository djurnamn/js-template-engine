import type { StylesheetWriter } from "@js-template-engine/types";

import { impliedWriter } from "../../sass-transition";
import { cssWriter } from "./css";

export type { StylesheetWriter };

/**
 * The stylesheet writer a caller's language stands for. A writer is
 * returned as it is, so a caller that holds a build's `styling.writer`
 * resolves it like a name. A name selects the built-in `css` writer, flat,
 * unless it is a language written through an extension the engine brings
 * itself.
 *
 * @param language - A writer, or a language's name.
 * @returns The writer.
 *
 * @example
 * stylesheetWriterFor(options.styling.writer).fileExtension;
 * stylesheetWriterFor(undefined).language; // 'css'
 */
export function stylesheetWriterFor(
  language: string | StylesheetWriter | undefined,
): StylesheetWriter {
  if (typeof language === "object") {
    return language;
  }
  return impliedWriter(language) ?? cssWriter();
}
