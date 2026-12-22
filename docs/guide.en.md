[简体中文](guide.md) · **English**　/　[Penn](../README.en.md)

# Revise one sentence with Penn

Start with a sentence you are unsure about. You can finish a review by keeping every word.

[Install](#install) · [Comment](#comment) · [Preview](#preview) · [Find a discussion](#find-a-discussion) · [Time Machine](#time-machine)

## Install

Use desktop Obsidian 1.12.7 or later and an AI assistant with local file access and Node.js 18 or later. Send it the [README prompt](../README.en.md) to follow the [Oracle](https://blog.coh1e.com/llms.txt) to Penn. You can start with a copy of your vault.

Suppose you open My Notes in Obsidian and write a novel called Crossing. Tell the assistant where the vault starts and which folder it may read.

```text
My Notes/                  ← install here
├── .obsidian/
├── Journal/
└── Fiction/Crossing/      ← allow reading here
    ├── Characters/
    └── Chapters/Two.md    ← review this file
```

Your AI provider may receive the drafts and comments the assistant reads. Check the folder first. Installation grants no permission to read your journal or vault history.

1. Ask the assistant to inspect the vault, installed plugins and old data. Check the proposed changes. Resolve nested vaults or custom configuration paths first.
2. Save your notes, close the vault and pause other writers before approving installation and verification. If migrating from Hole, back up first. Keep the migration report and compare discussion and snapshot counts. Stop if both data sets exist. Avoid manual merging.
3. Reopen the vault after verification. Enable **Penn · 主笔** in Community plugins. Search the command palette for **添加批注** (Add comment).

<details>
<summary>Manual plugin installation</summary>

For a new vault, close it and extract [the standalone plugin](https://github.com/Coh1e/penn/releases/download/v0.8.0/penn-obsidian-0.8.0.zip). Copy the penn folder into .obsidian/plugins/. Check that main.js, manifest.json and styles.css sit directly inside penn/. Reopen and enable Penn. Give the assistant penn-review from the [full bundle](https://github.com/Coh1e/penn/releases/tag/v0.8.0) to reply. Use the migration procedure above for existing Hole data.

</details>

## Comment

These screenshots use a simulated reply in an isolated Obsidian 1.15.1 vault. Open [the Chinese sample](../fixtures/公筷.md) or use your own text. Here is an English reading.

> On the first Lunar New Year’s Eve after Father died, it was just Mother and me.
>
> As I reached for Father’s chopsticks, Mother stopped my hand.

In edit mode, select the **second** 父亲 (Father) in the sample. Right-click **添加批注** and type “Could I say this differently? Ask what I mean first.” Press Ctrl+Enter or ⌘+Enter on Mac. A selection marks text to replace. A cursor alone marks an insertion point.

Saving a comment sends no request. Tell the assistant “Only handle this new comment in 公筷.md. Ask what I want to convey.” The simulated assistant asks whether an action or a familiar seat could stand in for Father.

![A question under the second occurrence](images/round1.png)

Type “Use his usual seat. Father sat by the window. Try 靠窗.” Click **回复** (Reply), then ask the assistant to continue the same thread.

## Preview

Click **对照** (Compare). Check that the first 父亲 stays put. Click **试读** (Preview) to read both sentences, then **原文** (Original) to switch back.

![Only the second occurrence is marked for replacement](images/compare.png)

Click **试改** (Try an edit), type 窗边 and choose **保存试改** (Save trial). Your version appears in green under the assistant’s suggestion. Both survive reopening.

![The suggestion and your trial side by side in the discussion](images/trial.png)

Collapse the discussion to keep the original. To use 窗边, click **采纳** (Accept) on that version. Check the second sentence. Use **撤销采纳** (Undo acceptance) on the card to reverse it.

![Accepted wording and undo control](images/accepted.png)

## Find a discussion

- **Missing reply** — Check that the assistant wrote the reply to the same vault, project and file. Run **Penn · 主笔: 刷新批注** and check the comment toggle at the top right.
- **Changed quotation** — If you replaced the second 父亲 with 他, select 他, click **重新定位** (Reattach) on the detached discussion and check the quote. Ask the assistant to wait instead of guessing.
- **Changed reference** — Expand **参考原文** (Source text), check the updated character or setting and request another review.

![An orange warning and the reattach control](images/lost.png)

## Time Machine

New vaults start with history off. You can comment without it. Enabling **全库时光机** starts recording the entire vault, including attachments and notes outside the project. AI access to that history requires separate permission.

Run **Penn · 主笔: 显示时光机侧栏** and open a file revision in a read-only tab. To retrieve a sentence, copy it. Use **退出时光机** to leave.

**从此刻继续写 immediately restores the entire vault.** Save current work and expand the impact count in the bottom bar to inspect files that will change, return or move out. To undo, choose **撤销恢复** in the notification or run **撤销上次全库恢复** during the same session. Later edits block quick undo.

[Back to Penn](../README.en.md)
