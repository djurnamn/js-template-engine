import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { lessSourceCompilers } from "../src/index";

const directory = mkdtempSync(join(tmpdir(), "less-source-"));
writeFileSync(join(directory, "tokens.less"), "@gap: 3rem;\n");

afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe("lessSourceCompilers", () => {
  it("compiles Less against the load paths", async () => {
    expect(
      await lessSourceCompilers().less({
        text: "@import 'tokens.less';\n.card { &--large { padding: @gap; } }\n",
        loadPaths: [directory],
      }),
    ).toBe(".card--large {\n  padding: 3rem;\n}\n");
  });

  it("rejects with what Less reports for a source that does not compile", async () => {
    await expect(
      lessSourceCompilers().less({ text: ".card { .nope(); }", loadPaths: [] }),
    ).rejects.toThrow();
  });
});
