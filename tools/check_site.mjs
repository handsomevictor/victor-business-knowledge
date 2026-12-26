// 用真实的浏览器检查生成的网站：脚本错误，第三方请求，坏链接，页面宽度，单列，固定的文字，来源弹窗，搜索，关闭 JavaScript。
// 用法：node tools/check_site.mjs [页面…] [--shots tmp/shots]。不写页面时检查全部，例如只检查一页：entities/rolex.html
// 检查测试网站时加 SITE_DIR=tmp/fixture。默认一次打开一页，需要更快时加 JOBS=3
// 浏览器：优先用 CHROME_PATH，没有时用本机 Playwright 已经下载的 Chromium。这个脚本不下载任何东西。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { serve } from "./preview.mjs";

/* 机器资源的红线（见 CLAUDE.md）：在有限制工具的机器上，没有从它运行就拒绝 */
if (!process.env.LITE && fs.existsSync("internal/tools/lite.sh")) { console.error("不能直接运行。用：sh internal/tools/lite.sh node tools/check_site.mjs …"); process.exit(1); }

const DIR = path.resolve(process.env.SITE_DIR || "site"), at = process.argv.indexOf("--shots"), shots = at > 0 ? process.argv[at + 1] : null, only = process.argv.slice(2).filter((a, i, l) => a.endsWith(".html") && l[i - 1] !== "--shots");
if (shots) fs.mkdirSync(shots, { recursive: true });
function browser() {
  const base = path.join(os.homedir(), ".cache/ms-playwright"), dirs = fs.existsSync(base) ? fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => b.split("-")[1] - a.split("-")[1]) : [];
  for (const p of [process.env.CHROME_PATH, chromium.executablePath(), ...dirs.flatMap((d) => ["chrome-linux-arm64", "chrome-linux64", "chrome-linux"].map((x) => path.join(base, d, x, "chrome")))]) if (p && fs.existsSync(p)) return p;
  console.error("找不到 Chromium。用 CHROME_PATH 指定它的位置。"); process.exit(1);
}
const pages = fs.readdirSync(DIR, { recursive: true }).filter((f) => f.endsWith(".html") && (!only.length || only.includes(f))).sort();
if (!pages.length) { console.error("没有找到要检查的页面"); process.exit(1); }
const srv = await serve(0), base = `http://127.0.0.1:${srv.address().port}/`, br = await chromium.launch({ executablePath: browser(), args: ["--disable-gpu", "--renderer-process-limit=2"] });
let bad = 0;
const fail = (p, m) => { bad++; console.log(`FAIL ${p}: ${m}`); };

/* 在页面里运行 */
const inspect = () => {
  const r = [], w = document.documentElement.clientWidth, t = document.body.innerText;
  if (document.documentElement.scrollWidth > w + 1) r.push(`页面比屏幕宽：${document.documentElement.scrollWidth} > ${w}`);
  if (!t.includes("内容只用于学习，不是投资建议。数据可能已经过时。")) r.push("缺少页尾的说明");
  if (/undefined|NaN|\[object|\{\{|\]\]|[\uE000\uE001]/.test(t)) r.push("页面里有没处理好的文字");
  document.querySelectorAll("main section").forEach((s) => { if (s.querySelector("table, .chain, figure, svg") && !s.querySelector(".how, figcaption")) r.push(`图或表没有说明：${s.querySelector("h2")?.textContent}`); });
  /* 每个数字都可以点击。货币和财年的缩写在第一次出现以前已经解释 */
  const walk = document.createTreeWalker(document.querySelector("main"), NodeFilter.SHOW_TEXT); let known = "";
  for (let n; (n = walk.nextNode());) {
    const e = n.parentElement, s = n.data; if (e.closest(".abbr")) { known += s; continue; }
    if (/\d\s*%|\d (亿|万)|\d{4} 年/.test(s) && !e.closest("[data-cite], #sources, .how, figcaption, .legend, .grid")) r.push(`数字不能点击：${s.trim().slice(0, 30)}`);
    for (const c of s.match(/\b(CHF|EUR|USD|GBP|JPY|HKD|CNY|SGD|INR|DKK|SEK|CAD|AUD|FY(?=\d))/g) ?? []) if (!known.includes(`${c} 是`)) r.push(`缩写没有先解释：${c}`);
  }
  /* 看得见的链接和按钮都有名称。SVG 里的链接没有 innerText */
  document.querySelectorAll("a[href], button").forEach((a) => { if (a.checkVisibility() && !a.getAttribute("aria-label") && !(a.innerText ?? a.textContent).trim()) r.push(`链接或按钮没有名称：${a.outerHTML.slice(0, 80)}`); });
  document.querySelectorAll("svg text[textLength]").forEach((t) => r.push(`关系图的名称被压扁：${t.textContent}`));
  document.querySelectorAll("section").forEach((s) => { if (s.textContent.includes("点击表头可以排序") && !s.querySelector("th button")) r.push("说明写可以排序，但是表头没有按钮"); });
  /* 单列：正文里的块不能并排 */
  const kids = [...document.querySelectorAll("main section, main .content > *")].filter((e) => e.getBoundingClientRect().height > 0);
  for (const e of kids) { const n = e.nextElementSibling; if (n && n.getBoundingClientRect().height > 0 && n.getBoundingClientRect().top < e.getBoundingClientRect().bottom - 2) r.push(`两个块并排：${e.textContent.trim().slice(0, 20)}`); }
  document.querySelectorAll('a[href^="#"]').forEach((a) => { if (!document.getElementById(a.hash.slice(1))) r.push(`坏链接 ${a.hash}`); });
  document.querySelectorAll('a[target="_blank"]').forEach((a) => { if (!a.rel.includes("noopener")) r.push(`外部链接没有 noopener：${a.href}`); });
  return [...new Set(r)];
};
async function check(p) {
  for (const name of ["desktop", "phone"]) {
    const phone = name === "phone", id = `${p} [${name}]`, ctx = await br.newContext({ viewport: { width: phone ? 390 : 1360, height: 900 }, hasTouch: phone }), pg = await ctx.newPage();
    if (phone) await pg.addInitScript(() => localStorage.setItem("theme", "light"));
    pg.on("console", (m) => { if (["error", "warning"].includes(m.type())) fail(id, "控制台：" + m.text().slice(0, 200)); });
    pg.on("pageerror", (e) => fail(id, "脚本错误：" + e.message));
    pg.on("request", (q) => { if (!q.url().startsWith(base) && !q.url().startsWith("data:")) fail(id, "第三方请求 " + q.url()); });
    pg.on("response", (s) => { if (s.status() >= 400) fail(id, `${s.status()} ${s.url()}`); });
    await pg.goto(base + p, { waitUntil: "load" });
    if ((await pg.evaluate(() => document.documentElement.dataset.theme)) !== (phone ? "light" : "dark")) fail(id, "颜色模式不对");
    for (const m of await pg.evaluate(inspect)) fail(id, m);
    if ((await ctx.cookies()).length) fail(id, "页面写了 cookie");
    for (const h of await pg.$$eval("a[href]", (a) => a.map((x) => x.getAttribute("href")).filter((x) => !/^(https?:|#)/.test(x)))) if (!fs.existsSync(path.join(DIR, path.dirname(p), h))) fail(id, `坏链接 ${h}`);
    if (p !== "index.html" && !(await pg.$('.topbar a[href$="index.html"].home'))) fail(id, "缺少返回主页的链接");
    const f = await pg.$("[data-cite]");
    if (f) {
      await f.click(); const t = await pg.innerText("#cite-box");
      for (const k of ["可信度", "验证的日期"]) if (!t.includes(k)) fail(id, `来源弹窗缺少“${k}”`);
      await pg.click("#cite-close");
    }
    const th = await pg.$("th button");
    /* 数值和时间的排序：data-v 从小到大 */
    const wrong = await pg.evaluate(() => { const out = []; document.querySelectorAll(".data-table").forEach((t) => [...t.querySelectorAll("th")].forEach((h, i) => { const b = h.querySelector("button"), v = () => [...t.querySelectorAll("tbody tr")].map((x) => x.cells[i].dataset.v); if (!b || v().some((x) => x === undefined || isNaN(x))) return; b.click(); const x = v().map(Number); if (x.some((y, k) => k && y < x[k - 1])) out.push(h.textContent); })); return out; });
    if (wrong.length) fail(id, `排序不对：${wrong}`);
    if (th) { await pg.evaluate(() => document.querySelectorAll("th").forEach((h) => h.removeAttribute("aria-sort"))); await th.click(); if (!(await pg.$('th[aria-sort="ascending"]'))) fail(id, "点击表头没有排序"); }
    if (p === "index.html") {
      const [first] = await pg.evaluate(() => window.SEARCH_INDEX);
      for (const q of [first[0], first[1]].filter(Boolean)) { await pg.fill("#q", q); if (!(await pg.$$eval("#hits a", (a) => a.map((x) => x.getAttribute("href")))).includes(first[4])) fail(id, `搜索“${q}”没有结果`); }
      await pg.fill("#q", "");
    }
    if (shots) await pg.screenshot({ path: path.join(shots, `${p.replace(/[/\\]/g, "-").replace(".html", "")}-${name}.png`), fullPage: true });
    await ctx.close();
  }
  const c2 = await br.newContext({ javaScriptEnabled: false }), q = await c2.newPage(); await q.goto(base + p);
  if ((await q.innerText("main")).trim().length < 30) fail(p, "关闭 JavaScript 后没有正文");
  await c2.close();
}
const todo = [...pages];
await Promise.all(Array.from({ length: Number(process.env.JOBS) || 1 }, async () => { while (todo.length) { const p = todo.shift(); await check(p).catch((e) => fail(p, e.message.slice(0, 200))); } }));
await br.close(); srv.close();
console.log(`检查了 ${pages.length} 页，${bad} 个问题`);
process.exit(bad ? 1 : 0);
