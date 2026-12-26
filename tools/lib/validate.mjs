// 检查全部数据。返回一个错误清单。清单不是空的时候，build 失败。
import { ENTITY_TYPES, TIERS, SOURCE_TYPES, OFFICIAL_SOURCE_TYPES, RELATIONS, TEXT_FIELDS, TOKEN, UNIT, CURRENCIES, ownershipEdges } from "./data.mjs";

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PERIOD = /^(?:FY)?\d{4}(?:-(?:H[12]|Q[1-4]|(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?))?$/;
const OWNERSHIP = Object.keys(RELATIONS).filter((k) => RELATIONS[k].group === "ownership");
const COMMERCIAL = ["company", "group", "brand", "fund"];
const EVIDENCE = ["source_ids", "verified_on", "tier", "note", "author", "counter"];
const KEYS = {
  entity: ["id", "status", "name_en", "name_zh", "aliases", "type", "sectors", "value_chain_stages", "hq", "founded", "listed", ...Object.keys(TEXT_FIELDS), "facts", "relations"],
  sector: ["id", "status", "order", "name_zh", "name_en", "summary", "scale_metric", "scale_segment", "stages", "listing", "facts"],
  source: ["id", "title", "publisher", "url", "published_on", "type", "note"],
  fact: ["id", "metric", "segment", "value", "unit", "period", "basis", ...EVIDENCE],
  relation: ["type", "target", "share_pct", "voting_pct", "controlling", "form", "period", ...EVIDENCE],
};
const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const safeDate = (s) => { try { return isDate(s); } catch { return false; } };
const filled = (s) => typeof s === "string" && s.trim() !== "";

export function validate(db, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const errors = [...db.loadErrors];
  let where = "";
  const fail = (m) => errors.push(`${where}: ${m}`);
  const keys = (obj, allowed, what) => { for (const k of Object.keys(obj)) if (!allowed.includes(k)) fail(`${what} 有不认识的字段 ${k}`); };
  const checkSources = (ids, what) => {
    if (!Array.isArray(ids) || !ids.length) { fail(`${what} 缺少 source_ids`); return []; }
    if (new Set(ids).size !== ids.length) fail(`${what} 的 source_ids 有重复`);
    return ids.filter((s) => { if (db.sources.has(s)) return true; fail(`${what} 的来源 ${s} 不存在`); return false; }).map((s) => db.sources.get(s));
  };

  /* 每个事实都必须有的字段 */
  function evidence(x, what, { undisclosed = true } = {}) {
    if (!x || typeof x !== "object") { fail(`${what} 缺少内容`); return; }
    if (!x.tier) fail(`${what} 缺少 tier`);
    else if (!TIERS[x.tier]) fail(`${what} 的 tier 不对：${x.tier}`);
    if (!x.verified_on) fail(`${what} 缺少 verified_on`);
    else if (!safeDate(x.verified_on)) fail(`${what} 的 verified_on 不是日期：${x.verified_on}`);
    else if (x.verified_on > today) fail(`${what} 的 verified_on 在未来：${x.verified_on}`);
    if (x.tier === "undisclosed") {
      if (!undisclosed) fail(`${what} 不能是 undisclosed。没有来源的关系不要写`);
      if (!filled(x.note)) fail(`${what} 是 undisclosed，但是没有 note（写明查过哪里）`);
      if (x.source_ids !== undefined) checkSources(x.source_ids, what);
      return;
    }
    const src = checkSources(x.source_ids, what);
    if (x.tier === "official" && src.length && !src.some((s) => OFFICIAL_SOURCE_TYPES.includes(s.type))) fail(`${what} 标为 official，但是没有官方类型的来源`);
    if (["estimate", "disputed"].includes(x.tier)) {
      if (!filled(x.note)) fail(`${what} 是 ${x.tier}，但是没有 note`);
      if (!filled(x.author)) fail(`${what} 是 ${x.tier}，但是没有 author（谁做的估计）`);
    }
    if (x.tier === "disputed") {
      if (!filled(x.counter?.party) || !filled(x.counter?.claim)) fail(`${what} 是 disputed，但是没有 counter 的 party 和 claim`);
      checkSources(x.counter?.source_ids, `${what} 的 counter`);
    } else if (x.counter !== undefined) fail(`${what} 有 counter，但是 tier 不是 disputed`);
  }

  /* 数据的时间：这个事实说的是什么时候的情况 */
  function dated(x, what) { if (x?.tier !== "undisclosed" && !PERIOD.test(String(x?.period ?? ""))) fail(`${what} 的 period 不对：${x?.period}`); }

  /* 文字：数字必须来自 Fact，提到的 Entity 必须是链接 */
  const names = [...db.entities.values()].filter((e) => filled(e.name_en) && e.name_en.length > 2)
    .map((e) => ({ id: e.id, name: e.name_en, re: new RegExp(`(?<![A-Za-z0-9])${e.name_en.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9])`) }));
  const factOf = (ownerId, factId) => (db.entities.get(ownerId)?.facts ?? db.sectors.get(ownerId)?.facts ?? []).find((f) => f?.id === factId);
  function prose(s, self, what) {
    if (!filled(s)) { fail(`${what} 没有文字`); return; }
    for (const m of s.matchAll(TOKEN)) {
      if (m[1] && !db.entities.has(m[1])) fail(`${what} 链接的 Entity ${m[1]} 不存在`);
      if (m[4] && !factOf(m[3] ?? self, m[4])) fail(`${what} 引用的 Fact ${m[3] ? m[3] + "/" : ""}${m[4]} 不存在`);
    }
    const rest = s.replace(TOKEN, "\u0000");
    if (/[{}[\]]{2}/.test(rest)) fail(`${what} 有没写对的标记`);
    const d = rest.match(/.{0,8}\d[\d.,%]*.{0,8}/); if (d) fail(`${what} 直接写了数字“${d[0].replaceAll("\u0000", "…").trim()}”。数字必须写成 {{fact-id}}`);
    for (const n of names) if (n.re.test(rest)) fail(`${what} 提到 ${n.name}，但是没有写成链接 [[${n.id}]]`);
  }

  function facts(list, self) {
    if (list === undefined) return;
    if (!Array.isArray(list)) { fail("facts 必须是列表"); return; }
    const ids = new Set(), seen = new Set();
    list.forEach((f, i) => {
      const what = `Fact ${f?.id ?? `${f?.metric ?? "?"} ${f?.period ?? i + 1}`}`;
      if (!f || typeof f !== "object") { fail(`${what} 是空的`); return; }
      keys(f, KEYS.fact, what); evidence(f, what);
      if (!db.metrics[f.metric]) fail(`${what} 的 metric ${f.metric} 不在 data/metrics.yaml 里`);
      if (f.id !== undefined) { if (!ID.test(f.id)) fail(`${what} 的 id 格式不对`); if (ids.has(f.id)) fail(`${what} 的 id 重复`); ids.add(f.id); }
      if (!PERIOD.test(String(f.period ?? ""))) fail(`${what} 的 period 不对：${f.period}`);
      if (!UNIT.test(f.unit ?? "")) fail(`${what} 的 unit 不对：${f.unit}`);
      else if (/^[A-Z]/.test(f.unit) && !CURRENCIES[f.unit.slice(0, 3)]) fail(`${what} 的货币没有中文名称：${f.unit}。先把它加到 tools/lib/data.mjs 的 CURRENCIES`);
      if (f.tier === "undisclosed") { if (f.value !== null && f.value !== undefined) fail(`${what} 是 undisclosed，但是有 value`); }
      else if (f.unit === "text") prose(f.value, self, what);
      else if (typeof f.value !== "number" || !Number.isFinite(f.value)) fail(`${what} 的 value 不是数字：${f.value}`);
      if (f.segment !== undefined && (!filled(f.segment?.dimension) || !filled(f.segment?.name))) fail(`${what} 的 segment 必须有 dimension 和 name`);
      if (f.basis !== undefined && !filled(f.basis)) fail(`${what} 的 basis 必须是文字`);
      const k = [f.metric, f.period, f.unit, f.segment?.dimension, f.segment?.name].join("|"); if (f.unit !== "text" && seen.has(k)) fail(`${what} 重复：同一个指标、时间和分类只能有一个`); seen.add(k);
    });
  }

  /* ---------- 来源 ---------- */
  for (const [id, s] of db.sources) {
    where = `sources/${id}`; keys(s, KEYS.source, "来源");
    if (!ID.test(id)) fail("id 格式不对");
    for (const k of ["title", "publisher"]) if (!filled(s[k])) fail(`缺少 ${k}`);
    if (!/^https?:\/\/[^\s]+$/.test(s.url ?? "")) fail(`url 不对：${s.url}`);
    if (!SOURCE_TYPES[s.type]) fail(`type 不对：${s.type}`);
    if (s.published_on === undefined) fail("缺少 published_on（页面没有写日期时，写 null，并且写 note）");
    else if (s.published_on === null) { if (!filled(s.note)) fail("published_on 是 null，但是没有 note"); }
    else if (!PERIOD.test(String(s.published_on))) fail(`published_on 不对：${s.published_on}`);
  }

  /* ---------- Sector ---------- */
  for (const [id, s] of db.sectors) {
    where = `sectors/${id}`; keys(s, KEYS.sector, "Sector");
    if (!ID.test(id)) fail("id 格式不对");
    if (db.entities.has(id)) fail("id 和一个 Entity 相同");
    for (const k of ["name_zh", "name_en"]) if (!filled(s[k])) fail(`缺少 ${k}`);
    if (!Number.isInteger(s.order)) fail("缺少 order（整数，用于排序）");
    if (!["planned", "active"].includes(s.status)) fail(`status 只能是 planned 或 active：${s.status}`);
    prose(s.summary, id, "summary");
    const st = s.stages ?? [];
    for (const g of st) { if (!ID.test(g?.id ?? "") || !filled(g?.name_zh) || !filled(g?.name_en)) fail(`环节 ${g?.id} 缺少 id、name_zh 或 name_en`); prose(g?.description, id, `环节 ${g?.id} 的 description`); }
    if (new Set(st.map((g) => g?.id)).size !== st.length) fail("环节的 id 有重复");
    const listed = new Set();
    for (const l of s.listing ?? []) {
      const e = db.entities.get(l?.entity);
      if (!e) fail(`入选清单里的 ${l?.entity} 没有 Entity 文件`); else if (!e.sectors?.includes(id)) fail(`入选清单里的 ${l.entity} 不属于这个 Sector`); else if (e.status === "mention") fail(`入选清单里的 ${l.entity} 是 mention，没有页面。改成 stub 或者写完它`);
      if (!["rank", "exception", "chain"].includes(l?.reason)) fail(`入选清单里的 ${l?.entity} 的 reason 只能是 rank、exception 或 chain`);
      if (listed.has(l?.entity)) fail(`入选清单里的 ${l.entity} 重复`); listed.add(l?.entity);
    }
    facts(s.facts, id);
    /* 品牌和集团的份额写在 Sector 里。名称必须是一个 Entity，数值必须和那个 Entity 自己的文件相同 */
    for (const f of s.facts ?? []) if (f?.metric === "market_share" && ["品牌", "集团"].includes(f.segment?.dimension)) {
      const e = [...db.entities.values()].find((x) => x.name_en === f.segment.name || x.aliases?.includes(f.segment.name)); if (!e) { fail(`市场份额里的 ${f.segment.name} 不是一个 Entity 的 name_en 或 aliases`); continue; }
      for (const o of e.facts ?? []) if (o?.metric === "market_share" && o.segment?.dimension === "市场" && String(o.period) === String(f.period) && o.value !== f.value) fail(`${f.segment.name} ${f.period} 的市场份额是 ${f.value}，但是它自己的文件写的是 ${o.value}`);
    }
    if (s.status === "active") {
      if (!st.length) fail("active 的 Sector 必须有 stages");
      if (!db.metrics[s.scale_metric]) fail(`scale_metric ${s.scale_metric} 不在 data/metrics.yaml 里`);
      if (!listed.size) fail("active 的 Sector 必须有 listing");
      if (!db.content.has(id)) fail(`缺少入门文字 content/sectors/${id}.md`);
    }
    if (db.content.has(id)) db.content.get(id).split(/\n{2,}/).forEach((p, i) => { if (p.trim()) prose(p, id, `入门文字第 ${i + 1} 段`); });
  }

  /* ---------- Entity ---------- */
  const owned = new Set(ownershipEdges(db).map((x) => x.owned));
  for (const [id, e] of db.entities) {
    where = `entities/${id}`; keys(e, KEYS.entity, "Entity");
    if (!ID.test(id)) fail("id 格式不对");
    if (!filled(e.name_en)) fail("缺少 name_en");
    if (!ENTITY_TYPES[e.type]) fail(`type 不对：${e.type}`);
    if (e.aliases !== undefined && (!Array.isArray(e.aliases) || !e.aliases.every(filled))) fail("aliases 必须是文字的列表");
    if (!Array.isArray(e.sectors) || !e.sectors.length) fail("没有所属的 Sector");
    else for (const s of e.sectors) if (!db.sectors.has(s)) fail(`Sector ${s} 不存在`);
    if (["stub", "mention"].includes(e.status)) {
      for (const k of Object.keys(e)) if (!["id", "status", "name_en", "name_zh", "aliases", "type", "sectors"].includes(k)) fail(`${e.status} 的 Entity 不能有字段 ${k}`);
      continue;
    }
    if (e.status !== undefined) fail(`status 只能是 stub 或 mention，或者不写：${e.status}`);
    const stages = e.value_chain_stages ?? {};
    for (const [s, list] of Object.entries(stages)) {
      if (!e.sectors?.includes(s)) fail(`value_chain_stages 里的 ${s} 不在 sectors 里`);
      if (!Array.isArray(list)) { fail(`value_chain_stages.${s} 必须是列表`); continue; }
      for (const g of list) if (!db.sectors.get(s)?.stages?.some((x) => x.id === g)) fail(`Sector ${s} 没有环节 ${g}`);
    }
    for (const k of Object.keys(TEXT_FIELDS)) {
      if (e[k] === undefined) { if (k === "description" || COMMERCIAL.includes(e.type)) fail(`缺少 ${k}`); continue; }
      keys(e[k] ?? {}, ["text", "period", ...EVIDENCE], k); evidence(e[k], k); dated(e[k], k);
      if (e[k]?.tier === "undisclosed") { if (k === "description") fail("description 不能是 undisclosed"); if (e[k].text !== undefined) fail(`${k} 是 undisclosed，但是有 text`); }
      else prose(e[k]?.text, id, k);
    }
    const basics = { hq: ["country", "city", "lat", "lon"], founded: ["year"], listed: ["is_listed", "exchange", "ticker"] };
    for (const [k, own] of Object.entries(basics)) {
      if (e[k] === undefined) { if (COMMERCIAL.includes(e.type)) fail(`缺少 ${k}`); continue; }
      keys(e[k] ?? {}, [...own, ...(k === "founded" ? [] : ["period"]), ...EVIDENCE], k); evidence(e[k], k);
      if (k !== "founded") dated(e[k], k); /* 成立的年份就是数据的时间 */
      if (e[k]?.tier === "undisclosed") { for (const f of own) if (e[k][f] !== undefined) fail(`${k} 是 undisclosed，但是有 ${f}`); continue; }
      if (k === "hq") { if (!db.countries[e.hq?.country]) fail(`国家 ${e.hq?.country} 不在 data/countries.yaml 里`); if (!filled(e.hq?.city)) fail("hq 缺少 city"); }
      if (k === "founded" && !Number.isInteger(e.founded?.year)) fail("founded 的 year 必须是整数");
      if (k === "listed") { if (typeof e.listed?.is_listed !== "boolean") fail("listed 的 is_listed 必须是 true 或 false"); if (e.listed?.is_listed && !filled(e.listed.exchange)) fail("上市的公司缺少 exchange"); }
    }
    facts(e.facts, id);
    if (COMMERCIAL.includes(e.type)) {
      if (!(e.facts ?? []).some((f) => db.metrics[f?.metric]?.scale)) fail("没有规模的指标（找不到时，写一个 undisclosed 的 Fact）");
      if (!owned.has(id) && !e.listed?.is_listed && !(e.facts ?? []).some((f) => f?.metric === "ownership")) fail("没有所有者（找不到时，写一个 metric 是 ownership 的 undisclosed Fact）");
    }
    const seen = new Set();
    (e.relations ?? []).forEach((r) => {
      const what = `Relation ${r?.type} → ${r?.target}`;
      if (!r || !RELATIONS[r.type]) { fail(`${what} 的 type 不对${r?.type === "competes_with" ? "。竞争关系自动得出，不手写" : ""}`); return; }
      keys(r, KEYS.relation, what); evidence(r, what, { undisclosed: false });
      if (!db.entities.has(r.target)) fail(`${what} 的 target 不存在`);
      if (r.target === id) fail(`${what} 指向自己`);
      if (seen.has(`${r.type}|${r.target}`)) fail(`${what} 重复`); seen.add(`${r.type}|${r.target}`);
      if (!PERIOD.test(String(r.period ?? ""))) fail(`${what} 的 period 不对：${r.period}`);
      const own = OWNERSHIP.includes(r.type);
      for (const k of ["share_pct", "voting_pct"]) {
        if (r[k] === undefined || r[k] === null) continue;
        if (!own) fail(`${what} 不能有 ${k}`); else if (typeof r[k] !== "number" || r[k] <= 0 || r[k] > 100) fail(`${what} 的 ${k} 必须大于 0，并且不超过 100：${r[k]}`);
      }
      if (["owns", "owned_by"].includes(r.type) && typeof r.controlling !== "boolean") fail(`${what} 必须写 controlling（true 或 false）`);
      if (r.form !== undefined) { if (!own || !filled(r.form)) fail(`${what} 的 form 只用于所有权，并且必须是文字`); else if (r.share_pct !== undefined) fail(`${what} 有 form（不是单独的公司），所以不能有 share_pct`); }
      if (own && r.tier === "estimate" && new Set((r.source_ids ?? []).map((s) => db.sources.get(s)?.publisher)).size < 2) fail(`${what} 是 estimate。所有权需要两个不同发布者的来源`);
    });
  }

  /* ---------- 所有权的整体检查 ---------- */
  const edges = ownershipEdges(db), sum = {}, pairs = new Set();
  for (const { owner, owned: o } of edges) { const k = `${owner} → ${o}`; if (pairs.has(k)) { where = `entities/${o}`; fail(`所有权 ${k} 写了两次。同一个关系只写在一个文件里`); } pairs.add(k); }
  for (const { owner, owned: o, rel } of edges) if (rel.type !== "brand_of") for (const k of ["share_pct", "voting_pct"]) if (typeof rel[k] === "number") { ((sum[o] ??= {})[k] ??= []).push([owner, rel[k]]); }
  for (const [o, by] of Object.entries(sum)) for (const [k, list] of Object.entries(by)) {
    const t = list.reduce((a, [, p]) => a + p, 0); where = `entities/${o}`;
    if (t > 100.05) fail(`所有者的 ${k} 加起来是 ${Math.round(t * 100) / 100}%，超过 100%（${list.map(([w, p]) => `${w} ${p}%`).join("，")}）`);
  }
  const next = new Map(); for (const { owner, owned: o } of edges) (next.get(owner) ?? next.set(owner, new Set()).get(owner)).add(o);
  const state = new Map(), stack = [];
  (function () {
    const visit = (n) => {
      state.set(n, 1); stack.push(n);
      for (const m of next.get(n) ?? []) {
        if (state.get(m) === 1) { where = `entities/${m}`; fail(`所有权形成了循环：${[...stack.slice(stack.indexOf(m)), m].join(" → ")}`); }
        else if (!state.has(m)) visit(m);
      }
      stack.pop(); state.set(n, 2);
    };
    for (const n of next.keys()) if (!state.has(n)) visit(n);
  })();
  return errors;
}
