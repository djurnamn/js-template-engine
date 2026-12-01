// The workspace lint: the recommended JavaScript rules across every source
// file the project writes, typescript-eslint's recommended rules on the
// TypeScript and component files, plus each framework's own plugin for its
// component files (React hooks for `.tsx`, Vue for `.vue`, Svelte for
// `.svelte`). Formatting is Prettier's job, so the stylistic rules are
// switched off last.
import javascript from "@eslint/js";
import { defineConfig } from "eslint/config";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import svelte from "eslint-plugin-svelte";
import vue from "eslint-plugin-vue";
import globals from "globals";
import typescript from "typescript-eslint";

// A leading underscore marks a deliberate discard: a property pulled out of a
// rest spread so it is not forwarded, or a parameter kept for its position.
const UNUSED_VARIABLES = {
  argsIgnorePattern: "^_",
  varsIgnorePattern: "^_",
  caughtErrorsIgnorePattern: "^_",
  destructuredArrayIgnorePattern: "^_",
  ignoreRestSiblings: true,
};

export default defineConfig(
  {
    ignores: [
      "**/node_modules/",
      "**/dist/",
      "**/coverage/",
      "**/test-results/",
      "**/playwright-report/",
      // The engine's own output, compared byte for byte with what it renders.
      "packages/integration-tests/fixtures/**/expected/",
      // Generated sources: the preview's build input and static build.
      "**/.preview-generated/",
      "**/.preview-static/",
      // Scratch kits and builds the test suites write and remove.
      "packages/integration-tests/.*/",
      "packages/integration-tests/browser/.build/",
      "packages/scaffold-ui-kit/.test-build-*/",
      "packages/*/tests/.compiled/",
      "packages/*/tests/browser/.kit*/",
      // Example kits are their own projects, with their own dependencies.
      "examples/",
      // Agent worktrees, which are full copies of the repository.
      ".claude/",
    ],
  },
  javascript.configs.recommended,
  // The TypeScript rules stay off the plain `.mjs` sources (the add command
  // is JavaScript with JSDoc), which the JavaScript rules above cover.
  {
    files: ["**/*.{ts,tsx,mts,cts,vue,svelte}"],
    extends: [typescript.configs.recommended],
  },
  // Vue's rules read any object with a `props` key as a component, which a
  // template written as data has too, so they stay on the `.vue` files.
  { files: ["**/*.vue"], extends: [vue.configs["flat/essential"]] },
  svelte.configs["flat/recommended"],
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    rules: {
      "no-unused-vars": ["error", UNUSED_VARIABLES],
    },
  },
  {
    files: ["**/*.{ts,tsx,mts,cts,vue,svelte}"],
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", UNUSED_VARIABLES],
      // `interface Props extends OtherProps {}` names a public props type that
      // may grow members later.
      "@typescript-eslint/no-empty-object-type": [
        "error",
        { allowInterfaces: "with-single-extends" },
      ],
    },
  },
  {
    files: ["**/*.vue"],
    languageOptions: { parserOptions: { parser: typescript.parser } },
    rules: {
      // A kit's public component names are single words (`Field`, `Eager`),
      // the same name on every framework.
      "vue/multi-word-component-names": "off",
    },
  },
  {
    files: ["**/*.svelte", "**/*.svelte.ts"],
    languageOptions: { parserOptions: { parser: typescript.parser } },
  },
  {
    files: ["**/*.svelte"],
    rules: {
      // A component written with `export let` types its props, attributes
      // included, through an interface named `$$Props`, which Svelte reads.
      "@typescript-eslint/no-unused-vars": [
        "error",
        { ...UNUSED_VARIABLES, varsIgnorePattern: "^(_|\\$\\$Props$)" },
      ],
      // A bare read inside `$effect` (`$effect(() => { code; measure(); })`)
      // is how a Svelte effect subscribes to a value it does not otherwise use.
      "@typescript-eslint/no-unused-expressions": "off",
    },
  },
  {
    files: ["packages/testing/src/render/svelte-host.svelte"],
    rules: {
      // The test host's whole job is to mount the markup a test hands it as
      // a component's slot content.
      "svelte/no-at-html-tags": "off",
    },
  },
  {
    files: ["**/*.tsx"],
    plugins: { "react-hooks": reactHooks },
    // The two classic hook rules. The plugin's React Compiler rules are left
    // out: nothing here is compiled by the React Compiler, and those rules
    // judge compatibility with it.
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  prettier,
  svelte.configs["flat/prettier"],
);
