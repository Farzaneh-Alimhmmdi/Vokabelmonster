import { APP_VERSION } from '../version.js';
import { checkForAppUpdate, getErrorLog } from '../app.js';
import {
  DB_NAME,
  DB_VERSION,
  getStoreCounts,
  getSetting,
  setSetting,
  getAllCards,
  getCardByLemma,
  normalizeLemma,
  exportFullBackup,
  exportShareList,
  importCardsMerge,
  importFullBackup,
} from '../db.js';
import { cardsToCsv, parseCsvToCards } from '../csv.js';
import { getLastDictDebug } from '../dictionary.js';
import { buildDailyReminderIcs } from '../ics.js';
import { updateDueCountBadge } from '../reminders.js';

let settingsBanner = null;
let pendingImport = null; // { mode: 'backup'|'cards', data, newCount, existingCount }
let calendarStepsVisible = false;

function showReminderToast(text) {
  document.getElementById('reminder-toast')?.remove();
  const toast = document.createElement('div');
  toast.id = 'reminder-toast';
  toast.className = 'reminder-toast';
  toast.setAttribute('role', 'status');
  const message = document.createElement('span');
  message.textContent = text;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'reminder-toast-close';
  close.setAttribute('aria-label', 'بستن پیام');
  close.textContent = '×';
  close.onclick = () => toast.remove();
  toast.append(message, close);
  document.body.appendChild(toast);
}

function downloadCalendarBlob(blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'vokabelmonster-reminder.ics';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}


function addRow(parent, label, value) {
  const row = document.createElement('div');
  row.className = 'kv-row settings-row';
  const k = document.createElement('span');
  k.className = 'settings-row-label';
  k.textContent = label;
  const v = document.createElement('span');
  v.className = 'badge settings-row-value';
  v.textContent = value;
  row.append(k, v);
  parent.appendChild(row);
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function shareOrDownload(filename, content, mimeType) {
  const file = new File([content], filename, { type: mimeType });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({
      title: 'Vokabelmonster Word List',
      files: [file],
    });
    return;
  }
  downloadFile(filename, content, mimeType);
}

export async function renderSettings(container) {
  container.classList.add('settings-screen');
  container.innerHTML = '';
  const rerender = () => renderSettings(container);
  const pageTitle = document.createElement('h1');
  pageTitle.className = 'screen-title settings-page-title';
  pageTitle.textContent = 'Settings';
  container.appendChild(pageTitle);

  if (settingsBanner) {
    const b = document.createElement('div');
    b.className = `banner settings-global-banner ${settingsBanner.type === 'error' ? 'banner-error' : 'banner-success'}`;
    b.textContent = settingsBanner.text;
    container.appendChild(b);
  }

  // 1. Study Limits
  const limitsCard = document.createElement('section');
  limitsCard.className = 'card settings-card settings-study-card';
  const lh2 = document.createElement('h2');
  lh2.textContent = 'Study routine';
  limitsCard.appendChild(lh2);

  const [newPerDay, maxReviewsPerDay, dailyGoal, lastBackup, dictMode, reminderEnabled, reminderTime] = await Promise.all([
    getSetting('newPerDay', 10),
    getSetting('maxReviewsPerDay', 100),
    getSetting('dailyGoal', 20),
    getSetting('lastBackupTs', null),
    getSetting('dictMode', 'online'),
    getSetting('reminderEnabled', false),
    getSetting('reminderTime', '19:00'),
  ]);

  const form = document.createElement('form');
  const makeNumField = (label, val) => {
    const wrap = document.createElement('div');
    wrap.className = 'field';
    const l = document.createElement('label');
    l.textContent = label;
    const inp = document.createElement('input');
    inp.className = 'input';
    inp.type = 'number';
    inp.min = '1';
    inp.max = '999';
    inp.value = String(val);
    wrap.append(l, inp);
    return { wrap, inp };
  };

  const fNew = makeNumField('New cards per day', newPerDay);
  const fMax = makeNumField('Max reviews per day', maxReviewsPerDay);
  const fGoal = makeNumField('Daily goal', dailyGoal);

  const saveBtn = document.createElement('button');
  saveBtn.type = 'submit';
  saveBtn.className = 'btn btn-primary settings-save-button';
  saveBtn.textContent = 'Save settings';
  saveBtn.hidden = true;
  for (const field of [fNew, fMax, fGoal]) {
    field.inp.addEventListener('input', () => { saveBtn.hidden = false; });
  }

  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await setSetting('newPerDay', Math.max(1, Number(fNew.inp.value) || 10));
      await setSetting('maxReviewsPerDay', Math.max(1, Number(fMax.inp.value) || 100));
      await setSetting('dailyGoal', Math.max(1, Number(fGoal.inp.value) || 20));
      settingsBanner = { type: 'success', text: 'Settings saved.' };
      rerender();
    } catch (err) {
      settingsBanner = { type: 'error', text: err.message };
      rerender();
    }
  };

  form.className = 'settings-study-form';
  form.append(fNew.wrap, fMax.wrap, fGoal.wrap, saveBtn);
  limitsCard.appendChild(form);
  container.appendChild(limitsCard);

  // Daily calendar reminder: no server or background notification scheduling is used.
  const reminderCard = document.createElement('section');
  reminderCard.className = 'card settings-card settings-reminder-card';
  const reminderHeading = document.createElement('h2');
  reminderHeading.textContent = 'Daily reminder';
  const reminderForm = document.createElement('div');
  reminderForm.className = 'daily-reminder-controls';
  const timeLabel = document.createElement('label');
  timeLabel.className = 'daily-reminder-time-label';
  timeLabel.htmlFor = 'daily-reminder-time';
  timeLabel.textContent = 'Reminder time';
  const timeInput = document.createElement('input');
  timeInput.id = 'daily-reminder-time';
  timeInput.className = 'input daily-reminder-time';
  timeInput.type = 'time';
  timeInput.value = /^([01]\d|2[0-3]):[0-5]\d$/.test(reminderTime) ? reminderTime : '19:00';
  timeInput.onchange = async () => {
    try { await setSetting('reminderTime', timeInput.value || '19:00'); } catch { /* Keep the picker usable if storage is unavailable. */ }
  };
  const toggleLabel = document.createElement('label');
  toggleLabel.className = 'daily-reminder-toggle';
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  toggle.checked = Boolean(reminderEnabled);
  toggle.onchange = async () => {
    try { await setSetting('reminderEnabled', toggle.checked); } catch { /* No OS reminder is scheduled from this toggle. */ }
  };
  const toggleText = document.createElement('span');
  toggleText.textContent = 'Remind me daily';
  toggleLabel.append(toggle, toggleText);
  const addCalendarBtn = document.createElement('button');
  addCalendarBtn.type = 'button';
  addCalendarBtn.className = 'btn btn-primary settings-action-button daily-reminder-add';
  addCalendarBtn.textContent = 'Add reminder to Calendar';
  addCalendarBtn.onclick = async () => {
    try {
      const time = timeInput.value || '19:00';
      const appUrl = window.location.origin + window.location.pathname;
      const icsText = buildDailyReminderIcs({
        time,
        title: '🧌 Vokabelmonster: Zeit für Vokabeln!',
        description: 'کلمه‌های امروز منتظرت هستند\nHeute warten deine Vokabeln auf dich.',
        url: appUrl,
      });
      const blob = new Blob([icsText], { type: 'text/calendar;charset=utf-8' });
      let delivered = false;
      if (typeof navigator.share === 'function' && typeof File === 'function') {
        const file = new File([blob], 'vokabelmonster-reminder.ics', { type: 'text/calendar;charset=utf-8' });
        let canShareFile = true;
        try {
          canShareFile = typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] });
        } catch { canShareFile = false; }
        if (canShareFile) {
          try {
            await navigator.share({ files: [file] });
            delivered = true;
          } catch (error) {
            if (error?.name === 'AbortError') return;
          }
        }
      }
      if (!delivered) downloadCalendarBlob(blob);
      await setSetting('reminderTime', time);
      await setSetting('reminderEnabled', true);
      calendarStepsVisible = true;
      showReminderToast('فایل یادآور آماده شد؛ آن را در Calendar اضافه کن.');
      rerender();
    } catch (err) {
      settingsBanner = { type: 'error', text: `Calendar reminder could not be created: ${err.message}` };
      rerender();
    }
  };
  const reminderExplanation = document.createElement('p');
  reminderExplanation.className = 'muted daily-reminder-explanation';
  reminderExplanation.dir = 'rtl';
  reminderExplanation.textContent = 'وب‌اپ‌های آیفون به‌تنهایی نمی‌توانند اعلان زمان‌بندی‌شده بفرستند؛ این یادآور را با رویدادی تکرارشونده و دارای هشدار در Calendar تنظیم می‌کنیم. برای خاموش‌کردن یا تغییر رویدادِ اضافه‌شده، آن را در Calendar ویرایش کن؛ این کلید به‌تنهایی رویداد Calendar را حذف نمی‌کند.';
  reminderForm.append(timeLabel, timeInput, toggleLabel, addCalendarBtn, reminderExplanation);
  reminderCard.append(reminderHeading, reminderForm);

  if (calendarStepsVisible || reminderEnabled) {
    const steps = document.createElement('ol');
    steps.className = 'calendar-import-steps';
    steps.dir = 'rtl';
    for (const text of ['فایل را باز کن.', 'روی Add All بزن.', 'در Calendar بررسی کن که Alert روشن باشد.']) {
      const item = document.createElement('li');
      item.textContent = text;
      steps.appendChild(item);
    }
    reminderCard.appendChild(steps);
  }

  const shortcuts = document.createElement('details');
  shortcuts.className = 'shortcuts-alternative';
  const shortcutsSummary = document.createElement('summary');
  shortcutsSummary.textContent = 'Alternative: Shortcuts automation (optional)';
  const shortcutsNote = document.createElement('p');
  shortcutsNote.className = 'muted';
  shortcutsNote.dir = 'rtl';
  shortcutsNote.textContent = 'اختیاری و تأییدنشده: نمی‌توانم تضمین کنم این اتوماسیون با این وب‌اپ کار کند.';
  const shortcutsSteps = document.createElement('ol');
  shortcutsSteps.dir = 'rtl';
  for (const text of ['اپ Shortcuts را باز کن.', 'به Automation برو و ساخت اتوماسیون شخصی را انتخاب کن.', 'Time of Day را بزن و زمان و تکرار روزانه را تنظیم کن.', 'Add Action را بزن و Show Notification را انتخاب کن.']) {
    const item = document.createElement('li');
    item.textContent = text;
    shortcutsSteps.appendChild(item);
  }
  shortcuts.append(shortcutsSummary, shortcutsNote, shortcutsSteps);
  reminderCard.appendChild(shortcuts);
  container.appendChild(reminderCard);

  if ('setAppBadge' in navigator) {
    const badgeCard = document.createElement('section');
    badgeCard.className = 'card settings-card settings-badge-card';
    const badgeHeading = document.createElement('h2');
    badgeHeading.textContent = 'Due-count badge';
    const badgeNote = document.createElement('p');
    badgeNote.className = 'muted';
    badgeNote.dir = 'rtl';
    badgeNote.textContent = 'برای نمایش تعداد کارت‌های سررسیدشده روی آیکون، اگر iOS اجازهٔ اعلان بخواهد، فقط با زدن همین دکمه درخواست می‌شود.';
    const badgeButton = document.createElement('button');
    badgeButton.type = 'button';
    badgeButton.className = 'btn settings-action-button';
    badgeButton.textContent = 'Show due-count badge';
    badgeButton.onclick = async () => {
      try {
        if (typeof Notification !== 'undefined' && Notification.permission !== 'granted' && typeof Notification.requestPermission === 'function') {
          await Notification.requestPermission();
        }
      } catch { /* Permission prompts can be unavailable or declined. */ }
      const count = await updateDueCountBadge();
      if (count !== null) showReminderToast(`تعداد کارت‌های امروز: ${count}`);
    };
    badgeCard.append(badgeHeading, badgeNote, badgeButton);
    container.appendChild(badgeCard);
  }

  // 1b. Dictionary Mode
  const dictCard = document.createElement('section');
  dictCard.className = 'card settings-card settings-dictionary-card';
  const dh2 = document.createElement('h2');
  dh2.textContent = 'Dictionary';
  dictCard.appendChild(dh2);

  let hasOfflineFile = false;
  try {
    const headRes = await fetch('./data/de-dict.json', { method: 'HEAD' });
    hasOfflineFile = headRes.ok;
  } catch {
    hasOfflineFile = false;
  }

  const effectiveMode = !hasOfflineFile && dictMode !== 'online' ? 'online' : dictMode;
  const modes = [
    { id: 'online', label: 'Online', desc: 'فقط اینترنت' },
    { id: 'offline', label: 'Offline', desc: 'فقط فایل داخل اپ' },
    { id: 'auto', label: 'Auto', desc: 'اول فایل داخل اپ، بعد اینترنت' },
  ];
  const makeModeRow = (mode) => {
    const row = document.createElement('label');
    row.className = `kv-row settings-mode-row${effectiveMode === mode.id ? ' is-selected' : ''}`;
    row.dataset.mode = mode.id;
    const left = document.createElement('div');
    left.className = 'settings-mode-copy';
    const title = document.createElement('div');
    title.className = 'settings-mode-title';
    title.textContent = mode.label;
    const desc = document.createElement('div');
    desc.className = 'muted settings-mode-description';
    desc.dir = 'rtl';
    desc.textContent = mode.desc;
    left.append(title, desc);
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'dictMode';
    radio.value = mode.id;
    radio.checked = effectiveMode === mode.id;
    if (!hasOfflineFile && mode.id !== 'online') radio.disabled = true;
    radio.onchange = async () => {
      await setSetting('dictMode', mode.id);
      settingsBanner = { type: 'success', text: `Dictionary mode: ${mode.label}` };
      rerender();
    };
    row.append(left, radio);
    return row;
  };
  const modesRow = document.createElement('div');
  modesRow.className = 'settings-mode-options';
  for (const mode of modes.filter((item) => item.id !== 'auto')) modesRow.appendChild(makeModeRow(mode));
  dictCard.appendChild(modesRow);

  const advancedModes = document.createElement('details');
  advancedModes.className = 'settings-mode-advanced';
  advancedModes.open = effectiveMode === 'auto';
  const advancedSummary = document.createElement('summary');
  advancedSummary.textContent = effectiveMode === 'auto' ? 'Auto mode selected' : 'More dictionary modes';
  advancedModes.append(advancedSummary, makeModeRow(modes.find((mode) => mode.id === 'auto')));

  if (!hasOfflineFile) {
    const warn = document.createElement('p');
    warn.className = 'muted settings-offline-warning';
    warn.dir = 'rtl';
    warn.textContent = 'فایل آفلاین data/de-dict.json موجود نیست؛ حالت‌های offline و auto غیرفعال هستند.';
    advancedModes.appendChild(warn);
  }

  // Collapsible Dictionary Debug panel
  const dbg = getLastDictDebug();
  const details = document.createElement('details');
  details.className = 'settings-debug';
  const summary = document.createElement('summary');
  summary.className = 'settings-debug-summary';
  summary.textContent = 'Dictionary debug';
  details.appendChild(summary);

  const dbgBox = document.createElement('div');
  dbgBox.className = 'muted settings-debug-content';
  if (!dbg) {
    dbgBox.textContent = 'No dictionary lookup performed yet in this session.';
  } else {
    for (const [k, v] of [
      ['URL', dbg.url],
      ['HTTP Status', String(dbg.status)],
      ['Response Time', `${dbg.ms} ms`],
      ['Error', dbg.error || 'None'],
      ['Response Size', `${dbg.bytes} bytes`],
      ['Article', dbg.parsed?.article],
      ['Plural', dbg.parsed?.plural],
      ['Genitive', dbg.parsed?.genitive],
      ['Verb Forms', dbg.parsed?.verbForms],
    ]) {
      const line = document.createElement('div');
      line.className = 'settings-debug-line';
      line.textContent = `${k}: ${v}`;
      dbgBox.appendChild(line);
    }
  }
  details.appendChild(dbgBox);
  container.appendChild(dictCard);

  // 2. Backup, Export & Share
  const backupCard = document.createElement('section');
  backupCard.className = 'card settings-card settings-backup-card';
  const bh2 = document.createElement('h2');
  bh2.textContent = 'Backup & restore';
  backupCard.appendChild(bh2);

  const lastStr = lastBackup
    ? new Date(lastBackup).toLocaleDateString()
    : 'Never';

  const btnStack = document.createElement('div');
  btnStack.className = 'settings-action-stack';

  const shareBtn = document.createElement('button');
  shareBtn.type = 'button';
  shareBtn.className = 'btn btn-primary settings-action-button';
  shareBtn.textContent = 'Share my word list (for partner)';
  shareBtn.onclick = async () => {
    try {
      const payload = await exportShareList();
      await shareOrDownload(
        'vokabelmonster-share.json',
        JSON.stringify(payload, null, 2),
        'application/json'
      );
      settingsBanner = { type: 'success', text: 'Word list ready to share.' };
      rerender();
    } catch (err) {
      settingsBanner = { type: 'error', text: `Share failed: ${err.message}` };
      rerender();
    }
  };

  const exportJsonBtn = document.createElement('button');
  exportJsonBtn.type = 'button';
  exportJsonBtn.className = 'btn settings-action-button';
  exportJsonBtn.textContent = 'Export backup';
  exportJsonBtn.onclick = async () => {
    try {
      const data = await exportFullBackup();
      downloadFile(
        `vokabelmonster-backup-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(data, null, 2),
        'application/json'
      );
      await setSetting('lastBackupTs', Date.now());
      settingsBanner = { type: 'success', text: 'Full JSON backup downloaded.' };
      rerender();
    } catch (err) {
      settingsBanner = { type: 'error', text: `Export failed: ${err.message}` };
      rerender();
    }
  };

  const exportCsvBtn = document.createElement('button');
  exportCsvBtn.type = 'button';
  exportCsvBtn.className = 'btn settings-action-button';
  exportCsvBtn.textContent = 'Export Words (CSV)';
  exportCsvBtn.onclick = async () => {
    try {
      const cards = await getAllCards();
      downloadFile(
        `vokabelmonster-words-${new Date().toISOString().slice(0, 10)}.csv`,
        cardsToCsv(cards),
        'text/csv;charset=utf-8'
      );
      settingsBanner = { type: 'success', text: 'CSV exported.' };
      rerender();
    } catch (err) {
      settingsBanner = { type: 'error', text: `CSV export failed: ${err.message}` };
      rerender();
    }
  };

  const importLabel = document.createElement('label');
  importLabel.className = 'btn settings-action-button settings-import-label';
  importLabel.textContent = 'Import backup';
  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = '.json,.csv,application/json,text/csv';
  fileInput.className = 'settings-file-input';
  fileInput.onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      let mode = 'cards';
      let data = null;
      let cardsList = [];

      if (file.name.toLowerCase().endsWith('.csv')) {
        cardsList = parseCsvToCards(text);
        data = cardsList;
      } else {
        const json = JSON.parse(text);
        if (json.type === 'vokabelmonster-backup') {
          mode = 'backup';
          data = json;
          cardsList = Array.isArray(json.cards) ? json.cards : [];
        } else if (Array.isArray(json.cards)) {
          cardsList = json.cards;
          data = cardsList;
        } else {
          throw new Error('Unrecognized JSON format.');
        }
      }

      let newCount = 0;
      let existingCount = 0;
      for (const c of cardsList) {
        const norm = normalizeLemma(c.lemma);
        if (!norm) continue;
        const exists = await getCardByLemma(norm);
        if (exists) existingCount++;
        else newCount++;
      }

      pendingImport = { mode, data, newCount, existingCount };
      settingsBanner = null;
      rerender();
    } catch (err) {
      pendingImport = null;
      settingsBanner = { type: 'error', text: `Import failed: ${err.message}` };
      rerender();
    }
  };
  importLabel.appendChild(fileInput);

  btnStack.append(exportJsonBtn, importLabel);
  backupCard.appendChild(btnStack);
  const moreBackup = document.createElement('details');
  moreBackup.className = 'settings-more-backup';
  const moreBackupSummary = document.createElement('summary');
  moreBackupSummary.textContent = 'More backup options';
  const moreBackupActions = document.createElement('div');
  moreBackupActions.className = 'settings-action-stack';
  moreBackupActions.append(shareBtn, exportCsvBtn);
  moreBackup.append(moreBackupSummary, moreBackupActions);
  backupCard.appendChild(moreBackup);

  if (pendingImport) {
    const prevBox = document.createElement('div');
    prevBox.className = 'banner banner-success settings-import-preview';
    const msg = document.createElement('div');
    msg.textContent = `Preview: ${pendingImport.newCount} new, ${pendingImport.existingCount} already exist.`;
    const row = document.createElement('div');
    row.className = 'settings-import-actions';

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'btn btn-primary btn-sm settings-confirm-import';
    confirmBtn.textContent = 'Confirm Import';
    confirmBtn.onclick = async () => {
      try {
        const res =
          pendingImport.mode === 'backup'
            ? await importFullBackup(pendingImport.data)
            : await importCardsMerge(pendingImport.data, { includeSrs: false });
        pendingImport = null;
        settingsBanner = {
          type: 'success',
          text: `Imported: ${res.added} words added, ${res.skipped} skipped${res.listsAdded ? `, ${res.listsAdded} lists restored` : ''}.`,
        };
        rerender();
      } catch (err) {
        pendingImport = null;
        settingsBanner = { type: 'error', text: `Import failed: ${err.message}` };
        rerender();
      }
    };

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-sm settings-cancel-import';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.onclick = () => {
      pendingImport = null;
      rerender();
    };

    row.append(confirmBtn, cancelBtn);
    prevBox.append(msg, row);
    backupCard.appendChild(prevBox);
  }

  container.appendChild(backupCard);

  // 3. Diagnostics
  const infoCard = document.createElement('section');
  infoCard.className = 'card settings-card settings-diagnostics-card';
  const diagnostics = document.createElement('details');
  diagnostics.className = 'settings-diagnostics-details';
  const diagnosticsTitle = document.createElement('summary');
  diagnosticsTitle.textContent = 'Diagnostics';
  diagnostics.appendChild(diagnosticsTitle);
  const diagnosticsContent = document.createElement('div');
  diagnosticsContent.className = 'settings-diagnostics-content';

  addRow(diagnosticsContent, 'Network', navigator.onLine ? 'Online' : 'Offline');
  diagnosticsContent.append(advancedModes, details);
  addRow(diagnosticsContent, 'Last backup', lastStr);

  let persistText = 'Unsupported';
  if (navigator.storage && navigator.storage.persisted) {
    try {
      const persisted = await navigator.storage.persisted();
      persistText = persisted ? 'Persistent' : 'Best-effort';
    } catch {
      persistText = 'Unknown';
    }
  }
  addRow(diagnosticsContent, 'Storage Persistence', persistText);

  try {
    const counts = await getStoreCounts();
    addRow(diagnosticsContent, 'IndexedDB', `${DB_NAME} (v${DB_VERSION}) OK`);
    addRow(diagnosticsContent, 'Cards stored', String(counts.cards));
  } catch (err) {
    addRow(diagnosticsContent, 'IndexedDB', `Error: ${err.message}`);
  }

  const note = document.createElement('p');
  note.className = 'muted settings-ios-note';
  note.textContent =
    'Note: On iOS, Safari and the installed Home Screen app have separate storage. Always use the installed app for your real word list.';
  diagnosticsContent.appendChild(note);
  diagnostics.appendChild(diagnosticsContent);
  infoCard.appendChild(diagnostics);
  container.appendChild(infoCard);

  const errs = getErrorLog();
  if (errs.length > 0) {
    const errCard = document.createElement('section');
    errCard.className = 'card settings-card settings-log-card';
    const eh2 = document.createElement('h2');
    eh2.textContent = `Error Log (${errs.length})`;
    errCard.appendChild(eh2);
    for (const e of errs.slice(0, 5)) {
      const p = document.createElement('p');
      p.className = 'muted settings-log-entry';
      p.textContent = `${e.ts.slice(11, 19)} — ${e.msg}`;
      errCard.appendChild(p);
    }
    container.appendChild(errCard);
  }

  const versionRow = document.createElement('div');
  versionRow.className = 'settings-version';
  addRow(versionRow, 'App version', `v${APP_VERSION}`);
  const updateStatus = document.createElement('p');
  updateStatus.className = 'settings-update-status muted';
  updateStatus.setAttribute('role', 'status');
  const updateButton = document.createElement('button');
  updateButton.type = 'button';
  updateButton.className = 'btn btn-sm settings-check-update';
  updateButton.textContent = 'Check for updates';
  updateButton.onclick = async () => {
    updateButton.disabled = true;
    updateStatus.textContent = 'Checking…';
    try {
      updateStatus.textContent = await checkForAppUpdate();
    } catch (err) {
      updateStatus.textContent = `Update check failed: ${err.message}`;
    } finally {
      updateButton.disabled = false;
    }
  };
  versionRow.append(updateButton, updateStatus);
  container.appendChild(versionRow);
}
