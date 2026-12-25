# 项目规则（Claude Code 会自动读取）

这是一个公开的 repo。项目的计划、进度和工作流程在 `internal/` 里，它是另一个私有的 repo。

**每次新的 session 开始时，或者上下文被压缩之后，先读 `internal/PLAN.md`（包括第 16 节附录）、`internal/PROGRESS.md` 和 `internal/WORKFLOW.md`。** 没有 `internal/` 时，停下来问用户。

## 不能违反的规则

1. 不编造任何数字或事实。没有可靠来源时写"未公开"。每个事实都有来源、数据的时间、验证的日期和级别。
2. repo 里没有任何 credential，假的也不行。`git remote -v` 会显示 token，不要直接运行它。
3. 研究笔记、检查报告、计划和进度只放 `internal/`。公开的提交说明不写内部信息。
4. 最多 2 个写作或研究的 subagent，最多 2 个 test-agent，总数最多 4 个。读网页的 subagent 也算。subagent 不再启动 subagent。
5. 只有主 session 做 commit 和 push。每次更新提交两次：先 `internal/`，后公开 repo。步骤在 `internal/WORKFLOW.md` 第 2 节。
6. 提交说明只写改了什么，不加 AI 署名。作者邮箱用 GitHub 的 noreply 邮箱。
7. 不做全局安装，不影响这台机器上的其他项目。临时文件放 `tmp/`。
8. 遇到 usage 的限制时，把状态写进 `internal/PROGRESS.md`，然后停止。
9. 不清楚的地方问用户。给用户的总结用中文，不写时间目标。

## 写数据

格式和检查规则在 [docs/DATA_MODEL.md](docs/DATA_MODEL.md)。写完以后运行 `npm run validate`。
