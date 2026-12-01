import { build } from "vite";

await build({
  configFile: false,
  ssr: { noExternal: true },
  build: {
    ssr: "src/ui/app/index.ts",
    target: "node24",
    outDir: "dist/ui/app",
    emptyOutDir: false,
    license: { fileName: "licenses.md" },
    rolldownOptions: { output: { entryFileNames: "index.js" } },
  },
});
