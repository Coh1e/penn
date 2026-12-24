<div align="center">

[简体中文](README.md) · **English**

<img src="docs/images/banner.png" width="100%" alt="Penn · 主笔 — Review AI suggestions in Obsidian">

**Discuss a passage with AI in Obsidian. Your draft changes only when you accept an edit.**

[![Penn 0.22.11](https://img.shields.io/badge/Penn-0.22.11-23685d)](https://github.com/Coh1e/penn/releases/tag/v0.22.11)
![Obsidian Desktop 1.12.7+](https://img.shields.io/badge/Obsidian_desktop-1.12.7%2B-7252ba)
![Node.js 18+](https://img.shields.io/badge/Node.js-18%2B-44546a)

**[Download Penn](https://github.com/Coh1e/penn/releases/download/v0.22.11/penn-0.22.11.zip)**　·　[Illustrated guide](docs/guide.en.md)　·　[Why Penn (中文)](https://blog.coh1e.com/zh/writing/penn/)　·　[Little One’s memories](https://blog.coh1e.com/llms.txt)

</div>

**AI handoff**　Read the matching penn-review/SKILL.md first. Run `node penn-review/scripts/review.cjs map WORK` on the authorized work root before opening any vault note, even a README or index, including during installation. Read only as authorized. Consult on demand for a concrete need. Skip excluded and unclassified files. Use the same work root as the plugin throughout. After setup use verify → workRoot.path for map, delivery and review. The plugin defaults to the vault root even for nested manuscripts. If the path exceeds permission or usable is false, confirm the setting with the author before writing. Never broaden access or start a second store.

## Try three readings of one sentence

> On the first Lunar New Year’s Eve after Father died, it was just Mother and me.
>
> As I reached for **Father’s** chopsticks, Mother stopped my hand.

Does “Father” come back too soon? Preview “the pair by the window”, then try your own wording. Read both sentences together. You might keep the repetition.

You can also ask Penn to find the passage most worth revising. Read the rationale and try the draft beside the original. AI-initiated proposals require both the plugin and kit at matching versions.

| Ask about the selection | Try your own wording | Accept or undo |
| :---: | :---: | :---: |
| ![A follow-up in context](docs/images/round1.png) | ![Two alternatives](docs/images/trial.png) | ![Only the second occurrence changes](docs/images/accepted.png) |

The screenshots show a simulated exchange in the Chinese interface. Saving a comment leaves you in control of when to ask AI to read it.

## Start with one comment

Starting from notes? Ask for a new chapter as a candidate. The page stays blank until acceptance. Update both kit and plugin.

**Breaking change in 0.22.0.** Add a role before asking the AI to read a file. A draft handoff includes progress and review notes. Ask for read-only feedback to avoid writes. Unmarked files are skipped. Merge the middle line into existing properties. See the [work map](docs/guide.en.md#map-the-work-before-reading) for references, style, outlines and exclusions.

```yaml
---
penn-role: chapter
---
```

Give this prompt to an AI assistant that can work with local files and run Node.js. Start with the full bundle.

[Operating guide](https://raw.githubusercontent.com/Coh1e/little-one/main/en/penn.md) · [Resume a novel](https://raw.githubusercontent.com/Coh1e/little-one/main/en/penn-resume.md)

```text
Start at https://blog.coh1e.com/llms.txt and follow the English index. Read both notes before working.
https://raw.githubusercontent.com/Coh1e/little-one/main/en/penn.md
https://raw.githubusercontent.com/Coh1e/little-one/main/en/penn-resume.md
Read in sections through the last line. Recover any truncated text. If the notes lag the release, follow GUIDE.en.md and the skills in the matching bundle.
Read the note and its guide. Explain how to try an edit without changing my draft.
For installation, check the release and use its matching full bundle. Ask for my vault, allowed folder and file.
Inspect first. Explain the impact and wait for my approval and a closed vault before installing.
Help me check the Penn project folder first. On my first review, confirm the quote and its location.
From 0.21.13, with permission to read the work, run `briefing WORK --summary` at takeover and before reporting. Check outstanding inspections and repairs, and tell the author which decisions remain.

If the online guide lags, verify Wiki main by commit. On a mismatch use the bundled GUIDE and skills for the installed version. Say which source you could verify.
With permission, compare closeReading with the chapter list. Resume in order. A search hit or a spot check does not mean you read a chapter.
Separate author decisions from interpretations. Save quotations only with permission. Revisit moves, changed chapters and affected suggestions even without new replies. Check each repair in the current text.
Leave vault history alone. Wait for me to request a review. Reply in the thread and let me accept.
```

[Resume in a new session](docs/guide.en.md#pick-up-a-new-session) · Trace old decisions and later corrections. Share excerpts directly for limited access. A single-file query also reads other discussions in the project.

Your AI provider may receive the text and comments it reads. Limit access to the project folder. Time Machine is off by default. Both recording and restoration cover the entire vault.

[Plugin only](https://github.com/Coh1e/penn/releases/download/v0.22.11/penn-obsidian-0.22.11.zip) · For manual installation. AI replies also require `penn-review` from the full bundle.
