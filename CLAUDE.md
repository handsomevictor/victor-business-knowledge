# 项目规则（Claude Code 会自动读取）

这是一个公开的 repo。项目的计划、进度和工作流程在 `internal/` 里，它是另一个私有的 repo。

**每次新的 session 开始时，或者上下文被压缩之后，先读 `internal/PLAN.md`（包括第 16 节附录）、`internal/PROGRESS.md` 和 `internal/WORKFLOW.md`。** 没有 `internal/` 时，停下来问用户。

## 绝对的红线：机器资源

用户在 2026-12-26 规定。任何情况下都不能跳过，也不能为了更快而放宽。主 session 和全部 subagent 都要遵守。启动 subagent 时，把这一节写进它的任务。

这台机器还运行用户的其他项目。这个项目不能影响它们。

- **上限：1 个 CPU 核（机器有 4 个），2 GB 内存，最低的优先级，同一时间只运行 1 个重的命令。**
- 重的命令是：浏览器，截图，页面检查，把 PDF 转成图片，以及任何会连续占用 CPU 的命令。它们**只能**用 `sh internal/tools/lite.sh <命令>` 运行。
- `lite.sh` 不能用时，停下来告诉用户。不能直接运行重的命令。
- 平时只检查改动的页面。全部页面只在发布以前检查一次。
- 不在后台留下浏览器。只停止自己启动的进程，不按名称批量停止。
- 只有用户可以改这个上限。

## 不能违反的规则

1. 不编造任何数字或事实。没有可靠来源时写"未公开"。每个事实都有来源、数据的时间、验证的日期和级别。
2. repo 里没有任何 credential，假的也不行。`git remote -v` 会显示 token，不要直接运行它。
3. 研究笔记、检查报告、计划和进度只放 `internal/`。公开的提交说明不写内部信息。
4. subagent 的总数最多 6 个，读网页的也算。subagent 不再启动 subagent。同一时间最多 2 个工作单元。
5. 只有主 session 做 commit 和 push。每次更新提交两次：先 `internal/`，后公开 repo。步骤在 `internal/WORKFLOW.md` 第 2 节。
6. 提交说明只写改了什么，不加 AI 署名。作者邮箱用 GitHub 的 noreply 邮箱。
7. 不做全局安装，不影响这台机器上的其他项目。临时文件放 `tmp/`。机器资源的上限见上面的红线。
8. 遇到 usage 的限制时，把状态写进 `internal/PROGRESS.md`，然后停止。
9. 不清楚的地方问用户。给用户的总结用中文，不写时间目标。

## 写数据

格式和检查规则在 [docs/DATA_MODEL.md](docs/DATA_MODEL.md)。写完以后运行 `npm run validate`。
