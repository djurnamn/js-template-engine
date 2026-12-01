import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sassSourceCompilers } from "@js-template-engine/extension-sass";
import { StylesheetError } from "@js-template-engine/stylesheet-loader";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  importedFiles,
  importHtmlFile,
  templateFileStem,
} from "../src/import-html-file";

let directory: string;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "html-importer-"));
  writeFileSync(
    join(directory, "media-card.html"),
    '<article class="media-card"><h2 class="media-card__title">T</h2></article>',
  );
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe("importHtmlFile", () => {
  it("names the component after the file", async () => {
    const result = await importHtmlFile(join(directory, "media-card.html"));
    expect(result.name).toBe("MediaCard");
    expect(result.stylesheet).toBeUndefined();
  });

  it("compiles an SCSS stylesheet before reading it", async () => {
    writeFileSync(join(directory, "_tokens.scss"), "$gap: 4px;");
    writeFileSync(
      join(directory, "media-card.scss"),
      "@use 'tokens' as *;\n.media-card { gap: $gap; &__title { margin: 0; } }",
    );
    const result = await importHtmlFile(join(directory, "media-card.html"), {
      stylesheetPath: join(directory, "media-card.scss"),
      compilers: sassSourceCompilers(),
    });
    expect(result.stylesheet).toContain(".media-card__title");
    expect(result.stylesheet).toContain("gap: 4px");
    expect(
      result.report.entries.filter((entry) => entry.kind === "left"),
    ).toEqual([]);
  });

  it("throws for a stylesheet that does not compile", async () => {
    writeFileSync(join(directory, "broken.scss"), ".a { color: $missing; }");
    await expect(
      importHtmlFile(join(directory, "media-card.html"), {
        stylesheetPath: join(directory, "broken.scss"),
        compilers: sassSourceCompilers(),
      }),
    ).rejects.toBeInstanceOf(StylesheetError);
  });
});

describe("importedFiles", () => {
  it("writes the template, the stylesheet beside it and the report when asked", async () => {
    writeFileSync(join(directory, "card.css"), ".media-card { gap: 4px; }");
    const result = await importHtmlFile(join(directory, "media-card.html"), {
      stylesheetPath: join(directory, "card.css"),
    });
    const files = importedFiles(result, join("out", "media-card.ts"), {
      report: true,
    });
    expect(files.map(({ path, kind }) => [path, kind])).toEqual([
      [join("out", "media-card.ts"), "template"],
      [join("out", "media-card.styles.css"), "stylesheet"],
      [join("out", "media-card.import.md"), "report"],
    ]);
    expect(files[0].content).toContain("export default defineTemplate({");
    expect(files[1].content).toBe(".media-card { gap: 4px; }\n");
    expect(files[2].content).toContain("# Import report: MediaCard");
  });

  it("writes JSON for a .json path, and no stylesheet in inline mode", async () => {
    writeFileSync(join(directory, "card.css"), ".media-card { gap: 4px; }");
    const result = await importHtmlFile(join(directory, "media-card.html"), {
      stylesheetPath: join(directory, "card.css"),
      styles: "inline",
    });
    const files = importedFiles(result, "media-card.json");
    expect(files).toHaveLength(1);
    expect(JSON.parse(files[0].content)).toEqual(result.template);
  });
});

describe("templateFileStem", () => {
  it.each([
    ["MediaCard", "media-card"],
    ["HTMLPreview", "html-preview"],
    ["Button", "button"],
    ["_2Up", "2-up"],
  ])("%s is %s", (name, stem) => {
    expect(templateFileStem(name)).toBe(stem);
  });
});
