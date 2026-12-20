import baseConfig from "@skyra/config/eslint";

export default [
  { ignores: ["src/workers/wasm/**"] },
  ...baseConfig
];
