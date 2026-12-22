<div align="center">

[简体中文](README.md) · **English**

<img src="docs/images/banner.png" width="100%" alt="Penn · 主笔 — Review AI suggestions in Obsidian">

**Discuss a passage with AI in Obsidian. Your draft changes only when you accept an edit.**

[![Penn 0.21.10](https://img.shields.io/badge/Penn-0.21.10-23685d)](https://github.com/Coh1e/penn/releases/tag/v0.21.10)
![Obsidian Desktop 1.12.7+](https://img.shields.io/badge/Obsidian_desktop-1.12.7%2B-7252ba)
![Node.js 18+](https://img.shields.io/badge/Node.js-18%2B-44546a)

**[Download Penn](https://github.com/Coh1e/penn/releases/download/v0.21.10/penn-0.21.10.zip)**　·　[Illustrated guide](docs/guide.en.md)　·　[Why Penn (中文)](https://blog.coh1e.com/zh/writing/penn/)　·　[Oracle for AI](https://blog.coh1e.com/llms.txt)

</div>

## Try three readings of one sentence

> On the first Lunar New Year’s Eve after Father died, it was just Mother and me.
>
> As I reached for **Father’s** chopsticks, Mother stopped my hand.

Does “Father” come back too soon? Preview “the pair by the window”, then try your own wording. Read both sentences together. You might keep the repetition.

| Ask about the selection | Try your own wording | Accept or undo |
| :---: | :---: | :---: |
| ![A follow-up in context](docs/images/round1.png) | ![Two alternatives](docs/images/trial.png) | ![Only the second occurrence changes](docs/images/accepted.png) |

The screenshots show a simulated exchange in the Chinese interface. Saving a comment leaves you in control of when to ask AI to read it.

## Start with one comment

Give this prompt to an AI assistant that can work with local files and run Node.js. Start with the full bundle. Back up any existing Hole data first.

```text
Read https://blog.coh1e.com/llms.txt and follow the English index to Penn. For ongoing work also read the [resumption and review guide](https://raw.githubusercontent.com/Coh1e/llm-wiki/main/en/penn-resume.md).
Read the note and its guide. Explain how to try an edit without changing my draft.
For installation, check the release and use its matching full bundle. Ask for my vault, allowed folder and file.
Inspect first. Explain the impact and wait for my approval and a closed vault before installing.
Help me check the Penn project folder first. On my first review, confirm the quote and its location.
From 0.21.10, with permission to read the work, run `briefing WORK --summary` at takeover and before reporting. Check outstanding inspections and repairs, and tell the author which decisions remain.

If the oracle lags the bundle, check the latest Wiki main commit and read that revision alongside the bundled skill. For replies covering several chapters, scope each decision with relate --part before citing it. From 0.21.0, check handoff.issues and coverage.openIssues across drafts, author choices and current prose. From 0.20.0, use coverage.toInspect and deliveries to resume checks and follow replacements. Use retain after confirming an incidental edit. From 0.19.0, inspect handoff.coverage, amend citations with premises and report unchecked drafts separately from unresolved work. From 0.18.0, cite judgment revisions with --topic and review handoff.corrections.open after corrections. From 0.17.0, check handoff.live, outdated and leads in briefing before using current notes and trace judgments with understanding. Get permission before saving quotes and messages. With 0.15.0 or later and permission to read the work, use briefing to check moves, downstream effects and individual repairs. On older versions check inbox and acceptedIssues. Use inventory --reading within scope and trace author decisions. Cite the relevant messages and passages when drafting. From 0.14.0, use impacts --file within scope even without new comments. Recheck earlier suggestions, repairs and downstream scenes. Report each open issue.
Leave vault history alone. Wait for me to request a review. Reply in the thread and let me accept.
```

[Resume in a new session](docs/guide.en.md#pick-up-a-new-session) · Trace old decisions and later corrections. Share excerpts directly for limited access. A single-file query also reads other discussions in the project.

Your AI provider may receive the text and comments it reads. Limit access to the project folder. Time Machine is off by default. Both recording and restoration cover the entire vault.

[Plugin only](https://github.com/Coh1e/penn/releases/download/v0.21.10/penn-obsidian-0.21.10.zip) · For manual installation. AI replies also require `penn-review` from the full bundle.
