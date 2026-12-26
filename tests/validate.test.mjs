// 测试第 5.4 节的每一条规则：正确的虚构数据没有错误，每一种错误都会被发现。
import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { ROOT, loadDb, fingerprint, isReviewed, formatValue, formatPeriod, periodKey, valueRanks } from "../tools/lib/data.mjs";
import { validate } from "../tools/lib/validate.mjs";
import { lines, structure } from "../tools/lib/charts.mjs";

const load = () => loadDb({ dataDir: path.join(ROOT, "tests/fixture/data"), contentDir: path.join(ROOT, "tests/fixture/content") });
const run = (change) => { const db = load(); change?.(db, db.entities.get("example-group"), db.entities.get("example-brand")); return validate(db, { today: "2025-12-31" }); };
const finds = (name, re, change) => test(name, () => { const e = run(change); assert.ok(e.some((m) => re.test(m)), `应该发现 ${re}，实际是：\n${e.join("\n")}`); });

test("正确的数据没有错误", () => assert.deepEqual(run(), []));
test("网站的数据没有错误", () => assert.deepEqual(validate(loadDb()), []));

finds("Fact 缺少来源", /缺少 source_ids/, (d, g) => { delete g.facts[0].source_ids; });
finds("Fact 缺少验证日期", /缺少 verified_on/, (d, g) => { delete g.facts[0].verified_on; });
finds("Fact 缺少级别", /缺少 tier/, (d, g) => { delete g.facts[0].tier; });
finds("Relation 缺少来源", /Relation owns.*缺少 source_ids/, (d, g) => { g.relations[0].source_ids = []; });
finds("Relation 缺少数据的时间", /Relation owns.*period/, (d, g) => { delete g.relations[0].period; });
finds("描述缺少数据的时间", /description 的 period/, (d, g) => { delete g.description.period; });
finds("来源不存在", /来源 nope 不存在/, (d, g) => { g.facts[0].source_ids = ["nope"]; });
finds("target 不存在", /target 不存在/, (d, g) => { g.relations[0].target = "nope"; });
finds("没有描述", /缺少 description/, (d, g) => { delete g.description; });
finds("没有 Sector", /没有所属的 Sector/, (d, g) => { g.sectors = []; });
finds("Sector 不存在", /Sector nope 不存在/, (d, g) => { g.sectors.push("nope"); });
finds("所有权超过 100%", /超过 100%/, (d, g, b) => { const f = structuredClone(b); f.id = "example-other"; f.name_en = "Other Owner"; f.relations = [{ ...g.relations[0], share_pct: 41, voting_pct: 1 }]; d.entities.set(f.id, f); });
finds("所有权循环", /循环/, (d, g, b) => { b.relations.push({ ...g.relations[0], target: "example-group" }); });
finds("brand_of 也参加循环检查", /循环/, (d, g) => { g.relations.push({ type: "brand_of", target: "example-brand", period: "2024", source_ids: ["example-report"], verified_on: "2025-12-02", tier: "official" }); });
finds("estimate 没有 note", /是 estimate，但是没有 note/, (d, g, b) => { delete b.relations[0].note; });
finds("disputed 没有 note", /是 disputed，但是没有 note/, (d, g) => { delete g.facts[2].note; });
finds("disputed 没有另一方的说法", /没有 counter/, (d, g) => { delete g.facts[2].counter; });
finds("estimate 没有作者", /没有 author/, (d, g, b) => { delete b.relations[0].author; });
finds("把新闻标成 official", /没有官方类型的来源/, (d, g) => { g.facts[0].source_ids = ["example-news-a"]; });
finds("undisclosed 没有 note", /是 undisclosed，但是没有 note/, (d, g) => { delete g.profit_source.note; });
finds("undisclosed 有值", /是 undisclosed，但是有 value/, (d, g) => { Object.assign(g.facts[0], { tier: "undisclosed", note: "x" }); });
finds("验证日期在未来", /在未来/, (d, g) => { g.facts[0].verified_on = "2026-01-01"; });
finds("验证日期不存在", /不是日期/, (d, g) => { g.facts[0].verified_on = "2025-02-30"; });
finds("所有权只有一个估计来源", /两个不同发布者/, (d, g) => { Object.assign(g.relations[0], { tier: "estimate", author: "x", note: "x", source_ids: ["example-news-a"] }); });
finds("文字里直接写数字", /直接写了数字/, (d, g) => { g.description.text += "它有 12 个品牌。"; });
finds("文字里的公司没有链接", /没有写成链接/, (d, g) => { g.description.text += "它和 Example Maker 合作。"; });
finds("文字引用的 Fact 不存在", /引用的 Fact/, (d, g) => { g.description.text += "{{nope}}"; });
finds("手写竞争关系", /自动得出/, (d, g) => { g.relations.push({ type: "competes_with", target: "example-maker" }); });
finds("占位 Entity 有多余的字段", /stub 的 Entity 不能有/, (d) => { d.entities.get("example-maker").facts = []; });
finds("没有入选的 Entity 有多余的字段", /mention 的 Entity 不能有/, (d) => { Object.assign(d.entities.get("example-maker"), { status: "mention", facts: [] }); });
finds("入选清单里有 mention", /是 mention/, (d) => { d.entities.get("example-maker").status = "mention"; });
finds("同一个所有权写了两次", /写了两次/, (d, g, b) => { b.relations.push({ ...g.relations[0], type: "owned_by", target: "example-group" }); });
finds("owned_by 没有写是否控股", /必须写 controlling/, (d, g, b) => { const r = { ...g.relations[0], type: "owned_by", target: "example-group" }; delete r.controlling; g.relations.shift(); b.relations.push(r); });
finds("市场份额的品牌不是 Entity", /不是一个 Entity/, (d) => { d.sectors.get("example-sector").facts[0].segment.name = "Nope"; });
finds("市场份额和 Entity 的文件不同", /它自己的文件写的是 29/, (d, g, b) => { b.facts.push({ ...d.sectors.get("example-sector").facts[0], segment: { dimension: "市场", name: "x" }, value: 29 }); });
finds("店名有股权的比例", /不能有 share_pct/, (d, g) => { g.relations[0].form = "店名"; });
finds("不认识的字段", /不认识的字段/, (d, g) => { g.facts[0].valeu = 1; });
finds("没有所有者", /没有所有者/, (d, g, b) => { g.relations = []; b.listed.is_listed = false; });
finds("没有中文名称的货币", /货币没有中文名称/, (d, g) => { g.facts[0].unit = "XYZ_million"; });
finds("重复的 Fact", /重复/, (d, g) => { g.facts.push({ ...g.facts[0], id: "again" }); });

test("owned_by 和 owns 是同一个关系的两种写法", () => assert.deepEqual(run((d, g, b) => { b.relations.push({ ...g.relations.shift(), type: "owned_by", target: "example-group" }); }), []));
test("两个估计来源可以用于所有权", () => assert.deepEqual(run((d, g) => Object.assign(g.relations[0], { tier: "estimate", author: "x", note: "x", source_ids: ["example-news-a", "example-news-b"] })), []));
test("内容或来源改动以后，检查记录失效", () => {
  const db = load(), h = fingerprint(db, "entity", "example-group"); db.reviews["entity/example-group"] = { hash: h };
  assert.equal(isReviewed(db, "entity", "example-group"), true);
  const s = db.sources.get("example-report"); s._raw += " ";
  assert.equal(isReviewed(db, "entity", "example-group"), false);
});
test("时间的排序", () => {
  const order = ["FY2017", "2017", "2025-Q1", "FY2025", "2025-H2", "FY2026", "2026-07-01", "2026-09-30", "2026-09", "2026-Q4"];
  assert.deepEqual([...order].reverse().sort((a, b) => periodKey(a) - periodKey(b)), order);
  const half = ["FY2026-H1", "FY2026", "FY2027-H1", "FY2027"];
  assert.deepEqual([...half].reverse().sort((a, b) => periodKey(a) - periodKey(b)), half);
});
test("句子里的时间", () => {
  assert.deepEqual(["2025", "2025-08", "2025-08-07", "FY2025", "2025-H1"].map(formatPeriod), ["2025 年", "2025 年 8 月", "2025 年 8 月 7 日", "FY2025", "2025-H1"]);
});
test("数值的排序：先按单位分组，再按完整的数值", () => {
  const f = (value, unit) => ({ value, unit }), list = [f(39601, "count"), f(22420, "EUR_million"), f(3, "EUR_billion"), f(null, "EUR_million"), f(2.4, "count_thousand"), f(17.6, "percent"), f(3000, "EUR_million")], r = valueRanks(list);
  assert.deepEqual(list.map((x) => r.get(x)), [4, 2, 1, 0, 3, 5, 1]);
});
test("数值的显示", () => {
  assert.equal(formatValue(1500, "CHF_million"), "15 亿 CHF"); assert.equal(formatValue(90, "CHF_million"), "9,000 万 CHF");
  assert.equal(formatValue(12.5, "percent"), "12.5%"); assert.equal(formatValue(null, "percent"), "未公开"); assert.equal(formatValue(1.2, "count_million"), "120 万");
});

/* 图表 */
const page = { cite: () => 1, factLabel: () => "", raw: () => "", value: (f) => f.value, ref: () => "" }, metrics = { market_share: { name_zh: "市场份额" }, revenue: { name_zh: "收入" } };
const share = (name, period, value, tier = "estimate") => ({ metric: "market_share", segment: { dimension: "集团", name }, value, unit: "percent", period, tier, author: "X" });
test("折线图只连接相邻的年份，有争议的点是空心的", () => {
  const h = lines(page, [share("A", 2020, 1), share("A", 2022, 2), share("A", 2023, 3, "disputed"), share("B", 2020, 4), share("B", 2021, 4), share("B", 2022, 4), share("C", 2020, 9)], metrics, { metric: "market_share", dimension: "集团" });
  const [a, b] = [...h.matchAll(/<path class="l\d" d="([^"]+)"/g)].map((m) => m[1].replace(/[^ML]/g, ""));
  assert.equal(a, "MML"); assert.equal(b, "MLL"); assert.equal(h.match(/class="pt [^"]*open/g).length, 1); assert.ok(!h.includes(">C<"), "少于三年的名称不画");
});
test("结构图把“其他”放在最后", () => {
  const f = (name, value) => ({ metric: "revenue", segment: { dimension: "市场", name }, value, unit: "CHF_million", period: 2025, tier: "official" });
  assert.deepEqual([...structure(page, [f("其他市场", 9), f("日本", 1), f("美国", 3)], metrics).matchAll(/class="hname"><span>([^<]+)/g)].map((m) => m[1]), ["美国", "日本", "其他市场"]);
});
