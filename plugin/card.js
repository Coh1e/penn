'use strict';

// Adapted from Margin Comments (MIT), jonaas-dev/obsidian-margin-comments
// 5eac6f5774731a95c5d1713669466c2da0a1bbab, src/ui/thread-card.ts and
// src/editor/floating-comment.ts. Penn uses one inline composer per open thread.
const kinds = { comment: '批注', reply: '回复', question: '追问', answer: '回答', candidate: '候选' };

function renderMessage(list, entry, model) {
  const row = list.createDiv({ cls: 'penn-message' });
  const meta = row.createDiv({ cls: 'penn-byline' });
  const who = entry.role === 'author' ? '我' : 'AI';
  let kind = kinds[entry.kind] || entry.kind;
  if (entry.kind === 'candidate') {
    const index = model.candidates.findIndex(item => item.id === entry.id);
    if (index>=0 && model.candidates.length > 1) kind += ' ' + (index + 1);
    if (index>=0 && index === model.index) row.addClass('penn-selected');
  }
  meta.createSpan({ cls: 'penn-author', text: who + ' · ' + kind });
  const when = new Date(entry.at);
  if (!Number.isNaN(when.getTime())) {
    meta.createEl('time', {
      text: when.toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
      attr: { datetime: when.toISOString(), title: when.toLocaleString('zh-CN') },
    });
  }
  // Preserve the original candidate and render all skill output as plain text.
  row.createDiv({ cls: 'penn-text', text: entry.body });
  const state=model.thread.reviews?.[entry.id];
  const links=state?.links??entry.decisions;
  for(const issue of model.thread.repairs??[]) if(issue.candidate===entry.id)
    row.createDiv({cls:'penn-warning',text:({pending:'待核验',invalid:'已失效',revise:'待修改'}[issue.reviewStatus]??'正文待修')+' · '+
      ({verify:'已替换，待核验','check-location':'请核对位置',proposed:'已有候选',open:'未修复'}[issue.status])+
      ' · '+issue.reason+(issue.assessment?' · '+issue.assessment:'')+(issue.previousResolution?
        ' · 上次核验：'+issue.previousResolution.reason+' · 本次：'+issue.reopenedBecause:'')});
  for(const warning of state?.materialWarnings??[])
    row.createDiv({cls:'penn-warning',text:warning.path+' · '+warning.reason});
  if (state?.previousAudit)
    row.createDiv({cls:'penn-caption',text:'上次复核（需重查） · '+state.previousAudit.reason});
  if (state?.audit) {
    const label={valid:'仍有效',invalid:'已失效',pending:'待确认'}[state.audit.status];
    row.createDiv({cls:'penn-caption',text:'复核 · '+label+' · '+state.audit.reason});
  }
  if (links?.length) {
    if (state?.needsReview) row.createDiv({ cls: 'penn-caption', text: '作者决定待复核 · 请查看后续回复或核对来源' });
    const details = row.createEl('details', { cls: 'penn-basis' });
    details.createEl('summary', { text: '作者决定 · ' + links.length });
    for (const d of links) {
      details.createDiv({ cls: 'penn-caption', text: d.path + ' · ' + d.reason });
      details.createDiv({ cls: 'penn-text', text: d.quote });
      for(const parent of d.upstream??[]) {
        details.createDiv({cls:'penn-caption',text:(parent.required?'继承依据':'已取代')+' · '+parent.path+' · '+parent.reason});
        details.createDiv({cls:'penn-text',text:parent.quote});
      }
      const change=d.change;
      if (!change) continue;
      for(const edge of change.edges??[]) {
        const label={replace:'取代',amend:'修订',limit:'限定'}[edge.mode];
        details.createDiv({cls:'penn-caption',text:label+' · '+(edge.path??'来源缺失')+' · '+edge.reason});
        details.createDiv({cls:'penn-text',text:edge.quote??'请核对来源'});
      }
      for(const item of change.changes??[change]) {
        details.createDiv({ cls: 'penn-caption', text: item.reason });
        for (const reply of item.later || []) details.createDiv({ cls: 'penn-text', text: reply.body });
      }
    }
  }
  if (entry.basis?.length) {
    const basis=state?[entry.basis[0],...state.materials]:entry.basis;
    const details = row.createEl('details', { cls: 'penn-basis' });
    details.createEl('summary', { text: '参考原文 · ' + basis.length });
    for (const source of basis) {
      details.createDiv({ cls: 'penn-caption', text: source.path });
      details.createDiv({ cls: 'penn-text', text: source.quote || '光标处' });
    }
  }
}

function renderComposer(card, model, action, act) {
  const edit = model.mode === 'edit';
  const create = model.mode === 'compose';
  const name = edit ? 'save-edit' : create ? 'create' : 'reply';
  const label = edit ? '保存试改' : create ? '保存批注' : '回复';
  const placeholder = edit ? '试改候选…' : create ? '记下背景、提出问题，或说说想怎么写…' : '写下回复…';
  const box = card.createDiv({ cls: 'penn-composer' });
  const input = box.createEl('textarea', {
    cls: 'penn-input',
    attr: { rows: edit || create ? '2' : '1', placeholder, 'aria-label': placeholder.slice(0, -1) },
  });
  input.value = model.draft ?? (edit ? model.trial : '');
  input.readOnly = !!model.busy;
  const footer = box.createDiv({ cls: 'penn-actions' });
  if (edit) action(footer, 'thread', '取消试改');
  const submit = action(footer, name, label, 'mod-cta', () => input.value);
  submit.title = label + '（Ctrl / ⌘ + Enter）';
  submit.setAttribute('aria-keyshortcuts', 'Control+Enter Meta+Enter');

  // Leave the draft in place until the controller confirms a successful write.
  const update = () => {
    submit.disabled = !!model.busy || !input.value.trim();
    input.style.removeProperty('height');
    input.style.height = input.scrollHeight + 2 + 'px';
  };
  submit.disabled = !!model.busy || !input.value.trim();
  input.addEventListener('input', () => {
    update();
    act('input', input.value);
  });
  input.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229 || event.key !== 'Enter') return;
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      if (!event.repeat) submit.click();
    }
  });

  // Let the editor finish its own click/command before claiming focus. Reopening
  // a conversation (including a restored reply draft) must leave the caret alone.
  input.ownerDocument.defaultView.requestAnimationFrame(() => {
    if (!input.isConnected) return;
    update();
    if ((create || edit) && !model.busy) {
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    }
  });
}

function renderCandidates(card, model, action) {
  const { candidates, index, mode, trial, adopted } = model;
  const current = candidates[index];
  if (adopted || (current && trial !== current.body && mode !== 'edit')) {
    const result = card.createDiv({ cls: 'penn-result' });
    result.createSpan({ cls: 'penn-caption', text: adopted ? '已采纳' : '试改稿' });
    result.createDiv({ cls: adopted ? 'penn-adopted' : 'penn-trial', text: adopted ? adopted.body : trial });
  }
  if (model.missing || mode === 'edit') return;
  if (adopted) {
    action(card.createDiv({ cls: 'penn-actions' }), 'undo', '撤销采纳');
    if(current && trial!==current.body) card.createDiv({cls:'penn-trial',text:trial});
  }
  if (!current) return;
  const toolbar = card.createDiv({ cls: 'penn-actions penn-tools' });
  if (candidates.length > 1) {
    const picker = toolbar.createDiv({ cls: 'penn-actions penn-picker', attr: { role: 'group', 'aria-label': '切换候选' } });
    candidates.forEach((item, i) => {
      const button = action(picker, 'pick', '候选 ' + (i + 1), 'penn-pick', () => i);
      button.dataset.index = String(i);
      button.setAttribute('aria-pressed', String(i === index));
      button.title = item.body;
    });
  }
  if (mode !== 'thread') action(toolbar, 'thread', '原文');
  if (mode !== 'preview') action(toolbar, 'preview', '试读');
  if (mode !== 'compare') action(toolbar, 'compare', '对照');
  action(toolbar, 'edit', '试改');
  action(toolbar, 'accept', adopted ? '采纳新版' : '采纳', 'penn-accept').title = '将当前候选写入正文';
}

function renderCard(el, model, act) {
  const { mode, anchor, missing, busy } = model;
  el.empty();
  el.toggleClass('penn-detached', !!missing);
  el.setAttribute('aria-busy', String(!!busy));
  const card = el.createDiv({ cls: 'penn-discussion' });
  const action = (parent, name, label, cls, value) => {
    const button = parent.createEl('button', { text: label, cls, attr: { type: 'button', 'data-action': name } });
    button.disabled = !!busy;
    button.addEventListener('click', event => {
      event.stopPropagation();
      if (button.disabled) return;
      if (value) act(name, value());
      else act(name);
    });
    return button;
  };
  card.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.isComposing || event.keyCode === 229 || event.key !== 'Escape') return;
    event.preventDefault();
    if (!busy) act('close');
  });

  const header = card.createDiv({ cls: 'penn-header' });
  const titles = { compose: '添加批注', thread: '批注', preview: '试读中', compare: '对照中', edit: '试改候选' };
  header.createSpan({ cls: 'penn-title', text: missing ? '位置待确认' : titles[mode] });
  let quote = anchor.quote || '光标处';
  if (missing && !anchor.quote && (anchor.before || anchor.after)) {
    quote = (anchor.before || '').trimEnd() + ' ▏' + (anchor.after || '').trimStart();
  }
  header.createSpan({ cls: 'penn-excerpt', text: quote, attr: { title: quote } });
  action(header, 'close', '收起').title = '收起批注（Esc）';

  if (missing) {
    const warning = card.createDiv({ cls: 'penn-actions penn-warning' });
    warning.createSpan({ text: '请在正文中重新选中文字或放好光标。' });
    const retry = action(warning, 'reanchor', '重新定位');
    // Keep the editor's live selection while the author confirms its location.
    retry.addEventListener('mousedown', event => event.preventDefault());
  }
  if (model.thread) {
    const list = card.createDiv({ cls: 'penn-messages' });
    for (const entry of model.thread.messages) renderMessage(list, entry, model);
    list.ownerDocument.defaultView.requestAnimationFrame(() => {
      if (!list.isConnected) return;
      // Keep an earlier candidate visible when the author switches back to it.
      const selected = model.index < model.candidates.length - 1 && list.querySelector('.penn-selected');
      list.scrollTop = selected
        ? selected.getBoundingClientRect().top - list.getBoundingClientRect().top
        : list.scrollHeight;
    });
    renderCandidates(card, model, action);
  }
  if (model.error) card.createDiv({ cls: 'penn-error', text: model.error, attr: { role: 'alert' } });
  renderComposer(card, model, action, act);
}

module.exports = { renderCard };
