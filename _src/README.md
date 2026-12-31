# 公開用データとページ生成

このフォルダ（`_src/`）と `_build/` は GitHub Pages では配信されません（名前が `_` で始まるフォルダは公開ページに含まれない）。ただしリポジトリは公開なので、**ここに置くものはすべて誰でも読める**前提で扱います。

## ファイル

| ファイル | 内容 |
|---|---|
| `data/catalog.json` | 公開用データ（楽曲・音源・リリース・収録枠・動画・Homeの掲載設定）。許可した項目だけを持つ |
| `data/collections.json` | 音楽特集（Music Collections）。楽曲・配信作品は catalog の slug、長尺作品は mixes の slug で参照する |
| `data/mixes.json` | 長尺作品（メドレー・ロングミックス）。catalog に入れない公式チャンネルの長尺動画の情報と、公式の再生リストを、ここだけに持つ |
| `data/popular-tracks.json` | Home の人気楽曲（Popular Tracks）。承認済みの最新の順位・集計期間・最終更新日・変動だけを持つ |
| `build.config.json` | 生成するページの範囲（`"all"` または slug の一覧）と試作モード（`preview: true` のページは検索エンジンに登録しない） |
| `../_build/build.mjs` | 生成スクリプト（Node.js 18以上、依存パッケージなし） |

## 使い方

```sh
node _build/build.mjs          # データを検査してから生成する
node _build/build.mjs --check  # 生成結果とファイルが一致するかだけを確認する（書き込まない）
node _build/build.mjs --root <作業コピー> --production  # 本番用の出力を作業コピーに作る（noindex なし、sitemap に全ページ）
```

`--production` は `--root` で作業コピーを指定したときだけ使えます（リポジトリ自体は `build.config.json` の設定どおりに保つため）。

検査で問題があると、ファイルを1つも書き込まずに止まります。

生成されるもの：

- `index.html` のうち、`<!-- generated:… -->` と `<!-- /generated:… -->` の間（メインメニュー、Latest、人気楽曲、Releases の一覧）。その外側は手で編集してよい
- `music/`・`releases/`・`collections/`・`mixes/` 以下の各ページ、`404.html`、`sitemap.xml`、`robots.txt`（直接編集しない。データを直して再生成する）
- 試作モード（`preview: true`）では、子ページと404に noindex を付け、`sitemap.xml` には Home だけを載せる

## データの決まり

- 1つの音源が複数のリリースに入っているときは、音源を1つだけ登録し、各リリースの収録枠から参照する。
- 音源の `title` は、楽曲名と違うとき（例：`(AIRI Chapter)`）だけ書く。同じ情報を2か所に持たない。
- 名義（`displayArtist`）は配信先の表記に合わせる。複数のときは `, ` で区切り、それぞれ `artists` に登録した名前と一致させる（一致しないと検査で止まる）。
- 動画の `kind` は確認できたものだけ書く。`official-music-video`（公式MV。「MVを見る」）、`audio`（配信版と同じ音源と確認した動画。「YouTubeで聴く」）、`video`（公式チャンネルの楽曲動画。MVとは表示せず「YouTubeで見る」）、`null`（未分類。ページには出さない）。
- Home の Latest の紹介文は動画の `description` を使う。Home だけ短くしたいときは `homeDescription`（`ja`・`en`）を足す。楽曲ページの MV 欄は常に `description` の全文。
- 長尺作品（`mixes.json`）は公式チャンネルで公開済みのものだけ。動画IDは YouTube の実際のページで確かめてから書く（検査は形式だけを見る）。`slug` は公開後に変えない。`published` は YouTube公開日（日本時間）、`description` は日英の紹介文。`image` を足すと、長尺作品のページと特集のカードが画像付きになる（承認済みの画像だけ）。
- 長尺作品のページ（`mixes/`）の掲載順は、`mixes` の並び順のまま。先頭で勧める1本は `featured` に `slug` を書く（画像が必要）。別の作品に替えるときはこの1行を書き換え、外すときは1行を消す。勧めている作品は一覧に重ねて出ず、外すと一覧の元の位置に戻る。Home の `featuredCollection` とは別の設定。
- `playlists` は公式チャンネルの公開再生リスト。`title` はサイトでの表示名（絵文字は省く）。IDは YouTube の実際のページで確かめてから書く。
- 特集の `mixes` には、`mixes.json` の `slug` だけを書く（例：`"mixes": ["night-drive-vol-3"]`）。1つの長尺作品は1つの特集だけに入れる。長尺作品のページから特集へのリンクは、この参照から自動で作られる。
- Home の Start here の長尺カードは手書き。動画ID・作品名・名義・副題・尺が `mixes.json` と違うと生成が止まるので、両方を直す。
- 特集の `worksHeading` は楽曲欄の見出し（省くと「おすすめの楽曲」）。`relatedCollection` は特集どうしのリンクで、両方の特集に書く。
- Home の Latest の直下で特集を紹介するときは、catalog の `home.featuredCollection` に特集の slug を書く（画像付きの長尺作品、`homeLabel`、`homeDescription` が必要）。この1行を消して再生成すると、特集を残したまま Home のカードだけが外れる。
- ページには「初出」を出さない。配信日は収録先ごと、YouTube公開日は動画ごとに表示する。
- 人気楽曲（`popular-tracks.json`）は5件で、`rank` は1から順に並べる。`work`（楽曲の slug）と `video`（その楽曲の動画ID）は catalog にある組み合わせだけを使い、曲名・名義・画像・リンクは catalog から取る。
- 人気楽曲の `period` は両端を含めて28日間、`updatedOn` は順位を承認・反映した日（日本時間）。`status` は `initial`（初回。全件そろえる）、`up`・`down`（`delta` に前回との差。上昇は正、下降は負）、`same`、`new`（ランキング初登場）、`re-entry`（再登場）。順位・期間・更新日・変動以外の数値や記録は入れない。ファイルがないと生成は止まる。
- 確認できていない分類（ジャンル・シリーズ・歌唱言語・参加者の役割）は書かない。空欄のものは一覧の絞り込みに出ない。
- ジャンル・シリーズ（works の genres・series）は表示する名前のまま書く（例："Drum & Bass"、"Journey Series"）。一覧の絞り込みとURLでは、生成時に空白のない値へ変換される（例：?genre=drum-and-bass、?series=journey-series）。Home の手書き部分から絞り込みへリンクするときはこの値を使い、当たる楽曲がなければ生成が止まる。
- 内部の管理番号・制作に関する情報・公開前の作品は入れない（検査で一部を自動検出する）。
