# お客様アンケート表示アプリ（PWA）

LPが社用携帯で「お客様アンケート」のQRコードを表示し、お客様に読み取ってもらうためのWebアプリ。
ホーム画面に追加すると、普通のアプリのように開ける（PWA）。

## 機能
| タブ | できること |
|---|---|
| フォーム | 選んだフォームのQR表示（QRタップで全画面、URLタップで開く）／URLコピー／QR画像コピー／QR画像保存（QR右上の保存マーク）／送る（案内文つき。スマホは「Gmailアプリで送る」、PCは「Gmailで送る」（Gmail APIで件名・案内文・本人の署名入りの下書きを作り、新しいタブで開く。初回はGmailの許可が必要。Google Cloudで Gmail API と gmail.compose・gmail.settings.basic を設定済み）。「案内文とURLをコピー」（Meetのチャット用）はスマホ・PCとも。PCの保存マークはダウンロード） |
| 設定 | ログイン中のアカウント（氏名・メール）の表示／ログアウト |

## ファイル
- `index.html` 画面の骨組み
- `style.css` 見た目
- `app.js` 動き。表示するアンケート（名前「お客様アンケート」・URL・担当者欄の番号）は、先頭の `SURVEY` で固定している。使う人はアプリ上で変更・追加・削除できない
- `sw.js` オフラインで開けるようにする仕組み（Service Worker）
- `manifest.webmanifest` ホーム画面に追加したときの名前・アイコン
- `vendor/qrcode.js` QR作成ライブラリ（qrcode-generator 1.4.4、MITライセンス）
- `vendor/jsQR.js` QR読み取りライブラリ（現在は未使用。読み取り機能はLP向けに削除）
- `icons/` アイコン

## PCで動かす
```
python -m http.server 8765
```
を `qr-app` フォルダで実行し、ブラウザで http://localhost:8765 を開く。

## スマホで使うには
クリップボードと共有は **https** でないと動かない（ブラウザの決まり）。
GitHub Pages などhttpsで公開できる場所に、このフォルダの中身をそのまま置く。
スマホでそのURLを開き、
- iPhone（Safari）：共有ボタン →「ホーム画面に追加」
- Android（Chrome）：メニュー →「ホーム画面に追加」／「アプリをインストール」

## ログインと担当者名
- LPは会社のGoogleアカウントでログインする。ログインするまでQRは表示しない。
- 担当者名は、ログインしたアカウントの氏名（姓＋半角スペース＋名）。本人は変更できない（他の人の名前入りのQRを出せないようにするため）。
- 設定は `app.js` 先頭の `GOOGLE_CLIENT_ID`（会社のGoogle Cloudで作るOAuthクライアントID）。同意画面を「内部」にすると、会社のアカウント以外はログインできない。`ALLOWED_DOMAIN` に会社のドメインを入れると二重チェックになる。
- 承認済みのJavaScript生成元：`https://okuyama-next.github.io`（公開版）、`http://localhost:8765`（PCでの確認用）
- 注意：ログインの確認はスマホの中で行うため、専門知識のある人が意図的に細工すれば回避できる可能性はある。

## 短縮URL（survey.toho-next.com）
- ログインしたときに `https://survey.toho-next.com/api/register` へGoogleのログイン証明を送ると、担当者ごとの短縮URL（例：`https://survey.toho-next.com/k7m2qx`）が返ってくる。QR・URL欄・コピー・リンクを送るは、この短縮URLを使う。
- 短縮URLを開くと、担当者名入りのお客様アンケートに転送される。登録のない番号は、担当者なしのアンケートに転送される。
- 登録できなかったとき（つながらないなど）は、今までの長いURLを使う。前の版でログインしていた人は、ログインし直すと短縮URLになる。
- 仕組みはAWS（東京）：Route 53 → CloudFront → Lambda（`survey-shortlink`）→ DynamoDB（`survey-shortlink`）。プログラムはこのリポジトリには置いていない。

## 担当者名の自動入力（Googleフォームの事前入力）
- 担当者名をアンケートのURLに付けてQRにする。例：`…/viewform?usp=pp_url&entry.97035980=東宝%20太郎`
- 担当者欄の番号は `app.js` の `SURVEY` に書く。
- アカウントの氏名と、フォームの選択肢の表記が一字一句同じでないと、担当者欄は選ばれない。
- 番号の調べ方（管理者向け）：フォームの編集画面 →「︙」→「事前入力したURLを取得」で担当者を選び、出てきたURLの `entry.数字` の数字。
