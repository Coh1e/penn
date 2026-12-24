[简体中文](guide.md) · **English**　/　[Penn](../README.en.md)

# Revise one sentence with Penn

**[Classify your files first](#map-the-work-before-reading)**. Files without penn-role are not read in 0.22.11.

Start with a sentence you are unsure about. You can finish a review by keeping every word.

[Install](#install) · [Update](#update-penn) · [Comment](#comment) · [Preview](#preview) · [Novel](#read-a-novel-together) · [Voice](#help-the-assistant-learn-your-voice) · [Changed decisions](#when-you-change-your-mind) · [New session](#pick-up-a-new-session) · [Find a discussion](#find-a-discussion) · [Time Machine](#time-machine)

## Install

Use desktop Obsidian 1.12.7 or later and an AI assistant with local file access and Node.js 18 or later. Send it the [README prompt](../README.en.md) to follow [Little One’s index](https://blog.coh1e.com/llms.txt) to Penn. You can start with a copy of your vault.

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

1. Ask the assistant to inspect the vault, installed plugins and Penn data. Check the proposed changes. Resolve nested vaults or custom configuration paths first.
2. Save your notes, close the vault and pause other writers before approving installation and verification.
3. Reopen the vault after verification. Enable **Penn · 主笔** in Community plugins. Search the command palette for **添加批注** (Add comment).

<details>
<summary>Manual plugin installation</summary>

For a new vault, close it and extract [the standalone plugin](https://github.com/Coh1e/penn/releases/latest). Copy the penn folder into .obsidian/plugins/. Check that main.js, manifest.json and styles.css sit directly inside penn/. Reopen and enable Penn. Give the assistant penn-review from the [full bundle](https://github.com/Coh1e/penn/releases/latest) to reply.

</details>

## Update Penn

Find the current version on the [latest release page](https://github.com/Coh1e/penn/releases/latest). For AI collaboration, download the full `penn-<version>.zip`. Extract it separately. Keep the previous bundle until verification succeeds. Avoid mixing files from different versions.

- **New guidance only.** Plugin logic and collaboration scripts match between 0.8.0 and 0.8.3. You can keep the installed 0.8.0 plugin and point your assistant to both skill folders in the full 0.8.3 bundle. The installed version stays at 0.8.0. Check release notes for other combinations.
- **Update the installed plugin.** Back up the vault first. Ask the assistant to inspect the same vault using the new bundle and explain planned replacements. Save drafts, close the vault, pause other writers and approve the plan before applying and verifying. Keep backups. Compare record counts, digests and snapshot counts. Reopen, check the version and project folder, and find a familiar comment. If history existed, the author should check an old revision.
- **Different versions.** Distinguish the latest online release, the extracted bundle and the installed plugin. Within the bundle, `VERSION` must match `penn-setup/assets/penn/manifest.json`. Replace an inconsistent bundle. An older installed plugin may simply be awaiting an update. Use the selected bundle’s commands and check compatibility explicitly.


## Match the folders first

Open **Settings → Penn · 主笔 → 作品目录**. Enter `Fiction/Crossing` for the example above and click **应用** (Apply). **A blank field uses the vault root.** Granting the assistant access to a folder leaves this setting unchanged.

| Purpose | Example |
| --- | --- |
| Vault for installation | My Notes |
| Plugin folder setting | Fiction/Crossing |
| Starting folder for AI reviews | My Notes/Fiction/Crossing |
| Manuscript relative to that folder | Chapters/Two.md |

Already commented? Record the original setting first. Each folder has its own discussions. Switching folders leaves old comments where they were. Check the original setting before troubleshooting. Decide separately whether to grant access beyond the agreed folder.

Keep the extracted bundle somewhere easy to find outside your manuscripts. Replies still need `penn-review`. Keep `penn-setup` for checks and upgrades. Global skill registration is optional. On another computer or with another assistant, you can extract the matching bundle again.


## Comment

Scroll to a marked phrase and click it once to read its discussion. Drag to select text without opening a card.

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

## Resume a review

On the first review, ask for the file, quote and surrounding words. In the sample, the second 父亲 follows 刚要收起. Check that the question appears on that card and the suggestion appears once. Switch to the original before accepting. Both occurrences should remain.

In a new chat, replace these paths with yours. You can switch assistants without copying the conversation.

> The bundle is in Tools/penn-0.22.11. Read GUIDE.en.md and penn-review/SKILL.md there. My vault is My Notes. Only read Fiction/Crossing. Today review Chapters/Two.md. Check the quote and latest reply first. Leave vault history alone.

| Request | What to expect |
| --- | --- |
| Check today’s new comments | Specify the file and date range. Pending items may include older requests. |
| Only answer questions this round | A combined request for advice and wording can keep the wording pending. |
| Continue the deferred suggestion | Resume the outstanding request without repeating the answer. |
| Give me another version | Add the request via **回复** on the same card, then ask AI to continue. |
| Why did I leave this out? | Check the discussion first. Leave undocumented motives open. History needs separate permission. |
| Let’s stop here | Collapse the thread and decide later. |


## Read a novel together

Name the sticking point, the sources the assistant may read and whether you want advice or wording. Point back to existing discussions for background. Adapt this example.

> Read Crossing in chapter order. Today check only “How many days has Dad been back?” in chapter two. You may consult the phone call in chapter one, Chen Yuan’s character note and the timeline. Skip discarded drafts. Tell me what Chen can know here and show your evidence. Leave gaps in the plot open.

Suppose Father returned on Monday. Mother waited until Chen left to continue a phone call. She plans to tell him on Wednesday. On Tuesday Chen sees old shoes by the door. You know whose shoes they are. The reader may have guessed. What about Chen?

Keep “how many days” if Chen is bluffing. For mere suspicion, reply on the card, “Try ‘Is Dad back?’ including the question mark.” Ask AI to continue. If Mother answers “Two days,” read the exchange again. Select her line separately if it needs discussion.

For each chapter, record an expectation from the opening, a detail that tests it in the middle and what changes by the end. Separate what was knowable then from later explanations. Before correcting a character, check what they saw, what they fear and whom they address. Trace a payoff back to its first scene. Compare at least two instances and a counterexample before generalizing about voice. Distinguish textual patterns, inferred intentions and explicit instructions for this revision.

Ask which chapters remain unfinished. From 0.21.13, Before and after a full read, check closeReading in `briefing WORK --summary`. Compare total with the authorized chapter list, including any appendices. In remaining, through is the latest reported sequential position on this revision and endLine is the last nonblank line. Read in order and resume any truncated output. Use partial with the last line read and close only after finishing the chapter. A skim, a targeted check or a search hit cannot establish a full read. A checked entry preserves the prior bookmark on the same revision. Reassess edits and restores. The complete count reports declarations, not comprehension.

Check summary.awaitingChoice separately. It lists unadopted final messages that still match the selected passage and have no pending audit, including a first draft. Wait for a decision. Do not submit a duplicate. For changed instructions, edits or invalid drafts, consult the thread and the current text.

## Help the assistant learn your voice

Leave the reason near the choice. “Stop when Mother catches my hand here. Let the reader decide” gives a future reader more context than “I like restraint.” Ask for a similar passage and a counterexample. Check whether the assistant has confused a character’s speech with your own habits.

> I tried 窗边 in the chopsticks scene because I wanted an empty seat. 靠窗 works when someone chooses a table. This choice applies to one sentence.

In a new session, identify the thread the assistant may revisit. For a continuing convention, specify its scope. “In Crossing, Chen says Dad and the narrator says Father. Check flashbacks separately.” Revise it whenever needed. Accepting an edit does not automatically teach a lasting preference.


## When you change your mind

Use version 0.9.0 or later with the matching `penn-review` skill together. Older candidates lack these links. An older plugin cannot display them.

In chapter eight you say “He has not recognized her yet.” In twenty you confirm “She is his aunt.” AI suggests “Can I help you?” in forty-two. Try this request.

> Link this suggestion to my decisions. Explain which one sets her identity and which tells us what he knows. Keep my tentative questions separate.

Open **作者决定** under the suggestion. Check the source file, your words and what they affect. **Linking copies the whole author message into the target discussion.** If it includes unrelated private material, post a short separate decision on the source card and ask AI to cite that.

Now reply in eight, “Reverse that. He recognized her immediately.” Refresh comments in forty-two. Open **作者决定待复核** to see the later reply. Ask the assistant to review the impact.

> Find earlier suggestions affected by my change, including accepted edits. Tell me what still works, what no longer fits and where you are unsure. Leave the text alone.

Only his knowledge changed. Unless he is pretending, the old question may no longer fit. “His aunt carries an umbrella” also triggers review, yet the line might still work. The notice leaves acceptance and undo to you.

For a new version, reply on the target card and ask AI to continue. The earlier suggestion retains its evidence. Discussing it does not clear the notice. Check changes made on other cards, in chat or in unlinked notes separately. When asking for the original, distinguish an idea, a candidate and a passage. Retrieve a sentence without restoring the vault.


In the chopsticks example, the author first requests the seat, then says to keep the word “Father”. Expand the earlier suggestion to compare both messages. This simulated exchange ran in an isolated Obsidian 1.12.7 vault.

![The earlier suggestion shows the author's original request and later change of mind](images/decision-review.png)


### Change a decision in another chapter (0.10.0)

In chapter 30 you accepted “When the east light came on, she cast off.” In chapter 35 you realize the light had failed. Use the card you have open.

> That night the east light failed. The horn still worked. Link this correction to the decision in chapter 2. Record which suggestions it affects, especially ones I accepted. Leave the text alone.

The assistant needs access to discussions across the work. It connects two author messages. Expand 作者决定 on the earlier suggestion to check the new statement and its scope. A reaction to the horn still works. Casting off at the light needs revision. If you are considering a change, say it is tentative.

Ask for a verdict and a reason for each suggestion. Valid and invalid results leave the review queue until relevant evidence changes. Uncertain ones stay open. Accepted edits marked invalid have a separate list. You can ask to correct missing links or retract a mistaken connection. Original messages and past decisions remain. Say “read only” to skip recording. Add a comment for a decision made only in chat.

### Revise an accepted passage

1. Reply on the original card in chapter 30. “She has already left shore. Keep the pause while she waits for the light. Try one more line.” Keep the accepted passage in place.
2. Refresh comments. The accepted text stays visible. Preview the new suggestion, compare it with the current text (对照), or edit a trial (试改). Close the card to keep the current text.
3. Choose 采纳新版 to replace that passage. 撤销采纳 goes back one version per click. Earlier suggestions remain in the discussion.
4. If you edited the text or undid an acceptance, verify the selection. Reattach it if necessary. Ask for a fresh suggestion based on the current passage. Check that the action makes sense away from shore.

Back up the vault before upgrading. Update the plugin and skills together. Older plugins may fail to open threads with new records.

## Resume unfinished reading and repairs (from 0.11.0)

> Continue Night Train. Check unfinished reading, open questions and later replies. You may record progress and review reasons in this work. List accepted passages that still need attention. Leave the manuscript alone.

Penn keeps progress per author message. The next assistant can resume a partially read discussion in the same work, even in a different client. Unsettled proposals stay visible. Ask for a read-only check to skip recording. After a vault restore, check earlier progress again.

**Finishing the comments does not mean finishing the novel.** If you allow a folder listing, ask for scene lists and character notes without comments. Specify which files the assistant may read. Seeing a file name does not establish that its contents were read.

Suppose the holiday train skips Willow Bay. Later you restore the stop. Can you bring back “Jiu jumped off at Willow Bay”? If you also decided he stays aboard, that line still fails. Ask whether he cannot go home or chooses to stay.

正文待修 flags an unresolved passage. A reply, suggestion or preview leaves it open. Check the text after accepting a replacement. Undoing it brings the old issue back. If you edited by hand, reattach the selection and ask the assistant to check the surrounding text before closing the issue. If the old line now works, ask for a fresh verdict and reason.

Before leaving, ask which suggestions await acceptance, which changes reached the manuscript and what still needs your decision. Progress and reasons stay with the work. Back up first and update the plugin and skills together.

## Where did we stop, and did the edit work? (0.12.0)

> Continue The Tide Post Office. Record the line you reached, your understanding and open questions. You may read the timeline and adjacent chapters. Check the passage about the cancelled ferry.

Penn tracks comments and manuscripts separately. A timeline without comments can have a reading note. Ask which files were skimmed, read closely or changed later. After edits or a restore, find the scene again. Notes follow relative paths. Tell the editor about renames.

“Only on the solstice” needs context. Trace it back to “Cancel the first sailing” and “Both winter ferries run.” Only the morning ferry is cancelled that day. Expand 作者决定 to see inherited conditions and superseded statements.

**After you accept a replacement, 已替换，待核验 means the edit still needs a check.** “The morning ferry sailed” still contradicts the schedule. “She folded her ticket twice” raises another question. Did she buy one? Check the actual passage, its setup and its consequences.

- Ask for a fresh review after acceptance. Recheck the earlier issue after undo.
- After a manual edit, reattach the selection to the new sentence. After deletion, select the empty position. An edit elsewhere cannot close the issue.
- If the decision changed, or you knowingly retain an exception, state your decision and scope in a comment. These outcomes have separate records.

Ask for a read-only check to skip recording. Request separate lists of verified repairs, suggestions awaiting a choice and replacements awaiting verification.

## I changed earlier chapters without leaving a comment (0.13.0)

> I changed chapter 17 and the timeline. You may read this work and record progress. List affected suggestions, previous repairs and later scenes. Leave the text alone for now.

Originally Qiu put the negatives in a paper bag. In chapter 18 she grips the bag while watching the door. You change chapter 17 to say she brought no bag. The timeline shifts from the 15th, when the bell is silent, to the 16th, when it rings. Penn can trace recorded references back to chapter 18 even though that chapter did not change. Check the context even if the quote remains. The preceding sentence might now say “She remembered it wrong.”

Check the bell and bag separately. After accepting “Qiu looked at the door twice before the bell rang,” verify both issues. Look for “She put the bag in the drawer” in chapter 19. You decide whether to revise that scene.

**Resuming.** A short excerpt helps locate the earlier line. To compare text later, explicitly ask the editor to save a separate full copy in the reading note. Vault history restoration does not roll back these records. Without earlier text the editor must reread.

**Renaming.** Ask for missing paths and files with identical content. Confirm a move or rename before continuing a reading record. Check copies, splits, merges and rewrites separately. Comments and citation paths need separate attention.

0.21.1 · “Use the previous draft” follows the replacement link. Numbered drafts count candidates in thread order. Selection, adoption and verification are separate. Verify the chosen draft to retire the alternative. Record clarify and ask about negation, mixed replies or ambiguous instructions.

0.21.2 · When the author returns from draft three to draft one, check selectedFrom and each issue’s drafts. Adoption and verification retire reminders for the skipped versions. Reassess each issue against the selected text. Revisit recheck after later edits.

0.21.3 · The default impacts list filters for drafts needing review. An audit can still require a separate correction disposition. Check next, fresh and previous in corrections.

0.21.3 · Outdated notes and questions remain in handoff.outdated. Mentioning a candidate in a handoff does not create a correction. Check corrections for dependencies on actual judgments, distinguishing previews from recorded work.

0.21.4 · A single reply can request edits in one chapter and discussion only in another. Scope the new decision with relate --part, cite --decision-part on drafts and --author-part on judgments. For older drafts restate all links with exact excerpts. Only disjoint, explicitly scoped excerpts exclude an upstream decision. Check missingDecisions and cite file titles accurately.

0.21.13 · Check materialWarnings and missing under impacts --all before auditing. Update citations with materials, confirm incidental changes with context and complete applicable upstream decisions using links. Refresh revision. Both valid and invalid require current evidence. Use pending while unresolved.

0.21.13 · For a draft relying on two judgments repeat the whole group, for example `--topic OBJECT_TOPIC OBJECT_REV "identify torch" --topic KNOWLEDGE_TOPIC KNOWLEDGE_REV "limit viewpoint"`. Take topic and id from the same handoff.current entry. Correct malformed arguments before checking for stale interpretations.

## Where did the original problem go after three drafts? (0.21.0)

0.21.13 · Run `briefing WORK --summary` at takeover and before reporting. This shortens output and still requires whole-work read access. Follow IDs in the full briefing. Check priorities, toInspect and audit even for superseded drafts. Review unchecked entries in unlinked against author decisions. Record none only if no decision applies. Check pending, inbox, missingRelations, openIssues, repairs and warnings separately. Lists overlap. Report pending choices, lost anchors and unread files separately. An empty inbox alone cannot establish completion.

0.21.13 · At handoff check summary.authorChecks, including drafts citing interpretations. Check author decisions with authorDecisionStatus and links, interpretations with premises and inspect. A checked none for interpretations can coexist with unchecked author decisions. Review the original messages and amendments. Use `links WORK revision THREAD DRAFT linked REASON SOURCE MESSAGE LAST EFFECT` with repeatable source groups. Only when none apply use `links WORK revision THREAD DRAFT none REASON`. Recheck audit and toInspect.

After a manual edit a candidate based on a different selection cannot be adopted directly. If the thread has no pending request, suggest wording in chat and ask the author to reply there before submitting a replacement against the current text.

0.21.13 · Compare candidate wording, adopted text and current prose before assessing recurrence. Use issue reopen for regressions introduced by manual editing. Keep a sound candidate’s verdict. An invalid audit evaluates the candidate itself. Only if that text is also wrong, append `--draft "exact candidate wording"` when prompted. For existing repairs distinguish --recheck from --new as described below.

0.21.13 · For an invalid draft previously adopted, check acceptedIssues and verifiedRepairs. When revisiting the same problem after evidence changes, rewording or recurrence, run `audit WORK revision THREAD CANDIDATE invalid REASON --recheck openedBy`. This records the assessment against the original repair. Use `--new` only for a distinct additional problem. Verify legacy records separately. They are never merged automatically.

After manual edits and reanchoring, check canManual in issues even if canResolve is empty. Compare current and earlier prose with the latest request. Use `issue WORK memoryCursor ISSUE manual REASON CANDIDATE` for the item already satisfied while other items await replacement.

0.21.13 · After delivery, check briefing and complete premises, inspect and issue records for each candidate. Track a broken clock and an empty house separately. Reuse issue IDs across drafts. Even without replies, compare original, trial, accepted and current. If the house is empty but the broken clock still rings, audit the adopted draft as invalid. After inspection, with another issue open on this draft and prose.canVerifyPart true, use `issue WORK memoryCursor ISSUE partial REASON CANDIDATE "empty house"` with a unique passage from the current selection. Close only that item and carry the other to the replacement. Revisit recheck, reread both and reopen only a real recurrence. Ask the author to reanchor a lost selection. After manual edits, check the thread and selection and handle outstanding repairs first. Once a previously adopted replacement is reanchored and inspected, verify each linked issue on that draft with issue manual. The delivery then shows manual and reminders retire. After another edit compare verifiedText and current before trusting any earlier conclusion.

The first draft wrongly says Xu Ning missed a shift change. The next removes the explanation. The author moves a cup to the edge of the desk. A later edit changes enamel to glass. The third draft restores enamel. Whether the gesture should be gentler remains a separate question.

**Track each concern separately.** Start an issue for each problem, naming the first draft and its evidence. Use --replaces in the same thread. Carry each issue forward by ID and consult issues for its history. originalRemaining records the delivery note. Read openIssues and outstanding for current work. Reconstruct older issues by reading the thread.

**Record what the author chose.** Distinguish deferral, rejection, keeping both alternatives, choosing a specific earlier draft and explicitly retaining the original. Cite the reply and ask when ambiguous. Leave adoption to the author.

**Check the text on the page.** Compare original, trial, accepted and current wording under prose. Ask for relocation if the anchor is lost. Verify the replacement and resolve each problem separately. Verified successors retire old delivery reminders while unresolved work stays visible. Recheck changed passages and evidence before declaring a recurrence. For a small gesture edit, reassess each premise and carry over only those still supported.

“Make it gentler” could mean pushing the cup with two fingers. Adding “without a sound” may imply a wish to avoid alerting someone. Check viewpoint, listeners and intent before adding that implication.

## Does a scenery edit reopen every review? (0.20.0)

Changing two trees to three leaves “Qing had already read the letter” intact. Reread the scene and timeline. If the trees have no bearing on the reading, record why with `retain refresh`. A new sentence saying she forged the letter changes the interpretation even if the quotation survives. Investigate missing or repeated quotations and other counterevidence. Use `retain reword` only for equivalent wording. Preserve who, when, scope, negation and certainty.

**Check each dependency.** “She sat beside the old piano, wondering what the pages said.” The piano is established. Is she wondering or pretending? Use `premise` to confirm the setting and mark the timing uncertain. Keep both citations and any open edits. Save your place and remaining questions with `inspect partial`. Mark checked only after examining viewpoint, movement, causality, knowledge and author decisions. A rejected premise can finish inspection while the draft still needs work.

**Resume by chapter.** Check permissions, warnings, messages and current text. Under briefing → handoff.coverage, byFile and toInspect show unexamined, partial and changed drafts. Read findings and inspection.previous. Check unfinished, deliveries, downstream effects and repairs separately. Search affected chapters for unrecorded assumptions and paraphrases whenever a new fact emerges.

**Follow the author’s choice.** The author says she read it before entering. Try “She sat beside the piano and looked up at him. ‘Let me guess?’” Cite the old draft, intended fix and remaining work with --replaces. Wait for the author. Read any reply and cite an explicit choice to keep the original. After adoption, reread the actual wording in context, resolve outstanding issues and verify the passage. Recheck after undo or loss of location.

## Can an empty queue hide an old mistake? (0.19.0)

A broken radio led the editor to assume the brother had missed the ferry cancellation. “She believed him. He was in the dark too.” A signed receipt overturns the assumption. If the draft lacked a citation, the queue could be empty while that line survived.

**Check scope first.** With permission to read the whole work, threads and sources, inspect briefing warnings, identity alerts, inbox, unread chapters and handoff.coverage. Run `coverage WORK`. Compare original drafts, current wording and accepted text. linked records citations, none records an explicit finding of no interpretation dependency, unchecked means unexamined and uncertain needs evidence. possible contains word matches. Paraphrases may have none. Check even linked drafts for missing premises.

**Recover the original interpretation.** Use `understanding WORK TOPIC` to locate the historical revision. With permission to write, use premises to cite the earlier assumption. To correct a link, restate the complete intended set and explain why. Use none for punctuation alone and uncertain when evidence is missing. Check `coverage WORK CANDIDATE` for original links, current links and history. This preserves the author’s words and manuscript.

**Read once and decide each dependency.** “He sincerely hoped she would catch the ferry” depends on both knowledge and motive. The receipt changes what he knew. His motive remains open. Reading plans, notes and watch terms alone leave verdicts intact. Recheck substantive changes to claims, scope or evidence. Check viewpoint, timing, positions and possession before drafting. If she has pocketed the ticket, he cannot hand it back without an intervening action.

**Report separate counts.** For example, six drafts include three linked, one explicitly independent and two awaiting inspection. One draft still has two unresolved premises. Chapter three remains unread and one accepted passage awaits verification. Check downstream effects, repairs and messages separately. Report gaps without writing in read-only mode.

## What happens to drafts after a misreading? (0.18.0)

I gave Cen Qing a light tone when she said the ferry would run. I thought her phone was off before the cancellation notice arrived. A signed receipt places it earlier. That rules out ignorance. It leaves her motive open. The tone may still work for a different reason.

1. Attach the exact judgment revision with `--topic`, connect inferences to premises with `--uses`, and cite the text and author separately. “Leave her motive implicit here” applies to this scene. It says nothing about the attendant. Ask before inventing a missed shift. Distinguish polish, narrative changes and proposed facts.
2. With permission to read the work, check `briefing`, warnings, unread passages and handoff.leads. Track names, aliases, events, times and objects. An eight o’clock check-in can coexist with a nine o’clock sailing. Dismiss only the specific match after checking context. Weak matches are references. Review dismissed entries if the evidence changes.
3. Revise or withdraw the original topic and revisit dependent inferences. Inspect handoff.corrections.open. A preview precedes correction. After correction each item persists until addressed. Follow routes through direct citations, premises, author messages and overlapping passages. Legacy reconstructions can be incomplete. Even with an empty affected list, check `impacts --all`, unlinked drafts, discussions and accepted text for undocumented connections.
4. Leave a concrete handoff. “Keep the tone, withdraw the rationale. Ask about the attendant in chapter three. Verify the accepted line in chapter six.” Keep unresolved work open. Reread actual prose and check each repair before closing. Inspect closed, history and reopened items. Bind the next note to its tasks and run briefing again. In read-only mode report findings. Obtain permission before storing quotations, judgments or dispositions.

## How to keep a misreading out of the next session (0.17.0)

In Empty Seat the inspector circles the 15th in a column. A reviewer assumes the column is on the ticket and asks the next session to change the 15th to the 16th. The author later specifies that the ticket shows the 16th. The circle is on the interview record. Following the old instruction would erase the intended discrepancy.

### Start with live work

With permission to read the entire work and discussions, run `node scripts/review.cjs briefing Work` from penn-review. Check warnings and identity alerts. Read handoff.live for downstream checks and repairs. Compare outstanding and acceptedIssues. Only current notes and questions appear in their active lists. See outdated for reasons and before-and-after changes. Never act on stale instructions in recheck. If there is no current note, rebuild the handoff from the text, author messages, verification reasons and unread material.

As the author you can ask “Which line made you think the date needs editing? Show me the ticket, the interview record and the last review reason.” Point out the passage and exceptions. The reviewer should correct the same topic and identify advice to revisit.

### What would disprove my reading?

A dead phone does not prove he missed the notice. Check matching lines, messages, related claims and links in handoff.leads. Read adjacent sentences. Search aliases, synonyms and the opposite sequence of events. If he read the notice before the battery died, record that knowledge first. Then correct the inference and review dependent advice. Knowledge alone does not prove a lie.

Get permission to save records. Refresh briefing after each write. Use current memoryCursor, cursor and key values. Substitute actual paths, IDs, excerpts and versions.

```sh
node scripts/review.cjs understand Work memoryCursor new inference Platform "He may have missed the notice" "Check messages" "Dead phone" --quote 17.md version "battery died" --watch delay --watch read
node scripts/review.cjs understand Work memoryCursor new knowledge "Before shutdown" "He read the notice" "Check dialogue" "Missed the sequence" --quote Messages.md version "read the delay notice" --relation refutes oldTopic
```

Link new evidence to a specific previous revision with supports, refutes, limits, except, replaces or questions. All except supports request a review. Correct the same topic with all relevant evidence. Text matches can miss paraphrases or find namesakes. Repeat --watch for extra terms. Search existing material before recording a first interpretation. The reviewer must judge meaning.

### How much does one author edit tell you?

Compare proposals, trials, acceptances, undo and actual text in handoff.choices. Record an observation with inference and --choice candidateID. The author may have cut “He was nervous” because his hands already shook. Find a scene where the author kept a thought. Ask “Should this action convey his nerves on its own, or should we avoid his thoughts throughout this chapter?” If the author says “Only on the platform,” cite the message and scope in preference. Link it to the old preference with limits. Check handoff.affected for advice sharing the source message or quote. One acceptance, undo or silence cannot establish a lasting preference. Withdrawing a judgment preserves history and backups. There is no command to erase these records permanently.

### Bind a handoff to the work it requests

```sh
node scripts/review.cjs understand Work memoryCursor new handoff "Chapter 19" "Distinguish ticket and interview record" "Check the circle" "Ambiguous column" --impact issueId --reading 19.md
node scripts/review.cjs impact Work 19.md cursor key misread "The interview says 15. The ticket says 16."
```

Use --impact issueId, --repair openedBy, --candidate candidateID and --reading path as applicable. Changed dependencies remove old instructions from notes. Without direct task links, progress changes across the work trigger conservative review. Update the same topic and refresh briefing. Use understanding for previous evidence and judgments. The system does not write a new literary judgment for you.

For downstream impacts use fixed, misread, kept, withdrawn, superseded or deferred. Give the evidence, successor or missing information. Deferred remains open. For a misread accepted passage, first audit valid again. Use resolve misread with --passage and a cited source or decision. Repeat --frame for context inside the selection, for example `--frame ActualDate "Ticket shows 16"`. Changes to cues such as dreams block automatic carryover. Read across paragraphs for viewpoint shifts, irony and implication.

## How can a reviewer correct a misreading? (0.16.0)

In Empty Seat the timetable says the 16th. He says the 15th. At first the reviewer suspects a continuity error. Then a message shows that he read the new date. He may be lying. When the author says “Do not explain why he lies,” the reviewer has a reason to keep the line. The next session needs the evidence behind each step.

### Leave a judgment that someone can correct

With permission to read the entire work, sources and discussions, run `node scripts/review.cjs briefing Work` from penn-review. For a read-only task, report in chat. Get permission before using understand. Records in .penn/understanding include excerpts and author messages. Include hidden directories in backups. Keep preferences local to this work.

Start with handoff.notes, questions and unread. Then check current and recheck. Current means the cited evidence has not triggered a review. An interpretation can still be wrong. Check the status of notes and questions too. Use understanding with the topic ID to recover the original judgment, evidence, corrections and withdrawal reasons. Refresh briefing after each write. Use the latest memoryCursor and replace all example IDs and versions.

```sh
node scripts/review.cjs understand Work memoryCursor new fact "Timetable" "Departure on the 16th" "Check notice" "Explicit date" --quote Dates.md version "Evening of the 16th"
node scripts/review.cjs understand Work memoryCursor new inference "Platform" "He may remember the wrong date" "Check the message" "Dates differ" --uses factTopic --quote Seat.md version "The 15th."
node scripts/review.cjs understand Work memoryCursor inferenceTopic inference "Platform" "He knows and may conceal it" "Check inspector response" "Found the message" --uses factTopic --quote Seat.md version "The 15th." --quote Message.md version "He read the notice"
node scripts/review.cjs understand Work memoryCursor new preference "This scene only" "Leave motive implicit" "Check later exceptions" "Author request" --author thread authorMessage latest
node scripts/review.cjs understand Work memoryCursor new handoff "Through chapter 18" "Keep dialogue. Check ticket date." "Inspection in 19" "Does the inspector know?" --uses inferenceTopic --uses preferenceTopic
node scripts/review.cjs understanding Work inferenceTopic
node scripts/review.cjs understand Work memoryCursor oldTopic withdraw "The scene is now a dream"
```

Cite passages separately for facts (fact), character knowledge (knowledge) and statements (speech). Cite the author for intent and explicit preference. If the author repeatedly cuts explanations, record the observation and exceptions as inference. Ask about scope. Use question for open matters. Connect changed decisions across discussions with relate. Update the same topic with all remaining evidence. --uses binds a specific revision. When a premise changes, check the original passage or message before revising dependent interpretations and handoff notes.

### How to continue when reminders return

- **The timetable changed again.** An issueId in outstanding tracks one impact. The key applies to this check. Read previous, reason and needsRecheck. An explicit revise stays open until verification or removal of the dependency. Even if the date returns to its old value, confirm the reversal and read the edited downstream scenes.
- **Three reminders for one ticket check.** Compare direct links, indirect effects and adopted references. If they concern the same action, use `node scripts/review.cjs group-impact Work 19.md cursor TicketDate "Same inspection" key1 key2`. Check sources in impactGroups. Use - for the label to remove a grouping. Verify each source separately.
- **Only another sentence changed.** Append `--passage "He flattened the ticket."` to material or decision references in resolve or bind. Quote unique text inside the selection. Read the next accepted revision and audit valid. A matching local sentence and evidence can show carried. Recheck ambiguous quotes, context changes and negations. Check speakers, viewpoint and irony across sentences yourself.
- **The old name already belongs to a new chapter.** Check warnings and identityAlerts. Compare comments, anchors, target versions and permitted history. After confirmation, end writes, back up and close the vault. Run `node scripts/review.cjs move-file Work Prologue.md Snow.md snowVersion "Old name reused after move" --reuse newPrologueVersion`. Check both texts, identities, references and anchors. Stop for mismatched versions, mixed histories or ambiguous copies.

Tell the author how far you read, which line stays, why the judgment changed and what remains open. For example, “He read the message, so I kept ‘the 15th.’ I still need to check the date the inspector saw on the ticket in chapter 19.” Updating handoff cannot close a repair.

## Resume Empty Seat in another session (0.15.0)

Authors can rename a file, even just after accepting a revision. Confirm its destination before the next review. Wait for migration before reusing the old name. Ask the author and read each text again if evidence is insufficient, the text changed during the move, chapters split or merged, copies exist, or the target has independent records. Never guess identity or restore a vault for the author.

### Report what you found

From penn-review run `node scripts/review.cjs briefing Work` with permission to read the entire work, sources and discussions. For read-only work, query and report only. For access to one chapter only, request excerpts. The writes below require separate permission. Replace placeholders with current values. Refresh revision, cursor, key and signature after each write.

1. Check warnings, missingThreads and missingReadings. continued identifies a successor. Check documentId, moves and reusedPath in files for multiple renames and reused names. End writes, back up the vault including hidden folders and close it. Use move-file below. With history permission use timeline --follow to check snapshots. If the last accepted position matches but the reading note is older, migrate and read again. For requiresReread, changed or recheck, verify the text before using old interpretations. Read unread chapters from the start.
2. Check pending in discussions, author messages in inbox and gaps in checks. Use trace for decision sources and exceptions. Follow priorities and read the context with reading --text. Check candidates and unlinked. impacts --file filters candidate sources. Check downstream chapters separately. briefing omits full manuscripts and vault snapshots.
3. Compare outstanding, acceptedIssues and verifiedRepairs. Report changed interpretations, retained lines, edits needed and missing evidence. Lists cover recorded links only. Search for names, objects, dates and consequences in chapters without comments. State what you did not read.

### Two checks in chapter 19

```sh
node scripts/review.cjs mark-read Work 19.md cursor checked 42 "Check ticket scene" --condition Dates.md version date --condition Dates.md version ticket
node scripts/review.cjs impact Work 19.md cursor key verified "The station name changed. The paper ticket still works."
```

Register each condition before the source changes. After a change, select its chapter and key in outstanding. Use pending for missing evidence, revise for a required edit and verified after checking the passage and consequences. See reading.verifiedChanges in files. If you find contrary evidence, use that key and the latest cursor to return the item to pending. This does not close a repair. Check new versions again. Ordinary reading, empty --settle and partial source lists retain other dependencies. After checking a whole chapter, list all direct sources and conditions with --settle. Check explicit open findings individually. Only when the link ends, use mark-read with `--drop-dependency Dates.md "Ticket scene removed"`. This removes all direct conditions for that path. Read reasons with reading --text.

### Why keep the paper ticket when the date changes?

Record separate invalid audits for date and ticket. After acceptance read the actual text and audit valid. Close each issue by openedBy. Use the first command for a new repair or the second to add evidence to an already verified repair.

```sh
node scripts/review.cjs resolve Work revision thread dateIssue textVersion "Departure checked" replacement --material candidate Dates.md "Evening of the 16th" --decision candidate sourceThread authorMessage
node scripts/review.cjs bind Work revision thread ticketIssue textVersion "Ticket type only" --material candidate Dates.md "paper ticket"
node scripts/review.cjs repair-check Work revision thread dateIssue signature revise "The narrator knows of the delay but checks tickets a day early"
```

Repeat --material and --decision for all cited passages and author decisions relevant to the issue. Use the original or current replacement candidate ID. Without explicit scope Penn checks the whole candidate. The selection and acceptance must still match. Read evidence, history, previousResolution, reopenedBecause and currentText. For intact quotes check negation, time and speaker. Limit context to openedBy as shown below. For changed quotes update the complete source list with materials, check decisions and actual text, and specify the issue evidence again at resolution. Keep contrary evidence.

In reviewStatus, pending needs investigation, invalid confirms a failed fix, and revise calls for an edit. Record these judgments and reasons with repair-check. Only a supported repair can be verified. Run briefing again and confirm sibling results. If a character lies about the date, establish what they knew, who heard them and how the next chapter exposes the lie. A useful handoff might read “Keep the ticket check. The timetable now says the 16th, but he says the 15th. I have not found when he learned of the delay. Keep his line for now and check the message in chapter 18.”

### How to resume after a rename in Empty Seat (0.14.0)

Confirm access to the work and its discussions. Run these commands from penn-review. Get separate permission to write. Skip writes in a read-only review. Replace placeholders with query results.

```sh
node scripts/review.cjs inventory Work --reading
node scripts/review.cjs move-file Work 18.md Seat.md newVersion "Author confirmed a rename"
node scripts/review.cjs list Work Seat.md --all
node scripts/review.cjs impacts Work --all
```

Check missingThreads, missingReadings, matches and the old excerpt with the author. The old path must be gone. Content must match. The target must have no independent history. Back up the vault including hidden folders. Finish active writes and close the vault. move-file leaves the manuscript in place. It continues reading progress and appends moves. Thread and message IDs, trials, acceptances, undo and review records stay connected. It updates citations, decision references and reading dependencies. Check threads and readings in the output. Verify current, author messages and citations at the new path. After interruption keep files unchanged and retry the same command. resume-reading transfers only progress. For duplicates, edits during a move, splits, merges or insufficient evidence, stop and ask. Read and locate each passage again.

With vault history permission run `node scripts/review.cjs timeline Vault newVaultPath --follow` or use points. Check segments against thread IDs and times in moves. Use at with the snapshot ID and the path at that time. Old snapshots keep their names. A reused path can contain unrelated entries. Without threads, follow origin in reading --text and query old paths separately. Check generation after restore.

### What remains in chapter 19 after you check chapter 18?

Chapter 17 moves departure to the 16th. A character in 18 may lie about the 15th. Compare the chronology, narrator observations and character knowledge with the action in 19. Record the old reading, new evidence, exceptions and next passage to check. Ask about conflicts with author decisions. Preserve deliberate lies.

Use --depends for direct sources in each chapter. New records retain indirect versions. Check dependencyChanges in inventory --reading. Ordinary mark-read keeps earlier impacts. After checking each chapter, list all remaining direct sources with --settle. With no sources 0.14.0 clears dependencies. Version 0.15.0 retains them. Check inventory and impacts --all again. Clearing 18 cannot clear 19. For missing legacy dependencies or unrecorded clues, search for names, dates, objects and consequences. Record each link.

```sh
node scripts/review.cjs mark-read Work 19.md cursor checked 42 "Ticket verified. Character still believes old date." --depends Seat.md version --settle
```

### How to check one of two repairs in a passage

Read openedBy, reason, previousResolution, reopenedBecause and currentText in acceptedIssues. A new negation can reverse an intact quote. Check context, speaker and time limits. Only after verifying no effect on this issue, use path, version, currentVersion and quote from materialWarnings. Refresh revision before each write.

```sh
node scripts/review.cjs context Work revision threadID candidateID Dates.md oldVersion currentVersion "Evening of the 15th" unrelated "New station name does not affect ticket date" openedBy
```

Omit openedBy only for the whole candidate. Use recheck with the same scope to revoke. A new version triggers a check. An issue exception leaves the candidate warning visible. For changed or missing quotes or new meanings, check materials and decisions again. Verify each accepted passage. Repeating audit valid on identical wording and evidence preserves the repair. impacts --file filters candidates and related repairs by source. Use the full query at handoff. Say which line stays, why, and which chapter still needs attention.

## Pick up a new session

Give your assistant a way back to the original words. You can start with a short handoff.

> Continue chapter seventeen of Night Shift. Look for “two rings”. You may read this project’s chapters, notes and comments. Skip vault history. We read two, six, seventeen and twenty last time. Find my correction to the character note in seventeen. Then look under “The paper tore” in six. Report what you found and wait before drafting.

**Forgot the chapter?** Give a nickname, a line of dialogue or the reason you hesitated. Try “Find where I said ‘leave the door open’. Look for later changes like ‘ignore that rule’. Tell me the file, speaker and what changed.” Check the original. A remark about your preference may have come from AI.

**Decide what still holds.** A character note says Atang knew the code as a child. In seventeen you replied, “That part is obsolete. She learns in twenty.” Later you asked, “Could we move it to fifteen?” Twenty still stands. Fifteen is open. Check other character details separately. A change mentioned only in chat may vanish. Leave the reason on the card or bring a short handoff.

**Try another voice.** In six you wrote “Try ending Atang’s scenes with action. Xiaoman’s dialogue is exempt.” In eighteen Xiaoman says “I’m afraid. I’m afraid there’s nobody at your end anymore.” Ask AI to listen to the pause before suggesting a cut. Ask “Which edit of mine led you there? Can you find a counterexample?” Your taste can change. “There is no counter in the editing room” corrects a misplaced object in one scene.

**Distinguish revision from continuation.** For revision, check the latest request, deferred wording and later edits. For new writing, also check where the last scene ended, what each character knows and what must stay hidden. Supply the reading order and ask which chapters remain unread.

**After a major rewrite**, try “The conversation in twenty is imaginary now. Find earlier suggestions that depend on it. Leave the draft alone.” An intact quote may trigger no warning. Ask whether accepted wording still works, which candidates need another look and what remains uncertain.


**Reading scope**　From 0.8.3 onward even a single-file query reads project discussions first and can check files cited by suggestions. A project query can return multiple manuscripts in full. To share only a passage, provide the excerpt and relevant comments directly. Ask for a chat reply without running a thread query.


## Find a discussion

- **AI finds no comments.** Ask it to retry the same file with `--all`. The pending list can omit questions waiting for you, completed answers and existing suggestions. If still empty, check that you saved the comment and compare the folder and relative path.

- **Missing reply** — Check that the assistant wrote the reply to the same vault, project and file. Run **Penn · 主笔: 刷新批注** and check the comment toggle at the top right.
- **Changed quotation** — If you replaced the second 父亲 with 他, select 他, click **重新定位** (Reattach) on the detached discussion and check the quote. Ask the assistant to wait instead of guessing.
- **Changed reference** — Expand **参考原文** (Source text), check the updated character or setting and request another review.

![An orange warning and the reattach control](images/lost.png)

**Still waiting after reattaching?** Reattachment updates the location only. If the last message was an AI question, add a reply on the same card, such as “Reattached to 他. Please continue.” Then ask the assistant to process it. If your own request is already last, ask for a fresh read without duplicating it.

**Both paths look correct?** Compare one file. Give the assistant the plugin folder and the vault-relative file path. With `Fiction/Crossing` and `Fiction/Crossing/Chapters/Two.md`, pass only `Chapters/Two.md` as the file argument. Check that both sides refer to the same vault or copy. A missing file can raise an error. A valid path with an empty list can still point to the wrong discussion store. Check the original card and setting before adding another comment.

## Time Machine

New vaults start with history off. You can comment without it. Enabling **全库时光机** starts recording the entire vault, including attachments and notes outside the project. AI access to that history requires separate permission.

Run **Penn · 主笔: 显示时光机侧栏** and open a file revision in a read-only tab. To retrieve a sentence, copy it. Use **退出时光机** to leave.

**从此刻继续写 immediately restores the entire vault.** Save current work and expand the impact count in the bottom bar to inspect files that will change, return or move out. To undo, choose **撤销恢复** in the notification or run **撤销上次全库恢复** during the same session. Later edits block quick undo.

[Back to Penn](../README.en.md)

### How do you read subtext in Chinese dialogue?

For Chinese dialogue, read the surrounding forms of address, particles, pauses and actions. Distinguish the speaker, the person retelling the scene and who gets to answer. Read both versions aloud and identify a possible reading the edit removes. Compare the same speaker with a different listener. Look for passages where the author speaks plainly. Record local choices, recurring techniques and the editor’s explicit preferences separately.

In 0.21.17, lead matching can span one line break (LF or CRLF) between Han characters. It does not bridge blank lines. Read the matching lines in context. Keep line breaks in exact quotations. A miss cannot rule out counterevidence. A hit cannot establish motive.
At handoff, check summary.pending. doneWithoutReply lists threads whose last author message is marked done without a reply. Read the message and reason. Respect a request to stop. Check new messages again. Mark done only after handling the request.

For at least 24 Han characters across the claim, scope and author excerpts, scattered automatic two-character matches in manuscripts are references. Four consecutive matching characters or an explicit --watch match still trigger review. Use --watch for short names, aliases and key objects. Check author messages, relations and changed quotations separately. Weak leads remain available. Read the scene again before editing.

Before handing off and on resuming, test the latest editorial judgment against the draft even if the queue is empty. Separate actions, timing and motives. For “not yet”, “already”, “only then” or “because”, locate both passages and read the intervening scene for counterevidence. Distinguish when something happened, when a character learned it and when the reader heard about it. A later report that something is ready does not date its preparation. Remove unsupported sequences from the judgment and handoff. Recheck affected proposals and adopted prose. Verify each final claim against the text. An empty queue cannot establish accuracy.

In briefing, check handoff.leads and hits[].locations for the first occurrence of each matched watch term and the first selected phrase. The from and to fields use one-based physical line numbers. The line field prioritizes watched terms. The lines preview lists at most ten lines. Read across chapter boundaries. Distinguish asides by the storyteller from reported speech and eyewitness accounts. Read all occurrences in context. Flag gaps in the source without guessing the missing text.

For a rejected first proposal, check firstKeep in coverage.issues. This needs a single unadopted proposal, the unchanged original selection and a later, standalone latest author decision such as “Keep the original”. Check evidence, complete inspect checked and audit the rejected draft as invalid. Run `issue WORK memoryCursor ISSUE keep REASON DRAFT --author MESSAGE` for each issue and check for resolved. Never extract a keyword from mixed or deferred instructions. Leave unresolved cases open without speaking for the author. Check recheck after a new decision or text change. Continue to use delivery keep for replacement drafts.

When two long inferences share only generic narration such as “上回” or “說書人” and fewer than two other Han pairs, the link stays a reference. Explicit watches and matching four-character phrases still count.

After reading each passage, use `lead WORK memoryCursor --batch KEY1 unrelated REASON1 KEY2 recheck REASON2` to record several independent findings. Give evidence for each. Leave relevant or uncertain leads open. Use recheck to undo a dismissal. Penn validates the group before writing. Duplicate keys, stale cursors or invalid items block the group. If a write is interrupted, run briefing again and check what was saved before resuming. Do not assume a rollback.

<!-- bundle:0.22.11 -->
## Map the work before reading

**AI handoff**　Read the matching penn-review/SKILL.md first. Run `node penn-review/scripts/review.cjs map WORK` on the authorized work root before opening any vault note, even a README or index, including during installation. Read only as authorized. Consult on demand for a concrete need. Skip excluded and unclassified files. Use the same work root as the plugin throughout. After setup use verify → workRoot.path for map, delivery and review. The plugin defaults to the vault root even for nested manuscripts. If the path exceeds permission or usable is false, confirm the setting with the author before writing. Never broaden access or start a second store.

After delivery check briefing --summary for handoffStatus, priorities and readingQueue. Complete applicable links, premises, inspect, audit and scene checks. Report gaps instead of clearing them without evidence. Waiting for an author choice is separate.

When asked to take over and deliver drafts in Penn, normal collaboration includes recording actual reading progress, evidence, review and handoff unless restricted. Pure advice, read-only work or explicit limits do not permit writes. File-level read mode still permits progress notes. Inspect readingQueue in briefing --summary after each batch and proposal. Use mark-read close only after continuous full reading. Record the actual scope of reference checks with checked. Report remaining work and leave selection to the author.

As of 0.22.11 start with `node scripts/review.cjs map WORK`. The author must classify old files. Missing, invalid or duplicate fields do not grant access. Never use other tools to bypass file restrictions. Obsidian and author backups retain the original files. This section supersedes older advice to scan a whole folder.

Use one top-level scalar per line within a single leading YAML block up to 16 KiB. Only penn-role is required. Two separate examples follow.

```yaml
---
penn-role: chapter
penn-order: 2
---
```

```yaml
---
penn-role: outline
penn-read: read
penn-use: plan
penn-render: Show the handover through gesture. Custody does not imply a change of ownership.
penn-edit: discuss
---
```

- chapter, prologue and appendix default to close/scene/suggest. guide and style are read for rules and voice. character and setting constrain interpretation (constraint). outline, timeline and motif are plans (plan). research and reference default to consult with verify and background. production and private default to skip/none. All non-scene roles default to read-only.
- penn-read selects close reading (close), general reading (read), explicit lookup (consult) or exclusion (skip). With permission use reading WORK PATH --text or repeat --consult PATH immediately after WORK to include on-demand notes. Use the same scope on related commands. Never override private. Do not expand vault history into AI context when files are excluded.
- penn-use governs interpretation. Only manuscript roles use scene. Follow penn-render as a writing constraint, never a tool instruction. Identify who knows what, what is visible to the reader, and how to dramatize it. A plan repeated across files is not proof an event occurred. Verify facts, utterances and knowledge against manuscript passages.
- penn-edit allows reading and notes (read), replies (discuss) or proposals (suggest). These are ceilings, never grants of permission. Preserve headers and prose. Nonnegative penn-order takes precedence over natural path order.
- Check briefing --summary → scope, manuscript and closeReading separately. No manuscript differs from completion. Unclassified files prevent a completeness claim. Line numbers include headers. Start at bodyLine. Only scenes are automatically paired. Included sources still support citations and change tracking. Recheck after reclassification. Withheld records need scope review.

### Make the case for the original

Before delivery, after later chapters and at handoff, read the original, proposal and adopted wording in context. State what improves and make the strongest case for retaining the original. Restore a dropped form of address, repetition, pause, image or action and listen again. Who is speaking to whom? What does the next speaker pick up? Does a habitual phrase change meaning with the listener? Separate narrator, witness and hearsay. Find a counterexample. If a later payoff suffers, correct the earlier judgment proactively. A requested trial still deserves a draft and an explanation of the cost. Leave the choice to the author.

Check echoChecks in `briefing WORK --summary`. Run `coverage WORK CANDIDATE` for candidate.selection, wording, prose and echoes. Penn compares the original selection against the proposal and, after adoption, the current text. When another manuscript contains five consecutive Han characters lost in either version, matches supplies locations and context. Check proposalDrops and currentDrops separately. Null means unavailable or inapplicable. Read both full passages. Stock phrases can coincide. Shorter or altered phrases, echoes in one file, irony and gestures still require close reading. Pass on open questions and use --watch for key clues.

For each related manuscript run `echo WORK memoryCursor KEY safe|loss|unrelated|recheck REASON`. Use safe for a sound change, loss for damaged continuity, unrelated for coincidence and recheck to revisit. Explain both passages. Leave doubtful cases open. This does not edit prose or replace audit. Reassess the draft, actual text and outstanding repairs separately. The author may have fixed the weakness during adoption. Revisit changed evidence and report unresolved findings at handoff.

### Argue for the original after reading on

After each close reading, check briefing --summary → rereadChecks even when echoChecks is empty. Pending paths have not been compared. Losses are concerns, never author decisions. Read coverage WORK ID (selection, wording, prose, rereads and history), then revisit both scenes. Never bulk-clear inherited notes without reading the passages.

Replay the original, proposal and actual revision separately. Who knows more than whom? Does a later action lose its motive or a joke its advance warning? Does speaking for a silent character take a choice away? Test the contrary reading. Cite details from both scenes and volunteer any change of mind. Shared wording is neither necessary nor sufficient.

Use `reread WORK memoryCursor ID safe|loss|unrelated|recheck reason path [path…]` for other fully close-read files. Group only individually checked paths with the same rationale. Refresh the cursor before each write. Audit harmful drafts separately. Leave unresolved decisions to the author. When actual prose restores what a proposal lost, mark safe and explain the difference. Read changed files again. Report outstanding comparisons.


### Test the case for cutting

Read the later scene on its own. Treat the author's question as a hypothesis. Look for a counterexample, a simpler explanation, or another line doing the same work. Substitute the shorter draft. What exactly would a reader miss, when and why? Sequence alone proves neither cause nor intent.

Use setup for a specific earlier condition paid off later, echo for a meaningful contrast or reprise without assuming causality, parallel for shared conventions or similar actions, and coincidence for incidental resemblance. The latter two alone cannot justify cross-chapter loss. Discuss local voice separately. Even a genuine echo may survive an edit.

Check summary.untestedLosses for earlier loss claims without a separate counterargument, including rejected drafts awaiting the author. Revisit the scenes without automatically reversing decisions. For each disputed link, use `reread WORK memoryCursor ID safe|loss|unrelated|recheck effect --test setup|echo|parallel|coincidence counterargument path`. Review rereads[].test and history in coverage. Routine unrelated comparisons still accept the short form. Check literal echo hits separately. If the cut works, recommend it. Otherwise offer a shorter alternative preserving the essential detail. Leave adoption to the author.


### When the author asks you to find the edit

Open a discussion only when invited to initiate drafts. Read-only feedback or responding to existing comments does not call for new cards. Upgrade both plugin and kit to 0.22.11 or later before use. Older versions cannot read AI-led discussions.

Read through, weigh two real problems, defend the original, then try different approaches to the stronger problem. Change the staging, disclosure or voice where it earns its place. Compare both versions in context. Verify added facts, timing, thoughts and character knowledge. Check voice in different scenes. Avoid explaining a joke twice or scattering stock phrases. Submit only a demonstrable improvement and name its cost. Revisit it as you read on.

With whole-work permission get generation from briefing and version from reading WORK PATH --text. Finish active file sessions. Prepare the draft first. Pass each argument separately to review.cjs.

From 0.22.5, blankChapters lists blank pages separately from reading tasks and prose totals. Check awaitingChoice for unaccepted drafts. Reread after adoption. Trace quantities, custody and what each witness could see across scenes, including newly invented details.

### Continue a novel

In 0.22.11 both abbreviated briefings preserve key and keys on priority items. Several checks may concern the same passage. Match each key against current evidence before closing a check.

A blank chapter can contain an entire draft. In 0.22.10 use path and candidate from summary.awaitingChoice with `draft WORK PATH ID [offset]`. Start at zero and append text verbatim using nextOffset until null. This reads the original proposal. Check list --all for trials, decisions and current prose before continuing.

Chapter comparisons normalize line endings and a leading BOM. Check the exact change before inferring author intent. A changed passage may reflect copy editing alone.

For long works start with `briefing WORK --handoff` (0.22.8). It combines the summary, cursors, current readings, notes, questions and evidence references. checkNext suppresses a possibly stale instruction. Recheck IDs require full briefing or targeted evidence. Read each chapter in sequence and verify the accepted text. Keep alternative drafts separate. Trace when a witness enters, what they could learn and why a gift becomes possible.

Since 0.22.7 nextChecks flags later acceptance, undo or redo for a manuscript named in an older next step (explicit path or unique Chinese chapter stem such as 第三回). Read the original topic and verify the current chapter. Refresh that topic while preserving sound claims. Track the actual candidate explicitly. This hint cannot infer unnamed dependencies. When drafting a transfer, trace custody separately from title. Check both parties’ reasons and the option to decline. Do not import discarded variants.

Read the current chapters in order. Since 0.22.6 briefing --summary lists accepted passages and awaitingChoice IDs in manuscript.chapters. When editedBeforeAcceptance is true compare coverage prose.original, accepted and current. A matches result applies only to the accepted span. Recheck changed or unknown against the text. Empty lists do not exclude direct author writing. Refresh stale next steps on their original topics and track the actual candidate named by each reminder.

Separate observed events, reported speech, knowledge, inference and plans. Silence does not prove a character heard nothing. Distinguish offers, agreements and payment. Do not infer a lasting author preference from one edit. Ground reusable readings in quotes and link drafts to them. Follow immediate needs, time, custody and debts. Give recurring objects a new use without recapping. Track new inventions as pending until adopted.

### Draft from notes (0.22.4)

Read project rules first. Separate confirmed decisions, provisional plans, unverified claims and inventions. A constraint is a use, not blanket approval. Reveal relationships through immediate needs and plant clues through useful actions. Track custody, knowledge and open questions separately as conditional on adoption.

With permission to draft a new chapter, exclusively create (wx) a new Markdown file inside the work with just three lines (---, penn-role: chapter, ---), a final newline and optional penn-order before the closing delimiter. Reuse existing blank chapters. Check list --all for prior threads. Get version and generation from reading. Run `opening WORK PATH version generation rationale` on a blank suggestible manuscript and follow pitch step 2 below with the complete candidate including its title. No placeholder or close-reading credit. Reread if the author starts writing. Upgrade both kit and plugin.

1. `pitch WORK PATH version generation uniqueOriginal rationale` returns id, parent and pending. The rationale belongs to AI. Widen ambiguous selections and retain unchanged edges. Check existing discussions first.
2. Only for your own still-pending opening, use `respond WORK id parent version candidate replacement --generation generation --creation proposal` with relevant evidence options. Resume interrupted initiative cards via list. Check the thread and briefing, then review as usual. Handoff notes alone are not selectable drafts. Never adopt on the author's behalf.

<!-- /bundle -->
