// 图表。全部在 build 时变成 HTML，所以没有 JavaScript 时也能看到。src/app.js 只增加提示框、切换和关系图。
// 每个函数都收到 page（用来登记来源）。图里的每个标记都是一个链接，点击以后显示来源。
import { TIERS, formatValue, fullValue as full, periodKey } from "./data.mjs";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pct = (x) => `${Math.round(x * 1000) / 1000}%`;

/* 坐标轴的整数刻度 */
function ticks(lo, hi, n = 4) {
  if (lo === hi) hi = lo + 1;
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw), out = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step * 0.999; v += step) out.push(Math.round(v / step) * step);
  return out;
}
const tip = (value, label, tier) => ` data-tip="${esc(value)}" data-tip-label="${esc(label + (tier === "official" ? "" : `，${TIERS[tier]}`))}"`;

/* 几个面板，一次显示一个。没有 JavaScript 时全部显示 */
function tabs(name, panels) {
  if (panels.length === 1) return `<h3>${esc(panels[0].title)}</h3>${panels[0].html}`;
  return `<div class="tabs" data-tabs="${esc(name)}">${panels.map((p) => `<div class="panel" data-title="${esc(p.title)}"><h3>${esc(p.title)}</h3>${p.html}</div>`).join("")}</div>`;
}

/* 走势图：一个指标，一年一根柱子。缺少的年份留空 */
export function trend(page, facts, metrics) {
  const series = new Map();
  for (const f of facts) {
    const m = /^(FY)?(\d{4})$/.exec(String(f.period)); if (!m || f.unit === "text" || f.value === null || f.value === undefined) continue;
    const k = [f.metric, f.segment?.dimension ?? "", f.segment?.name ?? "", f.unit.split("_")[0], m[1] ?? ""].join("|");
    (series.get(k) ?? series.set(k, []).get(k)).push({ f, y: +m[2], fy: !!m[1] });
  }
  const panels = [...series.values()].filter((s) => s.length >= 3).sort((a, b) => !!a[0].f.segment - !!b[0].f.segment || b.length - a.length).map((s) => {
    s.sort((a, b) => a.y - b.y);
    const { f: one, fy } = s[0], title = metrics[one.metric].name_zh + (one.segment ? `：${one.segment.name}` : ""), by = new Map(s.map((x) => [x.y, x.f]));
    const vals = s.map((x) => full(x.f)), t = ticks(Math.min(0, ...vals), Math.max(0, ...vals)), lo = t[0], hi = t.at(-1), at = (v) => ((v - lo) / (hi - lo)) * 100;
    const years = Array.from({ length: s.at(-1).y - s[0].y + 1 }, (_, i) => s[0].y + i), show = new Set([s.at(-1).y, s[vals.indexOf(Math.max(...vals))].y]), unit = one.unit.split("_")[0];
    const cols = years.map((y) => {
      const f = by.get(y), name = `${fy ? "FY" : ""}${String(y).slice(fy ? 2 : 0)}`;
      if (!f) return `<div class="col none"><span class="x">${name}</span></div>`;
      const v = full(f), n = page.cite(f, page.factLabel(f), page.raw(f)), a = at(Math.min(0, v)), h = at(Math.max(0, v)) - a, label = formatValue(f.value, f.unit);
      return `<a class="col" href="#c${n}" data-cite="c${n}"${tip(label, `${title}，${f.period}${f.basis ? `，${f.basis}` : ""}`, f.tier)} aria-label="${esc(`${title}，${f.period}：${label}`)}"><span class="bar ${f.tier}${f.basis ? " basis" : ""}" style="bottom:${pct(a)};height:${pct(h)}">${show.has(y) ? `<span class="cap">${esc(label.replace(/ [A-Z]{3}$/, ""))}</span>` : ""}</span><span class="x">${name}</span></a>`;
    }).join("");
    const axis = t.map((v) => `<span class="grid${v === 0 ? " zero" : ""}" style="bottom:${pct(at(v))}"><i>${esc(formatValue(v, unit).replace(/ [A-Z]{3}$/, ""))}</i></span>`).join("");
    const missing = years.filter((y) => !by.has(y)), basis = [...new Set(s.map((x) => x.f.basis).filter(Boolean))];
    const who = (tier) => [...new Set(s.filter((x) => x.f.tier === tier).map((x) => x.f.author))].join("；"), li = (cls, text) => `<span class="li"><span class="key${cls}"></span>${esc(text)}</span>`, est = who("estimate"), dis = who("disputed");
    /* 颜色的深浅表示口径，斜线表示估计 */
    const guess = (old) => (s.some((x) => !!x.f.basis === old && x.f.tier !== "official") ? " est" : ""), hatch = (text) => (basis.length ? `<span class="li">${esc(`有斜线的柱子是${text}`)}</span>` : li(" est", text));
    const keys = [basis.length ? li(guess(false), "同一个口径") + li(` basis${guess(true)}`, basis.join("；")) : (est || dis) && s.some((x) => x.f.tier === "official") ? li("", "官方") : "", est ? hatch(`估计。作者：${est}`) : "", dis ? hatch(`有争议的估计。作者：${dis}`) : ""].join("");
    const legend = keys ? `<p class="legend">${keys}</p>` : "";
    return { title, html: `<figure class="chart">${legend}<div class="plot-wrap"><div class="plot">${axis}<div class="cols${years.length > 8 ? " many" : ""}">${cols}</div></div></div><figcaption>单位：${unit === "percent" ? "百分比" : unit === "count" ? "数量" : esc(unit)}。${fy ? `FY${String(years.at(-1)).slice(2)} 是 FY${years.at(-1)} 的简写。` : ""}${missing.length ? "没有柱子的年份没有找到数据。" : ""}</figcaption></figure>` };
  });
  return panels.length ? tabs("走势", panels) : "";
}

/* 结构图：一个总数分成几类。最近一年是彩色，前一年是灰色 */
export function structure(page, facts, metrics, only, label = esc) {
  const groups = new Map();
  for (const f of facts) if (f.segment && f.unit !== "text" && f.value !== null && f.value !== undefined && (!only || f.metric === only)) { const k = `${f.metric}|${f.segment.dimension}`; (groups.get(k) ?? groups.set(k, []).get(k)).push(f); }
  const panels = [];
  for (const list of groups.values()) {
    /* 只有一类的年份不能说明结构（例如只有“手表”的历史数据） */
    const per = [...new Set(list.map((f) => f.period))].sort((a, b) => periodKey(b) - periodKey(a)).filter((p) => list.filter((f) => f.period === p).length >= 2), [now, before] = per; if (!now) continue;
    const cur = list.filter((f) => f.period === now).sort((a, b) => full(b) - full(a)), old = new Map(list.filter((f) => f.period === before).map((f) => [f.segment.name, f]));
    const vals = [...cur, ...old.values()].map(full), lo = Math.min(0, ...vals), hi = Math.max(0, ...vals), span = hi - lo || 1, sum = cur.reduce((a, f) => a + full(f), 0), whole = lo >= 0 && cur[0].unit !== "percent";
    const bar = (f, cls, share) => {
      const v = full(f), n = page.cite(f, page.factLabel(f), page.raw(f)), label = formatValue(f.value, f.unit), left = ((Math.min(0, v) - lo) / span) * 100, w = (Math.abs(v) / span) * 100;
      return `<a class="hbar ${cls}" href="#c${n}" data-cite="c${n}"${tip(label + (share ? `，占 ${share}` : ""), `${f.segment.name}，${f.period}`, f.tier)} aria-label="${esc(`${f.segment.name}，${f.period}：${label}`)}"><span style="margin-left:${pct(left)};width:${pct(w)}" class="${v < 0 ? "neg" : ""}"></span></a>`;
    };
    const share = (f) => (whole ? `${Math.round((full(f) / sum) * 1000) / 10}%` : "");
    const total = facts.find((f) => f.metric === cur[0].metric && !f.segment && f.period === now && typeof f.value === "number"), adds = !whole && total && Math.abs(full(total) - sum) <= (full(cur[0]) / cur[0].value) * 0.06 * cur.length;
    const m = metrics[cur[0].metric].name_zh, title = `${m}，按${cur[0].segment.dimension}`;
    panels.push({ title, html: `<figure class="chart"><p class="legend"><span class="li"><span class="key now"></span>${esc(now)}</span>${old.size ? `<span class="li"><span class="key before"></span>${esc(before)}</span>` : ""}</p><div class="hbars">${cur.map((f) => `<div class="hrow"><div class="hname"><span>${label(f.segment.name)}</span><span class="hval">${page.value(f)}${whole ? `<span class="share">${page.ref(f, page.factLabel(f), page.raw(f), share(f))}</span>` : ""}</span></div>${bar(f, "now", share(f))}${old.has(f.segment.name) ? bar(old.get(f.segment.name), "before") : ""}</div>`).join("")}</div><figcaption>${whole ? "百分比由本网站用这些数字算出。" : ""}${adds ? `这几项的合计等于${m}。` : ""}${cur.length > 1 && old.size ? "灰色是前一年，用来比较。" : ""}</figcaption></figure>` });
  }
  return panels.length ? tabs("结构", panels) : "";
}

/* 控股树：上面是所有者，下面是它拥有的公司和品牌。可以展开和折叠 */
export const stake = (r) => (r.type === "brand_of" ? "品牌" : r.form ? r.form : typeof r.share_pct === "number" ? `${r.share_pct}%${typeof r.voting_pct === "number" && r.voting_pct !== r.share_pct ? `，投票权 ${r.voting_pct}%` : ""}` : "比例未公开");
export function tree(page, db, self, edges) {
  const kids = (id) => edges.filter((x) => x.owner === id && x.rel.type !== "invests_in"), parents = (id) => edges.filter((x) => x.owned === id && x.rel.type === "owns" && x.rel.controlling);
  const note = (x) => { const n = page.cite(x.rel, page.relLabel(x.owner, x.owned, x.rel), stake(x.rel)); return `<a class="stake" href="#c${n}" data-cite="c${n}">${esc(stake(x.rel))}</a>${page.tag(x.rel)}`; };
  const name = (id) => (id === self ? `<b>${esc(db.entities.get(id).name_en)}</b>` : page.link(id));
  const seen = new Set();
  const node = (id, via) => {
    if (seen.has(id)) return `<li>${name(id)}</li>`; seen.add(id);
    const list = kids(id), row = `${name(id)}${via ? note(via) : ""}`; if (!list.length) return `<li>${row}</li>`;
    const order = (a, b) => db.entities.get(a.owned).name_en.localeCompare(db.entities.get(b.owned).name_en);
    const major = list.filter((x) => x.rel.type === "brand_of" || x.rel.controlling).sort(order), minor = list.filter((x) => x.rel.type === "owns" && !x.rel.controlling).sort(order);
    const branch = (t, l) => (l.length ? `<li class="branch"><details${l.length > 30 ? "" : " open"}><summary>${t}（${l.length}）</summary><ul>${l.map((x) => node(x.owned, x)).join("")}</ul></details></li>` : "");
    return `<li>${row}<ul>${major.length && !minor.length && id !== self ? major.map((x) => node(x.owned, x)).join("") : branch("控股", major) + branch("少数股份", minor)}</ul></li>`;
  };
  let root = self; for (let i = 0; i < 20; i++) { const p = parents(root); if (p.length !== 1) break; root = p[0].owner; }
  if (root === self && !kids(self).length) return "";
  return `<ul class="tree">${node(root)}</ul>`;
}

/* 价值链里的位置：全部环节从上到下，它参加的环节有标记 */
export function position(page, sector, stages) {
  return `<ol class="steps">${sector.stages.map((g) => { const on = stages.includes(g.id); return `<li class="${on ? "on" : ""}"><span class="dot"></span><span><b>${esc(g.name_zh)}</b><span class="zh">${esc(g.name_en)}</span>${on ? '<span class="here">参加这个环节</span>' : ""}</span></li>`; }).join("")}</ol>`;
}

/* 价值链图：每个环节一行，从上游到下游。参加几个环节的公司有同一个标记 */
export function chain(page, sector, list) {
  const at = (e) => e.value_chain_stages?.[sector.id] ?? [];
  return `<ol class="chain">${sector.stages.map((g) => { const on = list.filter((e) => at(e).includes(g.id)); return `<li><h3>${esc(g.name_zh)}<span class="zh">${esc(g.name_en)}</span></h3><p>${page.rich(g.description)}</p>${on.length ? `<ul class="ents">${on.map((e) => `<li data-ent="${e.id}"${at(e).length > 1 ? ' class="multi"' : ""}>${page.link(e.id)}</li>`).join("")}</ul>` : '<p class="muted">待补充</p>'}</li>`; }).join("")}</ol>`;
}

/* 地图：陆地的轮廓，总部的点，各地区的收入。只有轮廓，没有国界 */
export function map(page, e, places, up) {
  const xy = ([lat, lon]) => [((lon + 180) / 360) * 100, ((84 - lat) / 140) * 100], hq = e.hq && (e.hq.lat !== undefined ? [e.hq.lat, e.hq.lon] : places.cities?.[`${e.hq.country}/${e.hq.city}`]);
  if (!hq) return "";
  const reg = (e.facts ?? []).filter((f) => f.metric === "revenue" && f.segment?.dimension === "地区" && places.regions?.[f.segment.name]), last = reg.map((f) => f.period).sort((a, b) => periodKey(a) - periodKey(b)).at(-1), cur = reg.filter((f) => f.period === last), sum = (e.facts ?? []).filter((f) => f.metric === "revenue" && f.segment?.dimension === "地区" && f.period === last).reduce((a, f) => a + full(f), 0);
  const [hx, hy] = xy(hq), max = Math.max(...cur.map(full), 1);
  const spots = cur.map((f) => { const [x, y] = xy(places.regions[f.segment.name]), n = page.cite(f, page.factLabel(f), page.raw(f)), s = Math.round((full(f) / sum) * 1000) / 10, d = 9 * Math.sqrt(full(f) / max); return `<a class="spot" href="#c${n}" data-cite="c${n}" style="left:${pct(x)};top:${pct(y)}"${tip(formatValue(f.value, f.unit), `${f.segment.name}，${f.period}，占 ${s}%`, f.tier)} aria-label="${esc(`${f.segment.name}，${f.period}：${formatValue(f.value, f.unit)}，占 ${s}%`)}"><span class="disc" style="width:${Math.round(d * 10) / 10}cqw"></span><span class="spot-t">${esc(f.segment.name)}<b>${s}%</b></span></a>`; }).join("");
  const words = cur.sort((a, b) => full(b) - full(a)).map((f) => `${esc(f.segment.name)} ${page.ref(f, page.factLabel(f), page.raw(f), `${Math.round((full(f) / sum) * 1000) / 10}%`)}`).join("，");
  const n = page.cite(e.hq, "总部", null);
  return `<figure class="chart"><div class="map"><div class="land" style="-webkit-mask-image:url(${up}assets/land.svg);mask-image:url(${up}assets/land.svg)"></div>${spots}<a class="hq" href="#c${n}" data-cite="c${n}" style="left:${pct(hx)};top:${pct(hy)}"${tip(e.hq.city, "总部", e.hq.tier)} aria-label="总部：${esc(e.hq.city)}"></a></div><p class="legend"><span class="li"><span class="key hq-key"></span>总部：${esc(e.hq.city)}</span>${cur.length ? `<span class="li"><span class="key spot-key"></span>${esc(last)} 各地区的收入</span>` : ""}</p>${words ? `<p class="map-words">${words}</p>` : ""}<figcaption>${cur.length ? "圆越大，收入越多。圆的位置只表示大概的地区。百分比由本网站用年报的数字算出。" : ""}地图只画陆地的轮廓。</figcaption></figure>`;
}

/* 关系图的数据。图由 src/app.js 按屏幕的宽度画。没有 JavaScript 时，下面的表格有同样的内容 */
export function graph(self, groups) {
  const g = groups.filter((x) => x.nodes.length); if (!g.length) return "";
  return `<figure class="chart ego" data-ego="${esc(JSON.stringify({ self, groups: g }))}"><div class="ego-body"><p class="muted">这张图需要 JavaScript。下面的表格有同样的关系。</p></div></figure>`;
}
