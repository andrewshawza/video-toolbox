// UI smoke test: node tests/e2e/smoke.mjs <fixture-dir> <screenshot-dir>
// fixture-dir needs probe.json (ffprobe JSON). The video itself must be at
// dist/__fixture/preview.webm, served by `npx vite preview --port 4173`
// (the preview server supports range requests, which seeking needs).
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Uses the machine's Playwright (set NODE_PATH to its global node_modules).
const { chromium } = createRequire(import.meta.url)("playwright");

const [fixtures, shots] = process.argv.slice(2);
const probe = readFileSync(join(fixtures, "probe.json"), "utf8");
const mock = readFileSync(new URL("./tauri-mock.js", import.meta.url), "utf8");

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, deviceScaleFactor: 2 });
const errors = [];
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text()}`));
await page.addInitScript(`window.__FIXTURE_PROBE__ = ${JSON.stringify(probe)};\n${mock}`);

const step = async (name, fn) => {
  await fn();
  console.log("✓", name);
};

await page.goto("http://localhost:4173/");
await step("empty state", async () => {
  await page.getByText("Drop a video here").waitFor();
  await page.screenshot({ path: join(shots, "1-empty.png") });
});

await step("open file", async () => {
  await page.getByRole("button", { name: "Open video…" }).click();
  await page.getByText("Holiday in Cape Town.mp4").first().waitFor();
  await page.waitForFunction(() => document.querySelector("video")?.readyState >= 2);
});

const seek = async (fraction) => {
  const bar = await page.getByRole("slider", { name: "Timeline" }).boundingBox();
  await page.mouse.click(bar.x + bar.width * fraction, bar.y + bar.height / 2);
  await page.waitForTimeout(150);
};

await step("first clip via keyboard (I/O/Enter)", async () => {
  await seek(0.175); // 3.5 s of 20 s
  await page.keyboard.press("i");
  await seek(0.375);
  await page.keyboard.press("o");
  await page.getByText(/Fast mode will start this clip at 00:00:02.000/).waitFor();
  await page.screenshot({ path: join(shots, "2-in-out.png") });
  await page.keyboard.press("Enter");
  await page.getByText("Clips (1)").waitFor();
});

await step("second clip via time blocks (each block commits as you type)", async () => {
  await page.getByLabel("IN seconds").click();
  await page.keyboard.type("12"); // fills seconds, jumps to milliseconds
  await page.getByLabel("OUT seconds").click();
  await page.keyboard.type("16500"); // 16 s, then 500 ms
  // Moving away must not reset anything (the reported bug).
  await page.mouse.click(5, 300);
  const v = async (l) => page.getByLabel(l).inputValue();
  const got = [await v("IN seconds"), await v("IN milliseconds"), await v("OUT seconds"), await v("OUT milliseconds")];
  if (got.join() !== "12,000,16,500") throw new Error(`blocks reset or wrong: ${got}`);
  await page.getByRole("button", { name: /Add clip/ }).click();
  await page.getByText("Clips (2)").waitFor();
});

await step("arrow keys and clamping on blocks", async () => {
  await page.getByLabel("IN seconds").click();
  await page.keyboard.type("59");
  await page.getByLabel("IN seconds").focus();
  await page.keyboard.press("ArrowUp"); // 59 s + 1 would pass the 20 s duration: clamps
  const s = await page.getByLabel("IN seconds").inputValue();
  if (s !== "20") throw new Error(`expected clamp to 20, got ${s}`);
  await page.keyboard.press("Shift+ArrowDown"); // -10 s
  if ((await page.getByLabel("IN seconds").inputValue()) !== "10") throw new Error("shift+down did not subtract 10");
});

await step("drag the IN marker; Shift-drag is fine-grained", async () => {
  const marker = page.locator(".tl-marker.in");
  const box = await marker.boundingBox();
  const sx = box.x + box.width / 2, sy = box.y + box.height / 2;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + 100, sy, { steps: 5 });
  await page.mouse.up();
  const coarse = await page.evaluate(() => document.querySelector(".tl-marker.in").getAttribute("title"));
  await page.screenshot({ path: join(shots, "5-drag-in.png") });
  const box2 = await marker.boundingBox();
  await page.mouse.move(box2.x + box2.width / 2, sy);
  await page.keyboard.down("Shift");
  await page.mouse.down();
  await page.mouse.move(box2.x + box2.width / 2 + 100, sy, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  const fine = await page.evaluate(() => document.querySelector(".tl-marker.in").getAttribute("title"));
  const t = (title) => title.match(/(\d\d):(\d\d):(\d\d)\.(\d{3})/).slice(1).map(Number).reduce((a, n, i) => (i < 3 ? a * 60 + n : a + n / 1000), 0);
  const d1 = t(coarse) - 10, d2 = t(fine) - t(coarse);
  if (!(d1 > 1) || !(d2 > 0) || !(d2 < d1 / 5)) throw new Error(`drag deltas coarse=${d1} fine=${d2}`);
  console.log(`   coarse drag +${d1.toFixed(3)} s, Shift drag +${d2.toFixed(3)} s`);
});

await step("zoom to IN–OUT and down to millisecond ticks", async () => {
  await page.getByLabel("OUT seconds").click();
  await page.keyboard.type("14");
  await page.getByRole("button", { name: "Zoom to IN–OUT" }).click();
  const bar = await page.getByRole("slider", { name: "Timeline" }).boundingBox();
  for (let i = 0; i < 12; i++) {
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
    await page.mouse.wheel(0, -300);
  }
  await page.waitForTimeout(200);
  const labels = await page.locator(".tl-labels span").allInnerTexts();
  if (!labels.some((l) => /\.\d{2,3}$/.test(l))) throw new Error(`no ms labels: ${labels}`);
  const scale = await page.locator(".tl-scale").innerText();
  console.log(`   ${scale} · labels ${labels.slice(0, 3).join(", ")}`);
  await page.screenshot({ path: join(shots, "6-zoomed.png") });
  await page.getByRole("button", { name: "Fit" }).click();
  await page.getByRole("button", { name: "Clear" }).click();
});

await step("export two clips, queue completes", async () => {
  await page.getByRole("button", { name: "Export 2 clips" }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(shots, "3-exporting.png") });
  await page.getByRole("button", { name: "Show in Finder" }).nth(1).waitFor({ timeout: 10000 });
});

await step("args sent to FFmpeg are correct", async () => {
  const runs = await page.evaluate(() => window.__calls__.filter((c) => c.cmd === "run_job").map((c) => c.args));
  if (runs.length !== 2) throw new Error(`expected 2 jobs, got ${runs.length}`);
  const [a, b] = runs;
  const at = (args, flag) => args[args.indexOf(flag) + 1];
  if (at(a.args, "-ss") !== "3.500" || at(a.args, "-t") !== "4.000") throw new Error(`clip 1 args ${a.args}`);
  if (at(b.args, "-ss") !== "12.000" || at(b.args, "-t") !== "4.500") throw new Error(`clip 2 args ${b.args}`);
  if (a.output !== "/Users/andrew/Movies/Holiday in Cape Town_00m03s-00m07s.mp4") throw new Error(`output ${a.output}`);
});

await step("join in precise mode", async () => {
  await page.getByText("Precise", { exact: true }).click();
  await page.getByLabel("Join clips into one file").check();
  await page.getByRole("button", { name: "Export 1 joined file" }).click();
  await page.getByText("Holiday in Cape Town_trimmed.mp4").waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(shots, "4-precise-join.png") });
});

const runArgs = () => page.evaluate(() => window.__calls__.filter((c) => c.cmd === "run_job").map((c) => c.args));
const tab = (name) => page.getByRole("tab", { name }).click();

await step("S saves the current frame", async () => {
  await page.getByRole("button", { name: "Clear finished" }).click();
  await seek(0.5);
  await page.mouse.click(5, 300);
  const before = (await runArgs()).length;
  await page.keyboard.press("s");
  await page.waitForTimeout(800);
  const last = (await runArgs()).at(-1);
  if ((await runArgs()).length !== before + 1 || !/_frame_00m10s\d{3}\.png$/.test(last.output)) throw new Error(`snapshot ${last?.output}`);
});

await step("quick split fills the clip list", async () => {
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Split into" }).click();
  await page.getByText("Clips (2)").waitFor();
  await page.getByLabel("Split every seconds").fill("5");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Split every" }).click();
  await page.getByText("Clips (4)").waitFor();
  await page.screenshot({ path: join(shots, "7-quick-split.png") });
});

for (const [name, file] of [["Shots", "8-shots"], ["Sheet", "9-sheet"], ["Audio", "11-audio"], ["Subs", "12-subs"], ["GIF", "13-gif"]]) {
  await step(`${name} tab renders`, async () => {
    await tab(name);
    await page.waitForTimeout(100);
    await page.screenshot({ path: join(shots, `${file}.png`) });
  });
}

await step("contact sheet job", async () => {
  await tab("Sheet");
  await page.getByRole("button", { name: "Create contact sheet" }).click();
  await page.waitForTimeout(400);
  const last = (await runArgs()).at(-1);
  if (!last.args.some((a) => a.includes("tile=")) || !/_contact-sheet\.jpg$/.test(last.output)) throw new Error(`sheet ${last.output} ${last.args.join(" ")}`);
});

await step("convert: detect bars, 720p, two-pass target size", async () => {
  await tab("Convert");
  await page.getByLabel("Output size").selectOption({ label: "720p" });
  await page.getByRole("button", { name: "Detect black bars" }).click();
  await page.getByText("Found bars: keeping 640×272.").waitFor();
  await page.locator(".row-field", { hasText: "Target size" }).getByRole("checkbox").check();
  await page.screenshot({ path: join(shots, "10-convert.png") });
  const before = (await runArgs()).length;
  await page.getByRole("button", { name: "Convert", exact: true }).click();
  await page.getByText(/pass 2 of 2/).first().waitFor();
  await page.waitForFunction((n) => window.__calls__.filter((c) => c.cmd === "run_job").length >= n + 2, before, { timeout: 15000 });
  const [p1, p2] = (await runArgs()).slice(before);
  const has = (a, s) => a.args.join(" ").includes(s);
  if (!has(p1, "-pass 1") || !has(p2, "-pass 2") || !has(p2, "crop=640:272:0:44") || !/_720p_16MB\.mp4$/.test(p2.output))
    throw new Error(`convert ${p2.output} ${p2.args.join(" ")}`);
});

await step("subtitles: burn from a file", async () => {
  await tab("Subs");
  await page.getByRole("button", { name: /Choose \.srt/ }).click();
  await page.getByText("Holiday.srt").first().waitFor();
  const before = (await runArgs()).length;
  await page.getByRole("button", { name: "Burn in subtitles" }).click();
  await page.waitForFunction((n) => window.__calls__.filter((c) => c.cmd === "run_job").length > n, before, { timeout: 15000 });
  const last = (await runArgs()).at(-1);
  if (!last.args.join(" ").includes("subtitles=filename='/cache/burn-")) throw new Error(`burn ${last.args.join(" ")}`);
  await page.screenshot({ path: join(shots, "14-jobs.png") });
});

await browser.close();
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log("No console errors.");
