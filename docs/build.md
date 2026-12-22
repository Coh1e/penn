# 从源码验证 Penn

插件面向桌面 Obsidian。安装和协作脚本需要 Node.js 18 或更高版本。以下开发步骤使用 Node.js 24 和 PowerShell 7，在 penn 仓库根目录执行。

## 构建与测试

```powershell
node tools/build.cjs
node --test tests/*.test.cjs
```

插件输出到 dist/penn。构建和单元测试无需安装 npm 包。迁移测试需要在临时目录创建目录联接。旧数据的 .hole 名称用于识别迁移来源，不要全局替换。

## 制作与复核发行包

把 [llm-wiki](https://github.com/Coh1e/llm-wiki) 和 penn 放在同一父目录，或给打包脚本传入 -Wiki 路径。两种语言的 penn.md 中以「Penn 版本号」开头的二级章节是随包操作说明的来源。版本须与 plugin/manifest.json 一致。

```powershell
./tools/package.ps1
$v = (Get-Content plugin/manifest.json -Raw | ConvertFrom-Json).version
$d = "dist/check-" + [guid]::NewGuid()
Expand-Archive "dist/penn-$v.zip" "$d/full"
Expand-Archive "dist/penn-obsidian-$v.zip" "$d/plugin"
node tools/check-release.cjs "$d/full/penn-$v" "$d/plugin/penn"
```

检查器在解压目录旁建立一次性库，执行检查、两次安装和验证。它对照独立包和安装后的插件文件，用包内脚本创建选区批注、写回并重读候选，检查原文和同库的另一篇笔记保持不变。只分发 dist 顶层两个 ZIP。

## 客户端复测

在有 Obsidian、Playwright 和 Node.js 24 的 Windows 环境运行 node tools/obsidian-smoke.cjs。按需设置 OBSIDIAN_EXE 和 OBSIDIAN_ASAR 指向本机程序和桌面版本包。脚本在 dist/smoke 下创建独立配置和《公筷》测试库，模拟 AI 回复，检查编辑、试读、重开、采纳、撤销和定位。输出含本机路径，不随包分发。

真实 AI 客户端需另测。向客户端提供完整包和对应 Wiki，按[手册](guide.md)操作。确认 AI 先询问范围，只处理指定讨论。分别试用原生技能和直接运行脚本的入口。无本地执行能力时应明确停止。

## 素材

横幅使用 Coh1e/artwork 的 artwork-2026-11-13 版 delivery/digby/digby-create-512.png。Digby 由 Coh1e 用于自有项目，第三方复制、修改、再分发或商业使用需单独授权。插件的第三方声明见 [THIRD_PARTY_NOTICES.txt](../plugin/THIRD_PARTY_NOTICES.txt)。
