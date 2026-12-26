// 用法：npm run validate。检查 data/ 和 content/ 的全部数据。有问题时退出码是 1。
import { loadDb } from "./lib/data.mjs";
import { validate } from "./lib/validate.mjs";
const db = loadDb(), errors = validate(db);
if (errors.length) { console.error(errors.map((e) => "错误 " + e).join("\n")); console.error(`共 ${errors.length} 个错误`); process.exit(1); }
const n = (s) => [...db.entities.values()].filter((e) => e.status === s).length;
console.log(`数据正确：${db.sectors.size} 个 Sector，${n(undefined)} 个 Entity，${n("stub")} 个占位，${n("mention")} 个只写名字，${db.sources.size} 个来源`);
