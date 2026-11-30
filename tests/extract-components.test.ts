import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, expect, test } from "vitest";

const execute = promisify(execFile);
const script = resolve("scripts/extract-components.mjs");
let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "pixelflow-components-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 3 });
});

test("extracts marked, commented and semantic components without altering source HTML", async () => {
  const input = join(root, "mockup.html");
  const output = join(root, "components");
  const source = `<main><!-- Header --><header><span>Title</span></header><section aria-label="Metrics"><button data-component-id="run">Go</button></section></main>`;

  await writeFile(input, source);
  await execute(process.execPath, [script, "--input", input, "--output", output]);

  const folders = (await readdir(output)).filter((name) => name !== "README.md");

  expect(folders).toHaveLength(1);
  const directory = join(output, folders[0]!);
  const fragments = await Promise.all(
    (await readdir(directory)).map((file) => readFile(join(directory, file), "utf8")),
  );

  expect(fragments).toHaveLength(3);
  expect(fragments).toContain('<button data-component-id="run">Go</button>\n');
  expect(fragments.every((fragment) => source.includes(fragment.trim()))).toBe(true);
  expect(await readFile(join(output, "README.md"), "utf8")).toContain("mockup.html");
});

test("uses configured attributes, comment prefixes and tags", async () => {
  const input = join(root, "mockup.html");
  const output = join(root, "components");
  const config = join(root, "config.json");

  await writeFile(input, '<main><!-- ignored --><aside>Ignore</aside><!-- PART: Menu --><nav>Menu</nav><div data-block="card">Card</div><article>Not selected</article><footer>Footer</footer></main>');
  await writeFile(config, JSON.stringify({ componentAttribute: "data-block", commentPrefix: "PART:", tags: ["footer"] }));
  await execute(process.execPath, [script, "--input", input, "--output", output, "--config", config]);

  const directory = join(output, (await readdir(output)).find((name) => name !== "README.md")!);
  const files = await readdir(directory);

  expect(files).toHaveLength(3);
  expect(files.some((name) => name.includes("menu"))).toBe(true);
  expect(files.some((name) => name.includes("card"))).toBe(true);
  expect(files.some((name) => name.includes("footer"))).toBe(true);
});

test("handles nesting, quoted delimiters, void elements and raw script content", async () => {
  const input = join(root, "mockup.html");
  const output = join(root, "components");
  const source = '<html><head><script>if (a < b) { value = "<div>"; }</script></head><body><!-- Card --><div title="a > b"><img src="test.png"><div><span>Nested</span></div></div></body></html>';

  await writeFile(input, source);
  await execute(process.execPath, [script, "--input", input, "--output", output]);

  const directory = join(output, (await readdir(output)).find((name) => name !== "README.md")!);
  const files = await readdir(directory);

  expect(files).toHaveLength(1);
  expect(await readFile(join(directory, files[0]!), "utf8")).toBe('<div title="a > b"><img src="test.png"><div><span>Nested</span></div></div>\n');
});

test("rejects malformed input and invalid configuration before creating output", async () => {
  const input = join(root, "mockup.html");
  const output = join(root, "components");
  const config = join(root, "config.json");

  await writeFile(input, "<main><article></main>");
  await expect(execute(process.execPath, [script, "--input", input, "--output", output])).rejects.toThrow("Unexpected closing tag");
  await writeFile(config, JSON.stringify({ tags: "section" }));
  await expect(execute(process.execPath, [script, "--input", input, "--output", output, "--config", config])).rejects.toThrow("tags must be an array");
  expect(await readdir(root)).toEqual(expect.not.arrayContaining(["components"]));
});

test("never overwrites an existing output directory", async () => {
  const input = join(root, "mockup.html");
  const output = join(root, "components");

  await writeFile(input, "<section>Content</section>");
  await mkdir(output);
  await writeFile(join(output, "keep.txt"), "original");
  await expect(execute(process.execPath, [script, "--input", input, "--output", output])).rejects.toThrow();
  expect(await readFile(join(output, "keep.txt"), "utf8")).toBe("original");
});

test("extracts every existing mockup when filtering by filename", async () => {
  const output = join(root, "components");

  await execute(process.execPath, [script, "--input", resolve("docs/maquette"), "--output", output, "--file-name", "code.html"]);

  const folders = (await readdir(output)).filter((name) => name !== "README.md");

  expect(folders).toHaveLength(9);
  expect(await readFile(join(output, "README.md"), "utf8")).toContain("data");
});