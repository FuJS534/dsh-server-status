#!/bin/sh
# dsh-server-status 安装脚本：装到 dsh profile，并在 dsh-go 手机端建原生面板目录。
# 用法：sh install.sh [--dry]
set -eu

DRY=0
for arg in "$@"; do
  case "$arg" in
    --dry) DRY=1 ;;
    -h|--help)
      printf '用法：sh install.sh [--dry]\n  --dry  只打印会做的事，不落盘\n'
      exit 0
      ;;
    *) printf '未知参数：%s\n' "$arg" >&2; exit 2 ;;
  esac
done

HERE="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
DSH_ROOT="${DSH_HOME:-$HOME/.dsh}"
PROFILE="${DSH_PROFILE:-web}"
say() { printf '%s\n' "$*"; }

# 第 1 步：dsh-go 手机端的原生面板目录（$HOME/.dsh/dsh-go/plugins/<包名>/）
if [ -f /etc/dsh-app/runtime.json ]; then
  NATIVE="$DSH_ROOT/dsh-go/plugins/dsh-server-status"
  say "▸ 建原生面板目录：$NATIVE"
  if [ "$DRY" = "1" ]; then
    say "  [dry] 会复制 lib / cordis.patch.yml / package.json / README.md / CHANGELOG.md / LICENSE"
  else
    rm -rf "$NATIVE.new.$$" "$NATIVE"
    mkdir -p "$NATIVE.new.$$"
    for f in lib cordis.patch.yml package.json README.md CHANGELOG.md LICENSE; do
      cp -R "$HERE/$f" "$NATIVE.new.$$/$f"
    done
    mv "$NATIVE.new.$$" "$NATIVE"
    say "  ✔ 原生面板目录已就位"
  fi
else
  say "▸ 非 dsh-go 手机端环境，跳过原生面板目录"
fi

# 第 2 步：注册到 dsh profile
if [ "$DRY" = "1" ]; then
  say "▸ [dry] 会执行：dsh plugin --profile $PROFILE add $HERE"
  exit 0
fi
if command -v dsh >/dev/null 2>&1; then
  say "▸ 注册插件到 profile：$PROFILE"
  if dsh plugin --profile "$PROFILE" add "$HERE"; then
    # dsh plugin 只是转发 pnpm；要让宿主把插件当 profile 层加载，
    # 还必须把包名写进 profile 的 dsh.profile.bundles。
    PROFILE_JSON="$DSH_ROOT/profiles/$PROFILE/package.json"
    if [ -f "$PROFILE_JSON" ] && command -v node >/dev/null 2>&1; then
      node - "$PROFILE_JSON" <<'NODE'
const fs = require('node:fs')
const file = process.argv[2]
try {
  const j = JSON.parse(fs.readFileSync(file, 'utf8'))
  j.dsh = j.dsh || {}
  j.dsh.profile = j.dsh.profile || {}
  if (!Array.isArray(j.dsh.profile.bundles)) j.dsh.profile.bundles = []
  if (!j.dsh.profile.bundles.includes('dsh-server-status')) {
    j.dsh.profile.bundles.push('dsh-server-status')
    fs.writeFileSync(file, JSON.stringify(j, null, 2) + '\n')
  }
} catch (error) {
  console.error(`  ⚠ 没能把 dsh-server-status 写进 profile 的 bundles：${error.message}`)
}
NODE
    fi
    say "  ✔ 插件已装入，重启 dsh / App 后生效"
  else
    say "  ⚠ dsh plugin add 失败：稍等十几秒重跑一次（可能被写锁挡住）"
    exit 1
  fi
else
  say "⚠ 没找到 dsh 命令：原生面板目录（如适用）已就位，profile 请手动添加"
fi
