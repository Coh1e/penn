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

0.10.0 检查器在解压后的完整包中登记跨卡修订，从新决定反查旧候选，核对待确认和已失效的复核结果及双语操作顺序。用 tests/actions.test.cjs 检查已采纳但待修的清单与逐版撤销。用 tests/roundtrip.test.cjs 检查补引、撤回、循环、复核后再次改口及旧 revision。

从 0.9.0 起，检查器还会让候选引用一条作者消息，确认补答前无待复核项，补答后能反查原候选。跨篇、多来源、重复写入、错误角色、丢失来源和已读位置由 tests/roundtrip.test.cjs 覆盖。嵌套作品恢复测试核对来源路径与消息标识。界面脚本在重新定位后模拟作者改口，检查卡片显示旧决定和后续回复。

### 讨论查询的规模

Windows 沙箱中用 Node.js 24 单次顺序测量。200 篇各 2000 个汉字，均匀写入初始批注，没有候选、回复和快照。每次启动独立进程，计入 JSON 输出时间。以下数据仅反映该环境的扫描成本。

| 讨论数 | 单篇 list --all | 全作 list --all | 全作 impacts | 全作 list 输出字节 |
| ---: | ---: | ---: | ---: | ---: |
| 500 | 1.31 s | 1.66 s | 1.26 s | 1674134 |
| 2000 | 5.19 s | 4.54 s | 4.97 s | 3087364 |
| 5000 | 8.53 s | 9.27 s | 7.25 s | 5914714 |

单篇仍扫描作品讨论。impacts 省去全文输出，仍要读取讨论。含长回复、多重关联、并发写入时需另外测量。本次没有测峰值内存。


## 客户端复测

在有 Obsidian、Playwright 和 Node.js 24 的 Windows 环境运行 node tools/obsidian-smoke.cjs。按需设置 OBSIDIAN_EXE 和 OBSIDIAN_ASAR 指向本机程序和桌面版本包。脚本在 dist/smoke 下创建独立配置和《公筷》测试库，模拟 AI 回复，检查编辑、试读、重开、采纳、撤销和定位。输出含本机路径，不随包分发。

真实 AI 客户端需另测。向客户端提供完整包和对应 Wiki，按[手册](guide.md)操作。确认 AI 先询问范围，只处理指定讨论。分别试用原生技能和直接运行脚本的入口。无本地执行能力时应明确停止。

## 素材

横幅使用 Coh1e/artwork 的 artwork-2026-11-13 版 delivery/digby/digby-create-512.png。Digby 由 Coh1e 用于自有项目，第三方复制、修改、再分发或商业使用需单独授权。插件的第三方声明见 [THIRD_PARTY_NOTICES.txt](../plugin/THIRD_PARTY_NOTICES.txt)。

## 0.11.0 回归验证

tests/roundtrip.test.cjs 覆盖阅读进度、无批注资料、修订例外与 --reviewed。tests/restore.test.cjs 核对恢复后的 recheck。tests/actions.test.cjs 检查采纳、补答、改稿、撤销、手改和关闭。隔离桌面脚本检查交稿前后的「正文待修」，并验证采纳新版后提示消失。解压核验额外运行 inbox、progress 和 inventory。

## 0.12.0 回归验证

roundtrip 覆盖阅读游标、继承与取代、补引和无关回复。restore 核对恢复后阅读进度。actions 验证原文未改不能误关、替代稿须采纳后复核、手改回退和五种关闭依据。桌面脚本在采纳「爸爸」后检查待核验提示，再对实际文字复核、关闭、撤销和重做。完整包检查器从解压目录验证文稿进度及追溯命令。

## 0.13.0 回归验证

actions 覆盖《背光》的两个问题、已修重开、丢失引文和语境改变。roundtrip 覆盖阅读位置、可选旧文比较、依赖变化、改名与副本。restore 验证新引用在子目录恢复后的路径。桌面脚本会修改测试库年表并检查卡片重新显示待核验与引文提示。
