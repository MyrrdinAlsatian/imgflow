import { copyFile, mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";

async function copyTemplates(source, destination) {
  await mkdir(destination, { recursive: true });

  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = join(source, entry.name);
    const to = join(destination, entry.name);

    if (entry.isDirectory()) {
      await copyTemplates(from, to);
    } else if (entry.isFile() && entry.name.endsWith(".edge")) {
      await copyFile(from, to);
    }
  }
}

await mkdir("dist/ui", { recursive: true });

await copyFile("node_modules/htmx.org/dist/htmx.min.js", "dist/ui/htmx.min.js");

await copyTemplates("src/ui/shared", "dist/ui/shared");

await copyTemplates("src/ui/entities", "dist/ui/entities");

await copyTemplates("src/ui/pages", "dist/ui/pages");
