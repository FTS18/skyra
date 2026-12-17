import baseConfig from "@skyra/config/eslint";

export default [
  ...baseConfig,
  {
    files: ["src/**/*.test.ts"],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: ["./tsconfig.test.json"],
        tsconfigRootDir: import.meta.dirname
      }
    }
  }
];
