import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const distDir = path.join(root, "dist");
const gasDir = path.join(root, "gas");

let html = await readFile(path.join(distDir, "index.html"), "utf8");

html = await inlineStyles(html);
html = await inlineScripts(html);

html = html
  .replace(/<title>.*?<\/title>/, "<title>Zync - Dashboard Keuangan</title>")
  .replace(/crossorigin/g, "");

await mkdir(gasDir, { recursive: true });
await writeFile(path.join(gasDir, "App.html"), html, "utf8");

console.log("Created gas/App.html");

async function inlineStyles(input) {
  const pattern = /<link rel="stylesheet" crossorigin href="([^"]+)">/g;
  let output = input;
  const matches = [...input.matchAll(pattern)];

  for (const match of matches) {
    const href = match[1].replace(/^\//, "");
    const css = await readFile(path.join(distDir, href), "utf8");
    output = output.replace(match[0], () => `<style>\n${css}\n</style>`);
  }

  return output;
}

async function inlineScripts(input) {
  const pattern = /<script type="module" crossorigin src="([^"]+)"><\/script>/g;
  let output = input;
  const matches = [...input.matchAll(pattern)];

  for (const match of matches) {
    const src = match[1].replace(/^\//, "");
    const js = await readFile(path.join(distDir, src), "utf8");
    output = output.replace(match[0], () => `<script type="module">\n${js}\n</script>`);
  }

  return output;
}
