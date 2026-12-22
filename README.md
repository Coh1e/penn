<div align="center">

**简体中文** · [English](README.en.md)

<img src="docs/images/banner.png" width="100%" alt="Penn · 主笔 — 在 Obsidian 里和 AI 一起改稿">

**在 Obsidian 里圈一句话，和 AI 在原处讨论。你点「采纳」，正文才会变。**

[![Penn 0.21.10](https://img.shields.io/badge/Penn-0.21.10-23685d)](https://github.com/Coh1e/penn/releases/tag/v0.21.10)
![Obsidian Desktop 1.12.7+](https://img.shields.io/badge/Obsidian_desktop-1.12.7%2B-7252ba)
![Node.js 18+](https://img.shields.io/badge/Node.js-18%2B-44546a)

**[下载完整包](https://github.com/Coh1e/penn/releases/download/v0.21.10/penn-0.21.10.zip)**　·　[图文手册](docs/guide.md)　·　[为什么做 Penn](https://blog.coh1e.com/zh/writing/penn/)　·　[给 AI 的神谕](https://blog.coh1e.com/llms.txt)

</div>

## 同一句话，试三种写法

> 父亲走后的第一个除夕，家里只有我和母亲。
>
> 刚要收起**父亲**的那双，母亲按住了我的手。

第二个「父亲」有点近。换成「靠窗」，再试试「窗边」。把两句连起来读，你也许还是喜欢原来那一双。

| 圈选 · 先问清意思 | 试改 · 留下自己的版本 | 采纳 · 也能撤销 |
| :---: | :---: | :---: |
| ![批注下的追问](docs/images/round1.png) | ![靠窗与窗边](docs/images/trial.png) | ![只改第二处](docs/images/accepted.png) |

图为《公筷》的模拟对话。保存批注后，由你决定何时请 AI 来读。

## 从第一条批注开始

把下面这段话交给能读写本地文件、运行 Node.js 的 AI。首次使用请选完整包。已有 Hole 数据时先备份。

```text
请先读 https://blog.coh1e.com/llms.txt 取神谕，从中文索引找到 Penn。长篇接手同时读 [续写与复核专题](https://raw.githubusercontent.com/Coh1e/llm-wiki/main/zh/penn-resume.md)。
读完条目和它引用的手册，先告诉我怎样试改而不动正文。
如果我需要安装，请核对发行版本，使用同版完整包。先问库根、可读作品目录和目标文稿。
只做检查，说明影响，等我同意并关闭目标库再安装。不要自行查看全库历史。
先带我核对 Penn 设置里的作品目录。第一条批注请复述选中的原文和位置，确认我们看到的是同一处。
0.21.10 起，获准读取全作后，接手和收尾都运行 `briefing 作品目录 --summary`。逐项核对遗留清查和正文修复，报告待作者决定的部分。

若神谕版本落后于完整包，核对 Wiki main 的最新提交，按提交读取同版说明并对照包内技能。一条回复涉及不同章节时，先按技能用 relate --part 分清各项决定，再逐项引用。0.21.0 起，查 handoff.issues 和 coverage.openIssues，跨稿逐项跟进，核对作者选择和当前正文。0.20.0 起，查 coverage.toInspect 和 deliveries，逐项核对依据并跟进替代稿。无关改动回读后用 retain 沿用结论。0.19.0 起，先查 handoff.coverage，用 premises 补记或修正依据，分别报告未检查的候选和未处理的事项。0.18.0 起，用 --topic 绑定候选依据的判断版本，纠错后逐项检查 handoff.corrections.open。0.17.0 起，先查 briefing 中的 handoff.live、outdated 和 leads，核对实际进度与反证后再用当前交接，用 understanding 追溯旧判断。保存原话和引文要另获授权。使用 0.15.0 以上且获准读全作时，先用 briefing 核对改名、下游影响和逐项修复。旧版先查 inbox 和 acceptedIssues，按授权查 inventory --reading。用 trace 追溯作者决定，交稿时引用原话和文稿依据。0.14.0 起，即使没有新批注，也请按授权用 impacts --file 查旧建议和已修正文，核对前因后果，逐项报告还没解决的问题。
我会在 Obsidian 写批注，等我叫你再处理。只回复原讨论，采纳留给我。
```

[换个会话接着写](docs/guide.md#换个会话接着写) · 让 AI 找回原讨论，核对哪些决定已经改变。只愿分享一段时，直接给摘录。单篇查询也会读取作品中的其他讨论。

AI 服务可能收到它读取的稿件和批注。只授权需要讨论的作品目录。全库时光机默认关闭，开启后会记录整个库，恢复也会影响整个库。

[仅下载 Obsidian 插件](https://github.com/Coh1e/penn/releases/download/v0.21.10/penn-obsidian-0.21.10.zip) · 适合手动安装。让 AI 回复批注还需要完整包里的 `penn-review`。
