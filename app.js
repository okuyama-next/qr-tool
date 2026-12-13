'use strict';

// ===== 設定 =====
// 初めて開いたとき（と「最初の設定に戻す」を押したとき）に登録されているフォーム。
// 使う人は「設定」タブで自由に追加・変更できる。
// staffEntry は、Googleフォームの担当者欄の番号（entry.〇〇 の数字）。
// これがあるフォームだけ、QRのURLに「担当者＝設定した名前」を付ける。ないフォームはURLそのまま。
// 使う人が番号を入れる必要はない。ここに書いたフォームと同じURLを登録すると、自動で番号が付く。
// shortUrl は、Googleフォームの公式の短縮URL（forms.gle）。オンラインで送る・コピーするときに使う。
// （担当者名入りの長いURLは、送るとお客様に警戒されやすいため。担当者名は本文に書き添える）
const DEFAULT_FORMS = [
  {
    name: 'お客様アンケート',
    url: 'https://docs.google.com/forms/d/e/1FAIpQLSdsrqK35Jqna3G1Vm058ZOoCZ6aGQSdnelzxTnuFttE_8EcZg/viewform',
    staffEntry: '97035980',
    shortUrl: 'https://forms.gle/jAeTMYYse9sF9HcL8',
  },
];
// 以前の版で初期登録していた短縮URL（保存データを新しいURLに置き換えるために使う）
const OLD_DEFAULT_URL = 'https://forms.gle/jAeTMYYse9sF9HcL8';

// 日本語も正しくQRにするため、文字列をUTF-8のバイト列に変換する設定
qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];

// 各画面のQRに入っている文字（コピー・保存で使う）
const qrText = { home: '', make: '' };
// 短縮URLで送るときに、担当者欄で選んでほしい名前（短縮URLには担当者名を付けられないため本文に書く）
let homeSendNote = '';
const qrCanvas = {
  home: document.getElementById('home-qr'),
  make: document.getElementById('make-qr'),
};

// ===== 共通部品 =====
let toastTimer = null;
function showToast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2000);
}

function showError(id, message) {
  const el = document.getElementById(id);
  el.textContent = message;
  el.hidden = !message;
}

// QRコードをcanvasに描く（周りに白い余白を4マス分つける）
function drawQr(canvas, text) {
  const qr = qrcode(0, 'M'); // 0 = 文字量に合わせて大きさを自動で決める、M = 誤り訂正レベル約15%
  qr.addData(text, 'Byte');
  qr.make();

  const count = qr.getModuleCount();
  const margin = 4;
  const cell = Math.max(4, Math.floor(720 / (count + margin * 2)));
  const size = (count + margin * 2) * cell;

  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#000';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) {
        ctx.fillRect((c + margin) * cell, (r + margin) * cell, cell, cell);
      }
    }
  }
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('画像を作れませんでした'))), 'image/png');
  });
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch (e) {
      // 権限で断られたときは、下の予備の方法を試す
    }
  }
  // 古いブラウザ・httpで開いたとき・権限で断られたとき用の予備の方法
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(ta);
  if (!ok) throw new Error('copy failed');
}

// 文字にリンクを埋め込んだ形でコピーする（メール・Teamsなどに貼ると、title の文字だけが出る）。
// リンク付きの文字を貼れない送り先（LINE・SMSなど）には、plain の文字が貼られる。
async function copyLink(title, url, plain) {
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const html = '<a href="' + esc(url) + '">' + esc(title) + '</a>';
  if (navigator.clipboard && navigator.clipboard.write && window.ClipboardItem && window.isSecureContext) {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plain], { type: 'text/plain' }),
      })]);
      return;
    } catch (e) {
      // 権限で断られたときは、下の予備の方法を試す
    }
  }
  // 予備の方法：画面外にリンクを置いて選択し、コピーする
  const box = document.createElement('div');
  box.innerHTML = html;
  box.style.position = 'fixed';
  box.style.left = '-9999px';
  document.body.appendChild(box);
  const range = document.createRange();
  range.selectNodeContents(box);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  const ok = document.execCommand('copy');
  sel.removeAllRanges();
  document.body.removeChild(box);
  if (!ok) throw new Error('copy failed');
}

async function copyImage(canvas) {
  if (!navigator.clipboard || !window.ClipboardItem) {
    throw new Error('unsupported');
  }
  // iPhoneのSafariは「ボタンを押した直後」でないと書き込めないため、
  // 画像そのものではなく「画像を作る処理（Promise）」を渡す
  await navigator.clipboard.write([
    new ClipboardItem({ 'image/png': canvasToBlob(canvas) }),
  ]);
}

async function saveImage(canvas, fileName) {
  const blob = await canvasToBlob(canvas);
  const file = new File([blob], fileName, { type: 'image/png' });
  // スマホでは共有メニューを出す（iPhoneは「画像を保存」で写真に入る）
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      if (e.name !== 'AbortError') throw e; // 共有メニューを閉じただけならエラーにしない
    }
    return;
  }
  // PCなど共有メニューがない環境はダウンロード
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ===== タブ切り替え =====
document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const name = btn.dataset.tab;
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + name));
    if (name !== 'scan') stopCamera();
    if (name !== 'settings') closeEditor();
    window.scrollTo(0, 0);
  });
});

// ===== コピー・保存ボタン（フォーム画面・作成画面で共通） =====
document.querySelectorAll('[data-copy-text]').forEach(btn => {
  btn.addEventListener('click', async () => {
    try {
      await copyText(qrText[btn.dataset.copyText]);
      showToast('コピーしました');
    } catch (e) {
      showToast('コピーできませんでした');
    }
  });
});

document.querySelectorAll('[data-copy-image]').forEach(btn => {
  btn.addEventListener('click', async () => {
    try {
      await copyImage(qrCanvas[btn.dataset.copyImage]);
      showToast('QR画像をコピーしました');
    } catch (e) {
      showToast('この端末では画像コピー不可。「保存」を使ってください');
    }
  });
});

document.querySelectorAll('[data-save-image]').forEach(btn => {
  btn.addEventListener('click', async () => {
    try {
      await saveImage(qrCanvas[btn.dataset.saveImage], 'qrcode.png');
    } catch (e) {
      showToast('保存できませんでした');
    }
  });
});

// ===== 登録したフォームの保存・読み込み =====
// スマホのブラウザの中（localStorage）に保存する。サーバーには送らない。
const STORAGE_KEY = 'qrTool.forms';
const SELECTED_KEY = 'qrTool.selectedId';
const MAX_SHOWN = 3; // 「フォーム」タブに並べられる数

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function defaultForms() {
  return DEFAULT_FORMS.map((f, i) => ({
    id: newId(), name: f.name, url: f.url, staffEntry: f.staffEntry || '', shown: i < MAX_SHOWN,
  }));
}

function isWebUrl(text) {
  try {
    const u = new URL(text);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch (e) {
    return false;
  }
}

function loadForms() {
  try {
    const list = JSON.parse(localStorage.getItem(STORAGE_KEY));
    // 中身が壊れていたら使わない
    if (Array.isArray(list) && list.length > 0 &&
        list.every(f => f && typeof f.id === 'string' && typeof f.name === 'string' && isWebUrl(f.url))) {
      return list.map(f => {
        // 以前の版の初期フォーム（短縮URL）は、担当者名を付けられる元のURLに置き換える
        if (f.url === OLD_DEFAULT_URL && !f.staffEntry) {
          return { ...f, url: DEFAULT_FORMS[0].url, staffEntry: DEFAULT_FORMS[0].staffEntry };
        }
        return { ...f, staffEntry: parseEntry(f.staffEntry || '') ?? '' };
      });
    }
  } catch (e) { /* 読めないときは初期設定を使う */ }
  return defaultForms();
}

function saveForms() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(forms));
    localStorage.setItem(SELECTED_KEY, selectedId);
  } catch (e) {
    showToast('保存できませんでした（プライベートブラウズでは保存されません）');
  }
}

// ===== 担当者名 =====
const STAFF_KEY = 'qrTool.staffName';

// 全角スペースを半角にし、前後の空白を取る（フォームの選択肢は半角スペース区切り）
function normalizeName(text) {
  return text.replace(/\u3000/g, ' ').trim();
}

// 「entry.97035980」でも「97035980」でも受け付ける。数字以外なら null
function parseEntry(text) {
  const t = String(text).trim().replace(/^entry\./, '');
  return /^\d*$/.test(t) ? t : null;
}

let staffName = '';
try { staffName = localStorage.getItem(STAFF_KEY) || ''; } catch (e) { /* 読めなくても動く */ }

// 初期設定のフォーム（担当者欄の番号つき）と同じフォームのURLなら、その番号を返す
function detectStaffEntry(url) {
  for (const d of DEFAULT_FORMS) {
    if (!d.staffEntry) continue;
    const base = d.url.replace(/\/viewform.*$/, '/'); // …/forms/d/e/〇〇/ まで
    if (url.startsWith(base)) return d.staffEntry;
  }
  return '';
}

// 送る・コピーする用の短縮URL。なければ空文字
// （登録したURL自体が forms.gle ならそれ。初期設定と同じフォームなら、そこに書いた短縮URL）
function shortUrlOf(form) {
  try {
    if (new URL(form.url).hostname === 'forms.gle') return form.url;
  } catch (e) { return ''; }
  for (const d of DEFAULT_FORMS) {
    if (!d.shortUrl) continue;
    const base = d.url.replace(/\/viewform.*$/, '/');
    if (form.url.startsWith(base)) return d.shortUrl;
  }
  return '';
}

// QRにするURLを作る。担当者欄の番号があり、名前も設定されているときだけ名前を付ける
function formQrUrl(form) {
  if (!form.staffEntry || !staffName) return form.url;
  try {
    const u = new URL(form.url);
    if (u.hostname === 'forms.gle') return form.url; // 短縮URLには付けられない
    u.searchParams.set('usp', 'pp_url'); // Googleフォームの「事前入力」の印
    u.searchParams.set('entry.' + form.staffEntry, staffName);
    // スペースは「+」ではなく「%20」にしておく（どの環境でも確実にスペースとして読まれる形）
    u.search = u.search.replace(/\+/g, '%20');
    return u.toString();
  } catch (e) {
    return form.url;
  }
}

// 「表示する」の印を正しい状態にそろえる（古い保存データにも対応）
function normalizeShown() {
  const hasFlag = forms.some(f => typeof f.shown === 'boolean');
  let count = 0;
  forms.forEach((f, i) => {
    // 印がまだないデータ（この機能を入れる前の保存分）は、上から3つを表示にする
    const want = hasFlag ? f.shown === true : i < MAX_SHOWN;
    f.shown = want && count < MAX_SHOWN;
    if (f.shown) count++;
  });
  if (count === 0) forms[0].shown = true; // 最低1つは表示する
}

function shownForms() {
  return forms.filter(f => f.shown);
}

// 選んでいるフォームが表示対象から外れていたら、表示対象の先頭を選ぶ
function fixSelected() {
  const shown = shownForms();
  if (!shown.some(f => f.id === selectedId)) selectedId = shown[0].id;
}

let forms = loadForms();
normalizeShown();
let selectedId = null;
try { selectedId = localStorage.getItem(SELECTED_KEY); } catch (e) { /* 読めなくても動く */ }
fixSelected();

function selectedForm() {
  return shownForms().find(f => f.id === selectedId) || shownForms()[0];
}

// ===== 1. フォームのQR =====
const homeUrl = document.getElementById('home-url');
const homeName = document.getElementById('home-name');
const formSwitch = document.getElementById('form-switch');
const homeStaff = document.getElementById('home-staff');

function renderHome() {
  const form = selectedForm();
  const url = formQrUrl(form);
  qrText.home = url;
  // 送る・コピーする用：短縮URLがあればそちら（担当者名は付けられないので、送る文章に書き添える）
  const shortUrl = shortUrlOf(form);
  qrText.homeSend = shortUrl || url;
  homeSendNote = shortUrl && url !== form.url ? staffName : '';
  document.getElementById('home-copy-url').textContent = shortUrl ? '短縮URLをコピー' : 'URLをコピー';
  drawQr(qrCanvas.home, url);
  homeName.textContent = form.name;
  // 画面には読みやすい形（%E6… ではなく日本語）で出す。リンク先は正式な形のまま
  let shownUrl = url;
  try { shownUrl = decodeURI(url); } catch (e) { /* そのまま出す */ }
  homeUrl.textContent = shownUrl;
  homeUrl.href = url; // タップでフォームを開けるようにする

  // 担当者欄があり名前も入っているときだけ、担当者名を出す（お客様向け画面なので、スタッフ向けの案内は出さない）
  const named = url !== form.url;
  homeStaff.hidden = !named;
  homeStaff.textContent = named ? '担当：' + staffName : '';

  // 「表示する」にしたものが2つ以上あるときだけ切り替えボタンを出す
  const shown = shownForms();
  formSwitch.replaceChildren();
  formSwitch.hidden = shown.length < 2;
  shown.forEach(f => {
    const chip = document.createElement('button');
    chip.className = 'chip' + (f.id === form.id ? ' active' : '');
    chip.textContent = f.name;
    chip.addEventListener('click', () => {
      // 選択中のボタンをもう一度押したら全画面表示
      if (f.id === selectedId) { openFullQr(); return; }
      selectedId = f.id;
      saveForms();
      renderHome();
    });
    formSwitch.appendChild(chip);
  });
}

// ===== リンクを送る（オンラインのお客様向け） =====
// スマホの共有メニュー（LINE・メール・SMSなど）を開く。案内文とURLを1つの文章にして渡す
// （アプリによってはURLと本文を別々に渡すと本文が消えるため）。
// 共有メニューがない環境（PCなど）では、案内文ごとコピーする。
function shareMessage(url, staff) {
  return '本日はありがとうございました。\n'
    + 'よろしければ、下記のフォームへのご回答をお願いいたします。\n'
    + url
    + (staff ? '\n（担当者欄では「' + staff + '」をお選びください）' : '');
}

// タイトル（フォームの表示名）の文字に、担当者名入りのURLを埋め込んでコピーする。
// URLは文字の裏に隠れるので、長い担当者名入りのURLのままでよい
document.getElementById('home-copy-link').addEventListener('click', async () => {
  try {
    await copyLink(homeName.textContent, qrText.home, qrText.homeSend);
    showToast('「' + homeName.textContent + '」のリンクをコピーしました。メールなどに貼り付けてください');
  } catch (e) {
    showToast('コピーできませんでした。URLのコピーをお試しください');
  }
});

document.getElementById('home-share').addEventListener('click', async () => {
  const text = shareMessage(qrText.homeSend, homeSendNote);
  if (navigator.share) {
    try {
      await navigator.share({ text });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return; // 共有メニューを閉じただけ
    }
  }
  try {
    await copyText(text);
    showToast('案内文とURLをコピーしました。LINEやメールに貼り付けて送ってください');
  } catch (e) {
    showToast('コピーできませんでした。「URLをコピー」をお試しください');
  }
});

// ===== QRの全画面表示 =====
// QRをタップ（または選択中のボタンをもう一度タップ）すると、ヘッダー・名前・QRだけを
// スクロールなしで固定表示する。「戻る」かスマホの戻る操作で閉じる。
const qrFull = document.getElementById('qr-full');
const fullQr = document.getElementById('full-qr');
const fullName = document.getElementById('full-name');
const fullStaff = document.getElementById('full-staff');
// ヘッダー（ロゴ部分）は画面上のものを複製して使う
document.getElementById('full-header').appendChild(document.querySelector('.header-card').cloneNode(true));

function openFullQr() {
  if (!qrFull.hidden) return;
  fullQr.src = qrCanvas.home.toDataURL('image/png');
  fullName.textContent = homeName.textContent;
  fullStaff.textContent = homeStaff.textContent;
  fullStaff.hidden = homeStaff.hidden;
  qrFull.hidden = false;
  document.body.classList.add('no-scroll');
  // スマホの「戻る」操作で全画面だけを閉じられるよう、履歴を1つ積む
  history.pushState({ qrFull: true }, '');
  document.getElementById('full-close').focus();
}

function closeFullQr() {
  qrFull.hidden = true;
  document.body.classList.remove('no-scroll');
}

document.getElementById('home-qr-tap').addEventListener('click', openFullQr);
document.getElementById('full-close').addEventListener('click', () => {
  if (history.state && history.state.qrFull) history.back(); // popstate で閉じる
  else closeFullQr();
});
window.addEventListener('popstate', () => { if (!qrFull.hidden) closeFullQr(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !qrFull.hidden) document.getElementById('full-close').click();
});

// ===== 4. 設定（フォームの登録・編集・削除） =====
const formList = document.getElementById('form-list');
const editor = document.getElementById('form-editor');
const editorTitle = document.getElementById('editor-title');
const editorName = document.getElementById('editor-name');
const editorUrl = document.getElementById('editor-url');
const editorPreview = document.getElementById('editor-preview');
const editorQr = document.getElementById('editor-qr');
const formAddRow = document.getElementById('form-add-row');
let editingId = null; // null = 新しく追加、それ以外 = そのidのフォームを編集中

function renderFormList() {
  formList.replaceChildren();

  const count = document.createElement('p');
  count.className = 'shown-count';
  count.textContent = `「フォーム」タブに表示：${shownForms().length} / ${MAX_SHOWN}`;
  formList.appendChild(count);

  forms.forEach((f, i) => {
    const card = document.createElement('div');
    card.className = 'card form-item';

    const head = document.createElement('div');
    head.className = 'form-item-head';
    if (f.shown && f.id === selectedId) {
      const label = document.createElement('span');
      label.className = 'label';
      label.textContent = '選択中';
      head.appendChild(label);
    }
    const name = document.createElement('span');
    name.className = 'form-item-name';
    name.textContent = f.name;
    head.appendChild(name);
    if (f.staffEntry) {
      const tag = document.createElement('span');
      tag.className = 'tag-staff';
      tag.textContent = '担当者欄あり';
      head.appendChild(tag);
    }

    const url = document.createElement('p');
    url.className = 'form-item-url';
    url.textContent = f.url;

    // 「フォーム」タブに表示するかのスイッチ
    const toggle = document.createElement('label');
    toggle.className = 'show-toggle';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.setAttribute('role', 'switch');
    check.checked = f.shown;
    check.addEventListener('change', () => toggleShown(f.id, check));
    const toggleText = document.createElement('span');
    toggleText.textContent = '「フォーム」タブに表示';
    toggle.append(check, toggleText);

    const row = document.createElement('div');
    row.className = 'btn-row';
    row.append(
      makeButton('↑', 'btn btn-sub', () => moveForm(i, -1), i === 0, '上へ移動'),
      makeButton('↓', 'btn btn-sub', () => moveForm(i, 1), i === forms.length - 1, '下へ移動'),
      makeButton('編集', 'btn btn-sub', () => openEditor(f.id)),
      makeButton('削除', 'btn btn-danger', () => deleteForm(f.id), forms.length === 1),
    );

    card.classList.toggle('is-hidden-form', !f.shown);
    card.append(head, url, toggle, row);
    formList.appendChild(card);
  });
}

function makeButton(text, className, onClick, disabled = false, ariaLabel = '') {
  const b = document.createElement('button');
  b.className = className;
  b.textContent = text;
  b.disabled = disabled;
  if (ariaLabel) b.setAttribute('aria-label', ariaLabel);
  b.addEventListener('click', onClick);
  return b;
}

function refreshAll() {
  saveForms();
  renderHome();
  renderFormList();
}

function toggleShown(id, check) {
  const f = forms.find(x => x.id === id);
  if (check.checked && shownForms().length >= MAX_SHOWN) {
    check.checked = false;
    showToast(`表示できるのは${MAX_SHOWN}つまでです。ほかのフォームをオフにしてください`);
    return;
  }
  if (!check.checked && shownForms().length === 1) {
    check.checked = true;
    showToast('最低1つは表示が必要です');
    return;
  }
  f.shown = check.checked;
  fixSelected();
  refreshAll();
}

function moveForm(index, delta) {
  const to = index + delta;
  [forms[index], forms[to]] = [forms[to], forms[index]];
  refreshAll();
}

function deleteForm(id) {
  if (forms.length === 1) return; // 最低1つは残す
  const f = forms.find(x => x.id === id);
  if (!confirm(`「${f.name}」を削除しますか？`)) return;
  forms = forms.filter(x => x.id !== id);
  if (shownForms().length === 0) forms[0].shown = true; // 最低1つは表示する
  fixSelected();
  if (editingId === id) closeEditor();
  refreshAll();
  showToast('削除しました');
}

function openEditor(id) {
  editingId = id;
  const f = forms.find(x => x.id === id);
  editorTitle.textContent = f ? 'フォームを編集' : 'フォームを追加';
  editorName.value = f ? f.name : '';
  editorUrl.value = f ? f.url : '';
  showError('editor-error', '');
  updateEditorPreview();
  editor.hidden = false;
  formAddRow.hidden = true;
  editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
  editorName.focus();
}

function closeEditor() {
  editingId = null;
  editor.hidden = true;
  formAddRow.hidden = false;
}

function updateEditorPreview() {
  const url = editorUrl.value.trim();
  if (isWebUrl(url)) {
    try {
      drawQr(editorQr, url);
      editorPreview.hidden = false;
      return;
    } catch (e) { /* 長すぎる */ }
  }
  editorPreview.hidden = true;
}

editorUrl.addEventListener('input', updateEditorPreview);

document.getElementById('editor-paste').addEventListener('click', async () => {
  try {
    editorUrl.value = (await navigator.clipboard.readText()).trim();
    updateEditorPreview();
  } catch (e) {
    showToast('貼り付けできませんでした。入力欄を長押しして貼り付けてください');
  }
});

document.getElementById('editor-cancel').addEventListener('click', closeEditor);

document.getElementById('editor-save').addEventListener('click', () => {
  const name = editorName.value.trim();
  const url = editorUrl.value.trim();
  if (!name) {
    showError('editor-error', '表示名を入力してください。');
    return;
  }
  if (!isWebUrl(url)) {
    showError('editor-error', 'URLは https:// から始まる形で入力してください。');
    return;
  }
  try {
    drawQr(editorQr, url); // QRにできる長さか確認
  } catch (e) {
    showError('editor-error', 'URLが長すぎてQRコードにできません。');
    return;
  }

  const editing = forms.find(x => x.id === editingId);
  // 担当者欄の番号：初期設定のフォームと同じURLなら自動で付ける。
  // 編集でURLを変えていなければ、今の番号をそのまま残す
  const staffEntry = detectStaffEntry(url) || (editing && editing.url === url ? editing.staffEntry : '');
  if (editing) {
    editing.name = name;
    editing.url = url;
    editing.staffEntry = staffEntry;
  } else {
    // 表示枠に空きがあれば、追加したものをすぐ表示する
    const f = { id: newId(), name, url, staffEntry, shown: shownForms().length < MAX_SHOWN };
    forms.push(f);
    if (f.shown) selectedId = f.id;
  }
  const added = !editing && forms[forms.length - 1];
  closeEditor();
  refreshAll();
  if (editing) showToast('保存しました');
  else if (added.shown) showToast('追加しました。「フォーム」タブに表示されます');
  else showToast(`追加しました。表示は${MAX_SHOWN}つまでのため、オフで登録しました`);
});

document.getElementById('form-add').addEventListener('click', () => openEditor(null));

document.getElementById('form-reset').addEventListener('click', () => {
  if (!confirm('登録したフォームをすべて消して、最初の設定に戻しますか？')) return;
  forms = defaultForms();
  selectedId = forms[0].id;
  closeEditor();
  refreshAll();
  showToast('最初の設定に戻しました');
});

// あなたの名前（入力するたびに保存し、フォームのQRに反映する）
const staffInput = document.getElementById('staff-name');
staffInput.value = staffName;
staffInput.addEventListener('input', () => {
  staffName = normalizeName(staffInput.value);
  try {
    localStorage.setItem(STAFF_KEY, staffName);
  } catch (e) {
    showToast('保存できませんでした（プライベートブラウズでは保存されません）');
  }
  renderHome();
});
staffInput.addEventListener('change', () => {
  staffInput.value = staffName; // 全角スペースなどを直した形で見せる
  if (staffName) showToast('名前を保存しました');
});

renderHome();
renderFormList();

// ===== 2. QRを作る =====
const makeInput = document.getElementById('make-input');
const makeResult = document.getElementById('make-result');

function updateMakeQr() {
  const text = makeInput.value.trim();
  qrText.make = text;
  showError('make-error', '');
  if (!text) {
    makeResult.hidden = true;
    return;
  }
  try {
    drawQr(qrCanvas.make, text);
    makeResult.hidden = false;
    document.getElementById('make-register-row').hidden = !isWebUrl(text);
  } catch (e) {
    makeResult.hidden = true;
    showError('make-error', '文字が長すぎてQRコードにできません。短くしてください。');
  }
}

makeInput.addEventListener('input', updateMakeQr);

document.getElementById('make-paste').addEventListener('click', async () => {
  try {
    makeInput.value = await navigator.clipboard.readText();
    updateMakeQr();
  } catch (e) {
    showToast('貼り付けできませんでした。入力欄を長押しして貼り付けてください');
  }
});

document.getElementById('make-clear').addEventListener('click', () => {
  makeInput.value = '';
  updateMakeQr();
  makeInput.focus();
});

// ===== 3. 読み取り =====
const scanResult = document.getElementById('scan-result');
const scanText = document.getElementById('scan-text');
const scanOpen = document.getElementById('scan-open');
let lastScanned = '';

function showScanResult(text) {
  lastScanned = text;
  scanText.textContent = text;
  scanResult.hidden = false;
  showError('scan-error', '');
  // http/httpsのURLのときだけ「開く」ボタンを出す（javascript: などは開かない）
  let isWebUrl = false;
  try {
    const u = new URL(text);
    isWebUrl = u.protocol === 'http:' || u.protocol === 'https:';
  } catch (e) { /* URLではない文字 */ }
  scanOpen.hidden = !isWebUrl;
  if (isWebUrl) scanOpen.href = text;
  document.getElementById('scan-register-row').hidden = !isWebUrl;
  scanResult.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// 読み取った・作ったURLを、設定タブの「フォームを追加」に入れた状態で開く
function registerAsForm(url) {
  document.querySelector('.tab-btn[data-tab="settings"]').click();
  openEditor(null);
  editorUrl.value = url;
  updateEditorPreview();
  editorName.focus(); // あとは表示名を入れて保存するだけ
}

document.getElementById('scan-register').addEventListener('click', () => registerAsForm(lastScanned));
document.getElementById('make-register').addEventListener('click', () => registerAsForm(qrText.make));

document.getElementById('scan-copy').addEventListener('click', async () => {
  try {
    await copyText(lastScanned);
    showToast('コピーしました');
  } catch (e) {
    showToast('コピーできませんでした');
  }
});

// 画像の中からQRを探す。大きいスクショは縮小したほうが見つかりやすいことがあるので、大きさを変えて何回か試す
const workCanvas = document.createElement('canvas');
const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });

function decodeFrom(source, srcW, srcH, maxSides, inversion) {
  for (const maxSide of maxSides) {
    const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
    const w = Math.round(srcW * scale);
    const h = Math.round(srcH * scale);
    workCanvas.width = w;
    workCanvas.height = h;
    workCtx.drawImage(source, 0, 0, w, h);
    const data = workCtx.getImageData(0, 0, w, h);
    const code = jsQR(data.data, w, h, { inversionAttempts: inversion });
    if (code && code.data) return code.data;
  }
  return null;
}

// --- 画像（スクショ）から ---
const scanFile = document.getElementById('scan-file');
scanFile.addEventListener('change', async () => {
  const file = scanFile.files && scanFile.files[0];
  scanFile.value = ''; // 同じ画像をもう一度選べるようにする
  if (!file) return;
  stopCamera();
  showError('scan-error', '');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('load'));
      img.src = url;
    });
    const text = decodeFrom(img, img.naturalWidth, img.naturalHeight, [2000, 1200, 800, 500], 'attemptBoth');
    if (text) {
      showScanResult(text);
    } else {
      scanResult.hidden = true;
      showError('scan-error', 'QRコードが見つかりませんでした。QRコードが大きく写っている画像を選んでください。');
    }
  } catch (e) {
    showError('scan-error', '画像を開けませんでした。');
  } finally {
    URL.revokeObjectURL(url);
  }
});

// --- カメラから ---
const video = document.getElementById('camera-video');
const cameraArea = document.getElementById('camera-area');
let stream = null;
let scanning = false;

async function startCamera() {
  showError('scan-error', '');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showError('scan-error', 'このブラウザではカメラを使えません（https で開いているか確認してください）。');
    return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      // 背面カメラ。何も指定しないと 640×480 の粗い映像になる端末が多いので、高めの解像度を頼む
      // （ideal なので、対応していない端末では出せる範囲の解像度になる）
      video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
  } catch (e) {
    showError('scan-error', e.name === 'NotAllowedError'
      ? 'カメラの使用が許可されていません。ブラウザの設定でカメラを許可してください。'
      : 'カメラを起動できませんでした。');
    return;
  }
  // ピントを合わせ続けるよう頼む（対応している端末だけ。できなくても読み取りは続ける）
  try {
    const track = stream.getVideoTracks()[0];
    const caps = track.getCapabilities ? track.getCapabilities() : {};
    if (caps.focusMode && caps.focusMode.includes('continuous')) {
      await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
    }
  } catch (e) { /* 非対応 */ }
  video.srcObject = stream;
  await video.play();
  cameraArea.hidden = false;
  scanResult.hidden = true;
  scanning = true;
  detector = await getNativeDetector();
  requestAnimationFrame(scanLoop);
}

// 端末に組み込まれたQR読み取り機能（Android の Chrome など）。あればこちらを優先する。
// jsQR より速く、ピンぼけ・斜め・小さいQRにも強い。iPhone の Safari にはないので jsQR を使う。
let detector = null;
let nativeChecked = false;
let nativeDetector = null;
async function getNativeDetector() {
  if (nativeChecked) return nativeDetector;
  nativeChecked = true;
  try {
    if ('BarcodeDetector' in window) {
      const formats = await BarcodeDetector.getSupportedFormats();
      if (formats.includes('qr_code')) nativeDetector = new BarcodeDetector({ formats: ['qr_code'] });
    }
  } catch (e) { /* 使えない */ }
  return nativeDetector;
}

// 映像の一部（sx, sy から sw×sh）を切り出して jsQR で読む。maxSide まで縮めてから解析する
function decodeRegion(source, sx, sy, sw, sh, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const w = Math.round(sw * scale);
  const h = Math.round(sh * scale);
  workCanvas.width = w;
  workCanvas.height = h;
  workCtx.drawImage(source, sx, sy, sw, sh, 0, 0, w, h);
  const code = jsQR(workCtx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
  return code && code.data ? code.data : null;
}

// jsQR で1回分の解析。真ん中（白い枠のあたり）の切り出しと、映像全体を交互に試す。
// 真ん中だけを細かく見ることで、小さく写ったQRも読めて、解析も速い
let tryCenter = true;
function decodeVideoFrame() {
  const vw = video.videoWidth, vh = video.videoHeight;
  tryCenter = !tryCenter;
  if (tryCenter) {
    const side = Math.round(Math.min(vw, vh) * 0.8);
    return decodeRegion(video, (vw - side) / 2, (vh - side) / 2, side, side, 640);
  }
  return decodeRegion(video, 0, 0, vw, vh, 800);
}

function onScanned(text) {
  if (navigator.vibrate) navigator.vibrate(80);
  stopCamera();
  showScanResult(text);
}

function stopCamera() {
  scanning = false;
  if (stream) {
    stream.getTracks().forEach(t => t.stop());
    stream = null;
  }
  video.srcObject = null;
  cameraArea.hidden = true;
}

let lastTry = 0;
let detecting = false;
async function scanLoop(now) {
  if (!scanning) return;
  // 毎フレームだと電池を食うので、1秒に約10回だけ解析する
  if (!detecting && now - lastTry > 100 && video.readyState >= video.HAVE_ENOUGH_DATA) {
    lastTry = now;
    let text = null;
    if (detector) {
      detecting = true;
      try {
        const codes = await detector.detect(video);
        text = codes.length ? codes[0].rawValue : null;
      } catch (e) {
        detector = null; // 組み込み機能が失敗したら、以降は jsQR に切り替える
      }
      detecting = false;
    } else {
      text = decodeVideoFrame();
    }
    if (text && scanning) {
      onScanned(text);
      return;
    }
  }
  requestAnimationFrame(scanLoop);
}

document.getElementById('scan-camera').addEventListener('click', startCamera);
document.getElementById('scan-stop').addEventListener('click', stopCamera);

// 別のアプリに切り替えたらカメラを止める（電池とプライバシーのため）
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCamera();
});

// ===== オフラインでも開けるようにする（PWA） =====
if ('serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* 失敗してもアプリ自体は動く */ });
  });
}
