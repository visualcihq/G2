// Turns the SVG snapshots the integration tests write into PNGs, for VisualCI.
//
//   node scripts/visualci/render.mjs <snapshots-dir> <out-dir>
//
// Each <dir>/<name>.svg becomes <out-dir>/<dir>/<name>.png, drawn by Chromium at
// the SVG's own size on a white background. The -actual.svg files a failing
// test leaves behind are skipped. Needs the `playwright` package and a Chromium.
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { chromium } from "playwright";

const [src, out] = process.argv.slice(2);
const files = [];
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".svg") && !e.name.endsWith("-actual.svg")) files.push(p);
  }
})(src);
files.sort();
console.log(`${files.length} SVG snapshots`);

const browser = await chromium.launch({ args: ["--font-render-hinting=none", "--disable-lcd-text", "--force-color-profile=srgb"] });
const context = await browser.newContext({ deviceScaleFactor: 1 });
let failed = 0;
const queue = [...files];
async function worker() {
  const page = await context.newPage();
  for (let f; (f = queue.shift()); ) {
    try {
      const svg = readFileSync(f, "utf8");
      await page.setContent(
        `<!doctype html><html><body style="margin:0;background:#fff">${svg}</body></html>`,
        { waitUntil: "load" },
      );
      const box = await page.locator("svg").first().boundingBox();
      if (!box || box.width < 1 || box.height < 1) throw new Error("empty SVG");
      const png = await page.screenshot({
        clip: { x: 0, y: 0, width: Math.ceil(box.width), height: Math.ceil(box.height) },
        animations: "disabled",
      });
      const dest = join(out, relative(src, f)).replace(/\.svg$/, ".png");
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, png);
    } catch (e) {
      failed++;
      console.log(`failed: ${f}: ${String(e).split("\n")[0]}`);
    }
  }
  await page.close();
}
await Promise.all(Array.from({ length: 4 }, worker));
await browser.close();
console.log(`done: ${files.length - failed} PNGs, ${failed} failed`);
