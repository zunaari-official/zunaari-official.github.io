# 画像の入れ方ガイド

サイトで使う画像は、このフォルダに以下のファイル名で保存します。
**サイトが読み込むのは `.webp` ファイル（OGPのみ `.jpg`）です。**

## 運用ルール

- 公開用は `.webp`（1枚あたり 400KB 以下が目安）。
- 元の `.png` は容量が大きいため Git管理の対象外です（`.gitignore` で除外）。元画像は公開リポジトリの外で保管します。
- キャラクター画像と作品サムネイルは、画面の大きさに合わせて**サイズ違いのファイル**を読み分けています（`index.html` の `srcset`）。
  画像を差し替えるときは、元画像から下表のサイズ違いもすべて作り直してください。
- ファイル名の大文字・小文字は、`index.html`／`css/style.css` の記述と完全に一致させてください（GitHub Pages は区別します）。

## hero/（トップの背景）

| ファイル名 | 用途 | サイズ | 向き |
|---|---|---|---|
| `hero-main.webp` | PC表示（幅769px以上）の背景画像（`css/style.css` で指定、`index.html` で優先読み込み） | 1672×941px | 横長（16:9） |
| `hero-mobile-v2.webp` | スマートフォン表示（幅768px以下）の背景画像（同上） | 1254×1254px | 正方形（1:1） |

## characters/（キャラクター紹介。表示枠は縦長3:4）

| ファイル名 | 用途 | サイズ |
|---|---|---|
| `airi.webp`／`airi-600.webp`／`airi-400.webp` | AIRI | 941px幅／600px幅／400px幅 |
| `sora-portrait-706.webp`／`-600`／`-400` | SORA（`sora.webp` の中央を3:4で切り出したもの。表示範囲は従来と同じ） | 706px幅／600px幅／400px幅 |
| `sora.webp` | SORA（横長の元画像。現在ページでは未使用） | 1672×941px |
| `dj-nova.webp`／`dj-nova-600.webp`／`dj-nova-400.webp` | DJ Nova | 1086px幅／600px幅／400px幅 |

## works/（作品紹介・最新動画のサムネイル。表示枠は16:9）

| ファイル名 | 用途 | サイズ |
|---|---|---|
| `journey-series.webp`／`-1280`／`-960`／`-640` | Journey Series のサムネイル | 1672／1280／960／640px幅 |
| `neon-run-1280.webp`／`-960`／`-640` | 「SORA – Neon Run」のサムネイル（最新動画）。YouTubeで公開している公式サムネイルの縮小版で、元画像はない | 1280／960／640px幅 |
| `beyond-the-winter-light-1280.webp`／`-960`／`-640` | 冬のメドレー「Beyond the Winter Light」の公式サムネイル（Home の紹介カード・Music Collections・Mixes） | 1280／960／640px幅 |
| `night-drive-vol-3-1280.webp`／`-960`／`-640` | 長尺作品「Night Drive Vol.3」（Mixes と Music Collections。元画像が3:2のため左右に余白） | 1280／960／640px幅 |
| `a-dawn-journey-complete-edition-1280.webp`／`-960`／`-640` | 長尺作品「A Dawn Journey – Complete Edition」（Mixes と Music Collections。元画像が3:2のため左右に余白） | 1280／960／640px幅 |
| `japanese-vocal-trance-mix-vol-2-1280.webp`／`-960`／`-640` | 長尺作品「Japanese Vocal Trance Mix Vol.2」（Mixes） | 1280／960／640px幅 |
| `neon-rain-drive-1280.webp`／`-960`／`-640` | 長尺作品「Neon Rain Drive」（Mixes） | 1280／960／640px幅 |
| `signals-of-light-1280.webp`／`-960`／`-640` | 長尺作品「Signals of Light」（Mixes） | 1280／960／640px幅 |
| `uplifting-trance-mix-2026-1280.webp`／`-960`／`-640` | 長尺作品「Uplifting Trance Mix 2026」（Mixes） | 1280／960／640px幅 |
| `sora-lionheart-rising.webp`／`-1280`／`-960`／`-640` | 「SORA – Lionheart Rising」のサムネイル（現在ページでは未使用） | 1672／1280／960／640px幅 |

## releases/（配信作品のジャケット。表示枠は正方形1:1）

音楽配信サービスで公開している公式ジャケットの縮小版。ジャケットの上に文字やバッジを重ねない。

| ファイル名 | 作品 | サイズ |
|---|---|---|
| `between-signal-and-light-480.webp`／`-320` | Between Signal and Light（Single） | 480px／320px |
| `first-light-480.webp`／`-320` | First Light（EP） | 480px／320px |
| `ignition-night-drive-chapter-480.webp`／`-320` | IGNITION – Night Drive Chapter（Album） | 480px／320px |
| `beyond-the-dawn-480.webp`／`-320` | Beyond the Dawn – The First Light（EP） | 480px／320px |
| `into-the-dawn-480.webp`／`-320` | Into the Dawn（Single） | 480px／320px |
| `hold-on-tight-480.webp`／`-320` | Hold on Tight（Single） | 480px／320px |

## その他

| ファイル名 | 用途 |
|---|---|
| `favicon.svg` | ブラウザのタブ用アイコン（Zの形） |
| `ogp.jpg` | SNSでURLを共有したときの画像（OGP）。1200×630px の **JPG**（WebPは一部SNSで表示されないため） |

## 今後追加予定

| ファイル名 | 用途 | 備考 |
|---|---|---|
| `logo/logo.svg` または `logo/logo.webp` | サイトロゴ | 背景透過。`.png` はGit管理外になるため公開されない点に注意。現在はロゴを文字で表示中 |
