// 全部 pass 通过以后运行：node tools/mark_reviewed.mjs entity/<id> 或 sector/<id>
// 它确认 internal/reviews/ 里有全部 pass 的报告，然后把内容的指纹写进 data/reviews.json。
// 报告的位置：internal/reviews/<sector>/<id>/pass-a.md 到 pass-e.md。报告的第一行必须是 “结果：通过”。
import fs from "node:fs";
import path from "node:path";
import { ROOT, loadDb, fingerprint } from "./lib/data.mjs";
import { validate } from "./lib/validate.mjs";
const db = loadDb(), errors = validate(db);
if (errors.length) { console.error("数据有错误。先运行 npm run validate"); process.exit(1); }
const file = path.join(ROOT, "data/reviews.json"), args = process.argv.slice(2);
if (!args.length) { console.error("用法：node tools/mark_reviewed.mjs entity/<id> …"); process.exit(1); }
for (const key of args) {
  const [kind, id] = key.split("/"), obj = { entity: db.entities, sector: db.sectors }[kind]?.get(id);
  if (!obj) { console.error(`没有 ${key}`); process.exit(1); }
  const dirs = (kind === "sector" ? [id] : obj.sectors).map((s) => path.join(ROOT, "internal/reviews", s, kind === "sector" ? "_sector" : id)), dir = dirs.find((d) => fs.existsSync(d));
  if (!dir) { console.error(`${key} 没有检查报告：${dirs.join(" 或 ")}`); process.exit(1); }
  for (const p of ["a", "b", "c", "d", "e"]) {
    const f = path.join(dir, `pass-${p}.md`), first = fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n")[0].trim() : "没有报告";
    if (first !== "结果：通过") { console.error(`${key} 的 pass ${p.toUpperCase()} 没有通过：${first}`); process.exit(1); }
  }
  db.reviews[key] = { hash: fingerprint(db, kind, id), date: new Date().toISOString().slice(0, 10) };
  console.log(`${key} 已记录`);
}
fs.writeFileSync(file, JSON.stringify(Object.fromEntries(Object.entries(db.reviews).sort()), null, 2) + "\n");
