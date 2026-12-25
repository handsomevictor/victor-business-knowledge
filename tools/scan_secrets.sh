#!/bin/sh
# 推送前运行：检查全部提交和现在的文件里有没有密钥、邮箱和本机路径。
# 用法：先 commit，再运行 sh tools/scan_secrets.sh，通过以后才 push。需要 gitleaks。
cd "$(dirname "$0")/.." || exit 1
G=.tools/gitleaks
[ -x "$G" ] || G=$(command -v gitleaks) || { echo "找不到 gitleaks"; exit 1; }
n=$(git ls-files -mo --exclude-standard | wc -l | tr -d ' ')
[ "$n" = 0 ] || echo "提醒：有 $n 个文件还没有提交。提交它们以后要再扫描一次。"
"$G" git --no-banner --redact . || exit 1
"$G" git --staged --no-banner --redact . || exit 1
if git ls-files | grep -E '^(internal|_reference)(/|$)'; then echo "内部文件进入了公开 repo"; exit 1; fi
bad=$(git ls-files -co --exclude-standard | grep -v -e '^package-lock.json$' -e '^tools/scan_secrets.sh$' | tr '\n' '\0' | xargs -0 grep -nIE '/Users/[a-z]+/|(^|[^A-Za-z0-9._~-])/home/[a-z]+/|github_pat_|gh[pousr]_[A-Za-z0-9]{20}|[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.(com|org|net|cn|io|fr|ch)')
# 第一个提交是在 GitHub 上创建 repo 时产生的，所以不检查它的作者
first=$(git rev-list --max-parents=0 HEAD)
who=$(git log --format='%ae%n%ce' "$first..HEAD" | sort -u | grep -v -e 'users.noreply.github.com$' -e '^noreply@github.com$')
if [ -n "$bad$who" ]; then echo "发现邮箱、token 或本机路径："; printf '%s\n' "$bad" "$who"; exit 1; fi
echo "没有发现密钥、邮箱、本机路径或内部文件"
