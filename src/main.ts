import { runCli } from "./cli.ts";
import { createJobDashboard } from "./ui/app/index.ts";

const assets = import.meta.url.endsWith(".ts") ? "../dist/ui/" : "./ui/";

await runCli(
  createJobDashboard(new URL("./ui/", import.meta.url), new URL(assets, import.meta.url)),
);
