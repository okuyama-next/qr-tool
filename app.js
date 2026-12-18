'use strict';

// ===== 設定 =====
// LPが使うアンケート。名前とURLは固定で、アプリ上では変更・追加・削除できない
// （名前を「お客様アンケート」に統一するため。業務管理課の要望）。
// staffEntry は、Googleフォームの担当者欄の番号（entry.〇〇 の数字）。
// ログインした人の氏名を、QRのURLに「担当者＝その名前」として付ける。
const SURVEY = {
  name: 'お客様アンケート',
  url: 'https://docs.google.com/forms/d/e/1FAIpQLSdsrqK35Jqna3G1Vm058ZOoCZ6aGQSdnelzxTnuFttE_8EcZg/viewform',
  staffEntry: '97035980',
};

// ===== ログイン（Googleアカウント） =====
// LPは会社のGoogleアカウントでログインし、そのアカウントの氏名（姓＋半角スペース＋名）が担当者名になる。
// 本人が名前を変えることはできない（他の人の名前入りのQRを出せないようにするため。業務管理課の要望）。
// GOOGLE_CLIENT_ID は、会社のGoogle Cloudで作った「OAuthクライアントID（ウェブアプリケーション）」。
// 同意画面を「内部」にしておくと、会社のアカウント以外ではログインできない。
const GOOGLE_CLIENT_ID = '180523972928-ohu45hna6o7pppf07h2u5g7e1ncratu4.apps.googleusercontent.com';
// iPhoneアプリ（qr-app-ios）で使う、iPhoneアプリ用のOAuthクライアントID（同じGoogle Cloudのプロジェクト）
const GOOGLE_IOS_CLIENT_ID = '180523972928-0k4scob7d10dkui54bnlm4e2813ltrc5.apps.googleusercontent.com';
// 念のための二重チェック：会社のドメイン（例：example.com）。空なら同意画面の「内部」設定だけに任せる
const ALLOWED_DOMAIN = '';

// ===== iPhoneアプリの中で動いているか =====
// iPhoneアプリ（Capacitor）の中では、ブラウザの機能の一部が使えないため、アプリ用の部品を使う。
// Web版（ブラウザ）では NATIVE は false になり、今までどおり動く。
const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
// アプリの中だけ見た目を変えられるよう、目印のクラスを付ける
if (NATIVE) document.documentElement.classList.add('native-app');
function nativePlugin(name) {
  return NATIVE && window.Capacitor.Plugins ? window.Capacitor.Plugins[name] : null;
}

// 日本語も正しくQRにするため、文字列をUTF-8のバイト列に変換する設定
qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];

// 各画面のQRに入っている文字（コピー・保存で使う）
const qrText = { home: '' };
const qrCanvas = {
  home: document.getElementById('home-qr'),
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
  const clip = nativePlugin('Clipboard');
  if (clip) { await clip.write({ string: text }); return; } // iPhoneアプリ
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

async function copyImage(canvas) {
  const clip = nativePlugin('Clipboard');
  if (clip) { await clip.write({ image: canvas.toDataURL('image/png') }); return; } // iPhoneアプリ
  if (!navigator.clipboard || !window.ClipboardItem) {
    throw new Error('unsupported');
  }
  // iPhoneのSafariは「ボタンを押した直後」でないと書き込めないため、
  // 画像そのものではなく「画像を作る処理（Promise）」を渡す
  await navigator.clipboard.write([
    new ClipboardItem({ 'image/png': canvasToBlob(canvas) }),
  ]);
}

// マウスで操作する端末（PC）か。PCでは共有メニューではなく、ダウンロードや「Gmailで送る」を使う
function isPC() {
  return !(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
}

// 保存するQR画像のファイル名。例：お客様アンケートQR_東宝太郎.png（ファイル名に使えない記号は除く）
function qrFileName() {
  const name = String(staffName || '').replace(/[\s\\/:*?"<>|]/g, '');
  return SURVEY.name + 'QR' + (name ? '_' + name : '') + '.png';
}

async function saveImage(canvas, fileName) {
  // iPhoneアプリ：画像をアプリの一時フォルダに書き出して、共有メニュー（「画像を保存」など）を出す
  const fs = nativePlugin('Filesystem'), share = nativePlugin('Share');
  if (fs && share) {
    const data = canvas.toDataURL('image/png').split(',')[1];
    const written = await fs.writeFile({ path: fileName, data, directory: 'CACHE' });
    try {
      await share.share({ files: [written.uri] });
    } catch (e) {
      if (!/cancel/i.test(String(e && e.message))) throw e; // 共有メニューを閉じただけならエラーにしない
    }
    return;
  }
  const blob = await canvasToBlob(canvas);
  const file = new File([blob], fileName, { type: 'image/png' });
  // スマホでは共有メニューを出す（iPhoneは「画像を保存」で写真に入る）。PCはそのままダウンロードする
  if (!isPC() && navigator.canShare && navigator.canShare({ files: [file] })) {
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
    window.scrollTo(0, 0);
  });
});

// ===== コピー・保存ボタン =====
// URL欄のコピーマーク：コピーできたら、少しの間チェックマークに変える
const urlCopyBtn = document.getElementById('home-url-copy');
urlCopyBtn.addEventListener('click', async () => {
  try {
    await copyText(qrText.home);
    showToast('URLをコピーしました');
    urlCopyBtn.classList.add('done');
    setTimeout(() => urlCopyBtn.classList.remove('done'), 1500);
  } catch (e) {
    showToast('コピーできませんでした');
  }
});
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
      btn.classList.add('done'); // コピーマークを少しの間チェックマークに変える
      setTimeout(() => btn.classList.remove('done'), 1500);
    } catch (e) {
      showToast('この端末では画像コピー不可。保存マークを使ってください');
    }
  });
});

document.querySelectorAll('[data-save-image]').forEach(btn => {
  btn.addEventListener('click', async () => {
    try {
      await saveImage(qrCanvas[btn.dataset.saveImage], qrFileName());
      btn.classList.add('done'); // 保存マークを少しの間チェックマークに変える
      setTimeout(() => btn.classList.remove('done'), 1500);
    } catch (e) {
      if (e && e.name === 'AbortError') return; // スマホの共有メニューを閉じただけ
      showToast('保存できませんでした');
    }
  });
});

// 以前の版で保存していた「登録したフォーム」のデータは使わないので消しておく
try {
  localStorage.removeItem('qrTool.forms');
  localStorage.removeItem('qrTool.selectedId');
} catch (e) { /* 消せなくても動く */ }

// ===== 担当者名（ログインしたアカウントの氏名） =====
const LOGIN_KEY = 'qrTool.login';
// 短縮URL（survey.toho-next.com）の登録先。ログインしたときに登録し、返ってきた短縮URLをQRなどに使う
const SHORT_API = 'https://survey.toho-next.com/api/register';
const SHORT_URL_RE = /^https:\/\/survey\.toho-next\.com\/[a-z2-9]{6}$/;

// 全角スペースを半角にし、前後の空白を取る（フォームの選択肢は半角スペース区切り）
function normalizeName(text) {
  return String(text || '').replace(/\u3000/g, ' ').replace(/\s+/g, ' ').trim();
}

// 以前の版で手入力していた名前は使わない（自分で好きな名前を入れられてしまうため）
try { localStorage.removeItem('qrTool.staffName'); } catch (e) { /* 消せなくても動く */ }

let login = null; // { name, email }
try {
  const saved = JSON.parse(localStorage.getItem(LOGIN_KEY));
  if (saved && typeof saved.name === 'string' && saved.name && typeof saved.email === 'string') {
    login = saved;
    if (!SHORT_URL_RE.test(login.shortUrl || '')) delete login.shortUrl;
  }
} catch (e) { /* 読めないときはログインし直してもらう */ }
let staffName = login ? login.name : '';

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

// ===== 1. フォームのQR =====
const homeUrl = document.getElementById('home-url');
const homeName = document.getElementById('home-name');
const homeStaff = document.getElementById('home-staff');

function renderHome() {
  renderAuth();
  if (!login) return;
  const form = SURVEY;
  // 短縮URLが取れていればそれを使い、取れていなければ今までの長いURLを使う
  const url = (login.shortUrl && SHORT_URL_RE.test(login.shortUrl)) ? login.shortUrl : formQrUrl(form);
  qrText.home = url;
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

}

// ===== リンクを送る（オンラインのお客様向け） =====
// スマホの共有メニュー（メール・SMSなど）を開く。案内文とURLを1つの文章にして渡す
// （アプリによってはURLと本文を別々に渡すと本文が消えるため）。
// 共有メニューがない環境（PCなど）では、案内文ごとコピーする。
function shareMessage(url) {
  return '本日はありがとうございました。\n'
    + 'よろしければ、下記のフォームへのご回答をお願いいたします。\n'
    + url;
}

// メール用の本文：最初にあいさつと名乗り（ログインした人の苗字）を入れる。
// 例：お世話になっております。／東宝ハウスNEXTの奥山です。
// （Meetのチャット用の「案内文とURLをコピー」には入れない）
function mailMessage(url) {
  const surname = String(staffName || '').trim().split(/[\s\u3000]+/)[0];
  return 'お世話になっております。\n'
    + '東宝ハウスNEXT' + (surname ? 'の' + surname : '') + 'です。\n\n'
    + shareMessage(url);
}

// 共有メニューが使えない環境（PCなど）では、案内文を画面に出して「コピー」「メールで送る」を選んでもらう
const shareDialog = document.getElementById('share-dialog');
const shareText = document.getElementById('share-text');

// Gmailの作成画面のURL。ログイン中の会社アカウントで、件名と本文を入れた状態で開く
function gmailComposeUrl(text) {
  const gmail = new URL('https://mail.google.com/mail/');
  if (login && login.email) gmail.searchParams.set('authuser', login.email);
  gmail.searchParams.set('view', 'cm');
  gmail.searchParams.set('fs', '1');
  gmail.searchParams.set('su', SURVEY.name + 'へのご協力のお願い');
  gmail.searchParams.set('body', text);
  return gmail.toString();
}

function openShareDialog(text) {
  shareText.value = text;
  document.getElementById('share-gmail').href = gmailComposeUrl(text);
  // OSの共有メニューが使えるときだけ「そのほかのアプリで送る」を出す
  document.getElementById('share-other-row').hidden = !navigator.share;
  shareDialog.hidden = false;
  document.body.classList.add('no-scroll');
  document.getElementById('share-copy').focus();
}

function closeShareDialog() {
  shareDialog.hidden = true;
  document.body.classList.remove('no-scroll');
}

document.getElementById('share-copy').addEventListener('click', async () => {
  try {
    await copyText(shareText.value);
    showToast('案内文とURLをコピーしました');
  } catch (e) {
    shareText.select(); // コピーできないときは、選択した状態にして手でコピーしてもらう
    showToast('コピーできませんでした。選択した文章を長押し（右クリック）でコピーしてください');
  }
});
document.getElementById('share-gmail').addEventListener('click', () => setTimeout(closeShareDialog, 300));
document.getElementById('share-other').addEventListener('click', async () => {
  try {
    await navigator.share({ text: shareText.value });
    closeShareDialog();
  } catch (e) {
    if (e.name !== 'AbortError') showToast('共有できませんでした。「コピー」をお使いください');
  }
});
document.getElementById('share-close').addEventListener('click', closeShareDialog);
shareDialog.addEventListener('click', e => { if (e.target === shareDialog) closeShareDialog(); }); // 外側を押したら閉じる
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !shareDialog.hidden) closeShareDialog(); });

document.getElementById('home-share').addEventListener('click', async () => {
  const text = mailMessage(qrText.home);
  // PC：署名入りの下書きを作って、新しいタブで開く（下の「Gmailで送る（PC）」を参照）
  if (isPC()) {
    sendWithGmailDraft(text);
    return;
  }
  // スマホ：共有メニュー（使えないときは画面）
  if (navigator.share) {
    try {
      await navigator.share({ text });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return; // 共有メニューを閉じただけ
    }
  }
  openShareDialog(text);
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

// ===== ログインの処理 =====
const loginCard = document.getElementById('login-card');
const homeCard = document.getElementById('home-card');

// ログインの状態に合わせて、フォーム画面と設定画面の表示を切り替える
function renderAuth() {
  loginCard.hidden = !!login;
  homeCard.hidden = !login;
  document.getElementById('account-name').textContent = login ? login.name : 'ログインしていません';
  document.getElementById('account-email').textContent = login ? login.email : '';
  document.getElementById('logout').hidden = !login;
}

// Googleから届く本人確認の証明書（JWT）の中身を読む（日本語の氏名も正しく読む）
function decodeJwtPayload(token) {
  const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(part + '==='.slice((part.length + 3) % 4));
  const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

// 証明書から氏名を取り出す。姓と名が分かれていれば「姓 名」の形にする
function nameFromPayload(p) {
  if (p.family_name && p.given_name) return normalizeName(p.family_name + ' ' + p.given_name);
  return normalizeName(p.name);
}

function onGoogleCredential(response) {
  showError('login-error', '');
  try {
    const p = decodeJwtPayload(response.credential);
    const now = Date.now() / 1000;
    if (![GOOGLE_CLIENT_ID, GOOGLE_IOS_CLIENT_ID].includes(p.aud) || !/^(https:\/\/)?accounts\.google\.com$/.test(p.iss) || !(p.exp > now)) {
      throw new Error('invalid');
    }
    if (ALLOWED_DOMAIN && p.hd !== ALLOWED_DOMAIN) {
      showError('login-error', '会社のGoogleアカウントでログインしてください。');
      return;
    }
    const name = nameFromPayload(p);
    if (!name) throw new Error('no name');
    login = { name, email: p.email || '' };
    staffName = name;
    try { localStorage.setItem(LOGIN_KEY, JSON.stringify(login)); } catch (e) { /* 保存できなくても今回は使える */ }
    renderHome();
    showToast(name + ' さんでログインしました');
    registerShortUrl(response.credential, name);
  } catch (e) {
    showError('login-error', 'ログインできませんでした。もう一度お試しください。');
  }
}

// 短縮URLを登録して受け取る。失敗しても、長いURLのまま使えるので画面には出さない
async function registerShortUrl(credential, name) {
  try {
    const res = await fetch(SHORT_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential }),
    });
    if (!res.ok) return;
    const data = await res.json();
    // 返ってきた形が正しく、ログイン中の本人の名前と同じときだけ使う
    if (!login || login.name !== name || data.name !== name || !SHORT_URL_RE.test(data.url || '')) return;
    login.shortUrl = data.url;
    try { localStorage.setItem(LOGIN_KEY, JSON.stringify(login)); } catch (e) { /* 保存できなくても今回は使える */ }
    renderHome();
  } catch (e) {
    // つながらないときは長いURLのまま
  }
}

function logout() {
  login = null;
  staffName = '';
  try { localStorage.removeItem(LOGIN_KEY); } catch (e) { /* 消せなくても画面上はログアウトする */ }
  clearGmailToken();
  if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
  const social = nativePlugin('SocialLogin');
  if (social) social.logout({ provider: 'google' }).catch(() => { /* ログアウトできなくても画面上はログアウトする */ });
  closeFullQr();
  renderHome();
  document.querySelector('.tab-btn[data-tab="home"]').click();
  showToast('ログアウトしました');
}
// 押し間違いでログアウトしないよう、確認してから
document.getElementById('logout').addEventListener('click', () => {
  if (confirm('ログアウトしますか？\n次に使うときは、もう一度Googleでログインが必要です。')) logout();
});

// Googleのログインボタンを出す（ログイン用の部品の読み込みを待つ）
function setupGoogleButton(triesLeft = 100) {
  if (NATIVE) { setupNativeGoogleButton(); return; }
  if (!GOOGLE_CLIENT_ID) {
    showError('login-error', 'ログインの準備がまだできていません（管理者向け：app.js の GOOGLE_CLIENT_ID が未設定です）。');
    return;
  }
  if (!(window.google && google.accounts && google.accounts.id)) {
    if (triesLeft > 0) setTimeout(() => setupGoogleButton(triesLeft - 1), 100);
    else showError('login-error', 'ログインの部品を読み込めませんでした。通信できる場所で開き直してください。');
    return;
  }
  google.accounts.id.initialize({
    client_id: GOOGLE_CLIENT_ID,
    callback: onGoogleCredential,
    ux_mode: 'popup',
    auto_select: false,
    hd: ALLOWED_DOMAIN || undefined,
  });
  google.accounts.id.renderButton(document.getElementById('g-signin'), {
    theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', locale: 'ja', width: 260,
  });
}
// iPhoneアプリ：Googleはアプリの中の画面でのログインを禁止しているため、
// アプリ用のログイン部品（iPhoneの安全なログイン画面）を使う。受け取った証明書の扱いはWeb版と同じ
let socialReady = null;
function setupNativeGoogleButton() {
  const social = nativePlugin('SocialLogin');
  const box = document.getElementById('g-signin');
  if (!social) { showError('login-error', 'ログインの部品を読み込めませんでした。アプリを開き直してください。'); return; }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-sub';
  btn.textContent = 'Googleでログイン';
  box.replaceChildren(btn);
  btn.addEventListener('click', async () => {
    showError('login-error', '');
    try {
      socialReady = socialReady || social.initialize({
        google: { iOSClientId: GOOGLE_IOS_CLIENT_ID, iOSServerClientId: GOOGLE_CLIENT_ID, mode: 'online' },
      });
      await socialReady;
      const res = await social.login({ provider: 'google', options: { scopes: ['email', 'profile'] } });
      const idToken = res && res.result && res.result.idToken;
      if (!idToken) throw new Error('no token');
      onGoogleCredential({ credential: idToken });
    } catch (e) {
      socialReady = null;
      if (/cancel/i.test(String(e && e.message))) return; // ログイン画面を閉じただけ
      showError('login-error', 'ログインできませんでした。もう一度お試しください。');
    }
  });
}

setupGoogleButton();

renderHome();

// ===== オフラインでも開けるようにする（PWA） =====
if (!NATIVE && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => { /* 失敗してもアプリ自体は動く */ });
  });
}

// ===== PCだけの表示（オンライン面談用） =====
// 「リンクを送る」は「Gmailで送る」にする（「案内文とURLをコピー」はスマホ・PCとも出す）
if (isPC()) {
  document.getElementById('home-share-label').textContent = 'Gmailで送る';
}
document.getElementById('home-copy-message').addEventListener('click', async () => {
  try {
    await copyText(shareMessage(qrText.home));
    showToast('案内文とURLをコピーしました。Meetのチャットなどに貼り付けてください');
  } catch (e) {
    showToast('コピーできませんでした。URL欄のコピーマークをお試しください');
  }
});

// ===== スマホだけ（お試し）：Gmailアプリで送る =====
// 共有メニューを通さず、Gmailアプリ本体の作成画面を件名・本文入りで開く（iPhoneのGmailアプリ用のURL）
if (!isPC()) {
  document.getElementById('home-gmail-app-row').hidden = false;
  // スマホでは「リンクを送る」（共有メニュー）は使わないので出さない（Gmailアプリとコピーで足りる）
  document.getElementById('home-share').closest('.btn-row').hidden = true;
}
document.getElementById('home-gmail-app').addEventListener('click', () => {
  const subject = SURVEY.name + 'へのご協力のお願い';
  const body = mailMessage(qrText.home);
  const url = 'googlegmail:///co?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  // Gmailアプリが開けば、この画面は裏に回る。開かなければ案内を出す
  const timer = setTimeout(() => {
    if (!document.hidden) showToast('Gmailアプリを開けませんでした。「案内文とURLをコピー」をお使いください');
  }, 1500);
  document.addEventListener('visibilitychange', () => clearTimeout(timer), { once: true });
  const launcher = nativePlugin('AppLauncher');
  if (launcher) { // iPhoneアプリ：ほかのアプリはアプリ用の部品で開く
    launcher.openUrl({ url }).then(r => { if (r && r.completed === false) throw new Error('not opened'); })
      .catch(() => { clearTimeout(timer); showToast('Gmailアプリを開けませんでした。「案内文とURLをコピー」をお使いください'); });
    return;
  }
  location.href = url;
});

// ===== Gmailで送る（PC）：署名入りの下書きを作って開く =====
// Gmailの作成画面をURLで開くと署名が入らないため、Gmail APIで
// 「件名・案内文・本人の署名」入りの下書きを作り、その下書きを新しいタブで開く。
// 初回は「Gmailの設定の表示」「下書きの作成」の許可をGoogleの画面で求める。
// 許可（アクセストークン）は1時間ほどで切れるので、このタブの中だけで覚えておく。
// うまくいかないときは、今までどおり署名なしの作成画面を開く。
const GMAIL_SCOPES = 'https://www.googleapis.com/auth/gmail.settings.basic https://www.googleapis.com/auth/gmail.compose';
const GMAIL_TOKEN_KEY = 'qrTool.gmailToken';
let gmailTokenClient = null;
let gmailTokenWaiter = null; // 許可の画面の結果を待っている処理

function loadGmailToken() {
  try {
    const t = JSON.parse(sessionStorage.getItem(GMAIL_TOKEN_KEY) || 'null');
    // 別の人のログインに切り替わったときや、期限が近いものは使わない
    if (t && login && t.email === login.email && t.exp > Date.now() + 60 * 1000) return t.token;
  } catch (e) { /* 読めなければ取り直す */ }
  return '';
}
function clearGmailToken() {
  try { sessionStorage.removeItem(GMAIL_TOKEN_KEY); } catch (e) { /* 消せなくても期限で切れる */ }
}

// Googleの許可の画面を出して、アクセストークンをもらう（ボタンを押したときにだけ呼ぶ）
function requestGmailToken() {
  return new Promise((resolve, reject) => {
    if (!(window.google && google.accounts && google.accounts.oauth2)) { reject(new Error('gsi')); return; }
    if (!gmailTokenClient) {
      gmailTokenClient = google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: GMAIL_SCOPES,
        callback: res => {
          const w = gmailTokenWaiter; gmailTokenWaiter = null;
          if (!w) return;
          if (res.error || !google.accounts.oauth2.hasGrantedAllScopes(res, ...GMAIL_SCOPES.split(' '))) {
            w.reject(new Error(res.error || 'scope'));
            return;
          }
          try {
            sessionStorage.setItem(GMAIL_TOKEN_KEY, JSON.stringify({
              token: res.access_token, email: login && login.email, exp: Date.now() + Number(res.expires_in || 0) * 1000,
            }));
          } catch (e) { /* 覚えられなくても今回は使える */ }
          w.resolve(res.access_token);
        },
        error_callback: err => {
          const w = gmailTokenWaiter; gmailTokenWaiter = null;
          if (w) w.reject(new Error(err && err.type || 'popup'));
        },
      });
    }
    gmailTokenWaiter = { resolve, reject };
    // prompt: '' … アカウントを選ぶ画面を出さず、ログイン中の会社アカウントで進める
    // （許可がまだのときだけ、Googleの許可の画面が出る）
    gmailTokenClient.requestAccessToken({ prompt: '', login_hint: login ? login.email : '' });
  });
}

async function gmailApi(token, path, options = {}) {
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/' + path, {
    ...options,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    if (res.status === 401) clearGmailToken(); // 期限切れなど。次回は許可を取り直す
    throw new Error('gmail ' + res.status);
  }
  return res.json();
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
// 日本語を含む文字列を、メールの中身用にBase64にする
function utf8Base64(s) {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// 署名入りの下書きを作り、その下書きを開くURLを返す
async function createGmailDraft(token, text) {
  // 本人の署名（会社アカウントの送信元の署名）。設定していなければ署名なし
  const list = await gmailApi(token, 'settings/sendAs');
  const sendAs = (list.sendAs || []).find(a => login && a.sendAsEmail === login.email)
    || (list.sendAs || []).find(a => a.isDefault) || {};
  const signature = sendAs.signature || '';

  // 本文：案内文（URLはリンクにする）＋署名
  const bodyHtml = text.split('\n').map(line =>
    /^https:\/\//.test(line) ? '<a href="' + escapeHtml(line) + '">' + escapeHtml(line) + '</a>' : escapeHtml(line)
  ).join('<br>');
  const html = '<div dir="ltr">' + bodyHtml + '</div>'
    + (signature ? '<br><div dir="ltr" class="gmail_signature" data-smartmail="gmail_signature">-- <br>' + signature + '</div>' : '');
  const mime = [
    'MIME-Version: 1.0',
    'Subject: =?UTF-8?B?' + utf8Base64(SURVEY.name + 'へのご協力のお願い') + '?=',
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    utf8Base64(html).replace(/.{76}/g, '$&\r\n'),
  ].join('\r\n');
  const raw = btoa(mime).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  const draft = await gmailApi(token, 'drafts', { method: 'POST', body: JSON.stringify({ message: { raw } }) });
  const url = new URL('https://mail.google.com/mail/');
  if (login && login.email) url.searchParams.set('authuser', login.email);
  url.hash = 'drafts?compose=' + draft.message.id;
  return url.toString();
}

// 署名なしの作成画面を開く（下書きが作れなかったとき）
function openPlainGmail(text, w) {
  const url = gmailComposeUrl(text);
  if (w) { w.location.href = url; return; }
  const nw = window.open(url, '_blank');
  if (nw) nw.opener = null; else openShareDialog(text);
}

async function sendWithGmailDraft(text) {
  let token = loadGmailToken();
  if (token) {
    // 許可が残っているとき：押した瞬間に新しいタブを開いておき、下書きができたらそこに表示する
    // （あとから開こうとすると、ブラウザにポップアップとして止められるため）
    const w = window.open('', '_blank');
    if (!w) { openShareDialog(text); return; }
    w.opener = null;
    try { w.document.title = 'Gmailを準備しています…'; w.document.body.textContent = 'Gmailを準備しています…'; } catch (e) { /* 表示できなくても進める */ }
    try {
      w.location.href = await createGmailDraft(token, text);
    } catch (e) {
      openPlainGmail(text, w);
      showToast('署名入りの下書きを作れませんでした。署名は作成画面下のペンのマークから入れてください');
    }
    return;
  }
  // 許可がないとき：Googleの許可の画面を出す。そのあとの「開く」はもう一度押してもらう
  try {
    token = await requestGmailToken();
  } catch (e) {
    showToast('Gmailの許可がないため、署名なしで開きます。署名はペンのマークから入れてください');
    openPlainGmail(text);
    return;
  }
  showToast('下書きを作っています…');
  try {
    openGmailReady(await createGmailDraft(token, text));
  } catch (e) {
    showToast('署名入りの下書きを作れませんでした。署名は作成画面下のペンのマークから入れてください');
    openPlainGmail(text);
  }
}

// 「下書きができました」の画面（許可の画面を出したあとは、ブラウザがタブを自動で開かせてくれないため）
const gmailReady = document.getElementById('gmail-ready');
function openGmailReady(url) {
  document.getElementById('gmail-ready-open').href = url;
  gmailReady.hidden = false;
  document.getElementById('gmail-ready-open').focus();
}
function closeGmailReady() { gmailReady.hidden = true; }
document.getElementById('gmail-ready-open').addEventListener('click', () => setTimeout(closeGmailReady, 300));
document.getElementById('gmail-ready-close').addEventListener('click', closeGmailReady);
gmailReady.addEventListener('click', e => { if (e.target === gmailReady) closeGmailReady(); });
