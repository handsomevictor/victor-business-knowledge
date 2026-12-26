// 从 data/ 和 content/ 生成 site/ 里的静态网站。先运行全部检查，有错误时不生成。
// 用法：node tools/build.mjs             本机预览版（没有通过检查的内容有提示条）
//       node tools/build.mjs --release   发布版（没有通过检查的 Entity 显示为“待补充”）
//       DATA_DIR=… CONTENT_DIR=… SITE_DIR=tmp/… node tools/build.mjs   只用于测试
import fs from "node:fs";
import path from "node:path";
import MarkdownIt from "markdown-it";
import { ROOT, ENTITY_TYPES, TIERS, SOURCE_TYPES, RELATIONS, TEXT_FIELDS, TOKEN, CURRENCIES, loadDb, isReviewed, formatValue, formatPeriod, rawValue, periodKey, valueRanks } from "./lib/data.mjs";
import { validate } from "./lib/validate.mjs";
import * as charts from "./lib/charts.mjs";

const RELEASE = process.argv.includes("--release");
const OUT = path.resolve(ROOT, process.env.SITE_DIR || "site");
if (OUT !== path.join(ROOT, "site") && !OUT.startsWith(path.join(ROOT, "tmp") + path.sep)) { console.error(`SITE_DIR 只能在 tmp/ 里：${OUT}`); process.exit(1); }
const SITE = "商业世界地图", REPO = "https://github.com/handsomevictor/victor-business-knowledge";

const db = loadDb({ dataDir: path.resolve(ROOT, process.env.DATA_DIR || "data"), contentDir: path.resolve(ROOT, process.env.CONTENT_DIR || "content") });
const errors = validate(db);
if (errors.length) { console.error(errors.map((e) => "错误 " + e).join("\n")); console.error(`共 ${errors.length} 个错误。没有生成网站。`); process.exit(1); }

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const md = new MarkdownIt({ html: false, linkify: false, typographer: false });

/* ---------- 哪些内容可以显示 ---------- */
const reviewed = new Map();
for (const id of db.entities.keys()) reviewed.set(`entity/${id}`, isReviewed(db, "entity", id));
for (const id of db.sectors.keys()) reviewed.set(`sector/${id}`, isReviewed(db, "sector", id));
const full = (e) => !e.status && (!RELEASE || reviewed.get(`entity/${e.id}`));
const active = (s) => s.status === "active" && (!RELEASE || reviewed.get(`sector/${s.id}`));
/* mention：没有入选的公司。只写名字，没有页面，没有链接，不进搜索 */
const entities = [...db.entities.values()].filter((e) => e.status !== "mention"), sectors = [...db.sectors.values()].sort((a, b) => a.order - b.order);
const relations = entities.filter(full).flatMap((e) => (e.relations ?? []).map((r) => (r.type === "owned_by" ? { from: r.target, to: e.id, rel: { ...r, type: "owns" } } : { from: e.id, to: r.target, rel: r })));

/* 每个 Fact 属于哪个 Entity 或 Sector。来源清单用它写清楚数字是谁的 */
const factOwner = new Map(); for (const o of [...entities, ...sectors]) for (const f of o.facts ?? []) factOwner.set(f, o.id);
const ownerName = (id) => db.entities.get(id)?.name_en ?? db.sectors.get(id).name_zh;

/* ---------- 一个页面的上下文：收集这一页用到的全部事实，放在页尾的来源清单里 ---------- */
class Page {
  constructor(self, up) { this.self = self; this.up = up; this.items = []; this.dates = []; }
  /* 登记一个事实，返回它在来源清单里的编号。同一个事实只登记一次 */
  cite(x, label, shown) {
    let i = this.items.findIndex((t) => t.x === x);
    if (i < 0) { this.items.push({ x, label, shown }); i = this.items.length - 1; if (x.verified_on) this.dates.push(x.verified_on); }
    return i + 1;
  }
  factLabel(f) { const own = factOwner.get(f); return `${own && own !== this.self ? `${ownerName(own)}，` : ""}${db.metrics[f.metric].name_zh}${f.segment ? `：${f.segment.name}` : ""}，${f.period}`; }
  relLabel(from, to, r) { return `${db.entities.get(from).name_en} ${RELATIONS[r.type === "brand_of" ? "owns" : r.type].out} ${db.entities.get(to).name_en}`; }
  raw(f) { return f.unit === "text" ? null : rawValue(f.value, f.unit); }
  tag(x) { return x.tier === "official" ? "" : `<span class="tier ${x.tier}">${TIERS[x.tier]}</span>`; }
  value(f, { period = false } = {}) {
    const shown = f.tier === "undisclosed" ? "未公开" : f.unit === "text" ? "陈述" : formatValue(f.value, f.unit);
    const n = this.cite(f, this.factLabel(f), this.raw(f));
    return `<a class="fact ${f.tier}" href="#c${n}" data-cite="c${n}">${esc(shown)}</a>${period ? `<span class="period">${esc(f.period)}</span>` : ""}${this.tag(f)}`;
  }
  /* 句子里一个事实的时间，点击以后看到同一个来源 */
  when(f) { const n = this.cite(f, this.factLabel(f), this.raw(f)); return `<a class="when" href="#c${n}" data-cite="c${n}">${esc(formatPeriod(f.period))}</a>`; }
  /* 文字后面的来源标记 */
  mark(x, label, shown) { const n = this.cite(x, label, shown); return `<a class="cite" href="#c${n}" data-cite="c${n}" aria-label="看来源">来源</a>${this.tag(x)}`; }
  /* 一个可以点击的数字，点击以后看到来源 */
  ref(x, label, shown, text) { const n = this.cite(x, label, shown); return `<a class="fact" href="#c${n}" data-cite="c${n}">${esc(text)}</a>`; }
  /* 矩阵里的圆点：表示“有”，点击以后看到来源 */
  dot(x, label, name) { const n = this.cite(x, label, null); return `<a class="dot-on" href="#c${n}" data-cite="c${n}" aria-label="${esc(name)}"></a>`; }
  /* 这一页用到的货币和财年。页面全部生成以后再算，放在第一个数字的前面 */
  abbr() {
    const xs = this.items.map((t) => t.x), words = xs.flatMap((x) => [x.segment?.name, x.tier === "undisclosed" ? "" : x.unit, x.period, x.note, x.basis, x.counter?.claim, ...[...(x.source_ids ?? []), ...(x.counter?.source_ids ?? [])].map((i) => db.sources.get(i).title)]).join(" "), codes = Object.keys(CURRENCIES).filter((c) => new RegExp(`\\b${c}(?![A-Za-z])`).test(words)), fy = (words.match(/FY(\d{4}|\d{2})(?!\d)/g) ?? []).map((x) => ({ x, y: x.length === 4 ? `20${x.slice(2)}` : x.slice(2) })).sort((a, b) => a.y - b.y || a.x.length - b.x.length).at(-1);
    const t = codes.map((c) => `${c} 是${CURRENCIES[c]}。`).join("") + (fy ? `FY 是财年（Financial Year）。财年是公司计算收入和利润时用的一年。它不一定从 1 月开始。${fy.x} 是在 ${fy.y} 年结束的财年。` : "") + (/\bH1\b/.test(words) ? "H1 是上半年（First Half），也就是一年或一个财年的前六个月。" : "") + (/\bCOSC\b/.test(words) ? "COSC 是瑞士官方精密计时检测机构（Contrôle Officiel Suisse des Chronomètres）。它检测机芯走得准不准。" : "");
    return t ? `<p class="how abbr">这一页的缩写：${t}</p>` : "";
  }
  link(id, text) { const e = db.entities.get(id); if (e.status === "mention") { this.plain = true; return `<span class="ent">${esc(text ?? e.name_en)}</span>`; } return `<a class="ent" href="${this.up}entities/${id}.html">${esc(text ?? e.name_en)}</a>`; }
  /* 把 [[…]] 和 {{…}} 换成链接。先用占位符，再做 Markdown */
  rich(s, inline = true) {
    const keep = [];
    const t = s.replace(TOKEN, (m, ent, text, owner, fact, time, code) => {
      let h;
      if (ent) h = this.link(ent, text);
      else if (fact) { const o = owner ?? this.self, f = (db.entities.get(o)?.facts ?? db.sectors.get(o)?.facts).find((x) => x.id === fact); h = time ? this.when(f) : f.unit === "text" && f.tier !== "undisclosed" ? this.rich(f.value) + this.mark(f, `${db.metrics[f.metric].name_zh}，${f.period}`) : this.value(f); }
      else h = `<code>${esc(code)}</code>`;
      keep.push(h); return `\uE000${keep.length - 1}\uE001`;
    });
    return (inline ? md.renderInline(t.trim()) : md.render(t)).replace(/\uE000(\d+)\uE001/g, (_, i) => keep[i]);
  }
  srcs(ids) { return ids.map((id) => { const s = db.sources.get(id); return `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>（${esc(s.publisher)}，${SOURCE_TYPES[s.type]}，${s.url.endsWith(".json") ? "打开的是数据文件，不是网页，" : ""}${s.published_on ? `发布于 ${esc(s.published_on)}` : "页面没有写发布日期"}）`; }).join("<br>"); }
  /* 页尾：这一页的全部来源。没有 JavaScript 时，点击数字会跳到这里 */
  sources() {
    if (!this.items.length) return "";
    return `<section id="sources"><h2>来源</h2><p class="how">这里列出这一页的全部事实。点击页面里的数字或“来源”，可以直接看到对应的一条。</p><details class="more"><summary>这一页的全部来源（${this.items.length} 条）</summary><ol class="cites">${this.items.map(({ x, label, shown }, i) => `<li id="c${i + 1}"><b>${esc(label)}</b>${shown ? `<span class="raw">${esc(shown)}</span>` : ""}<dl>
<dt>可信度</dt><dd><span class="tier ${x.tier}">${TIERS[x.tier]}</span>${x.author ? `估计的作者：${esc(x.author)}` : ""}</dd>
${x.source_ids?.length ? `<dt>来源</dt><dd>${this.srcs(x.source_ids)}</dd>` : ""}
${x.period ? `<dt>数据的时间</dt><dd>${esc(x.period)}</dd>` : ""}
${x.basis ? `<dt>口径</dt><dd>${esc(x.basis)}</dd>` : ""}
<dt>验证的日期</dt><dd>${esc(x.verified_on)}</dd>
${x.note ? `<dt>说明</dt><dd>${esc(x.note)}</dd>` : ""}
${x.counter ? `<dt>反对的说法</dt><dd><b>${esc(x.counter.party)}</b>：${esc(x.counter.claim)}<br>${this.srcs(x.counter.source_ids)}</dd>` : ""}
</dl></li>`).join("")}</ol></details></section>`;
  }
  verified() {
    if (!this.dates.length) return "";
    const d = [...this.dates].sort(), a = d[0], b = d.at(-1);
    return `<p class="verified">最后验证：${b}${a === b ? "" : `。最早的一项验证于 ${a}`}</p>`;
  }
}

/* ---------- 页面外壳 ---------- */
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'";
function shell({ title, up, body, crumbs = "", scripts = [] }) {
  return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${esc(title)}</title>
<link rel="icon" href="${up}assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${up}assets/style.css">
<script src="${up}assets/theme.js"></script>
${[...scripts, "app"].map((s) => `<script src="${up}assets/${s}.js" defer></script>`).join("\n")}
</head>
<body>
<header class="topbar"><a class="brand" href="${up}index.html">${SITE}</a>${crumbs ? `<a class="home" href="${up}index.html">返回主页</a>` : ""}<span class="spacer"></span><button class="icon-btn" id="theme" type="button" aria-label="切换浅色或深色"><svg viewBox="0 0 18 18" width="18" height="18"><circle cx="9" cy="9" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M9 2.5a6.5 6.5 0 0 1 0 13z" fill="currentColor"/></svg></button></header>
<main><article class="content">${crumbs ? `<nav class="crumbs" aria-label="位置">${crumbs}</nav>` : ""}${body}</article></main>
<footer class="foot"><p>内容只用于学习，不是投资建议。数据可能已经过时。</p><p>数据和文字：<a href="https://creativecommons.org/licenses/by/4.0/deed.zh-hans" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>。代码：MIT。<a href="${REPO}" target="_blank" rel="noopener noreferrer">全部数据和代码</a></p></footer>
<dialog id="cite-box" aria-label="来源"><div class="cite-body"></div><button class="btn" type="button" id="cite-close">关闭</button></dialog>
</body>
</html>
`;
}
const ABBR = "<!--abbr-->";
const draft = '<p class="draft">这一页还没有通过全部检查。它只在本机预览里出现。</p>';
const bilingual = (e) => `${esc(e.name_en)}${e.name_zh ? `<span class="zh">${esc(e.name_zh)}</span>` : ""}`;
/* 每个部分都有一段“怎样读”的说明 */
const section = (title, how, html) => (html ? `<section><h2>${title}</h2><p class="how">${how}</p>${html}</section>` : "");
const cell = (html, sort) => `<td${sort === undefined ? "" : ` data-v="${esc(sort)}"`}>${html}</td>`;
const table = (heads, rows, { filter = rows.length > 8 } = {}) => (rows.length ? `<div class="data-table">${filter ? '<input class="filter" type="search" placeholder="筛选这张表" aria-label="筛选这张表">' : ""}<div class="table-wrap"><table><thead><tr>${heads.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.join("")}</tr>`).join("")}</tbody></table></div></div>` : "");

/* 列很多的表：左右滑动时，第一列不动 */
const matrix = (heads, rows) => (rows.length ? `<div class="matrix">${table(heads, rows)}</div>` : "");

/* ---------- Entity 页 ---------- */
function entityPage(e) {
  const p = new Page(e.id, "../"), crumbs = `<a href="../index.html">主页</a>${e.sectors.map((s) => `<a href="../sectors/${s}.html">${esc(db.sectors.get(s).name_zh)}</a>`).join("")}`;
  const head = `<h1>${bilingual(e)}</h1><p class="kind">${ENTITY_TYPES[e.type]}</p>`;
  let body;
  if (!full(e)) body = `${head}<p class="stub">待补充。这个 Entity 的资料还没有写完。下面只有其他页面里提到它的关系。</p>${ABBR}`;
  else {
    const basics = [];
    if (e.hq) basics.push(["总部", e.hq.tier === "undisclosed" ? "未公开" : `${esc(db.countries[e.hq.country])}，${esc(e.hq.city)}`, e.hq]);
    if (e.founded) basics.push(["成立", e.founded.tier === "undisclosed" ? "未公开" : p.ref(e.founded, "成立", null, `${e.founded.year} 年`), e.founded]);
    if (e.listed) basics.push(["上市", e.listed.tier === "undisclosed" ? "未公开" : e.listed.is_listed ? `是，${esc(e.listed.exchange)}${e.listed.ticker ? `（股票代码 ${esc(e.listed.ticker)}）` : ""}` : "否", e.listed]);
    const stages = Object.entries(e.value_chain_stages ?? {}).map(([s, l]) => `${esc(db.sectors.get(s).name_zh)}：${l.map((g) => esc(db.sectors.get(s).stages.find((x) => x.id === g).name_zh)).join("，")}`).join("<br>");
    body = `${head}${reviewed.get(`entity/${e.id}`) ? "" : draft}<p class="lede">${p.rich(e.description.text)} ${p.mark(e.description, "描述")}</p>${ABBR}`
      + section("基本信息", `这张表列出${[e.hq && "总部", e.founded && "成立的年份", e.listed && "上市的情况", stages && "它在价值链里的环节"].filter(Boolean).join("、").replace(/、(?=[^、]*$)/, "和")}。${stages ? "价值链是一个产品从零件到顾客手里的全部步骤。" : ""}`, table(["项目", "内容", "来源"], [...basics.map(([k, v, x]) => [cell(k), cell(v), cell(p.mark(x, k))]), ...(stages ? [[cell("在价值链里的环节"), cell(stages), cell(e.business ? p.mark(e.business, "主营业务") : "")]] : [])]))
      + field(p, e, "business")
      + Object.entries(e.value_chain_stages ?? {}).map(([s, l]) => section(`在${esc(db.sectors.get(s).name_zh)}价值链里的位置`, "从上到下是从上游到下游。上游的公司卖东西给下游的公司。有颜色的环节是它参加的环节。一个公司参加多个环节时，叫作垂直整合。", charts.position(p, db.sectors.get(s), l))).join("")
      + field(p, e, "revenue_structure", "柱子越长，收入越多。点击柱子可以看来源。", charts.structure(p, e.facts ?? [], db.metrics, "revenue"))
      + field(p, e, "profit_source", "柱子越长，营业利润越多。向左的柱子表示亏损或费用。点击柱子可以看来源。", charts.structure(p, e.facts ?? [], db.metrics, "operating_profit"))
      + section("资助的金额", "这张图说明给出的钱用在哪里。柱子越长，给出的钱越多。点击数字可以看来源。", charts.structure(p, e.facts ?? [], db.metrics, "grants"))
      + section("历史走势", "一根柱子是一年。用它看这个数字是在上升还是在下降。点击柱子可以看这一年的来源。" + ((e.facts ?? []).some((f) => f.basis) ? "口径是计算一个数字的方法和范围。口径不同的数字不能直接比较。" : ""), charts.trend(p, e.facts ?? [], db.metrics))
      + section("总部和地区", (e.facts ?? []).some((f) => f.metric === "revenue" && f.segment?.dimension === "地区") ? "这张地图说明总部在哪里，以及收入来自哪些地区。" : "这张地图说明总部在哪里。", charts.map(p, e, db.places, "../"));
  }
  const tree = charts.tree(p, db, e.id, owning), ego = charts.graph(e.name_en, neighbours(e)), plain = "没有链接的名称是没有入选的公司：这个网站只给大的、重要的或者有特色的公司写页面。";
  body += section("控股树", "这张图从上到下是从所有者到它拥有的公司和品牌。百分比是股权，也就是拥有的股份的比例。控股是说所有者能控制它拥有的公司。能不能控制要看投票权，也就是在股东大会上投票的比例，不只看股权。少数股份是说所有者有一部分股份，但是不能控制这个公司。点击一组的名称可以展开或折叠。" + (p.plain ? plain : ""), tree);
  body += section("关系图", "中间是这一页介绍的公司或机构。周围是和它有直接关系的公司或机构" + (neighbours(e).some((g) => g.kind === "peer" && g.nodes.length) ? "，以及和它在同一个环节的其他公司" : "") + "。线的颜色表示关系的种类。" + (neighbours(e).some((g) => g.nodes.some((n) => !n.h)) ? "有页面的公司可以点击名称打开。灰色的名称是没有入选的公司，没有页面。" : "点击名称可以打开它的页面。"), ego);
  const rows = (group) => relations.filter((r) => RELATIONS[r.rel.type].group === group && (r.from === e.id || r.to === e.id)).map((r) => {
    const out = r.from === e.id, other = out ? r.to : r.from, R = RELATIONS[r.rel.type], shown = group === "ownership" ? charts.stake(r.rel) : null;
    const label = `${db.entities.get(r.from).name_en} ${R.out} ${db.entities.get(r.to).name_en}`, pct = (k, none) => (typeof r.rel[k] === "number" ? p.ref(r.rel, label, shown, `${r.rel[k]}%`) : none);
    const c = [cell(out ? R.out : R.in), cell(p.link(other)), cell(ENTITY_TYPES[db.entities.get(other).type])];
    if (group === "ownership") c.push(cell(r.rel.type === "brand_of" || r.rel.form ? "不适用" : pct("share_pct", "未公开"), r.rel.share_pct ?? -1), cell(pct("voting_pct", "—"), r.rel.voting_pct ?? -1), cell(r.rel.type === "owns" ? (r.rel.controlling ? "是" : "否") : "不适用"));
    c.push(cell(esc(r.rel.period), periodKey(r.rel.period)), cell(p.mark(r.rel, label, shown)));
    return c;
  });
  body += section("所有权", "这张表说明谁拥有它，以及它拥有谁。股权是拥有的股份的比例。投票权是在股东大会上投票的比例。两个比例可以不同。控股是说所有者能控制它拥有的公司。来源没有单独写投票权时，显示一条横线。" + (relations.some((r) => r.rel.form && r.from === e.id) ? "只是一个店名，不是单独的公司时，股权写“不适用”。" : "") + ((e.facts ?? []).some((f) => f.metric === "shareholding") ? "主要的股东写在“其他事实”里。" : ""), table(["关系", "对方", "类型", "股权", "投票权", "是否控股", "数据的时间", "来源"], rows("ownership")));
  body += section("上游和下游", "这张表列出合作的关系。上游卖东西给它。下游从它买东西，或者替它销售。" + (relations.some((r) => ["retails", "distributes"].includes(r.rel.type) && (r.from === e.id || r.to === e.id)) ? "所以品牌是零售商和分销商的上游。" : "") + (relations.some((r) => r.rel.type === "licenses" && (r.from === e.id || r.to === e.id)) ? "授权是品牌的所有者同意别的公司用这个品牌做产品。" : ""), table(["关系", "对方", "类型", "数据的时间", "来源"], rows("chain")));
  if (full(e)) {
    body += rivals(p, e);
    const nums = (e.facts ?? []).filter((f) => f.unit !== "text");
    if (nums.length) body += `<section><h2>全部数字</h2><p class="how">每一行是一个指标在一个时间的值。点击数字可以看来源。${nums.length > 1 ? "点击表头可以排序。按值排序时，单位相同的数字排在一起。" : ""}</p><details class="more"><summary>打开表格（${nums.length} 行）</summary>${factTable(p, nums)}</details></section>`;
    body += statements(p, e.facts);
  }
  body = (body + p.verified() + p.sources()).replace(ABBR, () => p.abbr());
  return shell({ title: `${e.name_en} · ${SITE}`, up: "../", crumbs, body });
}
/* 一段文字，加上和它有关的图 */
function field(p, e, k, how = "", chart = "") {
  if (!e[k]) return "";
  return `<section><h2>${TEXT_FIELDS[k]}</h2><p>${e[k].tier === "undisclosed" ? "未公开。" : p.rich(e[k].text)} ${p.mark(e[k], TEXT_FIELDS[k])}</p>${chart ? `<p class="how">${how}</p>${chart}` : ""}</section>`;
}
/* 关系图的邻居：按关系的种类分组 */
const owning = relations.filter((r) => RELATIONS[r.rel.type].group === "ownership").map((r) => (r.rel.type === "brand_of" ? { owner: r.to, owned: r.from, rel: r.rel } : { owner: r.from, owned: r.to, rel: r.rel }));
function neighbours(e) {
  const node = (id) => { const o = db.entities.get(id); return { t: o.name_en, ...(o.status === "mention" ? {} : { h: `${id}.html` }) }; }, uniq = (ids) => [...new Set(ids)].sort((a, b) => db.entities.get(a).name_en.localeCompare(db.entities.get(b).name_en)).map(node), g = [];
  g.push({ kind: "own", side: "in", title: "所有者", nodes: uniq(owning.filter((x) => x.owned === e.id).map((x) => x.owner)) });
  g.push({ kind: "own", side: "out", title: "它控股的", nodes: uniq(owning.filter((x) => x.owner === e.id && (x.rel.type === "brand_of" || x.rel.controlling)).map((x) => x.owned)) });
  g.push({ kind: "own", side: "out", title: "它有少数股份的", nodes: uniq(owning.filter((x) => x.owner === e.id && x.rel.type !== "brand_of" && !x.rel.controlling).map((x) => x.owned)) });
  for (const [type, R] of Object.entries(RELATIONS)) if (R.group === "chain") {
    g.push({ kind: "chain", side: "out", title: R.out, nodes: uniq(relations.filter((r) => r.rel.type === type && r.from === e.id).map((r) => r.to)) });
    g.push({ kind: "chain", side: "in", title: R.in, nodes: uniq(relations.filter((r) => r.rel.type === type && r.to === e.id).map((r) => r.from)) });
  }
  g.push({ kind: "peer", side: "in", title: "同一个环节", nodes: uniq(peers(e).flatMap((x) => x.list.map((o) => o.id))) });
  return g;
}
const factTable = (p, list, rank = valueRanks(list)) => `<div class="facts">${table(["指标", "分类", "时间", "值"], [...list].sort((a, b) => a.metric.localeCompare(b.metric) || periodKey(b.period) - periodKey(a.period)).map((f) => [cell(`<span title="${esc(db.metrics[f.metric].definition)}">${esc(db.metrics[f.metric].name_zh)}</span>`), cell(f.segment ? `${esc(f.segment.dimension)}：${esc(f.segment.name)}` : "合计"), cell(esc(f.period), periodKey(f.period)), cell(p.value(f), rank.get(f))]))}</div>`;
const statements = (p, list) => { const t = (list ?? []).filter((f) => f.unit === "text"); return t.length ? `<section><h2>其他事实</h2><ul>${t.map((f) => `<li>${f.tier === "undisclosed" ? `${esc(db.metrics[f.metric].name_zh)}：未公开` : p.rich(f.value)} <span class="period">${esc(f.period)}</span> ${p.mark(f, `${db.metrics[f.metric].name_zh}，${f.period}`)}</li>`).join("")}</ul></section>` : ""; };

/* 竞争对手自动得出：同一个 Sector 的同一个环节，并且不是同一个所有者 */
const ownerOf = new Map(); for (const r of relations) { if (r.rel.type === "brand_of") ownerOf.set(r.from, r.to); if (r.rel.type === "owns" && r.rel.controlling) ownerOf.set(r.to, r.from); }
const top = (id) => { let x = id; for (let i = 0; i < 20 && ownerOf.has(x); i++) x = ownerOf.get(x); return x; };
const peers = (e) => (full(e) ? Object.entries(e.value_chain_stages ?? {}).flatMap(([s, list]) => list.map((g) => ({ s, g, list: entities.filter((o) => o.id !== e.id && full(o) && o.type === e.type && o.value_chain_stages?.[s]?.includes(g) && top(o.id) !== top(e.id)) }))).filter((x) => x.list.length) : []);
function rivals(p, e) {
  const rows = peers(e).map(({ s, g, list }) => [cell(`${esc(db.sectors.get(s).name_zh)}：${esc(db.sectors.get(s).stages.find((x) => x.id === g).name_zh)}`), cell(list.map((o) => p.link(o.id)).join("，"))]);
  return section("同一个环节的其他公司", "这张表是自动得出的。它列出同一个 Sector、同一个环节、同一种类型，并且所有者不同的公司。它们通常互相竞争。这不是任何一家公司的说法。", table(["环节", "公司"], rows));
}

/* ---------- Sector 页 ---------- */
function sectorPage(s) {
  const p = new Page(s.id, "../"), crumbs = '<a href="../index.html">主页</a>', head = `<h1>${esc(s.name_zh)}<span class="zh">${esc(s.name_en)}</span></h1>`;
  if (!active(s)) return shell({ title: `${s.name_zh} · ${SITE}`, up: "../", crumbs, body: `${head}<p class="lede">${p.rich(s.summary)}</p><p class="stub">这个 Sector 正在准备。现在还没有内容。</p>` });
  /* 规模：先找只算这个行业的数字（例如手表的收入），没有时用整个公司的数字。有数值的在前面 */
  const latest = (e) => (e.facts ?? []).filter((f) => f.metric === s.scale_metric && /^(FY)?\d{4}$/.test(f.period) && (!f.segment || f.segment.name === s.scale_segment)).sort((a, b) => (typeof b.value === "number") - (typeof a.value === "number") || !!b.segment - !!a.segment || periodKey(b.period) - periodKey(a.period))[0];
  const list = s.listing.map((l) => ({ l, e: db.entities.get(l.entity) })), rank = valueRanks(list.filter(({ e }) => full(e)).map(({ e }) => latest(e)).filter(Boolean));
  const why = { rank: "大", exception: "有特色", chain: "重要" }, metric = db.metrics[s.scale_metric], byName = new Map([(e) => e.aliases ?? [], (e) => [e.name_en]].flatMap((get) => [...db.entities.values()].flatMap((e) => get(e).map((n) => [n, e.id]))));
  const inChain = entities.filter((e) => full(e) && e.value_chain_stages?.[s.id]?.length), steps = (e) => e.value_chain_stages[s.id];
  const shares = (s.facts ?? []).filter((f) => f.metric === "market_share"), others = (s.facts ?? []).filter((f) => f.unit !== "text");
  /* 份额用折线图比较，所以不再一个一个放进走势图。出口的结构图只用几类合起来等于总数的分类 */
  const named = (f) => f.metric === "market_share" && ["品牌", "集团"].includes(f.segment?.dimension), parts = (f) => f.metric.startsWith("export_") && ["机芯类型", "出口市场"].includes(f.segment?.dimension), name = (n) => (byName.has(n) ? { text: n, html: p.link(byName.get(n), n) } : { text: n, html: esc(n) });
  const intro = db.content.get(s.id) ?? "", rest = (s.facts ?? []).filter((f) => !intro.includes(`{{${f.id}}}`) && !intro.includes(`{{${f.id}@`));
  const body = `${head}${reviewed.get(`sector/${s.id}`) ? "" : draft}${ABBR}<div class="intro">${p.rich(intro, false)}</div>`
    + section("市场份额", "市场份额是一个品牌或集团的销售额占整个市场的比例。柱子越长，份额越大。点击数字可以看这个估计的作者，以及有没有人反对它。这里只列出有公开报道的主要品牌和集团。", charts.structure(p, shares.filter(named), db.metrics, "market_share", (n) => name(n).html) + charts.lines(p, shares, db.metrics, { metric: "market_share", dimension: "集团" }, name))
    + section("出口", "这些图说明出口的产品有哪些类，以及卖到哪些市场。柱子越长，数字越大。点击数字可以看来源。", charts.structure(p, (s.facts ?? []).filter(parts), db.metrics))
    + section("行业的走势", "一根柱子是一年。用它看这个数字是在上升还是在下降。点击柱子可以看这一年的来源。", charts.trend(p, (s.facts ?? []).filter((f) => !named(f)), db.metrics))
    + section("价值链", "从上到下是从上游到下游。上游的公司卖东西给下游的公司。" + (inChain.some((e) => steps(e).length > 1) ? '名称前面有 <span class="mark" aria-hidden="true"></span> 标记的公司参加两个或更多的环节，这叫作垂直整合。鼠标移到它的名称上，它在其他环节里的名称也会变亮。下一张表也写出它参加的每个环节。' : ""), charts.chain(p, s, inChain))
    + section("公司和环节", "这张表和上面的图用同样的数据。一行是一个公司，一列是价值链的一个环节。圆点表示这个公司参加这个环节。一行里的圆点越多，这个公司自己做的环节越多。点击圆点可以看来源。", matrix(["公司", ...s.stages.map((g) => esc(g.name_zh)), "环节的数量"], [...inChain].sort((a, b) => steps(b).length - steps(a).length || a.name_en.localeCompare(b.name_en)).map((e) => [cell(p.link(e.id), e.name_en), ...s.stages.map((g) => (steps(e).includes(g.id) ? cell(p.dot(e.business, `${e.name_en}：${TEXT_FIELDS.business}`, `${e.name_en} 参加${g.name_zh}`), 1) : cell("", 0))), cell(p.ref(e.business, `${e.name_en}：${TEXT_FIELDS.business}`, null, String(steps(e).length)), steps(e).length)])))
    + section("收录的公司", `这个网站不收录全部的公司。一个公司满足一个条件才会收录。“大”：它在这个行业的主要指标上排在最前面。“重要”：收录的几家公司依靠它，或者由它控制。“有特色”：它代表一种别的公司没有的情况。最后一列是最近一年的${esc(metric.name_zh)}，也就是${esc(metric.definition)}${s.scale_segment ? `有的公司还有别的业务。写着“${esc(s.scale_segment)}”的数字只算${esc(s.scale_segment)}，其他的数字是整个公司的。` : ""}不同的货币不能直接比较。`, table(["名称", "中文名", "类型", "为什么收录", esc(metric.name_zh)], list.map(({ l, e }) => { const f = full(e) && latest(e); return [cell(p.link(e.id), e.name_en), cell(esc(e.name_zh ?? "")), cell(ENTITY_TYPES[e.type]), cell(why[l.reason]), cell(f ? p.value(f, { period: true }) + (f.segment ? ` <span class="period">${esc(f.segment.name)}</span>` : "") : `<span class="muted">${full(e) ? "不适用" : "待补充"}</span>`, f ? rank.get(f) : -1)]; }), { filter: true }))
    + section("行业的数字", "每一行是这个行业的一个指标在一个时间的值。点击数字可以看来源。", others.length ? `<details class="more"><summary>打开表格（${others.length} 行）</summary>${factTable(p, others)}</details>` : "")
    + statements(p, rest) + p.verified() + p.sources();
  return shell({ title: `${s.name_zh} · ${SITE}`, up: "../", crumbs, body: body.replace(ABBR, () => p.abbr()) });
}

/* ---------- 输出 ---------- */
fs.rmSync(OUT, { recursive: true, force: true });
for (const d of ["assets", "entities", "sectors"]) fs.mkdirSync(path.join(OUT, d), { recursive: true });
for (const f of ["style.css", "app.js", "theme.js", "icon.svg", "land.svg"]) fs.copyFileSync(path.join(ROOT, "src", f), path.join(OUT, "assets", f));
fs.writeFileSync(path.join(OUT, ".nojekyll"), "");
for (const e of entities) fs.writeFileSync(path.join(OUT, "entities", `${e.id}.html`), entityPage(e));
for (const s of sectors) fs.writeFileSync(path.join(OUT, "sectors", `${s.id}.html`), sectorPage(s));

/* 搜索索引：[显示的名称, 中文名, 其他写法, 种类, 网址] */
const index = [...sectors.map((s) => [s.name_en, s.name_zh, [], "Sector", `sectors/${s.id}.html`]), ...entities.map((e) => [e.name_en, e.name_zh ?? "", e.aliases ?? [], ENTITY_TYPES[e.type] + (full(e) ? "" : "，待补充"), `entities/${e.id}.html`])];
fs.writeFileSync(path.join(OUT, "assets/search-index.js"), `window.SEARCH_INDEX=${JSON.stringify(index)};\n`);

const home = new Page(null, ""), done = entities.filter(full);
for (const e of done) home.dates.push(...[e.description, ...(e.facts ?? []), ...(e.relations ?? [])].map((x) => x.verified_on));
for (const s of sectors.filter(active)) home.dates.push(...(s.facts ?? []).map((x) => x.verified_on));
fs.writeFileSync(path.join(OUT, "index.html"), shell({ title: SITE, up: "", scripts: ["search-index"], body: `<h1>${SITE}</h1>
<p class="lede">这个网站是一张商业世界的地图。它说明全球有哪些大的公司和品牌，谁拥有谁，每个行业怎样赚钱，以及每个行业的上游和下游是谁。</p>
<p>每个数字都可以点击。点击以后可以看到来源、数据的时间、验证的日期和可信度。</p>
<div class="search"><label for="q">搜索公司、品牌或行业</label><input id="q" type="search" autocomplete="off" placeholder="输入英文名或中文名"><ul id="hits" aria-live="polite"></ul><noscript><p class="muted">搜索需要 JavaScript。也可以从下面的 Sector 进入。</p></noscript></div>
<h2>Sector</h2><p class="how">一个 Sector 是一个行业。点击名称可以看它的公司和价值链。</p>
<ul class="sectors">${sectors.map((s) => { const n = done.filter((e) => e.sectors.includes(s.id)).length; return `<li><a href="sectors/${s.id}.html"><b>${esc(s.name_zh)}</b><span class="zh">${esc(s.name_en)}</span></a><p>${home.rich(s.summary)}</p><p class="muted">${active(s) ? `收录了 ${n} 个 Entity` : "正在准备"}</p></li>`; }).join("")}</ul>
<h2>四个可信度级别</h2><p class="how">这张表说明每个事实旁边的标签是什么意思。官方的数字不加标签。</p>
${table(["级别", "意思"], [["official", "来自年报、监管文件、官方统计或公司的正式公告。"], ["estimate", "来自有名的行业报告或有信誉的媒体。页面写明估计的作者。"], ["disputed", "有可靠的来源，但是相关的一方公开反对它。页面同时写出两方的说法。"], ["undisclosed", "没有可靠的数据。"]].map(([k, v]) => [cell(`<span class="tier ${k}">${TIERS[k]}</span>`), cell(v)]))}
${home.verified()}` }));
console.log(`${RELEASE ? "发布版" : "预览版"}：${sectors.filter(active).length} 个 Sector，${done.length} 个 Entity，${entities.length - done.length} 个待补充，${db.sources.size} 个来源`);
