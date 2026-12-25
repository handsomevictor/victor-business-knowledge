// 读取 data/ 和 content/，并且提供验证脚本和 build 脚本共用的小函数。
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export const ENTITY_TYPES = { company: "公司", group: "集团", brand: "品牌", fund: "基金", state: "国家或政府机构", family: "家族", foundation: "基金会", person: "个人" };
export const TIERS = { official: "官方", estimate: "估计", disputed: "有争议", undisclosed: "未公开" };
export const SOURCE_TYPES = {
  annual_report: "年报", regulatory_filing: "监管文件", company_announcement: "公司公告", company_website: "公司官网",
  official_statistics: "官方统计", industry_report: "行业报告", news: "新闻报道",
};
export const OFFICIAL_SOURCE_TYPES = ["annual_report", "regulatory_filing", "company_announcement", "company_website", "official_statistics"];
/* 关系的方向：出发的 Entity → target。out 和 in 是两边的页面上显示的名称 */
export const RELATIONS = {
  owns: { group: "ownership", out: "拥有", in: "所有者" },
  brand_of: { group: "ownership", out: "属于", in: "旗下品牌" },
  invests_in: { group: "ownership", out: "投资了", in: "投资方" },
  supplies: { group: "chain", out: "供应给", in: "供应商" },
  retails: { group: "chain", out: "销售的品牌", in: "零售商" },
  distributes: { group: "chain", out: "分销的品牌", in: "分销商" },
  licenses: { group: "chain", out: "授权给", in: "授权方" },
  manufactures_for: { group: "chain", out: "代工的品牌", in: "代工厂" },
  franchises: { group: "chain", out: "加盟商", in: "品牌方" },
};
export const TEXT_FIELDS = { description: "描述", business: "主营业务", revenue_structure: "收入结构", profit_source: "利润的主要来源" };

export const sha = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);

function readDir(dir, errors) {
  const out = new Map();
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).sort()) {
    if (f.startsWith(".")) continue;
    if (!f.endsWith(".yaml")) { errors.push(`${path.basename(dir)}/${f}: 只能放 .yaml 文件`); continue; }
    const raw = fs.readFileSync(path.join(dir, f), "utf8"), id = f.slice(0, -5);
    let obj;
    try { obj = YAML.parse(raw); } catch (e) { errors.push(`${path.basename(dir)}/${f}: YAML 有错 — ${e.message.split("\n")[0]}`); continue; }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) { errors.push(`${path.basename(dir)}/${f}: 文件是空的，或者结构不对`); continue; }
    if (obj.id !== id) errors.push(`${path.basename(dir)}/${f}: id 必须和文件名相同（现在是 ${obj.id}）`);
    Object.defineProperty(obj, "_raw", { value: raw, enumerable: false, writable: true });
    out.set(id, obj);
  }
  return out;
}

/* DATA_DIR 和 CONTENT_DIR 只用于测试 */
export function loadDb({ dataDir = path.join(ROOT, "data"), contentDir = path.join(ROOT, "content") } = {}) {
  const errors = [], yaml = (f) => { const p = path.join(dataDir, f); return fs.existsSync(p) ? YAML.parse(fs.readFileSync(p, "utf8")) ?? {} : {}; };
  const db = {
    entities: readDir(path.join(dataDir, "entities"), errors),
    sectors: readDir(path.join(dataDir, "sectors"), errors),
    sources: readDir(path.join(dataDir, "sources"), errors),
    metrics: yaml("metrics.yaml"), countries: yaml("countries.yaml"), places: yaml("places.yaml"),
    reviews: fs.existsSync(path.join(dataDir, "reviews.json")) ? JSON.parse(fs.readFileSync(path.join(dataDir, "reviews.json"), "utf8")) : {},
    content: new Map(), loadErrors: errors,
  };
  for (const id of db.sectors.keys()) { const p = path.join(contentDir, "sectors", `${id}.md`); if (fs.existsSync(p)) db.content.set(id, fs.readFileSync(p, "utf8")); }
  return db;
}

/* 一个对象里用到的全部来源 id */
export function sourceIdsOf(obj) {
  const ids = new Set();
  (function walk(x) {
    if (Array.isArray(x)) return x.forEach(walk);
    if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) if (k === "source_ids" && Array.isArray(v)) v.forEach((s) => ids.add(s)); else walk(v);
  })(obj);
  return [...ids].sort();
}

/* 检查记录用的指纹：数据文件，入门文字，和用到的来源文件。任何一个有改动，指纹就不同 */
export function fingerprint(db, kind, id) {
  const obj = (kind === "sector" ? db.sectors : db.entities).get(id);
  if (!obj) return null;
  return sha([obj._raw, kind === "sector" ? db.content.get(id) ?? "" : "", ...sourceIdsOf(obj).map((s) => db.sources.get(s)?._raw ?? "")].join("\0"));
}
export function isReviewed(db, kind, id) { const r = db.reviews[`${kind}/${id}`]; return !!r && r.hash === fingerprint(db, kind, id); }

/* 所有权的边，统一成 所有者 → 被拥有者 */
export function ownershipEdges(db) {
  const out = [];
  for (const e of db.entities.values()) for (const r of e.relations ?? []) {
    if (r?.type === "owns" || r?.type === "invests_in") out.push({ owner: e.id, owned: r.target, rel: r });
    if (r?.type === "brand_of") out.push({ owner: r.target, owned: e.id, rel: r });
  }
  return out;
}

/* ---------- 文字里的标记 ----------
   [[entity-id]] 或 [[entity-id|显示的文字]]：链接到一个 Entity
   {{fact-id}} 或 {{owner-id/fact-id}}：显示一个 Fact 的值，点击可以看来源
   `文字`：型号或代码，里面可以有数字 */
export const TOKEN = /\[\[([a-z0-9-]+)(?:\|([^\]]+))?\]\]|\{\{(?:([a-z0-9-]+)\/)?([a-z0-9-]+)\}\}|`([^`]+)`/g;

/* ---------- 显示数值 ---------- */
const MULT = { thousand: 1e3, million: 1e6, billion: 1e9 };
export const UNIT = /^(percent|year|text|count(?:_(?:thousand|million|billion))?|[A-Z]{3}(?:_(?:thousand|million|billion))?)$/;
const num = (x, d = 2) => x.toLocaleString("en-US", { maximumFractionDigits: d });
export function formatValue(value, unit) {
  if (value === null || value === undefined) return "未公开";
  if (unit === "text") return String(value);
  if (unit === "year") return `${value} 年`;
  if (unit === "percent") return `${num(value)}%`;
  const [base, m] = unit.split("_"), full = value * (MULT[m] ?? 1), abs = Math.abs(full), tail = base === "count" ? "" : ` ${base}`;
  if (abs >= 1e8) return `${num(full / 1e8)} 亿${tail}`;
  if (abs >= 1e4) return `${num(full / 1e4)} 万${tail}`;
  return `${num(full)}${tail}`;
}
export function rawValue(value, unit) {
  if (value === null || value === undefined) return "未公开";
  if (["text", "year", "percent"].includes(unit)) return formatValue(value, unit);
  const [base, m] = unit.split("_");
  return `${num(value, 6)}${m ? ` ${m}` : ""}${base === "count" ? "" : ` ${base}`}`;
}
