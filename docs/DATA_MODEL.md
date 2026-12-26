# 数据模型

相关文档：[README](../README.md)

全部内容先写成 YAML 文件。`npm run validate` 检查它们。有错误时，网站不会生成。

## 1. 文件

| 文件 | 内容 |
|---|---|
| `data/entities/<id>.yaml` | 一个公司、集团、品牌、基金、家族、基金会、国家机构或个人 |
| `data/sectors/<id>.yaml` | 一个行业：价值链的环节，收录的公司，行业的数字 |
| `data/sources/<id>.yaml` | 一个来源 |
| `content/sectors/<id>.md` | 一个行业的入门文字 |
| `data/metrics.yaml` | 指标的清单。新的指标先加在这里 |
| `data/countries.yaml` | 国家和地区的中文名 |
| `data/places.yaml` | 城市和地区在地图上的位置。只用于画图 |
| `data/reviews.json` | 检查记录。只由 `tools/mark_reviewed.mjs` 写 |

`id` 只用小写英文字母、数字和连字符。它和文件名相同。

## 2. 每个事实都有的字段

数字、关系、描述、总部、成立年份和上市的情况都是事实。它们都有这些字段：

| 字段 | 说明 |
|---|---|
| `source_ids` | 来源的列表 |
| `period` | 数据对应的时间：`FY2025`，`2025`，`FY2025-H1`，`2025-H1`，`2025-Q3`，`2025-11` 或 `2025-12-25`。`FY` 按财年结束的那一年写：在 2026 年 3 月结束的财年是 `FY2026`。`founded` 不需要它 |
| `verified_on` | 打开来源并且确认的日期 |
| `tier` | 可信度级别 |
| `note` | 说明。`estimate`、`disputed` 和 `undisclosed` 必须有 |
| `author` | 谁做的估计。`estimate` 和 `disputed` 必须有 |
| `counter` | 反对的一方：`{ party, claim, source_ids }`。只有 `disputed` 有，并且必须有 |

可信度级别：

| `tier` | 意思 | 要求 |
|---|---|---|
| `official` | 官方 | 至少一个来源的类型是年报、监管文件、公司公告、公司官网、官方统计或政府网站 |
| `estimate` | 公认的估计 | 必须写作者和说明 |
| `disputed` | 有争议 | 必须写两方的说法 |
| `undisclosed` | 未公开 | 不写值。`note` 写明查过哪里 |

## 3. Entity

```yaml
id: example-group
name_en: Example Group
name_zh: 示例集团          # 没有通用的中文名时不写
aliases: [ExG]             # 用于搜索
type: group                # company group brand fund state family foundation person
sectors: [watches]
value_chain_stages: { watches: [movements, brands] }   # 按 Sector 分开写
hq: { country: CH, city: Example City, period: FY2025, source_ids: [example-report], verified_on: 2026-12-25, tier: official }
founded: { year: 1900, source_ids: [example-report], verified_on: 2026-12-25, tier: official }
listed: { is_listed: true, exchange: EXAMPLE, ticker: EXG, period: FY2025, source_ids: [example-report], verified_on: 2026-12-25, tier: official }
description: { text: "两到四句。", period: FY2025, source_ids: [example-report], verified_on: 2026-12-25, tier: official }
business: { … }            # 主营业务，格式和 description 相同
revenue_structure: { … }   # 收入结构
profit_source: { tier: undisclosed, verified_on: 2026-12-25, note: 年报没有写。 }
facts:
  - { id: revenue-2025, metric: revenue, value: 0, unit: CHF_million, period: FY2025, source_ids: [example-report], verified_on: 2026-12-25, tier: official }
  - { metric: revenue, segment: { dimension: 地区, name: 亚洲 }, value: 0, unit: CHF_million, period: FY2025, … }
relations:
  - { type: owns, target: example-brand, share_pct: 60, voting_pct: 80, controlling: true, period: 2025-12-31, … }
```

- 这个例子里的值是占位符，不是真实的数据。
- 公司、集团、品牌和基金必须有 `hq`、`founded`、`listed`、四段文字、至少一个规模的指标，以及所有者。没有可靠的数据时，写 `undisclosed`。
- 口径不同的历史数据加一个字段 `basis`，用几个字说明差别，例如 `basis: 包括已经卖出的子公司`。走势图用浅色显示它。
- 市场份额写明是哪个市场：`segment: { dimension: 市场, name: 全球瑞士手表零售额 }`。
- 从官方来源推算的事实标为 `official`，并且 `note` 写明"推算"和推算的依据。政府的商业登记用来源类型 `regulatory_filing`。
- 占位的 Entity 写 `status: stub`。它入选了，但是还没有写完。它只有 `id`、`name_en`、`name_zh`、`aliases`、`type` 和 `sectors`。页面显示"待补充"。
- 没有入选的公司写 `status: mention`，字段和 `stub` 相同。它只有名称：没有页面，没有链接，也不出现在搜索里。文字里仍然写 `[[id]]`，页面显示普通文字。
- `unit`：`percent`，`year`，`text`，`count`，或者三个字母的货币。`count` 和货币后面可以加 `_thousand`、`_million` 或 `_billion`。货币的中文名称写在 `tools/lib/data.mjs` 的 `CURRENCIES` 里，页面用它解释缩写。

图表从 Fact 自动生成：

- 走势图：同一个指标、单位和分类至少有三个年份。
- 收入结构和利润结构：`revenue` 和 `operating_profit`，同一个 `dimension` 和同一个时间至少有两类。
- 地图：`dimension: 地区` 的收入。地区的名称必须在 `data/places.yaml` 里。

## 4. Relation

关系写在出发的 Entity 的文件里。方向很重要。

| `type` | 出发 → `target` | 可以有的字段 |
|---|---|---|
| `owns` | 所有者 → 被拥有的公司 | `share_pct`（股权），`voting_pct`（投票权），`controlling`（必须写） |
| `owned_by` | 被拥有的公司 → 所有者。只在所有者没有自己的文件时用（`status: mention`） | 和 `owns` 相同 |
| `brand_of` | 品牌 → 公司或集团 | |
| `invests_in` | 基金 → 公司 | `share_pct`，`voting_pct` |
| `supplies` | 供应商 → 客户 | |
| `retails` | 零售商 → 它销售的品牌 | |
| `distributes` | 分销商 → 品牌 | |
| `licenses` | 授权方 → 被授权方 | |
| `manufactures_for` | 代工厂 → 品牌 | |
| `franchises` | 品牌方 → 加盟商 | |

- 比例没有公开时，不写 `share_pct`。页面显示"未公开"。
- 被拥有的只是一个店名，不是单独的公司时，加 `form: 店名`，不写 `share_pct`。页面用这个词代替比例。
- 同一个所有权的关系只写在一个文件里。
- 前四种是所有权的关系。`tier` 是 `estimate` 时，需要两个不同发布者的来源。
- 竞争关系不手写。脚本从"同一个 Sector 的同一个环节"自动得出它。

## 5. 文字里的标记

描述、入门文字和用文字写的 Fact 使用同样的标记：

| 标记 | 作用 |
|---|---|
| `[[example-group]]` | 链接到一个 Entity，显示它的英文名 |
| `[[example-group\|这个集团]]` | 链接到一个 Entity，显示别的文字 |
| `{{revenue-2025}}` | 显示这个文件里的一个 Fact |
| `{{example-group/revenue-2025}}` | 显示另一个 Entity 或 Sector 的 Fact |
| `{{revenue-2025@time}}` | 只显示这个 Fact 的时间，例如“2025 年”。文字里比较不同年份的数字时使用 |
| `` `EX-100` `` | 型号。里面可以有数字 |

- 文字里不能直接写数字。数字必须来自 Fact。
- 提到一个已有的 Entity 时，必须写成链接。

## 6. Sector 和来源

```yaml
id: watches
status: active             # planned：主页显示"正在准备"
order: 1
name_zh: 手表
name_en: Watches
summary: 一句说明。
scale_metric: revenue      # 公司表格最后一列的指标
scale_segment: 手表        # 可以不写。先用这个分类的数字，没有时用整个公司的数字
stages:                    # 从上游到下游
  - { id: movements, name_zh: 机芯, name_en: Movements, description: 一句说明。 }
listing:                   # reason: rank（大）, exception（有特色）, chain（价值链里重要）
  - { entity: example-group, reason: rank }
facts: []
```

- 品牌和集团的市场份额写在 Sector 的 `facts` 里：`segment: { dimension: 品牌, name: Example Brand }`，或者 `dimension: 集团`。名称是一个 Entity 的 `name_en` 或 `aliases` 里的一个。那个 Entity 自己的文件也写了同一年的份额时，两个数值必须相同。
- 市场份额图，走势图，价值链图，"公司和环节"的矩阵都自动生成。矩阵的来源是公司的 `business`。

```yaml
id: example-report
title: Example Annual Report
publisher: Example Group
url: https://example.com/report
published_on: 2026-03-01   # 页面没有写日期时，写 null，并且写 note
type: annual_report        # regulatory_filing company_announcement company_website official_statistics government reference industry_report news
```

## 7. 检查和发布

`npm run validate` 还检查这些：来源和 `target` 存在，所有权的比例加起来不超过 100%，所有权没有形成循环，没有重复的 Fact，没有不认识的字段。

发布版只显示通过了全部检查的内容。检查的结果和内容的指纹记录在 `data/reviews.json`。内容或它的来源有改动时，指纹不再相符，内容必须重新检查。
