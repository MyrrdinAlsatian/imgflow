import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { basename, dirname, extname, join, relative, resolve } from "node:path";

const defaults = {
  componentAttribute: "data-component-id",
  commentPrefix: "",
  includeCommented: true,
  tags: ["section", "article"],
  excludeComments: ["Main Content"],
};

const voidTags = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

function parseArguments(args) {
  const options = {};

  for (let index = 0; index < args.length; index += 2) {
    const option = args[index];

    if (!["--input", "--output", "--config", "--file-name"].includes(option)) {
      throw new Error(`Unknown option: ${option}`);
    }

    if (!args[index + 1] || args[index + 1].startsWith("--") || options[option]) {
      throw new Error(`Expected one value for ${option}.`);
    }

    options[option] = args[index + 1];
  }

  if (!options["--input"] || !options["--output"]) {
    throw new Error("Options --input and --output are required. Use --help for usage.");
  }

  if (options["--file-name"] && basename(options["--file-name"]) !== options["--file-name"]) {
    throw new Error("--file-name must be a filename, not a path.");
  }

  return options;
}

function readConfig(value) {
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error("Configuration must be a JSON object.");
  }

  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(defaults, key)) throw new Error(`Unknown configuration option: ${key}`);
  }

  const config = { ...defaults, ...value };
  const isString = (item) => item?.constructor === String;
  const isName = (name) => isString(name) && /^[a-z][a-z0-9:_-]*$/i.test(name);

  if (config.componentAttribute !== null && !isName(config.componentAttribute)) {
    throw new Error("componentAttribute must be an HTML attribute name or null.");
  }

  if (!isString(config.commentPrefix) || config.includeCommented?.constructor !== Boolean) {
    throw new Error("commentPrefix must be a string and includeCommented must be a boolean.");
  }

  if (!Array.isArray(config.tags) || !config.tags.every(isName)) {
    throw new Error("tags must be an array of HTML tag names.");
  }

  if (!Array.isArray(config.excludeComments) || !config.excludeComments.every(isString)) {
    throw new Error("excludeComments must be an array of strings.");
  }

  return { ...config, tags: config.tags.map((tag) => tag.toLowerCase()) };
}

function slug(value) {
  return (
    value
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "component"
  );
}

function tagEnd(source, start) {
  let quote = "";

  for (let index = start; index < source.length; index++) {
    const character = source[index];

    if (quote && character === quote) quote = "";
    else if (!quote && (character === '"' || character === "'")) quote = character;
    else if (!quote && character === ">") return index + 1;
  }

  throw new Error(`Unterminated HTML tag at offset ${start}.`);
}

function attributes(text) {
  const result = new Map();
  const pattern = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`=<>]+)))?/g;

  for (const match of text.matchAll(pattern)) {
    result.set(match[1].toLowerCase(), match[2] ?? match[3] ?? match[4] ?? "");
  }

  return result;
}

function extract(source, config) {
  const stack = [];
  const components = [];
  let pendingComment = null;
  let position = 0;

  while (position < source.length) {
    const current = stack.at(-1);

    if (current && ["script", "style", "textarea", "title"].includes(current.tag)) {
      const closing = new RegExp(`</${current.tag}\\s*>`, "ig");
      closing.lastIndex = position;
      const match = closing.exec(source);

      if (!match) throw new Error(`Unclosed ${current.tag} element.`);
      position = match.index;
    }

    const start = source.indexOf("<", position);

    if (start < 0) break;

    if (source.slice(position, start).trim()) pendingComment = null;

    if (source.startsWith("<!--", start)) {
      const end = source.indexOf("-->", start + 4);

      if (end < 0) throw new Error(`Unterminated HTML comment at offset ${start}.`);
      pendingComment = source.slice(start + 4, end).trim();
      position = end + 3;
      continue;
    }

    if (!/^<\/?[a-zA-Z]|^<!|^<\?/.test(source.slice(start, start + 3))) {
      pendingComment = null;
      position = start + 1;
      continue;
    }

    const end = tagEnd(source, start);
    const text = source.slice(start, end);

    if (/^<!|^<\?/.test(text)) {
      pendingComment = null;
      position = end;
      continue;
    }

    const match = /^<\s*(\/?)\s*([a-zA-Z][\w:-]*)/.exec(text);
    const tag = match[2].toLowerCase();

    if (match[1]) {
      const element = stack.pop();

      if (!element || element.tag !== tag) {
        throw new Error(
          `Unexpected closing tag </${tag}> at offset ${start}. Explicit closing tags are required.`,
        );
      }

      if (element.label)
        components.push({
          start: element.start,
          label: element.label,
          html: source.slice(element.start, end),
        });
      pendingComment = null;
      position = end;
      continue;
    }

    const attrs = attributes(text.slice(match[0].length, -1).replace(/\/$/, ""));

    const identifier =
      config.componentAttribute && attrs.get(config.componentAttribute.toLowerCase());

    const comment =
      pendingComment &&
      config.includeCommented &&
      pendingComment.startsWith(config.commentPrefix) &&
      !config.excludeComments.includes(pendingComment)
        ? pendingComment.slice(config.commentPrefix.length).trim()
        : null;

    const label =
      identifier || comment || (config.tags.includes(tag) ? attrs.get("aria-label") || tag : null);

    pendingComment = null;

    if (voidTags.has(tag) || /\/\s*>$/.test(text)) {
      if (label) components.push({ start, label, html: text });
    } else {
      stack.push({ tag, start, label });
    }

    position = end;
  }

  if (stack.length) throw new Error(`Unclosed HTML element <${stack.at(-1).tag}>.`);

  return components.sort((left, right) => left.start - right.start);
}

async function findFiles(path, fileName) {
  const info = await stat(path);

  if (info.isFile()) {
    if (extname(path).toLowerCase() !== ".html")
      throw new Error("Input file must have an .html extension.");

    return [path];
  }

  if (!info.isDirectory()) throw new Error("Input must be an HTML file or a directory.");
  const files = [];

  for (const entry of (await readdir(path, { withFileTypes: true })).sort((left, right) =>
    left.name.localeCompare(right.name),
  )) {
    const child = join(path, entry.name);

    if (entry.isDirectory()) files.push(...(await findFiles(child, fileName)));
    else if (
      entry.isFile() &&
      extname(entry.name).toLowerCase() === ".html" &&
      (!fileName || entry.name === fileName)
    )
      files.push(child);
  }

  return files;
}

async function main() {
  if (process.argv.length === 3 && process.argv[2] === "--help") {
    console.log(
      "Usage: node scripts/extract-components.mjs --input <file-or-directory> --output <new-directory> [--config <json-file>] [--file-name <name.html>]",
    );

    return;
  }

  const options = parseArguments(process.argv.slice(2));

  const config = readConfig(
    options["--config"] ? JSON.parse(await readFile(options["--config"], "utf8")) : {},
  );

  const input = resolve(options["--input"]);
  const output = resolve(options["--output"]);
  const files = await findFiles(input, options["--file-name"]);

  if (!files.length) throw new Error("No HTML files found.");
  const inputIsDirectory = (await stat(input)).isDirectory();
  const results = [];

  for (const file of files) {
    try {
      const components = extract(await readFile(file, "utf8"), config);
      results.push({ file, components });
    } catch (error) {
      throw new Error(`Cannot extract ${file}: ${error.message}`);
    }
  }

  await mkdir(dirname(output), { recursive: true });
  await mkdir(output);

  const index = [
    "# Composants extraits",
    "",
    "Fragments HTML issus des maquettes. Les styles, ressources et scripts restent dans les sources.",
    "",
  ];

  let total = 0;

  for (const [screenIndex, result] of results.entries()) {
    const name = inputIsDirectory ? relative(input, result.file) : basename(result.file);
    const directory = `${String(screenIndex + 1).padStart(3, "0")}-${slug(name.replace(/\.html$/i, ""))}`;
    await mkdir(join(output, directory));
    index.push(`## ${name.replace(/[\r\n]/g, " ")}`, "");

    for (const [componentIndex, component] of result.components.entries()) {
      const filename = `${String(componentIndex + 1).padStart(3, "0")}-${slug(component.label)}.html`;
      await writeFile(join(output, directory, filename), `${component.html}\n`, { flag: "wx" });
      index.push(`- [${component.label.replace(/[[\]\\\r\n]/g, " ")}](${directory}/${filename})`);
      total++;
    }

    index.push("");
  }

  await writeFile(join(output, "README.md"), index.join("\n"), { flag: "wx" });
  console.log(`Extracted ${total} components from ${results.length} HTML files into ${output}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
