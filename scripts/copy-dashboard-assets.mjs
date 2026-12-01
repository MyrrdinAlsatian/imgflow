import { copyFile, cp, mkdir, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname } from "node:path";

const resolve = createRequire(import.meta.url).resolve;
const output = new URL("../dist/ui/", import.meta.url);

const source = new URL("../src/ui/", import.meta.url);

await mkdir(output, { recursive: true });

await Promise.all([
  copyFile(resolve("htmx.org/dist/htmx.min.js"), new URL("htmx.min.js", output)),
  copyFile(new URL("pages/job-dashboard/ui/dashboard.js", source), new URL("dashboard.js", output)),
  cp(source, output, {
    recursive: true,
    filter: async (path) => extname(path) === ".edge" || (await stat(path)).isDirectory(),
  }),
]);
