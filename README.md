# 商业世界地图

一个中文的公开网站。它说明全球有哪些大的公司和品牌，谁拥有谁，每个行业怎样赚钱，以及每个行业的上游和下游是谁。

网站：<https://handsomevictor.github.io/victor-business-knowledge/>

这是一个数据项目。全部内容先写成数据文件，页面由脚本生成。每个事实都有来源、数据的时间、验证的日期和可信度级别。

内容只用于学习，不是投资建议。数据可能已经过时。

## 文档

| 文档 | 内容 |
|---|---|
| [docs/DATA_MODEL.md](docs/DATA_MODEL.md) | 数据文件怎样写：四种对象，字段，可信度级别，文字里的标记，检查的规则 |
| [CLAUDE.md](CLAUDE.md) | Claude Code 在这个项目里要遵守的规则 |

## 文件夹

| 位置 | 内容 |
|---|---|
| `data/` | 全部数据：`entities/`（公司和品牌），`sectors/`（行业），`sources/`（来源） |
| `content/` | 每个行业的入门文字 |
| `src/` | 页面的样式和脚本 |
| `tools/` | 检查数据、生成网站和检查网站的脚本 |
| `tests/` | 测试。里面的公司都是虚构的 |
| `site/` | 生成的网站。不在 repo 里 |

## 在本机运行

需要 Node.js 22 或更新的版本。依赖只安装在项目文件夹里。

```bash
npm ci
npm run validate   # 检查全部数据
npm test           # 运行测试
npm run build      # 生成 site/
npm run preview    # 打开 http://127.0.0.1:4173
npm run check      # 用浏览器检查全部页面（需要 Chromium）
```

推送到 `main` 以后，GitHub Actions 自动检查和部署。

## License

- 代码：[MIT](LICENSE)
- 数据和文字（`data/`，`content/`）：[CC BY 4.0](LICENSE-CONTENT.txt)

- 地图的陆地轮廓：[Natural Earth](https://www.naturalearthdata.com/)（公有领域）。它没有国界。

公司名和品牌名属于它们各自的所有者。这个项目和它们没有关系。发现错误时，请开一个 issue，并且附上来源的链接。
