import parser from "@babel/eslint-parser";
import hooks from "eslint-plugin-react-hooks";

export default ["ts", "tsx"].map((ext) => ({
  files: [`{src,server,shared,e2e}/**/*.${ext}`],
  languageOptions: {
    parser,
    parserOptions: {
      requireConfigFile: false,
      babelOptions: { plugins: ["@babel/plugin-syntax-typescript"], parserOpts: { plugins: ext === "tsx" ? ["jsx"] : [] } },
    },
  },
  plugins: { "react-hooks": hooks },
  rules: {
    "react-hooks/rules-of-hooks": "error",
    "react-hooks/exhaustive-deps": "warn",
    "no-duplicate-case": "error",
    "no-unreachable": "error",
  },
}));
