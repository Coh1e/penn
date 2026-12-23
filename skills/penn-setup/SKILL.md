---
name: penn-setup
description: 在作者指定的本地 Obsidian 库安装或升级 Penn（主笔），保留现有设置，验证重开和数据完整性。适用于安装主笔、升级插件和检查 Penn 配置。处理文稿批注时使用 penn-review。
---

# Penn · 主笔安装与升级

**AI 接手顺序**　先读同版 penn-review/SKILL.md，在已授权的作品根运行 `node penn-review/scripts/review.cjs map 作品根`。安装前后都不要先打开库中任何笔记，README、档案也不例外。只按地图和本次授权读，consult 有明确用途才按需查，skip 和未标注不读。先核对插件的作品根，整个会话用同一根。安装后用 verify 的 workRoot.path 对齐插件实际读卡目录。默认是库根，文稿在子目录不等于卡片也在子目录。授权覆盖该根时从该根 map、交稿、复核，路径带作品子目录。若不在授权范围内或 usable 为 false，先请作者核对设置，不扩大范围或另建一套记录。

**AI handoff**　Read the matching penn-review/SKILL.md first. Run `node penn-review/scripts/review.cjs map WORK` on the authorized work root before opening any vault note, even a README or index, including during installation. Read only as authorized. Consult on demand for a concrete need. Skip excluded and unclassified files. Use the same work root as the plugin throughout. After setup use verify → workRoot.path for map, delivery and review. The plugin defaults to the vault root even for nested manuscripts. If the path exceeds permission or usable is false, confirm the setting with the author before writing. Never broaden access or start a second store.

只操作用户指定的库。先分清库根和作品子目录。用户要求用副本时，先把可见笔记、附件、隐藏数据和配置复制到新的独立目录，以下命令只指向副本。保持原库不变。脚本使用 Node.js 18 或以上版本，路径以本技能所在目录为准。安装包自带插件。若从源码运行，先构建插件并在每条命令后加 `--plugin "项目的 dist/penn 绝对路径"`。

## 先检查

```sh
node scripts/setup.cjs plan "库根"
```

核对目标、Penn 数据目录、文件数、快照数、摘要和要改的配置。只要求检查时停在这里。脚本支持默认的 `.obsidian` 配置目录。使用其他配置目录、存在嵌套的独立库或路径不明确时，先向作者核实范围，不创建重复配置。目标目录须已存在，新建空库时先按作者指定的地址创建目录。

## 已安装 Penn 时

区分网上最新版、解压包和目标库的已装版本。完整包内 VERSION 与 penn-setup/assets/penn/manifest.json 必须匹配，使用同包的技能和脚本。不同版本分目录解压。库里的插件版本较旧可以是正常升级。先确认目标是换协作说明还是升级插件。0.8.0 到 0.8.3 可只切换两个技能目录，已装插件不变。其他组合先查对应发行说明，不能默认兼容。

更新插件先备份，对原库运行新版 plan。记录原插件版本、作品目录及 data 各项的 records、digest、snapshots。核对替换范围再进入安装。验证后还请作者重开检查版本、原设置和一条旧批注，原来有历史时由作者核对旧稿。出现差异先保留备份和现状，不覆盖新稿。


0.9.0 增加候选的作者决定引用与复核。请同时使用同版本插件和技能。旧版没有这些提醒，不能沿用仅切换技能的升级办法。升级不会自动为已有候选补依据。更新后先检查一条旧讨论，再在隔离样本中验证引用和后续回复。


## 安装或升级

用户明确要求安装或升级后，在目标库关闭且旧版和技能都停止写入时执行。不要强制退出用户的 Obsidian。不要替作者在其他库启用插件或记录全库历史。

```sh
node scripts/setup.cjs apply "库根"
node scripts/setup.cjs verify "库根"
```

`apply` 安装并登记 `penn`，保留原有设置。新库默认不开时光机。受影响的原件在输出的 `backup` 目录内，备份可能包含私人内容。已完成时再次执行不会追加备份或快照。核对 `verify` 的 `ready` 和每个 Penn 数据目录对应的 `digest`、`records`、`snapshots` 与安装前一致。若有项目级 `penn-review`，用它只读检查批注及已有的时间列表。只在有条件时报告 Obsidian 实机结果，核对启用的是「Penn · 主笔」、原批注和历史可见。

## 首次交接

`ready` 只说明安装检查通过。交代完整包解压位置，保留同版本的两个技能目录。无需全局注册。重开后请作者在「设置 → Penn · 主笔 → 作品目录」核对库内相对路径，新库留空使用库根。例：库为「我的笔记」，作品为「小说/渡口」，填写「小说/渡口」并点「应用」。安装命令不会根据阅读授权填写这一项。已有批注先确认原设置，切换不会迁移讨论。

等作者保存第一条批注并明确要求处理后，转交 `penn-review`。交代已确认的库根、作品目录、相对稿件路径和本次授权范围。首次验证以双方看到同一处引文、卡片出现唯一回复、采纳前原文未变为准。只有脚本结果时保留界面待核对项。


## 冲突与中断

配置异常、链接、待完成写入或恢复时，停止并报告具体路径。先让原版本处理未完成的操作，禁止删除锁或覆盖现有数据。安装失败会尝试回退。若进程中断且 `.penn-migration.lock` 仍在，确认原进程已结束、目标库仍关闭且作者要恢复中断操作后，运行 `node scripts/setup.cjs recover "库根"` 回到升级前，再重新执行 `plan`。如检测到其他改动或日志异常，保留现场。不要把旧库备份直接覆盖到有新写作的库。

## 0.10.0 升级检查

跨讨论关系、复核、更正依据和连续采纳需要同版插件与 penn-review。先关闭所有写入端并保留可恢复的原库备份。核对完整包 VERSION、插件 manifest 和技能。旧引用可继续读，旧候选不会自动补链。写入新动作后不应单独降级插件或技能，旧版可能无法打开该讨论。升级后在测试库让同一张卡采纳两版，撤销一次应回到第一版。另在其他卡改口，用 impacts --all 核对两条作者消息，按技能登记后反查旧候选。

## 0.11.0 进度与待修

升级前备份，所有写入端同时换为配套版本。旧版不能解释 progress 和 resolve 动作。核对插件和技能版本后，在隔离库检查 inbox 首次列出旧作者消息，记一条进度后换进程仍能读回。不要为作者猜测旧消息是否已读。恢复全库后旧标记会进入 recheck。对照 impacts 的 acceptedIssues 和当前段落，确认补答及交稿没有消掉待修项。未授权不要写入作品。

## 0.12.0 文稿进度和修复核验

先备份作品、.penn/threads 和 .penn/reading，关闭其他写入端，同步更新插件及技能。阅读笔记按相对路径独立追加，不随时光机恢复，恢复后旧笔记显示 recheck。旧版关闭记录不含修复证据，升级后可能重新列出，请以实际正文为准。旧插件可能无法解释新动作。用隔离样本验证 reading、mark-read、trace 和采纳后核验，不向真实库写测试标记。

## 0.21.0 写作问题

备份全库后同时更新插件和两项技能。旧稿交付说明保留在 originalRemaining。安装不替作者拆分或关闭问题。获准后查 briefing 的 handoff.issues，回读原卡后再补记。

## 0.20.0 续查与替代稿

备份整个库，配套更新插件与两项技能。旧候选已有引用也可能没有逐项清查记录。获准后查 briefing 的 handoff.coverage.toInspect 和 deliveries，旧版同卡替代关系可用 replacement 补记。安装检查不替作者确认、清查或核验正文。

## 0.19.0 清查旧候选

备份整个库，更新插件及两项技能。安装核验不替作者补记依据。获准读全作后用 briefing 查 handoff.coverage，旧候选缺少理解引用时保留 unchecked，不能批量归为 none。

## 0.18.0 纠错记录

升级保留整个 .penn，备份后同时更新插件和两项技能。核对 VERSION、manifest.json 和 review.cjs 的 corrections 命令。获准读全作再查 briefing。legacy 是旧依据重建的线索，不能当作已核验的结论。安装验证不写理解和处置记录。

## 0.17.0 反证与交接

备份库、.penn 和设置，更新插件与两项技能。确认 penn-review/scripts 中有 evidence.cjs 和 understanding.cjs。旧交接缺少任务绑定，首次升级后先查 briefing 的 handoff.outdated、live、leads，再核对现稿，重建或撤回过期交接。匹配会读取全作及作者消息，范围不够请作者给摘录。安装与 verify 不会改写理解。撤回不是擦除，原引文仍在历史和备份中。

## 0.16.0 作品理解与跨版本核验

升级前备份库和 .penn，保留 reading、understanding、threads 和历史。插件与两项技能一起升级。理解记录含作者原话和引文，先确认保存权限。安装不会生成作者偏好、归组或迁移同名新稿。verify 后按授权查 briefing，核对旧版 revise 是否保留、identityAlerts 和 handoff.recheck。没有历史理解时从原文和讨论建立，不凭空补记。

## 0.15.0 文稿身份与复核记录

先备份包含 .penn 的库，插件、penn-review、penn-setup 同步更新。旧版无法安全解释迁出记录、独立修复依据和 repair-check。不要单独降级插件。安装不自动确认改名，也不重新判定已修项。verify 后，经授权用 briefing 确认缺失路径、旧名接续和未决项。老记录没有分项依据时仍整条核验，核对后用 bind 补记。

## 0.14.0 升级前检查

同时更新插件和两项技能。先备份文稿、隐藏的 .penn 和插件配置。旧版不能回放 relocate 或 context 动作。安装不会迁移改名文稿。确认作者授权后按 penn-review 的 move-file 操作。对旧版未记录的间接依赖，先逐章核查再更新阅读进度。

## 0.13.0 引用与阅读记录

备份作品、批注及 .penn/reading，更新所有写入端。旧版可能无法打开含 materials 的讨论。阅读记录默认保存短摘录，--snapshot 另存整篇，接续改名记录也会保留来源历史。笔记不跟随时光机回退。只在隔离库测试修改年表后的 materialWarnings、已关闭问题重开和改名确认。
