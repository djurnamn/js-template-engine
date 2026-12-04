import { writeFileSync } from "node:fs";
import path from "node:path";

import { beforeAll, describe, expect, it } from "vitest";

import {
  TAILWIND_FUNCTIONAL_ROOTS,
  TAILWIND_STATIC_UTILITIES,
  TAILWIND_THEME_NAMESPACES,
} from "../src/conversion/tailwind-utilities";
import {
  printUtilityTable,
  readUtilityTable,
  type UtilityTable,
} from "./support/tailwind-utility-table";

describe("the generated utility tables", () => {
  let installed: UtilityTable;
  beforeAll(async () => {
    installed = await readUtilityTable();
    // UPDATE_TAILWIND_UTILITIES=1 writes the file from the installed package.
    if (process.env.UPDATE_TAILWIND_UTILITIES === "1") {
      writeFileSync(
        path.join(__dirname, "../src/conversion/tailwind-utilities.ts"),
        printUtilityTable(installed),
      );
    }
  });

  it("list every plain static utility of the installed tailwindcss with its declarations", () => {
    expect(TAILWIND_STATIC_UTILITIES).toEqual(installed.statics);
  });

  it("list every single-property functional root of the installed tailwindcss with its named values", () => {
    expect(TAILWIND_FUNCTIONAL_ROOTS).toEqual(installed.roots);
  });

  it("list every theme namespace of the installed tailwindcss with the roots that refer to its variables", () => {
    expect(TAILWIND_THEME_NAMESPACES).toEqual(installed.namespaces);
  });
});
