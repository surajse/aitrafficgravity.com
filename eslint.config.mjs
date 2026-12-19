import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default [
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      ".pnpm-store/**",
      "coverage/**",
      "**/*.tsbuildinfo",
      "**/*.d.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            "eslint.config.mjs",
            "vitest.config.ts",
            "apps/api/vitest.config.ts",
          ],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["packages/schemas/test/**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: "./packages/schemas/tsconfig.test.json",
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["packages/audit/test/**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: "./packages/audit/tsconfig.test.json",
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["packages/core/test/**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: "./packages/core/tsconfig.test.json",
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["packages/log-import/test/**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: "./packages/log-import/tsconfig.test.json",
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["cli/gravity/test/**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: "./cli/gravity/tsconfig.test.json",
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["tests/security/**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: "./tests/security/tsconfig.json",
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["apps/api/test/**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: "./apps/api/tsconfig.test.json",
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ["eslint.config.mjs"],
    ...tseslint.configs.disableTypeChecked,
  },
];
