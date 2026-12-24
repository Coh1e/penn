<div align="center">

**简体中文** · [English](README.en.md)

<img src="docs/images/banner.png" width="100%" alt="Penn · 主笔 — 在 Obsidian 里和 AI 一起改稿">

**在 Obsidian 里圈一句话，和 AI 在原处讨论。你点「采纳」，正文才会变。**

[![Penn 0.22.11](https://img.shields.io/badge/Penn-0.22.11-23685d)](https://github.com/Coh1e/penn/releases/tag/v0.22.11)
![Obsidian Desktop 1.12.7+](https://img.shields.io/badge/Obsidian_desktop-1.12.7%2B-7252ba)
![Node.js 18+](https://img.shields.io/badge/Node.js-18%2B-44546a)

**[下载完整包](https://github.com/Coh1e/penn/releases/download/v0.22.11/penn-0.22.11.zip)**　·　[图文手册](docs/guide.md)　·　[为什么做 Penn](https://blog.coh1e.com/zh/writing/penn/)　·　[瓶中小人的记忆](https://blog.coh1e.com/llms.txt)

</div>

**AI 接手顺序**　先读同版 penn-review/SKILL.md，在已授权的作品根运行 `node penn-review/scripts/review.cjs map 作品根`。安装前后都不要先打开库中任何笔记，README、档案也不例外。只按地图和本次授权读，consult 有明确用途才按需查，skip 和未标注不读。先核对插件的作品根，整个会话用同一根。安装后用 verify 的 workRoot.path 对齐插件实际读卡目录。默认是库根，文稿在子目录不等于卡片也在子目录。授权覆盖该根时从该根 map、交稿、复核，路径带作品子目录。若不在授权范围内或 usable 为 false，先请作者核对设置，不扩大范围或另建一套记录。

## 同一句话，试三种写法

> 父亲走后的第一个除夕，家里只有我和母亲。
>
> 刚要收起**父亲**的那双，母亲按住了我的手。

第二个「父亲」有点近。换成「靠窗」，再试试「窗边」。把两句连起来读，你也许还是喜欢原来那一双。

也可以请主笔自己找一处最值得改的地方。它会把理由和试稿留在原文旁，由你试读、取舍。主动提案请使用配套的插件和完整包。

| 圈选 · 先问清意思 | 试改 · 留下自己的版本 | 采纳 · 也能撤销 |
| :---: | :---: | :---: |
| ![批注下的追问](docs/images/round1.png) | ![靠窗与窗边](docs/images/trial.png) | ![只改第二处](docs/images/accepted.png) |

图为《公筷》的模拟对话。保存批注后，由你决定何时请 AI 来读。

## 从第一条批注开始

只有资料也能试写。请主笔新开一章，把整回交作候选，采纳前正文留空。请同步升级插件和完整包。

**0.22.0 起，先在 Markdown 顶部标明用途。** 接手并交稿包括记录实际阅读进度和复核结果。只想听意见时可指定只读。旧稿未标注时主笔只探测头部。正文最少写下面三行，已有属性就把中间一行并入。人物卡、大纲、风格、按需查阅与跳过见[作品地图](docs/guide.md#先看作品地图再读文字)。

```yaml
---
penn-role: chapter
---
```

把下面这段话交给能读写本地文件、运行 Node.js 的 AI。首次使用请选完整包。

[操作说明](https://raw.githubusercontent.com/Coh1e/little-one/main/zh/penn.md) · [长篇接手与复核](https://raw.githubusercontent.com/Coh1e/little-one/main/zh/penn-resume.md)

```text
从 https://blog.coh1e.com/llms.txt 获取瓶中小人的记忆索引，沿中文入口读完以下两篇。
https://raw.githubusercontent.com/Coh1e/little-one/main/zh/penn.md
https://raw.githubusercontent.com/Coh1e/little-one/main/zh/penn-resume.md
长文分篇分段读，核对末行，输出被截断就补读。线上版本落后时，按同版完整包的 GUIDE.zh.md 和技能操作。
读完条目和它引用的手册，先告诉我怎样试改而不动正文。
如果我需要安装，请核对发行版本，使用同版完整包。先问库根、可读作品目录和目标文稿。
只做检查，说明影响，等我同意并关闭目标库再安装。不要自行查看全库历史。
先带我核对 Penn 设置里的作品目录。第一条批注请复述选中的原文和位置，确认我们看到的是同一处。
0.21.13 起，获准读取全作后，接手和收尾都运行 `briefing 作品目录 --summary`。逐项核对遗留清查和正文修复，报告待作者决定的部分。

线上版本滞后时，按 Wiki main 提交核对。版本仍不符就读同版完整包的 GUIDE 和技能，说明实际核实的来源。
获准逐章精读时，按目录核对 closeReading 并顺读。关键词命中或专项核查不算读完全章。
分清作者决定和作品理解，获准后才保存原话和引文。即使没有新回复，也核对改名、正文变化和受影响的旧建议，逐项回到现稿验收。
我会在 Obsidian 写批注，等我叫你再处理。只回复原讨论，采纳留给我。
```

[换个会话接着写](docs/guide.md#换个会话接着写) · 让 AI 找回原讨论，核对哪些决定已经改变。只愿分享一段时，直接给摘录。单篇查询也会读取作品中的其他讨论。

AI 服务可能收到它读取的稿件和批注。只授权需要讨论的作品目录。全库时光机默认关闭，开启后会记录整个库，恢复也会影响整个库。

[仅下载 Obsidian 插件](https://github.com/Coh1e/penn/releases/download/v0.22.11/penn-obsidian-0.22.11.zip) · 适合手动安装。让 AI 回复批注还需要完整包里的 `penn-review`。
