#!/usr/bin/env node
// zunaari music 公式サイト：静的ページ生成スクリプト（Phase 3-1）
//
// 入力：_src/data/catalog.json（公開用データ。許可した項目だけを持つ）
//       _src/data/collections.json（音楽特集。楽曲・配信作品は catalog の slug、長尺作品は mixes の slug で参照し、重複登録しない。ファイルがなければ特集ページを作らない）
//       _src/data/mixes.json（長尺作品：メドレー・ロングミックス。catalog に入れない公式チャンネルの長尺動画をここだけに持つ）
//       _src/data/popular-tracks.json（Home の人気楽曲。承認済みの最新の順位だけ。曲名・名義・画像は catalog から取る）
//       _src/build.config.json（生成するページの範囲・試作モード）
// 出力：index.html の生成範囲（目印コメントの間）、music/、releases/、collections/、mixes/ 以下の各ページ、
//       404.html、sitemap.xml、robots.txt
//
// 使い方：
//   node _build/build.mjs            検査してから生成（書き込み）
//   node _build/build.mjs --check    生成結果とファイルが一致するかだけを確認（書き込まない）
//   node _build/build.mjs --data <file> --collections <file> --mixes <file> --popular <file> --config <file> --root <dir>   入力・出力先の差し替え（テスト用）
//   node _build/build.mjs --forbidden <ファイル>   公開してはいけない語の一覧（公開リポジトリ外で管理）でもデータを検査する
//   node _build/build.mjs --root <作業コピー> --production   本番用の出力（noindex を外し、sitemap に全ページを載せる）。
//                                    リポジトリを誤って本番用に書き換えないよう、--root で作業コピーを指定したときだけ使える
//
// 依存パッケージなし（Node.js 18以上）。同じ入力からは常に同じ出力になる（日時・乱数を出力に使わない）。

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const ROOT = resolve(opt('--root', join(dirname(fileURLToPath(import.meta.url)), '..')));
const DATA = resolve(opt('--data', join(ROOT, '_src/data/catalog.json')));
const COLLECTIONS = resolve(opt('--collections', join(ROOT, '_src/data/collections.json')));
const MIXES = resolve(opt('--mixes', join(ROOT, '_src/data/mixes.json')));
const POPULAR = resolve(opt('--popular', join(ROOT, '_src/data/popular-tracks.json')));
const CONFIG = resolve(opt('--config', join(ROOT, '_src/build.config.json')));
const CHECK = args.includes('--check');
const PRODUCTION = args.includes('--production');
if (PRODUCTION && !args.includes('--root')) {
  console.error('--production は --root で作業コピーを指定したときだけ使えます（リポジトリは試作モードのまま保つ）');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 1. 読み込みと検査
// ---------------------------------------------------------------------------
const catalog = JSON.parse(readFileSync(DATA, 'utf8'));
const config = JSON.parse(readFileSync(CONFIG, 'utf8'));
// 音楽特集（任意）。ファイルがなければ特集ページ・特集へのリンクは作らない
const collectionsData = existsSync(COLLECTIONS) ? JSON.parse(readFileSync(COLLECTIONS, 'utf8')) : null;
// 長尺作品（任意）。ファイルがなければ長尺作品のページは作らない。特集や Home から参照しているのにファイルがなければ、検査で止まる
const mixesData = existsSync(MIXES) ? JSON.parse(readFileSync(MIXES, 'utf8')) : null;
// 人気楽曲。Home の欄だけが消える事故を防ぐため、ファイルがなければエラーにする
const popularData = existsSync(POPULAR) ? JSON.parse(readFileSync(POPULAR, 'utf8')) : null;
// 試作モード：全ページに noindex を付け、sitemap には Home だけを載せる
const PREVIEW = PRODUCTION ? false : config.preview === true;
// SNS 共有時の画像：cover＝ジャケット（YouTubeのみの楽曲は動画画像）、common＝全ページでサイト共通画像（images/ogp.jpg）
const OG_IMAGE = config.ogImage ?? 'cover';

const errors = [];
const err = (msg) => errors.push(msg);

// 許可リスト：ここにない項目があれば検査エラー（新しい項目は明示的に許可しない限り公開されない）
const ALLOWED = {
  top: ['schemaVersion', 'site', 'artists', 'works', 'recordings', 'releases', 'videos', 'home'],
  site: ['name', 'baseUrl', 'defaultOgImage'],
  artist: ['slug', 'name', 'kind', 'canVocal'],
  work: ['slug', 'title', 'genres', 'series', 'lyrics'],
  // 歌詞：従来形 {en, ja}（英語＝原詞・日本語＝訳詞、英語で開く）か、表示名と初期表示を曲ごとに決める {versions, initial}
  lyrics: ['en', 'ja', 'versions', 'initial'],
  lyricsVersion: ['key', 'label', 'lang', 'text', 'lineLangs'],
  recording: ['slug', 'work', 'title', 'versionLabel', 'displayArtist', 'durationMs', 'lyricsType', 'credits', 'isrc'],
  credit: ['artist', 'participation', 'role'],
  release: ['slug', 'title', 'type', 'releaseDate', 'displayArtist', 'cover', 'links', 'tracks'],
  track: ['disc', 'no', 'recording', 'links'],
  // homeDescription：Home の Latest だけに出す短い紹介文 {ja, en}（任意）。楽曲ページの MV 欄は常に description の全文
  video: ['id', 'slug', 'recording', 'kind', 'published', 'title', 'subtitle', 'image', 'description', 'homeDescription'],
  // featuredCollection：Home の Latest の直下で紹介する特集の slug（任意。外すとカードだけが消え、特集は残る）
  home: ['latestVideo', 'featuredCollection', 'releases'],
  config: ['preview', 'pages', 'ogImage', 'related'],
  related: ['music', 'manual'],
  // 音楽特集：works・releases は catalog の slug、mixes は mixes.json の slug
  collectionsTop: ['schemaVersion', 'collections'],
  // worksHeading は楽曲欄の見出し、relatedCollection は特集どうしの相互リンク、homeLabel・homeDescription は Home の紹介カード用（いずれも任意）
  collection: ['slug', 'title', 'description', 'homeLabel', 'homeDescription', 'mixes', 'works', 'worksHeading', 'worksNote', 'releases', 'releasesNote', 'library', 'chapters', 'relatedCollection'],
  relatedCollection: ['slug', 'label'],
  // 章立ての特集（任意）：works の slug をキーに、章ごとのテーマ・舞台・紹介文を持つ。章の順番は works の順（ここには順番を書かない）
  chapter: ['theme', 'location', 'description'],
  // 長尺作品：catalog にない長尺動画（公開済み・公式チャンネル）だけ
  // featured：長尺作品のページの先頭で勧める作品の slug（任意。外すと区画だけが消え、作品は一覧に戻る）。mixes の順番がそのまま掲載順
  mixesTop: ['schemaVersion', 'featured', 'mixes', 'playlists'],
  mix: ['slug', 'id', 'title', 'artist', 'subtitle', 'published', 'durationSec', 'description', 'image'],
  // 公式チャンネルの公開再生リスト（任意）
  playlist: ['id', 'title', 'note'],
  mixImage: ['base', 'widths', 'src', 'width', 'height', 'alt'],
  collectionLibrary: ['series', 'genre'],
  // 人気楽曲：順位・作品・動画ID・変動だけ。集計の数値や内部の記録は持たない
  popular: ['schemaVersion', 'period', 'updatedOn', 'entries'],
  popularPeriod: ['start', 'end'],
  popularEntry: ['rank', 'work', 'video', 'status', 'delta'],
};
const ENUM = {
  artistKind: ['project', 'character', 'collaborator', 'unit'],
  releaseType: ['single', 'ep', 'album', 'compilation'],
  lyricsType: ['ja', 'en', 'mixed', 'instrumental', null],
  participation: ['main', 'featured', 'with'],
  role: ['vocal', 'dj', 'instrumental'],
  // official-music-video = 公式MV（「MVを見る」）、audio = 配信版と同じ音源と確認済みの動画（「YouTubeで聴く」）、
  // video = 公式チャンネルの楽曲動画（MVとは表示しない。「YouTubeで見る」）、null = 未分類（ページには出さない）
  popularStatus: ['initial', 'up', 'down', 'same', 'new', 're-entry'],
  videoKind: ['official-music-video', 'audio', 'video', null],
};
// 歌詞の切り替えは CSS（css/pages.css の nth-of-type）で行うため、版の数は CSS が対応する数まで
const LYRICS_MAX = 4;
const LYRICS_LANGS = ['en', 'ja', 'es-419', 'id'];
// 従来形 {en, ja} も同じ形の一覧にそろえる
function lyricsVersions(l) {
  if (l?.versions) return Array.isArray(l.versions) ? l.versions : [];
  return [
    { key: 'en', label: '英語（原詞）', lang: 'en', text: l?.en },
    { key: 'ja', label: '日本語（訳詞）', lang: 'ja', text: l?.ja },
  ];
}
const lyricsInitial = (l) => (l.versions ? l.initial : 'en');
// 章番号（works の順番から決める）
const CHAPTER_NO = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// 内部情報の混入を防ぐ検出。公開コードにはローカルパスの検出だけを書き、
// 管理番号の形式や禁止語の一覧は公開リポジトリ外のファイルから --forbidden で読み込む（1行に1つの正規表現。# で始まる行は無視）
const FORBIDDEN = [/[A-Z]:\\/, /\/Users\//];
if (opt('--forbidden')) {
  for (const line of readFileSync(resolve(opt('--forbidden')), 'utf8').split(/\r?\n/)) {
    if (line.trim() && !line.startsWith('#')) FORBIDDEN.push(new RegExp(line.trim(), 'i'));
  }
}

function keysOnly(obj, allowed, where) {
  if (!obj || typeof obj !== 'object') return err(`${where}: オブジェクトではない`);
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) err(`${where}: 許可されていない項目「${k}」`);
}
function walkStrings(v, where) {
  if (typeof v === 'string') {
    for (const re of FORBIDDEN) if (re.test(v)) err(`${where}: 公開してはいけない形式の文字列（${re}）`);
  } else if (Array.isArray(v)) v.forEach((x, i) => walkStrings(x, `${where}[${i}]`));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walkStrings(x, `${where}.${k}`);
}
function validDate(s, where) {
  if (typeof s !== 'string' || !DATE.test(s) || Number.isNaN(Date.parse(s + 'T00:00:00Z'))) return err(`${where}: 日付の形式が不正（${s}）`);
  const today = new Date().toISOString().slice(0, 10);
  if (s > today) err(`${where}: 未来の日付（${s}）は公開データに入れない`);
}
function uniqueSlugs(list, where) {
  const seen = new Set();
  for (const x of list) {
    if (!SLUG.test(x.slug || '')) err(`${where}: slugの形式が不正（${x.slug}）`);
    if (seen.has(x.slug)) err(`${where}: slugが重複（${x.slug}）`);
    seen.add(x.slug);
  }
}
const fileExists = (rel) => existsSync(join(ROOT, rel));
function bilingual(o, at, required) {
  if (o === undefined && !required) return;
  keysOnly(o, ['ja', 'en'], at);
  for (const k of ['ja', 'en']) if (typeof o?.[k] !== 'string' || !o[k].trim()) err(`${at}.${k}: 文が必要`);
}

keysOnly(catalog, ALLOWED.top, 'catalog');
keysOnly(config, ALLOWED.config, 'build.config');
if (config.ogImage !== undefined && !['cover', 'common'].includes(config.ogImage)) err(`build.config.ogImage は "cover" か "common"（${config.ogImage}）`);
if (catalog.schemaVersion !== 1) err(`schemaVersion が 1 ではない（${catalog.schemaVersion}）`);
keysOnly(catalog.site, ALLOWED.site, 'site');
walkStrings(catalog, 'catalog');

const artists = new Map(), works = new Map(), recordings = new Map(), releases = new Map(), videos = new Map();
for (const [list, map, allowed, name] of [
  [catalog.artists, artists, ALLOWED.artist, 'artists'],
  [catalog.works, works, ALLOWED.work, 'works'],
  [catalog.recordings, recordings, ALLOWED.recording, 'recordings'],
  [catalog.releases, releases, ALLOWED.release, 'releases'],
  [catalog.videos, videos, ALLOWED.video, 'videos'],
]) {
  if (!Array.isArray(list)) { err(`${name}: 配列ではない`); continue; }
  uniqueSlugs(list, name);
  list.forEach((x, i) => { keysOnly(x, allowed, `${name}[${i}]`); map.set(x.slug, x); });
}

for (const a of artists.values()) {
  if (!ENUM.artistKind.includes(a.kind)) err(`artist ${a.slug}: kind が不正（${a.kind}）`);
  if (a.kind === 'character' && typeof a.canVocal !== 'boolean') err(`artist ${a.slug}: キャラクターには canVocal（正典設定）が必要`);
}
for (const w of works.values()) {
  if (!w.title) err(`work ${w.slug}: title がない`);
  for (const k of ['genres', 'series']) if (w[k] !== undefined && !Array.isArray(w[k])) err(`work ${w.slug}: ${k} は配列`);
  if (w.lyrics !== undefined) {
    const where = `work ${w.slug}.lyrics`;
    keysOnly(w.lyrics, ALLOWED.lyrics, where);
    const isNew = w.lyrics && 'versions' in w.lyrics;
    if (isNew && ('en' in w.lyrics || 'ja' in w.lyrics)) err(`${where}: versions と en/ja は同時に使えない`);
    if (!isNew && w.lyrics && 'initial' in w.lyrics) err(`${where}: initial は versions と一緒に指定`);
    if (isNew) {
      const vs = w.lyrics.versions;
      if (!Array.isArray(vs) || vs.length < 1 || vs.length > LYRICS_MAX) err(`${where}.versions: 1〜${LYRICS_MAX} 件の配列`);
      else {
        const keys = new Set();
        vs.forEach((v, i) => {
          const at = `${where}.versions[${i}]`;
          keysOnly(v, ALLOWED.lyricsVersion, at);
          if (typeof v?.key !== 'string' || !/^[a-z][a-z0-9-]*$/.test(v.key)) err(`${at}.key: 英小文字・数字・ハイフン`);
          else if (keys.has(v.key)) err(`${at}.key: 「${v.key}」が重複`);
          else keys.add(v.key);
          if (typeof v?.label !== 'string' || !v.label.trim()) err(`${at}.label: 表示名が必要`);
          if (!LYRICS_LANGS.includes(v?.lang)) err(`${at}.lang: ${LYRICS_LANGS.join(' / ')} のいずれか`);
          // lineLangs：自動判定では決まらない行の言語を明示（{"行の全文": "言語"}。版の中の同じ行すべてに適用）
          if (v?.lineLangs !== undefined) {
            const ll = v.lineLangs;
            const lines = new Set(String(v?.text ?? '').split(/\r?\n/));
            if (!ll || typeof ll !== 'object' || Array.isArray(ll) || !Object.keys(ll).length) err(`${at}.lineLangs: {"行": "言語"} の形で1件以上`);
            else for (const [line, lang] of Object.entries(ll)) {
              if (!line.trim()) err(`${at}.lineLangs: 空行・空白だけの行は指定できない`);
              else if (!lines.has(line)) err(`${at}.lineLangs: 「${line}」は本文の行と一致しない`);
              if (!LYRICS_LANGS.includes(lang)) err(`${at}.lineLangs「${line}」: ${LYRICS_LANGS.join(' / ')} のいずれか`);
              else if (lang === v.lang) err(`${at}.lineLangs「${line}」: 版の言語と同じ指定は不要`);
            }
          }
        });
        if (!keys.has(w.lyrics.initial)) err(`${where}.initial: versions の key のいずれかを指定`);
      }
    }
    for (const v of lyricsVersions(w.lyrics)) {
      const body = v?.text;
      if (typeof body !== 'string' || !body.trim()) err(`${where}.${v?.key}: 歌詞本文が必要`);
      else if (/^[^\S\r\n]*\[[^\]\r\n]+\]/m.test(body)) err(`${where}.${v.key}: 歌詞の構成タグを除いてください`);
    }
  }
}
const isrcSeen = new Map();
for (const r of recordings.values()) {
  if (!works.has(r.work)) err(`recording ${r.slug}: 楽曲 ${r.work} が存在しない`);
  // 音源の曲名は楽曲名と違うとき（例：〜 (AIRI Chapter)）だけ持つ。同じ情報を2か所に持たない（設計書4.1 P4）
  if (r.title !== undefined && (!r.title || r.title === works.get(r.work)?.title)) err(`recording ${r.slug}: title は楽曲名と異なる場合だけ指定する`);
  if (!r.displayArtist) err(`recording ${r.slug}: displayArtist が必要`);
  for (const name of String(r.displayArtist || '').split(', ')) if (![...artists.values()].some((a) => a.name === name)) err(`recording ${r.slug}: 名義「${name}」が artists にない`);
  if (!ENUM.lyricsType.includes(r.lyricsType ?? null)) err(`recording ${r.slug}: lyricsType が不正`);
  if (r.durationMs !== null && r.durationMs !== undefined && !(Number.isInteger(r.durationMs) && r.durationMs > 0)) err(`recording ${r.slug}: durationMs が不正`);
  if (r.isrc !== undefined) {
    if (!/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(r.isrc)) err(`recording ${r.slug}: ISRCの形式が不正`);
    if (isrcSeen.has(r.isrc)) err(`recording ${r.slug}: ISRC が ${isrcSeen.get(r.isrc)} と重複（同一音源なら1つの音源にまとめる）`);
    isrcSeen.set(r.isrc, r.slug);
  }
  const credits = r.credits || [];
  credits.forEach((c, i) => {
    keysOnly(c, ALLOWED.credit, `recording ${r.slug}.credits[${i}]`);
    const a = artists.get(c.artist);
    if (!a) err(`recording ${r.slug}: 参加者 ${c.artist} が存在しない`);
    if (!ENUM.participation.includes(c.participation)) err(`recording ${r.slug}: participation が不正`);
    if (!ENUM.role.includes(c.role)) err(`recording ${r.slug}: role が不正`);
    if (a && a.canVocal === false && c.role === 'vocal') err(`recording ${r.slug}: ${a.name} は歌わない設定（canVocal=false）なのに vocal が付いている`);
  });
  if (['ja', 'en', 'mixed'].includes(r.lyricsType) && !credits.some((c) => c.role === 'vocal')) err(`recording ${r.slug}: ボーカル曲なのに vocal の参加者がいない`);
}
const spotifyUrlOwner = new Map();
const claimUrl = (url, owner, where) => {
  if (!/^https:\/\/open\.spotify\.com\/(album|track)\/[A-Za-z0-9]{22}$/.test(url)) err(`${where}: Spotify URL の形式が不正（${url}）`);
  if (spotifyUrlOwner.has(url) && spotifyUrlOwner.get(url) !== owner) err(`${where}: 同じ配信URLが別の作品に割り当てられている（${url}）`);
  spotifyUrlOwner.set(url, owner);
};
for (const rel of releases.values()) {
  if (!ENUM.releaseType.includes(rel.type)) err(`release ${rel.slug}: type が不正`);
  validDate(rel.releaseDate, `release ${rel.slug}`);
  if (!rel.displayArtist) err(`release ${rel.slug}: displayArtist が必要`);
  for (const w of rel.cover?.widths || []) if (!fileExists(`${rel.cover.base}-${w}.webp`)) err(`release ${rel.slug}: ジャケット画像がない（${rel.cover.base}-${w}.webp）`);
  if (rel.links?.spotify) claimUrl(rel.links.spotify, `release:${rel.slug}`, `release ${rel.slug}`);
  const pos = new Set();
  (rel.tracks || []).forEach((t, i) => {
    keysOnly(t, ALLOWED.track, `release ${rel.slug}.tracks[${i}]`);
    const key = `${t.disc}-${t.no}`;
    if (pos.has(key)) err(`release ${rel.slug}: 収録枠 disc ${t.disc} no ${t.no} が重複`);
    pos.add(key);
    if (t.no !== i + 1 || t.disc !== 1) err(`release ${rel.slug}: 収録順が連番ではない（${key}）`);
    if (!recordings.has(t.recording)) err(`release ${rel.slug}: 音源 ${t.recording} が存在しない`);
    if (t.links?.spotify) claimUrl(t.links.spotify, `recording:${t.recording}`, `release ${rel.slug} track ${t.no}`);
  });
  if (!rel.tracks?.length) err(`release ${rel.slug}: 収録曲がない`);
}
const videoIds = new Set();
for (const v of videos.values()) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(v.id)) err(`video ${v.slug}: 動画IDの形式が不正`);
  if (videoIds.has(v.id)) err(`video ${v.slug}: 動画IDが重複（${v.id}）`);
  videoIds.add(v.id);
  if (!recordings.has(v.recording)) err(`video ${v.slug}: 音源 ${v.recording} が存在しない`);
  if (!ENUM.videoKind.includes(v.kind ?? null)) err(`video ${v.slug}: kind が不正`);
  validDate(v.published, `video ${v.slug}`);
  if (v.homeDescription !== undefined) {
    keysOnly(v.homeDescription, ['ja', 'en'], `video ${v.slug}.homeDescription`);
    for (const k of ['ja', 'en']) if (typeof v.homeDescription?.[k] !== 'string' || !v.homeDescription[k].trim()) err(`video ${v.slug}.homeDescription.${k}: 文が必要`);
    if (!v.description) err(`video ${v.slug}: homeDescription は description（楽曲ページの全文）と一緒に指定`);
  }
  if (v.image) for (const w of v.image.widths) if (!fileExists(`${v.image.base}-${w}.webp`)) err(`video ${v.slug}: 画像がない（${v.image.base}-${w}.webp）`);
}
keysOnly(catalog.home, ALLOWED.home, 'home');
const latest = videos.get([...videos.values()].find((v) => v.id === catalog.home.latestVideo)?.slug);
if (!latest) err(`home.latestVideo: 動画 ${catalog.home.latestVideo} が存在しない`);
else if (!latest.image || !latest.description) err('home.latestVideo: Homeに出す動画には image と description が必要');
const homeReleaseSlugs = catalog.home.releases || [];
if (new Set(homeReleaseSlugs).size !== homeReleaseSlugs.length) err('home.releases: 重複がある');
if (homeReleaseSlugs.length > 6) err('home.releases: Homeに載せるのは最大6件');
for (const s of homeReleaseSlugs) if (!releases.has(s)) err(`home.releases: ${s} が存在しない`);
for (const r of recordings.values()) {
  const used = [...releases.values()].some((rel) => rel.tracks.some((t) => t.recording === r.slug)) || [...videos.values()].some((v) => v.recording === r.slug);
  if (!used) err(`recording ${r.slug}: どのリリース・動画からも参照されていない`);
}

// 生成するページの範囲（試作中は一部の作品だけ）
const scope = (kind, all) => {
  const p = config.pages?.[kind];
  if (p === 'all') return new Set(all);
  if (!Array.isArray(p)) { err(`build.config.pages.${kind} は配列か "all"`); return new Set(); }
  for (const s of p) if (!all.includes(s)) err(`build.config.pages.${kind}: ${s} が存在しない`);
  return new Set(p);
};
const musicPages = scope('music', [...works.keys()]);
const releasePages = scope('releases', [...releases.keys()]);
// 関連楽曲を出す楽曲ページ（試作中は build.config.related.music に挙げたページだけ）
const relatedTargets = new Set();
if (config.related !== undefined) {
  keysOnly(config.related, ALLOWED.related, 'build.config.related');
  const list = config.related?.music;
  if (!Array.isArray(list)) err('build.config.related.music は配列');
  else for (const s of list) {
    if (!musicPages.has(s)) err(`build.config.related.music: ${s} は生成する楽曲ページにない`);
    if (relatedTargets.has(s)) err(`build.config.related.music: ${s} が重複`);
    relatedTargets.add(s);
  }
}
// 自動選定の代わりに推薦先と順番を決める曲（build.config.related.manual = { 曲の slug: [推薦先の slug, …] }）
const relatedManual = new Map();
if (config.related?.manual !== undefined) {
  const m = config.related.manual;
  if (!m || typeof m !== 'object' || Array.isArray(m)) err('build.config.related.manual は { 曲の slug: [推薦先の slug] } の形');
  else for (const [s, list] of Object.entries(m)) {
    const at = `build.config.related.manual.${s}`;
    if (!relatedTargets.has(s)) err(`${at}: related.music に入っていない曲`);
    if (!Array.isArray(list) || list.length < 1 || list.length > 3) { err(`${at}: 1〜3件の配列`); continue; }
    const seen = new Set();
    for (const t of list) {
      if (!musicPages.has(t)) err(`${at}: ${t} は生成する楽曲ページにない`);
      if (t === s) err(`${at}: 自分自身（${t}）は指定できない`);
      if (seen.has(t)) err(`${at}: ${t} が重複`);
      seen.add(t);
    }
    relatedManual.set(s, list);
  }
}

// 長尺作品の検査。catalog の動画とは重ねない。公開日は実在する日付だけを通し、「今日」は日本時間で判定する（strictDate）
const mixes = new Map();
if (mixesData) {
  keysOnly(mixesData, ALLOWED.mixesTop, 'mixes');
  walkStrings(mixesData, 'mixes');
  if (mixesData.schemaVersion !== 1) err(`mixes.schemaVersion が 1 ではない（${mixesData.schemaVersion}）`);
  const list = mixesData.mixes;
  if (!Array.isArray(list) || !list.length || list.some((m) => !m || typeof m !== 'object' || Array.isArray(m))) err('mixes.mixes: 作品（オブジェクト）が1件以上の配列');
  else {
    uniqueSlugs(list, 'mixes');
    const ids = new Set();
    list.forEach((m, i) => {
      const at = `mixes[${i}]${m.slug ? `（${m.slug}）` : ''}`;
      keysOnly(m, ALLOWED.mix, at);
      if (typeof m.id !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(m.id)) err(`${at}.id: 動画IDの形式が不正`);
      else if (videoIds.has(m.id)) err(`${at}.id: ${m.id} は catalog の動画にある（catalog の動画は楽曲ページから案内する）`);
      else if (ids.has(m.id)) err(`${at}.id: ${m.id} が重複`);
      ids.add(m.id);
      for (const k of ['title', 'artist']) if (typeof m[k] !== 'string' || !m[k].trim()) err(`${at}.${k}: 文字が必要`);
      if (m.subtitle !== undefined && (typeof m.subtitle !== 'string' || !m.subtitle.trim())) err(`${at}.subtitle: 空にしない（なければ項目ごと省く）`);
      strictDate(m.published, `${at}.published`);
      if (!(Number.isInteger(m.durationSec) && m.durationSec > 0)) err(`${at}.durationSec: 正の整数（秒）`);
      bilingual(m.description, `${at}.description`, true);
      if (m.image !== undefined) {
        const g = m.image, gt = `${at}.image`;
        keysOnly(g, ALLOWED.mixImage, gt);
        if (typeof g?.base !== 'string' || !/^images\/[a-z0-9/-]+$/.test(g.base)) err(`${gt}.base: images/ から始まる場所`);
        else if (!Array.isArray(g.widths) || !g.widths.length || !g.widths.every((x) => Number.isInteger(x) && x > 0)) err(`${gt}.widths: 1件以上の幅の配列`);
        else {
          for (const x of g.widths) if (!fileExists(`${g.base}-${x}.webp`)) err(`${gt}: 画像がない（${g.base}-${x}.webp）`);
          if (!g.widths.includes(g.src)) err(`${gt}.src: widths のいずれか`);
        }
        for (const k of ['width', 'height']) if (!(Number.isInteger(g?.[k]) && g[k] > 0)) err(`${gt}.${k}: 正の整数`);
        if (typeof g?.alt !== 'string' || !g.alt.trim()) err(`${gt}.alt: 代替テキストが必要`);
      }
      mixes.set(m.slug, m);
    });
  }
  if (mixesData.featured !== undefined) {
    if (!mixes.has(mixesData.featured)) err(`mixes.featured: ${mixesData.featured} に当たる作品がない`);
    else if (!mixes.get(mixesData.featured).image) err(`mixes.featured（${mixesData.featured}）: 画像（image）が必要`);
  }
  if (mixesData.playlists !== undefined) {
    const lists = mixesData.playlists;
    if (!Array.isArray(lists) || !lists.length) err('mixes.playlists: 1件以上の配列（なければ項目ごと省く）');
    else {
      const ids = new Set();
      lists.forEach((l, i) => {
        const at = `mixes.playlists[${i}]`;
        keysOnly(l, ALLOWED.playlist, at);
        // 公式チャンネルで使っている形だけを通す（全体で34文字。A Dawn Journey の再生リストだけは13文字）
        if (typeof l?.id !== 'string' || !/^PL(?:[A-Za-z0-9_-]{32}|[A-Za-z0-9_-]{11})$/.test(l.id)) err(`${at}.id: 再生リストIDの形式が不正（${l?.id}）`);
        else if (ids.has(l.id)) err(`${at}.id: ${l.id} が重複`);
        ids.add(l?.id);
        if (typeof l?.title !== 'string' || !l.title.trim()) err(`${at}.title: 文字が必要`);
        bilingual(l?.note, `${at}.note`, true);
      });
    }
  }
}

// 音楽特集の検査。楽曲・配信作品は生成するページだけを指し、長尺作品は mixes.json にあるものだけを指す
const collections = [];
if (collectionsData) {
  keysOnly(collectionsData, ALLOWED.collectionsTop, 'collections');
  walkStrings(collectionsData, 'collections');
  if (collectionsData.schemaVersion !== 1) err(`collections.schemaVersion が 1 ではない（${collectionsData.schemaVersion}）`);
  const list = collectionsData.collections;
  if (!Array.isArray(list) || !list.length) err('collections.collections: 1件以上の配列');
  else {
    uniqueSlugs(list, 'collections');
    const usedMixes = new Set();
    const slugList = (arr, at, has, kind) => {
      if (arr === undefined) return [];
      if (!Array.isArray(arr) || !arr.length) { err(`${at}: 1件以上の配列（なければ項目ごと省く）`); return []; }
      const seen = new Set();
      for (const s of arr) {
        if (!has(s)) err(`${at}: ${s} は生成する${kind}ページにない`);
        if (seen.has(s)) err(`${at}: ${s} が重複`);
        seen.add(s);
      }
      return arr;
    };
    list.forEach((c, i) => {
      const at = `collections[${i}]${c?.slug ? `（${c.slug}）` : ''}`;
      keysOnly(c, ALLOWED.collection, at);
      if (typeof c?.title !== 'string' || !c.title.trim()) err(`${at}.title: 名前が必要`);
      bilingual(c?.description, `${at}.description`, true);
      bilingual(c?.worksNote, `${at}.worksNote`, false);
      bilingual(c?.releasesNote, `${at}.releasesNote`, false);
      bilingual(c?.worksHeading, `${at}.worksHeading`, false);
      bilingual(c?.homeLabel, `${at}.homeLabel`, false);
      bilingual(c?.homeDescription, `${at}.homeDescription`, false);
      slugList(c?.works, `${at}.works`, (s) => musicPages.has(s), '楽曲');
      slugList(c?.releases, `${at}.releases`, (s) => releasePages.has(s), '配信作品');
      if (c?.worksNote && !c.works) err(`${at}.worksNote: works と一緒に指定`);
      if (c?.worksHeading && (!c.works || c.chapters)) err(`${at}.worksHeading: works と一緒に指定（章立ての特集では使わない）`);
      if (c?.releasesNote && !c.releases) err(`${at}.releasesNote: releases と一緒に指定`);
      if (c?.mixes !== undefined) {
        if (!Array.isArray(c.mixes) || !c.mixes.length) err(`${at}.mixes: 1件以上の配列（なければ項目ごと省く）`);
        else {
          c.mixes.forEach((s, j) => {
            const mt = `${at}.mixes[${j}]`;
            if (typeof s !== 'string') return err(`${mt}: mixes.json の作品の slug を書く`);
            if (!mixes.has(s)) err(`${mt}: ${s} は mixes.json にない`);
            else if (usedMixes.has(s)) err(`${mt}: ${s} が重複（1つの長尺作品は1つの特集だけに入れる）`);
            usedMixes.add(s);
          });
          // ここから先は、slug を作品の情報に置き換えて使う
          c.mixes = c.mixes.map((s) => mixes.get(s)).filter(Boolean);
        }
      }
      if (c?.library !== undefined) {
        keysOnly(c.library, ALLOWED.collectionLibrary, `${at}.library`);
        const entries = Object.entries(c.library || {});
        if (entries.length !== 1) err(`${at}.library: series か genre のどちらか1つ`);
        for (const [k, label] of entries) {
          const key = k === 'genre' ? 'genres' : 'series';
          if (typeof label !== 'string' || ![...works.values()].some((w) => musicPages.has(w.slug) && (w[key] || []).includes(label))) err(`${at}.library.${k}: 「${label}」に当たる楽曲がない`);
        }
      }
      if (c?.chapters !== undefined) {
        const ch = c.chapters, ct = `${at}.chapters`;
        const order = Array.isArray(c.works) ? c.works : [];
        if (!ch || typeof ch !== 'object' || Array.isArray(ch) || !Object.keys(ch).length) err(`${ct}: { 楽曲の slug: 章の情報 } の形で works と同じ件数（なければ項目ごと省く）`);
        else {
          if (order.length < 2 || order.length > CHAPTER_NO.length) err(`${ct}: works は 2〜${CHAPTER_NO.length} 件`);
          for (const s of order) if (!Object.hasOwn(ch, s)) err(`${ct}: works の ${s} に当たる章がない`);
          for (const [s, info] of Object.entries(ch)) {
            if (!order.includes(s)) err(`${ct}: ${s} は works にない`);
            keysOnly(info, ALLOWED.chapter, `${ct}.${s}`);
            for (const k of ALLOWED.chapter) {
              bilingual(info?.[k], `${ct}.${s}.${k}`, true);
              for (const l of ['ja', 'en']) if (/[<>]/.test(info?.[k]?.[l])) err(`${ct}.${s}.${k}.${l}: HTML のタグや < > は使えない`);
            }
          }
        }
        // 特集名は「英語 / 日本語」。楽曲ページの章ナビで日英それぞれの名前を使う
        if (typeof c.title === 'string' && (c.title.split(' / ').length !== 2 || c.title.split(' / ').some((x) => !x.trim()))) err(`${at}.title: 章立ての特集は「英語 / 日本語」の形`);
      }
      if (!c?.mixes && !c?.works && !c?.releases) err(`${at}: mixes・works・releases のどれもない（空の特集は出さない）`);
      collections.push(c);
    });
    // 特集どうしのリンクは、実在する別の特集を指し、相手からも戻れること
    for (const c of collections) if (c?.relatedCollection !== undefined) {
      const rt = `collections（${c.slug}）.relatedCollection`, r = c.relatedCollection;
      keysOnly(r, ALLOWED.relatedCollection, rt);
      bilingual(r?.label, `${rt}.label`, true);
      const target = collections.find((x) => x?.slug === r?.slug);
      if (!target) err(`${rt}.slug: ${r?.slug} に当たる特集がない`);
      else if (target === c) err(`${rt}.slug: 自分自身は指定できない`);
      else if (target.relatedCollection?.slug !== c.slug) err(`${rt}.slug: ${target.slug} から ${c.slug} へ戻るリンクがない（相互に指定）`);
    }
  }
}
// Home で紹介する特集：画像付きの長尺ミックスと、Home 用のラベル・紹介文がそろっていること
const featured = collections.find((c) => c?.slug === catalog.home.featuredCollection);
if (catalog.home.featuredCollection !== undefined) {
  if (!featured) err(`home.featuredCollection: ${catalog.home.featuredCollection} に当たる特集がない`);
  else if (!featured.mixes?.[0]?.image || !featured.homeLabel || !featured.homeDescription) err(`home.featuredCollection（${featured.slug}）: 画像付きの mixes と homeLabel・homeDescription が必要`);
}

// 人気楽曲の検査。実在する日付だけを通し、「今日」は日本時間で判定する
const POPULAR_SIZE = 5, POPULAR_DAYS = 28;
const DAY_MS = 86400000;
function strictDate(s, where) {
  const ms = typeof s === 'string' && DATE.test(s) ? Date.parse(s + 'T00:00:00Z') : NaN;
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== s) { err(`${where}: 実在する日付（YYYY-MM-DD）ではない（${s}）`); return null; }
  if (s > new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10)) err(`${where}: 未来の日付（${s}）は公開データに入れない`);
  return ms;
}
if (!popularData || typeof popularData !== 'object' || Array.isArray(popularData)) err('popular-tracks: データファイルがない、またはオブジェクトではない');
else {
  const p = popularData;
  keysOnly(p, ALLOWED.popular, 'popular-tracks');
  walkStrings(p, 'popular-tracks');
  if (p.schemaVersion !== 1) err(`popular-tracks.schemaVersion が 1 ではない（${p.schemaVersion}）`);
  keysOnly(p.period, ALLOWED.popularPeriod, 'popular-tracks.period');
  const start = strictDate(p.period?.start, 'popular-tracks.period.start');
  const end = strictDate(p.period?.end, 'popular-tracks.period.end');
  const updated = strictDate(p.updatedOn, 'popular-tracks.updatedOn');
  if (start !== null && end !== null && (end - start) / DAY_MS + 1 !== POPULAR_DAYS) err(`popular-tracks.period: 両端を含めて ${POPULAR_DAYS} 日間にする（${(end - start) / DAY_MS + 1} 日）`);
  if (end !== null && updated !== null && updated < end) err('popular-tracks.updatedOn: 集計期間の終了日より前');
  if (!Array.isArray(p.entries) || p.entries.length !== POPULAR_SIZE) err(`popular-tracks.entries: ${POPULAR_SIZE} 件の配列`);
  else {
    const seen = new Set(), previous = new Set();
    p.entries.forEach((e, i) => {
      const at = `popular-tracks.entries[${i}]`;
      keysOnly(e, ALLOWED.popularEntry, at);
      if (e?.rank !== i + 1) err(`${at}.rank: 1 から順に並べる（${e?.rank}）`);
      if (!works.has(e?.work)) err(`${at}.work: ${e?.work} が存在しない`);
      else if (!musicPages.has(e.work)) err(`${at}.work: ${e.work} は生成する楽曲ページにない`);
      if (seen.has(e?.work)) err(`${at}.work: ${e.work} が重複`);
      seen.add(e?.work);
      const v = [...videos.values()].find((x) => x.id === e?.video);
      if (!v || !v.kind) err(`${at}.video: ${e?.video} は公開中の動画にない`);
      else {
        if (recordings.get(v.recording)?.work !== e.work) err(`${at}.video: ${e.video} は ${e.work} の動画ではない`);
        if (v.published > p.period?.end) err(`${at}.video: 集計期間の終了日より後に公開された動画`);
      }
      if (!ENUM.popularStatus.includes(e?.status)) { err(`${at}.status が不正（${e?.status}）`); return; }
      const moved = e.status === 'up' || e.status === 'down';
      if (!moved && Object.hasOwn(e, 'delta')) err(`${at}.delta: up・down のときだけ指定する`);
      if (moved && !(Number.isInteger(e.delta) && (e.status === 'up' ? e.delta > 0 : e.delta < 0))) { err(`${at}.delta: up は正、down は負の整数（${e.delta}）`); return; }
      // 変動から逆算した前回の順位は、1〜5位に収まり、互いに重ならない
      if (moved || e.status === 'same') {
        const prev = e.rank + (moved ? e.delta : 0);
        if (!(prev >= 1 && prev <= POPULAR_SIZE)) err(`${at}: 前回の順位が範囲外（${prev}）`);
        else if (previous.has(prev)) err(`${at}: 前回の順位（${prev}）がほかの曲と重なる`);
        previous.add(prev);
      }
    });
    const first = p.entries.filter((e) => e?.status === 'initial').length;
    if (first && first !== POPULAR_SIZE) err('popular-tracks.entries: initial は初回だけ（全件そろえる）');
  }
}

if (errors.length) {
  console.error(`検査エラー ${errors.length} 件。ファイルは書き込んでいません。`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 2. 共通の部品
// ---------------------------------------------------------------------------
const BASE = catalog.site.baseUrl.replace(/\/$/, '');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const TYPE_LABEL = { single: 'Single', ep: 'EP', album: 'Album', compilation: 'Compilation' };
const dots = (d) => d.replaceAll('-', '.');
const longDate = (d) => {
  const [y, m, day] = d.split('-').map(Number);
  return { ja: `${y}年${m}月${day}日`, en: `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]} ${day}, ${y}` };
};
const duration = (ms) => {
  if (!ms) return null;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const iso8601Duration = (ms) => `PT${Math.floor(Math.round(ms / 1000) / 60)}M${Math.round(ms / 1000) % 60}S`;
const musicUrl = (workSlug) => `/music/${workSlug}/`;
const releaseUrl = (slug) => `/releases/${slug}/`;
const ext = 'target="_blank" rel="noopener noreferrer"';

// 音源 → 収録枠（リリースの新しい順ではなく、配信日の古い順＝初出順）
const appearances = new Map();
for (const rel of [...releases.values()].sort((a, b) => a.releaseDate.localeCompare(b.releaseDate) || a.slug.localeCompare(b.slug))) {
  for (const t of rel.tracks) {
    if (!appearances.has(t.recording)) appearances.set(t.recording, []);
    appearances.get(t.recording).push({ release: rel, track: t });
  }
}
// ページに出す動画は種別を確認したものだけ（kind が null の動画は出さない）
const videosOf = (recSlug) => [...videos.values()].filter((v) => v.recording === recSlug && v.kind).sort((a, b) => a.published.localeCompare(b.published));
const VIDEO_ACTION = { 'official-music-video': { full: 'MVを見る / Watch MV', short: 'MVを見る' }, audio: { full: 'YouTubeで聴く / Listen on YouTube', short: 'YouTubeで聴く' }, video: { full: 'YouTubeで見る / Watch on YouTube', short: 'YouTubeで見る' } };
// 音源欄の種別の表示（video は種別を出さず、YouTube公開日だけ）
const VIDEO_LABEL = { 'official-music-video': 'Official MV', audio: '音源 / Audio' };
const recTitle = (r) => r.title ?? works.get(r.work).title;
const recordingsOf = (workSlug) => [...recordings.values()].filter((r) => r.work === workSlug);
// 楽曲に関係する確認済みの日付（配信日・YouTube公開日）。並べ替えと年の絞り込みにだけ使い、「初出」としては表示しない
const datesOf = (workSlug) => recordingsOf(workSlug).flatMap((r) => [
  ...(appearances.get(r.slug) || []).map((a) => a.release.releaseDate),
  ...videosOf(r.slug).map((v) => v.published),
]).sort();
const coverOf = (workSlug) => {
  for (const r of recordingsOf(workSlug)) {
    const a = (appearances.get(r.slug) || [])[0];
    if (a) return { ...a.release.cover, alt: `${a.release.title}（${TYPE_LABEL[a.release.type]}）のジャケット`, square: true };
  }
  // 配信のない楽曲は、公開用に承認済みの動画画像があればそれを使う
  for (const r of recordingsOf(workSlug)) {
    const v = videosOf(r.slug).find((x) => x.image);
    if (v) return { ...v.image, square: false };
  }
  return null;
};
const artistSlugs = (displayArtist) => displayArtist.split(', ').map((name) => [...artists.values()].find((a) => a.name === name).slug);

// ---------------------------------------------------------------------------
// 3. Home の生成範囲（現行の表示と同じ HTML を出す）
// ---------------------------------------------------------------------------
// 最新動画のカード：楽曲ページがあれば「楽曲ページ」を先に置き、YouTube へのリンクは常に置く（過去のMVカードと同じ順）
function homeLatest(v) {
  const img = v.image;
  const srcset = img.widths.map((w) => `${img.base}-${w}.webp ${w}w`).join(', ');
  const work = works.get(recordings.get(v.recording).work);
  const page = musicPages.has(work.slug) ? `music/${work.slug}/` : null;
  return [
    `    <article class="feature-card reveal" id="latest-${v.slug}">`,
    `      <img class="card-media feature-card__media" src="${img.base}-${img.src}.webp"`,
    `           srcset="${srcset}"`,
    `           sizes="(max-width: 768px) calc(100vw - 82px), (max-width: 817px) calc(100vw - 106px), 560px"`,
    `           width="${img.width}" height="${img.height}" loading="lazy" decoding="async" alt="${esc(img.alt)}">`,
    `      <div class="feature-card__body">`,
    `        <h3>${esc(v.title)}</h3>`,
    `        <p class="feature-card__subtitle">${esc(v.subtitle)}</p>`,
    `        <p>${esc((v.homeDescription || v.description).ja)}</p>`,
    `        <p class="en">${esc((v.homeDescription || v.description).en)}</p>`,
    ...(page ? [
      `        <p class="feature-card__links">`,
      `          <a href="${page}" class="button">楽曲ページ / Music</a>`,
      `          <a href="https://youtu.be/${v.id}" class="button" ${ext}>YouTubeで見る / Watch on YouTube</a>`,
      `        </p>`,
    ] : [`        <a href="https://youtu.be/${v.id}" class="button" ${ext}>YouTubeで見る / Watch on YouTube</a>`]),
    `      </div>`,
    `    </article>`,
  ];
}

// Latest のカードの直下に出す特集の紹介（小さめのカード。home.featuredCollection を外すと何も出さない）
function homeFeatured(c) {
  if (!c) return [];
  const m = c.mixes[0], img = m.image;
  return [
    `    <article class="special-card reveal" id="special-${c.slug}">`,
    `      <img class="special-card__media" src="${img.base}-${img.src}.webp" srcset="${img.widths.map((w) => `${img.base}-${w}.webp ${w}w`).join(', ')}" sizes="(max-width: 600px) calc(100vw - 74px), 320px" width="${img.width}" height="${img.height}" loading="lazy" decoding="async" alt="${esc(img.alt)}">`,
    '      <div class="special-card__body">',
    `        <p class="special-card__label">${esc(c.homeLabel.ja)} / ${esc(c.homeLabel.en)}</p>`,
    `        <h3>${esc(c.title)}</h3>`,
    `        <p class="special-card__meta">${esc(m.artist)} ・ <time datetime="${isoSeconds(m.durationSec)}">${longDuration(m.durationSec)}</time></p>`,
    `        <p>${esc(c.homeDescription.ja)}</p>`,
    `        <p class="en">${esc(c.homeDescription.en)}</p>`,
    '        <p class="special-card__links">',
    `          <a href="collections/#${c.slug}" class="button">特集を見る / View collection</a>`,
    `          <a href="https://youtu.be/${m.id}" class="button" ${ext}>YouTubeで見る / Watch on YouTube</a>`,
    '        </p>',
    '      </div>',
    '    </article>',
  ];
}

// Latest の下に並べる過去のMV：画像と解説がそろった公式MVのうち、Latest 以外を YouTube公開日の新しい順に最大2本
const HOME_MORE_VIDEOS = 2;
const moreVideos = (latestVideo) => [...videos.values()]
  .filter((v) => v.kind === 'official-music-video' && v.image && v.description && v.id !== latestVideo.id)
  .sort((a, b) => b.published.localeCompare(a.published) || a.slug.localeCompare(b.slug))
  .slice(0, HOME_MORE_VIDEOS);
function homeMoreVideos(list) {
  if (!list.length) return [];
  return [
    '    <div class="latest-more">',
    '      <h3 class="latest-more__heading reveal">More Music Videos / これまでのMV</h3>',
    '      <ul class="latest-more__list">',
    ...list.flatMap((v) => {
      const img = v.image;
      const work = works.get(recordings.get(v.recording).work);
      const page = musicPages.has(work.slug) ? `music/${work.slug}/` : null;
      return [
        `        <li class="mini-video reveal" id="latest-more-${v.slug}">`,
        `          <a class="mini-video__thumb" href="https://youtu.be/${v.id}" ${ext}>`,
        `            <img src="${img.base}-640.webp" srcset="${img.widths.map((w) => `${img.base}-${w}.webp ${w}w`).join(', ')}" sizes="(max-width: 600px) 40vw, (max-width: 1100px) 45vw, 520px" width="${img.width}" height="${img.height}" loading="lazy" decoding="async" alt="${esc(img.alt)}">`,
        `            <span class="visually-hidden">（YouTubeで見る）</span>`,
        '          </a>',
        '          <div class="mini-video__body">',
        `            <h4>${page ? `<a href="${page}">${esc(v.title)}</a>` : esc(v.title)}</h4>`,
        `            <p class="mini-video__meta">${esc(v.subtitle)}</p>`,
        `            <p class="mini-video__date">YouTube公開日 <time datetime="${v.published}">${dots(v.published)}</time></p>`,
        '            <p class="mini-video__links">',
        ...(page ? [`              <a href="${page}">楽曲ページ / Music</a>`] : []),
        `              <a href="https://youtu.be/${v.id}" ${ext}>YouTubeで見る<span class="visually-hidden">（${esc(v.title)}）</span></a>`,
        '            </p>',
        '          </div>',
        '        </li>',
      ];
    }),
    '      </ul>',
    '    </div>',
  ];
}

// load：'lazy'（既定・Home）／'eager'（画面の最初に見える）／'priority'（最初に見える中で最優先。LCP の対象）
// reveal：Home のスクロール表示の演出。子ページでは付けない（JS を待たずに描画するため）
function releaseCard(rel, { coverHref, coverLabel, pathPrefix, titleHref, heading = 'h3', load = 'lazy', reveal = true }) {
  const c = rel.cover;
  const type = TYPE_LABEL[rel.type];
  const external = /^https?:/.test(coverHref);
  return [
    `      <li class="release-card${reveal ? ' reveal' : ''}">`,
    `        <a class="release-cover" href="${esc(coverHref)}"${external ? ' ' + ext : ''}>`,
    `          <img src="${pathPrefix}${c.base}-320.webp"`,
    `               srcset="${pathPrefix}${c.base}-320.webp 320w, ${pathPrefix}${c.base}-480.webp 480w"`,
    `               sizes="(max-width: 767px) calc(50vw - 34px), 300px"`,
    `               width="480" height="480" ${load === 'priority' ? 'fetchpriority="high"' : load === 'eager' ? 'loading="eager"' : 'loading="lazy"'} decoding="async" alt="${esc(rel.title)}（${type}）${coverLabel}">`,
    `        </a>`,
    `        <p class="release-meta"><time datetime="${rel.releaseDate}">${dots(rel.releaseDate)}</time> ・ ${type}</p>`,
    titleHref ? `        <${heading}><a href="${titleHref}">${esc(rel.title)}</a></${heading}>` : `        <${heading}>${esc(rel.title)}</${heading}>`,
    `        <p class="release-artist">${esc(rel.displayArtist)}</p>`,
    `        <details>`,
    `          <summary>収録曲 ${rel.tracks.length} / Tracklist</summary>`,
    `          <ol>`,
    ...rel.tracks.map((t) => `              <li>${esc(recTitle(recordings.get(t.recording)))}</li>`),
    `          </ol>`,
    `        </details>`,
    `      </li>`,
  ];
}

function homeReleases(slugs) {
  return [
    `    <ol class="release-list">`,
    ...slugs.flatMap((s) => {
      const rel = releases.get(s);
      return releaseCard(rel, { coverHref: rel.links.spotify, coverLabel: 'をSpotifyで聴く', pathPrefix: '' });
    }),
    `    </ol>`,
  ];
}

// 人気楽曲：1行が1つのリンク。画像は動画のサムネイル、なければジャケット、どちらもなければ共通の代替表示（飾りなので読み上げない）
function popularThumb(v, work) {
  const img = v.image ?? coverOf(work.slug);
  if (!img) return '            <span class="popular-card__thumb popular-card__thumb--none" aria-hidden="true">zunaari music</span>';
  const w = Math.min(...img.widths);
  return `            <span class="popular-card__thumb${img.square ? ' popular-card__thumb--cover' : ''}"><img src="${img.base}-${w}.webp" width="${w}" height="${img.square ? w : Math.round((w * img.height) / img.width)}" loading="lazy" decoding="async" alt=""></span>`;
}
// 前回からの変動。記号だけに頼らず、読み上げ用に日英の意味を添える。初回は何も出さない
function popularChange({ status, delta }) {
  if (status === 'initial') return [];
  const n = Math.abs(delta);
  const [mark, ja, en] = {
    up: [`▲ ${n}`, `前回から${n}つ上昇`, `Up ${n}`],
    down: [`▼ ${n}`, `前回から${n}つ下降`, `Down ${n}`],
    same: ['－', '前回と同じ順位', 'No change'],
    new: ['NEW', 'ランキング初登場', 'New to the ranking'],
    're-entry': ['RE-ENTRY', 'ランキング再登場', 'Back in the ranking'],
  }[status];
  return [`              <span class="popular-card__change popular-card__change--${status}"><span aria-hidden="true">${mark}</span><span class="visually-hidden">${ja} / <span lang="en">${en}</span></span></span>`];
}
function homePopular({ period, updatedOn, entries }) {
  const date = (d) => `<time datetime="${d}">${dots(d)}</time>`;
  const has = (s) => entries.some((e) => e.status === s);
  const legend = [...(has('new') ? ['NEW：ランキング初登場 / New to the ranking'] : []), ...(has('re-entry') ? ['RE-ENTRY：ランキング再登場 / Back in the ranking'] : [])];
  return [
    '      <ol class="popular-list">',
    ...entries.flatMap((e) => {
      const work = works.get(e.work);
      const v = [...videos.values()].find((x) => x.id === e.video);
      const meta = [recordings.get(v.recording).displayArtist, ...(work.genres || [])];
      return [
        '        <li class="reveal">',
        `          <a class="popular-card" href="music/${work.slug}/">`,
        `            <span class="popular-card__rank"><span aria-hidden="true">${String(e.rank).padStart(2, '0')}</span><span class="visually-hidden">${e.rank}位 / <span lang="en">No. ${e.rank}</span></span></span>`,
        popularThumb(v, work),
        '            <span class="popular-card__text">',
        '              <span class="popular-card__body">',
        `                <span class="popular-card__title">${esc(work.title)}</span>`,
        `                <span class="popular-card__meta">${meta.map(esc).join(' ・ ')}</span>`,
        '              </span>',
        ...popularChange(e),
        '            </span>',
        '          </a>',
        '        </li>',
      ];
    }),
    '      </ol>',
    ...(legend.length ? [`      <p class="popular__legend">${legend.join('<br>')}</p>`] : []),
    `      <p class="popular__dates"><span>集計期間 / Period：<span class="popular__range">${date(period.start)} – ${date(period.end)}</span></span> <span>最終更新 / Last updated：${date(updatedOn)}</span></p>`,
  ];
}

function replaceRegion(html, name, lines) {
  const start = `<!-- generated:${name}`;
  const end = `<!-- /generated:${name} -->`;
  const rows = html.split('\n');
  const s = rows.findIndex((l) => l.includes(start));
  const e = rows.findIndex((l) => l.includes(end));
  if (s < 0 || e < 0 || e < s) throw new Error(`index.html に生成範囲「${name}」の目印がない`);
  return [...rows.slice(0, s + 1), ...lines, ...rows.slice(e)].join('\n');
}

// ---------------------------------------------------------------------------
// 4. 子ページの共通の枠
// ---------------------------------------------------------------------------
// メインメニュー（Home と子ページで共通。Home はページ内リンク、子ページは Home の各見出しへのリンク）
// Music だけは別ページ（/music/）へのリンク
const NAV = [
  ['concept', 'Concept / コンセプト'], ['characters', 'Characters / キャラクター'], ['works', 'Works / 作品'],
  ['latest', 'Latest / 最新動画'], ['releases', 'Releases / 配信作品'], ['music', 'Music / 楽曲', 'music/'], ['social', 'Social / SNS'],
];
function navItems({ home, current }) {
  return NAV.map(([id, label, pageHref]) => {
    const href = pageHref ? (home ? pageHref : '/' + pageHref) : (home ? `#${id}` : `/#${id}`);
    // 今いるページ（または、その下の詳細ページ）のメニュー項目に印を付ける
    const cur = current === id ? ' aria-current="page"' : current === id + '/*' ? ' aria-current="true"' : '';
    return `        <li><a href="${href}"${cur}>${label}</a></li>`;
  });
}

const FONT_CSS = 'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@500;600;700&amp;family=Inter:wght@400;500;600&amp;display=swap';
function page({ path, title, description, og, crumbs, body, scripts = [], jsonLd, nav, notFound = false }) {
  const url = BASE + path;
  const image = og?.image;
  const lines = [
    '<!DOCTYPE html>',
    '<html lang="ja">',
    '<head>',
    '  <meta charset="UTF-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1.0">',
    `  <title>${esc(title)}</title>`,
    `  <meta name="description" content="${esc(description)}">`,
    ...(notFound ? ['  <meta name="robots" content="noindex">']
      : PREVIEW ? ['  <!-- 試作中：検索エンジンに登録しない（本番用の出力では付けない） -->', '  <meta name="robots" content="noindex">'] : []),
    ...(notFound ? [] : [
      `  <link rel="canonical" href="${url}">`,
      '',
      '  <!-- OGP（SNSでURLを共有したときのカード表示） -->',
      `  <meta property="og:type" content="${og.type}">`,
      `  <meta property="og:site_name" content="${esc(catalog.site.name)}">`,
      `  <meta property="og:url" content="${url}">`,
      `  <meta property="og:title" content="${esc(title)}">`,
      `  <meta property="og:description" content="${esc(description)}">`,
      `  <meta property="og:image" content="${BASE}/${image.path}">`,
      `  <meta property="og:image:width" content="${image.width}">`,
      `  <meta property="og:image:height" content="${image.height}">`,
      `  <meta property="og:image:alt" content="${esc(image.alt)}">`,
      `  <meta name="twitter:card" content="${og.card}">`,
    ]),
    '',
    '  <link rel="icon" href="/images/favicon.svg" type="image/svg+xml">',
    '  <link rel="preconnect" href="https://fonts.googleapis.com">',
    '  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
    // 子ページでは Web フォントの CSS を描画を止めずに読み込む（届くまでは代替フォントで表示。LCP 改善のため。Home は従来どおり）
    `  <link rel="preload" href="${FONT_CSS}" as="style" onload="this.onload=null;this.rel='stylesheet'">`,
    `  <noscript><link rel="stylesheet" href="${FONT_CSS}"></noscript>`,
    '  <link rel="stylesheet" href="/css/style.css">',
    '  <link rel="stylesheet" href="/css/pages.css">',
    '  <script>',
    "    document.documentElement.classList.add('js-nav-ready', 'js');",
    "    window.addEventListener('load', function () {",
    '      if (!window.zunaariNavReady) {',
    "        document.documentElement.classList.remove('js-nav-ready');",
    '      }',
    '    });',
    '  </script>',
    ...(jsonLd ? ['  <script type="application/ld+json">', '  ' + JSON.stringify(jsonLd), '  </script>'] : []),
    '</head>',
    '<body class="subpage">',
    '',
    '  <a class="skip-link" href="#main">本文へスキップ / Skip to content</a>',
    '',
    '  <header id="header">',
    '    <a href="/" class="logo">zunaari music</a>',
    '    <button type="button" class="menu-toggle" aria-expanded="false" aria-controls="site-nav" aria-label="メニューを開く">',
    '      <span class="menu-toggle__icon" aria-hidden="true"></span>',
    '    </button>',
    '    <nav id="site-nav" aria-label="メインメニュー">',
    '      <ul>',
    ...navItems({ home: false, current: nav }),
    '      </ul>',
    '    </nav>',
    '  </header>',
    '',
    '  <main id="main" tabindex="-1">',
    '',
    ...(crumbs ? [
      '  <nav class="breadcrumb" aria-label="パンくずリスト">',
      '    <ol>',
      ...crumbs.map(([label, href], i) => (i === crumbs.length - 1
        ? `      <li><span aria-current="page">${esc(label)}</span></li>`
        : `      <li><a href="${href}">${esc(label)}</a></li>`)),
      '    </ol>',
      '  </nav>',
      '',
    ] : []),
    ...body,
    '',
    '  </main>',
    '',
    '  <footer id="footer">',
    '    <p>&copy; 2026 zunaari music. All rights reserved.</p>',
    '  </footer>',
    '',
    '  <script src="/js/main.js" defer></script>',
    ...scripts.map((s) => `  <script src="${s}" defer></script>`),
    '</body>',
    '</html>',
    '',
  ];
  return lines.join('\n');
}
const GENERATED_NOTE = '<!-- このページは _build/build.mjs が _src/data/catalog.json から生成しています。直接編集しないでください。 -->';
const withNote = (html) => html.replace('<head>', `<head>\n  ${GENERATED_NOTE}`);
const defaultOg = { type: 'website', card: 'summary_large_image', image: catalog.site.defaultOgImage };
const coverOg = (cover, type) => (OG_IMAGE === 'common' ? { ...defaultOg, type } : { type, card: 'summary', image: { path: `${cover.base}-480.webp`, width: 480, height: 480, alt: cover.alt } });

// ---------------------------------------------------------------------------
// 5. 各ページ
// ---------------------------------------------------------------------------
const listenLinks = (items) => items.length
  ? ['        <ul class="listen-links">', ...items.map(([href, label, inPage]) => `          <li><a class="button" href="${esc(href)}"${inPage ? '' : ` ${ext}`}>${label}</a></li>`), '        </ul>']
  : [];

const coverImg = (cover) => {
  if (cover.square) {
    return `      <img class="detail__cover" src="/${cover.base}-480.webp" srcset="/${cover.base}-320.webp 320w, /${cover.base}-480.webp 480w" sizes="(max-width: 767px) calc(100vw - 2.5rem), 360px" width="480" height="480" fetchpriority="high" decoding="async" alt="${esc(cover.alt)}">`;
  }
  return `      <img class="detail__cover detail__cover--wide" src="/${cover.base}-${cover.src}.webp" srcset="${cover.widths.map((w) => `/${cover.base}-${w}.webp ${w}w`).join(', ')}" sizes="(max-width: 767px) calc(100vw - 2.5rem), 360px" width="${cover.width}" height="${cover.height}" fetchpriority="high" decoding="async" alt="${esc(cover.alt)}">`;
};
const wideOg = (img, type) => {
  if (OG_IMAGE === 'common') return { ...defaultOg, type };
  const w = Math.max(...img.widths);
  return { type, card: 'summary_large_image', image: { path: `${img.base}-${w}.webp`, width: w, height: Math.round((w * img.height) / img.width), alt: img.alt } };
};

// 楽曲ページのMV：サムネイルを押したときだけ YouTube の埋め込みを読み込む（js/mv.js）。
// JS が動かないときはサムネイルが YouTube へのリンクとして働く。埋め込みとは別に「YouTubeで見る」も必ず置く。
// リンクの役割：上部の「MVを見る」＝このMV欄へ移動、MV欄のサムネイル＝ページ内で再生、「YouTubeで見る」＝YouTubeを新しいタブで開く（外部へはここだけ）。
// 音源と収録（Recordings）のこのMVの行は記録（題名・公開日）だけを残し、リンクは重ねない
function mvSection(v) {
  const img = v.image;
  return [
    '    <section class="detail__section mv" id="mv" aria-labelledby="mv-heading">',
    '      <h2 id="mv-heading">Music Video / ミュージックビデオ</h2>',
    `      <div class="mv-player" data-video-id="${v.id}" data-title="${esc(v.title)}">`,
    `        <a class="mv-player__poster" href="https://youtu.be/${v.id}" ${ext}>`,
    `          <img src="/${img.base}-${img.src}.webp" srcset="${img.widths.map((w) => `/${img.base}-${w}.webp ${w}w`).join(', ')}" sizes="(max-width: 767px) calc(100vw - 2.5rem), 912px" width="${img.width}" height="${img.height}" fetchpriority="high" decoding="async" alt="${esc(img.alt)}">`,
    '          <span class="mv-player__play" aria-hidden="true"></span>',
    `          <span class="visually-hidden">再生する（${esc(v.title)}）</span>`,
    '        </a>',
    '      </div>',
    '      <p class="mv-note">再生すると YouTube から動画を読み込みます。 / The video loads from YouTube when you press play.</p>',
    `      <h3 class="mv-title">${esc(v.title)}</h3>`,
    ...(v.subtitle ? [`      <p class="mv-subtitle">${esc(v.subtitle)} ・ YouTube公開日 <time datetime="${v.published}">${dots(v.published)}</time></p>`] : []),
    ...(v.description ? [
      `      <p class="mv-text">${esc(v.description.ja)}</p>`,
      `      <p class="mv-text en">${esc(v.description.en)}</p>`,
    ] : []),
    `      <p class="mv-direct"><a class="button" href="https://youtu.be/${v.id}" ${ext}>YouTubeで見る / Watch on YouTube</a></p>`,
    '    </section>',
    '',
  ];
}

// 行の言語：かな・漢字を含めば ja。日本語の版でかな・漢字を含まずラテン文字を含む行は en（日英の原詞）。
// それ以外は版の言語のまま（スペイン語など、英語以外のラテン文字の版を en にしない）
const JA_CHARS = /[぀-ヿ㐀-䶿一-鿿豈-﫿ｦ-ﾟ]/;
const lineLang = (line, base) => (JA_CHARS.test(line) ? 'ja' : base === 'ja' && /[A-Za-z]/.test(line) ? 'en' : base);

// 1連を <p> に。版の言語と違う言語の行には lang を付ける（連のすべての行が同じ別言語なら <p> に付ける）
function lyricsVerse(verse, base, lineLangs = {}) {
  const lines = verse.split(/\r?\n/);
  const langs = lines.map((l) => (Object.hasOwn(lineLangs, l) ? lineLangs[l] : lineLang(l, base)));
  if (langs.every((x) => x === langs[0]) && langs[0] !== base) {
    return `          <p lang="${langs[0]}">${lines.map(esc).join('<br>')}</p>`;
  }
  return `          <p>${lines.map((l, i) => (langs[i] === base ? esc(l) : `<span lang="${langs[i]}">${esc(l)}</span>`)).join('<br>')}</p>`;
}

function lyricsSection(lyrics) {
  const versions = lyricsVersions(lyrics);
  const initial = lyricsInitial(lyrics);
  return [
    '    <details class="lyrics">',
    '      <summary><span class="lyrics__show">歌詞を表示 / <span lang="en">Show lyrics</span></span><span class="lyrics__hide">歌詞を閉じる / <span lang="en">Hide lyrics</span></span></summary>',
    '      <fieldset class="lyrics__languages">',
    '        <legend class="visually-hidden">歌詞の言語 / Lyrics language</legend>',
    // 表示名がその版の言語で書かれている場合（「Español」など、かな・漢字を含まない）は表示名にも lang を付ける
    ...versions.flatMap(({ key, label, lang }) => [
      `        <input class="visually-hidden" type="radio" name="lyrics-language" id="lyrics-${key}" aria-controls="lyrics-text-${key}"${key === initial ? ' checked' : ''}>`,
      `        <label for="lyrics-${key}"${lang !== 'ja' && !JA_CHARS.test(label) ? ` lang="${lang}"` : ''}>${esc(label)}</label>`,
    ]),
    ...versions.flatMap(({ key, lang, text, lineLangs }) => [
      `        <div class="lyrics__text" id="lyrics-text-${key}" lang="${lang}">`,
      ...text.trim().split(/\r?\n(?:[^\S\r\n]*\r?\n)+/).map((verse) => lyricsVerse(verse, lang, lineLangs)),
      '        </div>',
    ]),
    '      </fieldset>',
    '    </details>',
    '',
  ];
}

// 関連楽曲（歌詞の処理とは独立）。候補は生成する楽曲ページのうち公開日のあるもので、自分自身は除く。
// 同じシリーズ → 同じ名義（共同名義は artistSlugs で1人ずつに分けて比べる）→ 同じジャンルの順に優先し、
// 同じ順位は公開日（配信日・YouTube公開日のうち最も早い日。一覧と同じ）の新しい順、同日は slug 順。空の値は一致に使わない
const RELATED_MAX = 3;
const RELATED_KEYS = [
  (w) => (w.series || []).map(facetToken),
  (w) => recordingsOf(w.slug).flatMap((r) => artistSlugs(r.displayArtist)),
  (w) => (w.genres || []).map(facetToken),
];
const relatedKeysOf = (w) => RELATED_KEYS.map((f) => new Set(f(w).filter(Boolean)));
function relatedWorks(work) {
  const mine = relatedKeysOf(work);
  return [...musicPages].filter((s) => s !== work.slug && datesOf(s).length).map((s) => {
    const theirs = relatedKeysOf(works.get(s));
    return { s, rank: mine.findIndex((keys, i) => [...keys].some((k) => theirs[i].has(k))), date: datesOf(s)[0] };
  }).filter((x) => x.rank >= 0)
    .sort((a, b) => a.rank - b.rank || b.date.localeCompare(a.date) || a.s.localeCompare(b.s))
    .slice(0, RELATED_MAX).map((x) => works.get(x.s));
}
// 手動指定の推薦先も、自動選定の候補と同じく公開日のある楽曲ページに限る（書き込み前の検査で止める）
for (const [s, list] of relatedManual) for (const t of list) if (musicPages.has(t) && !datesOf(t).length) err(`build.config.related.manual.${s}: ${t} は公開日がない`);
// 特集の楽曲も、公開日のある楽曲ページに限る
for (const c of collections) for (const t of c.works || []) if (musicPages.has(t) && !datesOf(t).length) err(`collections（${c.slug}）.works: ${t} は公開日がない`);
// 章のカードは公式MVのサムネイルを使う（画像ファイルの有無は動画の検査で確認済み）
const chapterVideo = (s) => recordingsOf(s).flatMap((r) => videosOf(r.slug)).filter((v) => v.kind === 'official-music-video' && v.image).at(-1);
for (const c of collections) if (c.chapters) for (const s of c.works) if (!chapterVideo(s)) err(`collections（${c.slug}）.chapters.${s}: 公式MVのサムネイルがない`);
if (errors.length) {
  console.error(`検査エラー ${errors.length} 件。ファイルは書き込んでいません。`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}
// 手動指定のある曲はその順番、ほかは自動選定。候補がなければ欄ごと出さない
function relatedSection(work) {
  const list = !relatedTargets.has(work.slug) ? [] : relatedManual.has(work.slug) ? relatedManual.get(work.slug).map((s) => works.get(s)) : relatedWorks(work);
  if (!list.length) return [];
  return [
    '    <section class="detail__section" aria-labelledby="related-heading">',
    '      <h2 id="related-heading">関連楽曲 / Related tracks</h2>',
    '      <ul class="related-list">',
    ...list.map((w) => `        <li class="related-item"><a class="related-item__title" href="${musicUrl(w.slug)}">${esc(w.title)}</a> <span class="related-item__artist">${esc([...new Set(recordingsOf(w.slug).map((r) => r.displayArtist))].join(' / '))}</span></li>`),
    '      </ul>',
    '    </section>',
    '',
  ];
}

// 楽曲ページから、その曲を含む特集へ戻るリンク（特集の掲載順。含まれていなければ欄ごと出さない）
const collectionUrl = (slug) => `/collections/#${slug}`;
function collectionsOfWork(work) {
  // 章立ての特集へは章ナビ（chapterNav）から戻るので、ここには重ねて出さない
  const list = collections.filter((c) => !c.chapters && (c.works || []).includes(work.slug));
  if (!list.length) return [];
  return [
    '    <section class="detail__section" aria-labelledby="collections-heading">',
    '      <h2 id="collections-heading">この特集を楽しむ / Explore this collection</h2>',
    '      <ul class="related-list">',
    ...list.map((c) => `        <li class="related-item"><a class="related-item__title" href="${collectionUrl(c.slug)}">${esc(c.title)}</a> <span class="related-item__artist">音楽特集 / Music Collection</span></li>`),
    '      </ul>',
    '    </section>',
    '',
  ];
}

// 章立ての特集：works の順に章番号を付け、曲名・名義は catalog から取る（特集ページのカードと楽曲ページの章ナビで共通）
const chaptersOf = (c) => c.works.map((s, i) => ({
  no: `Chapter ${CHAPTER_NO[i]}`,
  slug: s,
  name: `${[...new Set(recordingsOf(s).map((r) => r.displayArtist))].join(' / ')} – ${works.get(s).title}`,
  ...c.chapters[s],
}));
// 特集名「英語 / 日本語」を言語ごとに分ける（英語だけの特集名は両方とも同じ）
const collectionName = (c) => {
  const [en, ja = en] = c.title.split(' / ');
  return { en, ja };
};
// 楽曲ページの章ナビ：章順で固定。今の章はリンクにせず、次の章（最終章では第1章）を目立たせる
function chapterNav(work) {
  return collections.filter((c) => c.chapters && c.works.includes(work.slug)).flatMap((c) => {
    const id = `chapters-${c.slug}-heading`;
    const list = chaptersOf(c);
    const now = list.findIndex((ch) => ch.slug === work.slug);
    const last = now === list.length - 1;
    const next = last ? 0 : now + 1;
    const name = collectionName(c);
    return [
      `    <section class="detail__section chapter-nav" aria-labelledby="${id}">`,
      `      <h2 id="${id}">${esc(c.title)}</h2>`,
      '      <ol class="chapter-nav__list">',
      ...list.map((ch, i) => {
        const state = i === now ? '現在の章 / Current chapter' : i === next ? (last ? '第1章へ戻る / Return to Chapter I' : '次の章 / Next chapter') : '';
        const row = `<span class="chapter-nav__no">${ch.no}</span> <span class="chapter-nav__title">${esc(ch.name)}</span> <span class="chapter-nav__theme">${esc(ch.theme.en)} / ${esc(ch.theme.ja)}</span>${state ? ` <span class="chapter-nav__state">${state}</span>` : ''}`;
        return i === now
          ? `        <li class="chapter-nav__item chapter-nav__item--current" aria-current="step"><div class="chapter-nav__row">${row}</div></li>`
          : `        <li class="chapter-nav__item${i === next ? ' chapter-nav__item--next' : ''}"><a class="chapter-nav__row" href="${musicUrl(ch.slug)}">${row}</a></li>`;
      }),
      '      </ol>',
      `      <p class="chapter-nav__all"><a class="collection__library" href="${collectionUrl(c.slug)}">${esc(name.ja)}の特集へ / Explore ${esc(name.en)}</a></p>`,
      '    </section>',
      '',
    ];
  });
}

function musicDetail(work) {
  const recs = recordingsOf(work.slug);
  const mv = recs.flatMap((r) => videosOf(r.slug)).filter((v) => v.kind === 'official-music-video' && v.image).at(-1) || null;
  // 先頭の画像がMVのサムネイルと同じなら、同じ画像を2回出さないよう先頭は文字だけにし、MVの欄で見せる
  const coverRaw = coverOf(work.slug);
  const cover = coverRaw && mv && !coverRaw.square && coverRaw.base === mv.image.base ? null : coverRaw;
  const artistsShown = [...new Set(recs.map((r) => r.displayArtist))].join(' / ');
  const allApps = recs.flatMap((r) => appearances.get(r.slug) || []);
  const allVideos = recs.flatMap((r) => videosOf(r.slug));
  // 先頭のボタン：音源が1つなら曲のURL、複数（Chapter など）なら最初の収録作品のURL
  const heroSpotify = recs.length === 1 ? allApps[0]?.track.links?.spotify : allApps[0]?.release.links?.spotify;
  const heroVideo = recs.length === 1 ? allVideos[0] : null;
  const relTitles = [...new Set(allApps.map((a) => `${a.release.title} (${TYPE_LABEL[a.release.type]})`))];
  const hasMv = allVideos.some((v) => v.kind === 'official-music-video');
  const description = `${work.title} by ${artistsShown}.${relTitles.length ? ` Appears on ${relTitles.join(', ')}.` : ''}${hasMv ? ' Official music video on YouTube.' : ''}`
    + ` / ${work.title}（${artistsShown}）の楽曲ページ。${relTitles.length ? '収録作品と配信日、' : ''}${allVideos.length ? 'YouTubeの公開日とリンク。' : '配信リンク。'}`;
  const recBlocks = recs.flatMap((r) => {
    const apps = appearances.get(r.slug) || [];
    const vids = videosOf(r.slug);
    const name = esc(recTitle(r));
    return [
      `      <li class="recording" id="${r.slug}">`,
      `        <h3>${name}${r.versionLabel ? ` <span class="recording__version">${esc(r.versionLabel)}</span>` : ''}</h3>`,
      `        <p class="recording__meta">${esc(r.displayArtist)}${r.durationMs ? ` ・ <time datetime="${iso8601Duration(r.durationMs)}">${duration(r.durationMs)}</time>` : ''}</p>`,
      ...(apps.length ? [
        `        <p class="recording__label">収録 / Appears on（${apps.length}）</p>`,
        '        <ul class="appearances">',
        ...apps.map(({ release: rel, track: t }) => {
          const relLink = releasePages.has(rel.slug) ? `<a href="${releaseUrl(rel.slug)}">${esc(rel.title)}</a>` : esc(rel.title);
          const sp = t.links?.spotify ? ` <a class="appearances__listen" href="${esc(t.links.spotify)}" ${ext}>Spotifyで聴く<span class="visually-hidden">（「${esc(rel.title)}」収録の${name}）</span></a>` : '';
          return `          <li>${relLink} <span class="appearances__meta">${TYPE_LABEL[rel.type]} ・ 配信日 <time datetime="${rel.releaseDate}">${dots(rel.releaseDate)}</time> ・ Track ${t.no}</span>${sp}</li>`;
        }),
        '        </ul>',
      ] : []),
      ...(vids.length ? [
        '        <p class="recording__label">YouTube</p>',
        '        <ul class="appearances">',
        ...vids.map((v) => `          <li>${esc(v.title)} <span class="appearances__meta">${VIDEO_LABEL[v.kind] ? `${VIDEO_LABEL[v.kind]} ・ ` : ''}YouTube公開日 <time datetime="${v.published}">${dots(v.published)}</time></span>${v === mv ? '' : ` <a class="appearances__listen" href="https://youtu.be/${v.id}" ${ext}>${VIDEO_ACTION[v.kind].short}<span class="visually-hidden">（${esc(v.title)}）</span></a>`}</li>`),
        '        </ul>',
      ] : []),
      '      </li>',
    ];
  });
  const body = [
    '  <article class="detail">',
    `    <div class="detail__hero${cover ? '' : ' detail__hero--text'}">`,
    ...(cover ? [coverImg(cover)] : []),
    '      <div class="detail__body">',
    '        <p class="detail__kicker">Music / 楽曲</p>',
    `        <h1>${esc(work.title)}</h1>`,
    `        <p class="detail__artist">${esc(artistsShown)}</p>`,
    ...(recs.length > 1 ? [`        <p class="detail__facts">音源 ${recs.length} / ${recs.length} recordings</p>`] : []),
    ...listenLinks([
      ...(heroSpotify ? [[heroSpotify, 'Spotifyで聴く / Listen on Spotify']] : []),
      ...(heroVideo ? [heroVideo === mv ? ['#mv', VIDEO_ACTION[heroVideo.kind].full, true] : [`https://youtu.be/${heroVideo.id}`, VIDEO_ACTION[heroVideo.kind].full]] : []),
    ]),
    '      </div>',
    '    </div>',
    '',
    ...(mv ? mvSection(mv) : []),
    // 歌詞はMVの欄の下。埋め込みMVのない曲（Home など）は、MVボタンのある先頭の欄の下
    ...(work.lyrics ? lyricsSection(work.lyrics) : []),
    '    <section class="detail__section" aria-labelledby="recordings-heading">',
    '      <h2 id="recordings-heading">音源と収録 / Recordings</h2>',
    '      <ul class="recording-list">',
    ...recBlocks,
    '      </ul>',
    '    </section>',
    '',
    ...chapterNav(work),
    ...relatedSection(work),
    ...collectionsOfWork(work),
    '    <p class="detail__back"><a href="/music/">← Music Library / 楽曲一覧</a></p>',
    '  </article>',
  ];
  return withNote(page({
    path: musicUrl(work.slug),
    title: `${work.title} | Music | zunaari music`,
    description,
    og: !coverRaw ? { ...defaultOg, type: 'music.song' } : coverRaw.square ? coverOg(coverRaw, 'music.song') : wideOg(coverRaw, 'music.song'),
    crumbs: [['Home', '/'], ['Music', '/music/'], [work.title]],
    nav: 'music/*',
    body,
    scripts: mv ? ['/js/mv.js'] : [],
  }));
}

function releaseDetail(rel) {
  const type = TYPE_LABEL[rel.type];
  const d = longDate(rel.releaseDate);
  const cover = { ...rel.cover, alt: `${rel.title}（${type}）のジャケット` };
  const description = `${rel.title} — ${type} by ${rel.displayArtist}, released ${d.en}. ${rel.tracks.length} track${rel.tracks.length > 1 ? 's' : ''}. / ${rel.displayArtist}の${type}（${d.ja}配信）。収録曲と配信リンク。`;
  const total = rel.tracks.reduce((s, t) => s + (recordings.get(t.recording).durationMs || 0), 0);
  const body = [
    '  <article class="detail">',
    '    <div class="detail__hero">',
    `      <img class="detail__cover" src="/${cover.base}-480.webp" srcset="/${cover.base}-320.webp 320w, /${cover.base}-480.webp 480w" sizes="(max-width: 767px) calc(100vw - 2.5rem), 360px" width="480" height="480" fetchpriority="high" decoding="async" alt="${esc(cover.alt)}">`,
    '      <div class="detail__body">',
    `        <p class="detail__kicker">Release / 配信作品 ・ ${type}</p>`,
    `        <h1>${esc(rel.title)}</h1>`,
    `        <p class="detail__artist">${esc(rel.displayArtist)}</p>`,
    `        <p class="detail__facts">配信日 / Released <time datetime="${rel.releaseDate}">${dots(rel.releaseDate)}</time> ・ 収録曲 ${rel.tracks.length} / ${rel.tracks.length} track${rel.tracks.length > 1 ? 's' : ''}${total ? ` ・ ${duration(total)}` : ''}</p>`,
    ...listenLinks([[rel.links.spotify, 'Spotifyで聴く / Listen on Spotify']]),
    '      </div>',
    '    </div>',
    '',
    '    <section class="detail__section" aria-labelledby="tracklist-heading">',
    '      <h2 id="tracklist-heading">収録曲 / Tracklist</h2>',
    '      <ol class="tracklist">',
    ...rel.tracks.map((t) => {
      const r = recordings.get(t.recording);
      const name = musicPages.has(r.work) ? `<a href="${musicUrl(r.work)}#${r.slug}">${esc(recTitle(r))}</a>` : esc(recTitle(r));
      return `        <li><span class="tracklist__no">${t.no}</span><span class="tracklist__title">${name}</span>${r.durationMs ? `<time class="tracklist__time" datetime="${iso8601Duration(r.durationMs)}">${duration(r.durationMs)}</time>` : ''}</li>`;
    }),
    '      </ol>',
    '    </section>',
    '',
    '    <p class="detail__back"><a href="/releases/">← Releases / 配信作品一覧</a></p>',
    '  </article>',
  ];
  return withNote(page({
    path: releaseUrl(rel.slug),
    title: `${rel.title} (${type}) | Releases | zunaari music`,
    description,
    og: coverOg(cover, 'music.album'),
    crumbs: [['Home', '/'], ['Releases', '/releases/'], [rel.title]],
    body,
  }));
}

// ジャンル・シリーズの絞り込みの値（URL の ?genre=… ?series=… にも使う）。例：Drum & Bass → drum-and-bass、Journey Series → journey-series
function facetToken(label) {
  return label.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function musicIndex() {
  // 1楽曲1行。配信日・YouTube公開日のうち最も早い日付の新しい順（日付は並べ替えにだけ使う）、同日は slug 順
  const items = [...musicPages].map((s) => works.get(s)).map((w) => ({ w, dates: datesOf(w.slug) }))
    .sort((a, b) => b.dates[0].localeCompare(a.dates[0]) || a.w.slug.localeCompare(b.w.slug));
  // 絞り込みは確認済みの分類だけ。データに値がない分類（ジャンル・シリーズ・歌唱言語など）は表示しない
  const facetValues = { artist: new Set(), format: new Set(), year: new Set(), genre: new Set(), series: new Set(), lang: new Set() };
  // ジャンル・シリーズは「Drum & Bass」「Journey Series」のように空白を含むため、絞り込みの値は空白のない短い名前（token）にし、表示は元の名前のまま
  const facetLabel = { genre: new Map(), series: new Map() };
  const facetTokens = (key, list) => (list || []).map((label) => {
    const t = facetToken(label);
    if (facetLabel[key].has(t) && facetLabel[key].get(t) !== label) err(`${key}: 「${facetLabel[key].get(t)}」と「${label}」が同じ絞り込みの値 ${t} になる`);
    facetLabel[key].set(t, label);
    return t;
  });
  const LANG_LABEL = { ja: '日本語 / Japanese', en: '英語 / English', mixed: '日英 / Japanese & English', instrumental: 'インスト / Instrumental' };
  const FORMAT_LABEL = { streaming: '配信 / Streaming', youtube: 'YouTube' };
  const rows = items.map(({ w, dates }) => {
    const recs = recordingsOf(w.slug);
    const artistList = [...new Set(recs.flatMap((r) => artistSlugs(r.displayArtist)))];
    const apps = recs.flatMap((r) => appearances.get(r.slug) || []);
    const vids = recs.flatMap((r) => videosOf(r.slug));
    const formats = [...(apps.length ? ['streaming'] : []), ...(vids.length ? ['youtube'] : [])];
    const years = [...new Set(dates.map((d) => d.slice(0, 4)))];
    const langs = [...new Set(recs.map((r) => r.lyricsType).filter(Boolean))];
    artistList.forEach((a) => facetValues.artist.add(a));
    formats.forEach((f) => facetValues.format.add(f));
    years.forEach((y) => facetValues.year.add(y));
    const genreTokens = facetTokens('genre', w.genres), seriesTokens = facetTokens('series', w.series);
    genreTokens.forEach((g) => facetValues.genre.add(g));
    seriesTokens.forEach((g) => facetValues.series.add(g));
    langs.forEach((l) => facetValues.lang.add(l));
    const artistsShown = [...new Set(recs.map((r) => r.displayArtist))].join(' / ');
    const rels = [...new Set(apps.map((a) => a.release.title))];
    const search = [w.title, ...recs.map((r) => recTitle(r)), ...recs.map((r) => r.versionLabel).filter(Boolean), artistsShown, ...rels, ...vids.map((v) => v.title)].join(' ').toLowerCase();
    const where = [...(rels.length ? [rels.map(esc).join(' / ')] : []), ...(vids.length ? [vids.some((v) => v.kind === 'official-music-video') ? 'YouTube（MV）' : 'YouTube'] : [])];
    return [
      `      <li class="library-item" data-search="${esc(search)}" data-artist="${artistList.join(' ')}" data-format="${formats.join(' ')}" data-year="${years.join(' ')}" data-genre="${genreTokens.join(' ')}" data-series="${seriesTokens.join(' ')}" data-lang="${langs.join(' ')}">`,
      `        <a class="library-item__title" href="${musicUrl(w.slug)}">${esc(w.title)}</a>`,
      `        <span class="library-item__artist">${esc(artistsShown)}</span>`,
      `        <span class="library-item__meta">${where.join(' ・ ')}${recs.length > 1 ? ` ・ 音源 ${recs.length}` : ''}</span>`,
      '      </li>',
    ];
  });
  const artistOrder = [...artists.keys()];
  const select = (key, label, values, fmt, order) => values.size ? [
    '        <div class="library-filter__field">',
    `          <label for="filter-${key}">${label}</label>`,
    `          <select id="filter-${key}" name="${key}">`,
    '            <option value="">すべて / All</option>',
    ...[...values].sort(order).map((v) => `            <option value="${esc(v)}">${esc(fmt(v))}</option>`),
    '          </select>',
    '        </div>',
  ] : [];
  const byText = (a, b) => a.localeCompare(b);
  const body = [
    '  <section class="page-section" aria-labelledby="page-title">',
    '    <h1 id="page-title">Music Library / 楽曲</h1>',
    '    <p>公開中の楽曲の一覧です。曲名・名義・収録作品で検索できます。</p>',
    '    <p class="en">All published works. Search by title, artist or release.</p>',
    '',
    '    <form class="library-filter" role="search" aria-label="楽曲を探す">',
    '      <div class="library-filter__field library-filter__field--search">',
    '        <label for="filter-q">検索 / Search</label>',
    '        <div class="library-filter__search">',
    '          <input id="filter-q" name="q" type="search" autocomplete="off" placeholder="曲名・名義・収録作品 / Title, artist or release">',
    '          <button type="submit" class="library-filter__submit">検索 / Search</button>',
    '        </div>',
    '      </div>',
    ...select('artist', '名義 / Artist', facetValues.artist, (v) => artists.get(v).name, (a, b) => artistOrder.indexOf(a) - artistOrder.indexOf(b)),
    ...select('format', '形態 / Format', facetValues.format, (v) => FORMAT_LABEL[v], (a, b) => Object.keys(FORMAT_LABEL).indexOf(a) - Object.keys(FORMAT_LABEL).indexOf(b)),
    ...select('genre', 'ジャンル / Genre', facetValues.genre, (v) => facetLabel.genre.get(v), (a, b) => byText(facetLabel.genre.get(a), facetLabel.genre.get(b))),
    ...select('series', 'シリーズ / Series', facetValues.series, (v) => facetLabel.series.get(v), (a, b) => byText(facetLabel.series.get(a), facetLabel.series.get(b))),
    ...select('lang', '歌唱言語 / Language', facetValues.lang, (v) => LANG_LABEL[v], byText),
    ...select('year', '年 / Year', facetValues.year, (v) => v, (a, b) => b.localeCompare(a)),
    '      <div class="library-filter__status">',
    `        <p class="library-filter__count" aria-live="polite"><span data-count>${items.length}</span> 件 / items</p>`,
    '        <button type="reset" class="library-filter__clear">条件をクリア / Clear</button>',
    '      </div>',
    '    </form>',
    '',
    '    <ul class="library-list">',
    ...rows.flat(),
    '    </ul>',
    '    <p class="library-empty" hidden>条件に合う楽曲はありません。条件を変えるか、クリアしてください。<br><span class="en">No works match. Change or clear the filters.</span></p>',
    '',
    '    <p class="page-links"><a href="/releases/">配信作品の一覧へ / All releases →</a></p>',
    '  </section>',
  ];
  return withNote(page({
    path: '/music/',
    title: 'Music Library | zunaari music',
    description: 'Music Library of zunaari music. Find works by title, artist and release. / zunaari music の楽曲一覧。',
    og: defaultOg,
    crumbs: [['Home', '/'], ['Music']],
    nav: 'music',
    body,
    scripts: ['/js/library.js'],
  }));
}

function releasesIndex() {
  const list = [...releasePages].map((s) => releases.get(s)).sort((a, b) => b.releaseDate.localeCompare(a.releaseDate) || a.slug.localeCompare(b.slug));
  const body = [
    '  <section class="page-section" aria-labelledby="page-title">',
    '    <h1 id="page-title">Releases / 配信作品</h1>',
    '    <p>音楽配信サービスで配信中のシングル・EP・アルバム。</p>',
    '    <p class="en">Singles, EPs and albums on streaming services.</p>',
    '    <ol class="release-list">',
    ...list.flatMap((rel, i) => releaseCard(rel, { coverHref: releaseUrl(rel.slug), coverLabel: 'の詳細', pathPrefix: '/', titleHref: releaseUrl(rel.slug), heading: 'h2', load: i === 0 ? 'priority' : i < 3 ? 'eager' : 'lazy', reveal: false })),
    '    </ol>',
    '    <p class="page-links"><a href="/music/">楽曲の一覧へ / Music Library →</a></p>',
    '  </section>',
  ];
  return withNote(page({
    path: '/releases/',
    title: 'Releases | zunaari music',
    description: 'Singles, EPs and albums by zunaari music on streaming services. / zunaari music の配信作品一覧。',
    og: defaultOg,
    crumbs: [['Home', '/'], ['Releases']],
    body,
  }));
}

// 音楽特集の一覧（1ページに全特集。各特集は固定アンカー #<slug>）。
// 長尺ミックスは Home の Start here と同じカード（画像があれば画像付き。YouTube へ新しいタブで進む）と、長尺作品のページへのリンク、
// おすすめ楽曲は関連楽曲と同じ行、配信作品は配信作品一覧と同じカード
const longDuration = (sec) => {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), x = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
};
const isoSeconds = (sec) => `PT${Math.floor(sec / 3600) ? `${Math.floor(sec / 3600)}H` : ''}${Math.floor((sec % 3600) / 60)}M${sec % 60}S`;
// 章立ての特集のカード。画像は公式MVのサムネイル、リンクは楽曲ページへの1つだけ（カード全体を押せる）
function chapterCards(c) {
  return [
    '      <ol class="chapter-list">',
    ...chaptersOf(c).flatMap((ch) => {
      const img = chapterVideo(ch.slug).image;
      return [
        '        <li class="chapter-card">',
        `          <img class="chapter-card__img" src="/${img.base}-${img.src}.webp" srcset="${img.widths.map((w) => `/${img.base}-${w}.webp ${w}w`).join(', ')}" sizes="(max-width: 767px) min(480px, calc(100vw - 2.5rem)), 306px" width="${img.width}" height="${img.height}" loading="lazy" decoding="async" alt="${esc(img.alt)}">`,
        '          <div class="chapter-card__body">',
        `            <p class="chapter-card__no">${ch.no}</p>`,
        `            <h3>${esc(ch.name)}</h3>`,
        `            <p class="chapter-card__theme">${esc(ch.theme.en)} / ${esc(ch.theme.ja)}</p>`,
        `            <p class="chapter-card__location"><span class="visually-hidden">舞台 / Location：</span>${esc(ch.location.en)}<br>${esc(ch.location.ja)}</p>`,
        `            <p class="chapter-card__text">${esc(ch.description.ja)}</p>`,
        `            <p class="chapter-card__text en" lang="en">${esc(ch.description.en)}</p>`,
        `            <a class="chapter-card__link" href="${musicUrl(ch.slug)}">楽曲詳細へ / View track<span class="visually-hidden">（${esc(ch.name)}）</span></a>`,
        '          </div>',
        '        </li>',
      ];
    }),
    '      </ol>',
  ];
}
const MIXES_URL = '/mixes/';
function collectionSection(c) {
  const id = `collection-${c.slug}-heading`;
  const sub = (key, ja, en) => `      <h3 class="collection__heading" id="collection-${c.slug}-${key}">${ja} / ${en}</h3>`;
  const note = (n) => (n ? [`      <p class="collection__note">${esc(n.ja)}<br><span class="en">${esc(n.en)}</span></p>`] : []);
  const libraryLinks = [
    ...Object.entries(c.library || {}).map(([k, label]) => `        <a class="button" href="/music/?${k}=${facetToken(label)}">${esc(label)}の楽曲をすべて見る / All ${esc(label)} tracks</a>`),
    '        <a class="collection__library" href="/music/">Music Libraryで探す / Browse the Music Library →</a>',
  ];
  return [
    `    <section class="collection" id="${c.slug}" aria-labelledby="${id}">`,
    `      <h2 id="${id}">${esc(c.title)}</h2>`,
    `      <p>${esc(c.description.ja)}</p>`,
    `      <p class="en">${esc(c.description.en)}</p>`,
    ...(c.mixes ? [
      sub('mixes', '長尺ミックスで聴く', 'Long mix'),
      '      <ul class="collection__mixes">',
      ...c.mixes.flatMap((m) => [
        '        <li>',
        `          <a class="start-mix${m.image ? ' start-mix--image' : ''}" href="https://youtu.be/${m.id}" ${ext}>`,
        ...(m.image ? [`            <img class="start-mix__img" src="/${m.image.base}-${m.image.src}.webp" srcset="${m.image.widths.map((w) => `/${m.image.base}-${w}.webp ${w}w`).join(', ')}" sizes="(max-width: 600px) calc(100vw - 4rem), 360px" width="${m.image.width}" height="${m.image.height}" loading="lazy" decoding="async" alt="${esc(m.image.alt)}">`] : []),
        `            <span class="start-mix__badge"><span class="start-mix__source">YouTube</span><span class="start-mix__sep"> ・ </span><time class="start-mix__length" datetime="${isoSeconds(m.durationSec)}">${longDuration(m.durationSec)}</time></span>`,
        '            <span class="start-mix__body">',
        `              <span class="start-card__artist">${esc(m.artist)}</span>`,
        `              <span class="start-card__title">${esc(m.title)}</span>`,
        ...(m.subtitle ? [`              <span class="start-card__meta">${esc(m.subtitle)}</span>`] : []),
        `              <span class="start-card__meta">YouTube公開日 <time datetime="${m.published}">${dots(m.published)}</time></span>`,
        '              <span class="start-card__dest">YouTubeで見る / Watch on YouTube<span class="visually-hidden">（新しいタブで開きます）</span></span>',
        '            </span>',
        '          </a>',
        '        </li>',
      ]),
      '      </ul>',
      `      <p class="collection__mixes-more"><a class="collection__library" href="${MIXES_URL}">ほかの長尺作品を見る / All mixes &amp; medleys</a></p>`,
    ] : []),
    ...(c.chapters ? chapterCards(c) : c.works ? [
      sub('works', esc(c.worksHeading?.ja ?? 'おすすめの楽曲'), esc(c.worksHeading?.en ?? 'Recommended tracks')),
      ...note(c.worksNote),
      '      <ul class="related-list">',
      ...c.works.map((s) => works.get(s)).map((w) => `        <li class="related-item"><a class="related-item__title" href="${musicUrl(w.slug)}">${esc(w.title)}</a> <span class="related-item__artist">${esc([...new Set(recordingsOf(w.slug).map((r) => r.displayArtist))].join(' / '))}</span></li>`),
      '      </ul>',
    ] : []),
    ...(c.releases ? [
      sub('releases', '配信作品', 'Releases'),
      ...note(c.releasesNote),
      '      <ol class="release-list collection__releases">',
      ...c.releases.flatMap((s) => releaseCard(releases.get(s), { coverHref: releaseUrl(s), coverLabel: 'の詳細', pathPrefix: '/', titleHref: releaseUrl(s), heading: 'h4', reveal: false })),
      '      </ol>',
    ] : []),
    ...(c.relatedCollection ? [`      <p class="collection__related"><a class="collection__library" href="#${c.relatedCollection.slug}">${esc(c.relatedCollection.label.ja)} / ${esc(c.relatedCollection.label.en)}</a></p>`] : []),
    '      <p class="collection__links">',
    ...libraryLinks,
    '      </p>',
    '    </section>',
    '',
  ];
}
function collectionsIndex() {
  const names = collections.map(collectionName);
  const body = [
    '  <section class="page-section collections" aria-labelledby="page-title">',
    '    <h1 id="page-title">Music Collections / 音楽特集</h1>',
    '    <p>テーマから音楽を探す特集です。長尺ミックス、おすすめの楽曲、配信作品をまとめています。</p>',
    '    <p class="en">Explore music by theme: long mixes, recommended tracks and releases.</p>',
    '    <nav class="collection-index" aria-label="特集の一覧 / Collections">',
    '      <ul>',
    ...collections.map((c) => `        <li><a href="#${c.slug}">${esc(c.title)}</a></li>`),
    '      </ul>',
    '    </nav>',
    '',
    ...collections.flatMap(collectionSection),
    '    <p class="detail__back"><a href="/music/">← Music Library / 楽曲一覧</a></p>',
    '  </section>',
  ];
  return withNote(page({
    path: '/collections/',
    title: 'Music Collections | zunaari music',
    description: `Music collections by zunaari music: ${names.map((n) => n.en).join(', ')}. Long mixes, recommended tracks and releases. / zunaari music の音楽特集（${names.map((n) => n.ja).join('・')}）。長尺ミックス、おすすめの楽曲、配信作品。`,
    og: defaultOg,
    crumbs: [['Home', '/'], ['Collections']],
    body,
  }));
}

// 長尺作品（メドレー・ロングミックス）のページ。詳細ページは作らず、YouTube へ新しいタブで進む。
// 先頭の1本（featured）は一覧に重ねて出さない。特集へのリンクは、特集側の参照（collections の mixes）を逆にたどって作る
const collectionOfMix = (m) => collections.find((c) => (c.mixes || []).includes(m));
const mixImg = (m, cls, sizes, load) => `<img class="${cls}" src="/${m.image.base}-${m.image.src}.webp" srcset="${m.image.widths.map((w) => `/${m.image.base}-${w}.webp ${w}w`).join(', ')}" sizes="${sizes}" width="${m.image.width}" height="${m.image.height}" ${load} decoding="async" alt="${esc(m.image.alt)}">`;
const mixLength = (m) => `<p class="mix-length">YouTube ・ <time datetime="${isoSeconds(m.durationSec)}">${longDuration(m.durationSec)}</time></p>`;
const newTab = (name) => `<span class="visually-hidden">（${name ? `${esc(name)}、` : ''}新しいタブで開きます）</span>`;
function mixFeature(m) {
  const c = collectionOfMix(m);
  return [
    `    <article class="mix-feature" id="${m.slug}" aria-labelledby="mix-feature-heading">`,
    `      ${mixImg(m, 'mix-feature__img', '(max-width: 600px) calc(100vw - 4.4rem), (max-width: 1023px) 50vw, 592px', 'fetchpriority="high"')}`,
    '      <div class="mix-feature__body">',
    '        <p class="mix-feature__label">おすすめの1本 / Featured Mix</p>',
    `        <h2 id="mix-feature-heading">${esc(m.title)}</h2>`,
    `        <p class="mix-artist">${esc(m.artist)}</p>`,
    ...(m.subtitle ? [`        <p class="mix-subtitle">${esc(m.subtitle)}</p>`] : []),
    `        ${mixLength(m)}`,
    `        <p class="mix-text">${esc(m.description.ja)}</p>`,
    `        <p class="mix-text en" lang="en">${esc(m.description.en)}</p>`,
    '        <p class="mix-feature__links">',
    `          <a class="button" href="https://youtu.be/${m.id}" ${ext}>YouTubeで見る / Watch on YouTube${newTab()}</a>`,
    ...(c ? [`          <a class="button" href="${collectionUrl(c.slug)}">特集を見る / View collection</a>`] : []),
    '        </p>',
    '      </div>',
    '    </article>',
    '',
  ];
}
// 一覧のカード。視聴リンクはカード全体を押せる。対応する特集があるカードだけ、2つ目のリンクを持つ
function mixCard(m) {
  const c = collectionOfMix(m);
  return [
    `      <li class="mix-card" id="${m.slug}">`,
    ...(m.image ? [`        ${mixImg(m, 'mix-card__img', '(max-width: 600px) calc(100vw - 2.6rem), (max-width: 1023px) calc(50vw - 2.1rem), 350px', 'loading="lazy"')}`] : []),
    '        <div class="mix-card__body">',
    `          <p class="mix-artist">${esc(m.artist)}</p>`,
    `          <h3>${esc(m.title)}</h3>`,
    ...(m.subtitle ? [`          <p class="mix-subtitle">${esc(m.subtitle)}</p>`] : []),
    `          ${mixLength(m)}`,
    `          <p class="mix-text">${esc(m.description.ja)}</p>`,
    `          <p class="mix-text en" lang="en">${esc(m.description.en)}</p>`,
    `          <a class="button mix-card__watch" href="https://youtu.be/${m.id}" ${ext}>YouTubeで見る / Watch${newTab(m.title)}</a>`,
    ...(c ? [`          <a class="collection__library mix-card__collection" href="${collectionUrl(c.slug)}">特集を見る / ${esc(collectionName(c).en)}</a>`] : []),
    '        </div>',
    '      </li>',
  ];
}
function mixesIndex() {
  const first = mixes.get(mixesData.featured);
  const rest = [...mixes.values()].filter((m) => m !== first);
  const heading = (id, ja, en) => `    <h2 class="mixes__heading" id="${id}">${ja} <span class="mixes__sep">/</span> <span class="mixes__line">${en}</span></h2>`;
  const body = [
    '  <section class="page-section mixes" aria-labelledby="page-title">',
    '    <h1 id="page-title">Mixes &amp; Medleys <span class="mixes__sep">/</span> <span class="mixes__line">メドレー・ロングミックス</span></h1>',
    '    <p><span class="mixes__phrase">音楽の世界にじっくり浸る、</span><span class="mixes__phrase">メドレーとロングミックス。</span></p>',
    '    <p class="en" lang="en">Explore cinematic mixes and medleys for immersive listening.</p>',
    '',
    ...(first ? mixFeature(first) : []),
    ...(rest.length ? [
      first ? heading('mixes-list-heading', 'ほかのメドレー・ミックス', 'More mixes') : heading('mixes-list-heading', 'すべてのメドレー・ミックス', 'All mixes'),
      '    <ol class="mix-list" aria-labelledby="mixes-list-heading">',
      ...rest.flatMap(mixCard),
      '    </ol>',
      '',
    ] : []),
    ...(mixesData.playlists ? [
      heading('mixes-playlists-heading', 'YouTubeで続けて聴く', 'Keep listening on YouTube'),
      '    <ul class="mix-playlists" aria-labelledby="mixes-playlists-heading">',
      ...mixesData.playlists.map((l) => `      <li><a href="https://www.youtube.com/playlist?list=${l.id}" ${ext}><span class="mix-playlists__title">${esc(l.title)}</span> <span class="mix-playlists__note">${esc(l.note.ja)} / ${esc(l.note.en)}</span>${newTab()}</a></li>`),
      '    </ul>',
      '',
    ] : []),
    ...(collections.length ? [
      heading('mixes-themes-heading', 'テーマから探す', 'Explore by theme'),
      '    <nav class="collection-index" aria-labelledby="mixes-themes-heading">',
      '      <ul>',
      ...collections.map((c) => `        <li><a href="${collectionUrl(c.slug)}">${esc(c.title)}</a></li>`),
      '      </ul>',
      '    </nav>',
      '',
    ] : []),
    '    <p class="detail__back"><a href="/music/">← Music Library / 楽曲一覧</a></p>',
    '  </section>',
  ];
  return withNote(page({
    path: MIXES_URL,
    title: 'Mixes & Medleys | zunaari music',
    description: 'Cinematic trance mixes and medleys by AIRI, SORA and DJ Nova for immersive listening. / AIRI・SORA・DJ Novaのメドレーとロングミックス。夜のドライブ、ボーカルトランス、世界を巡る音楽の旅。',
    og: defaultOg,
    crumbs: [['Home', '/'], ['Mixes']],
    body,
  }));
}

// 存在しないURLで表示するページ（GitHub Pages は階層に関係なくルートの 404.html を返すので、リンクはすべてルートから書く）
function notFoundPage() {
  const body = [
    '  <section class="page-section not-found" aria-labelledby="page-title">',
    '    <h1 id="page-title">Page not found / ページが見つかりません</h1>',
    '    <p>お探しのページは見つかりませんでした。URLが変わったか、削除された可能性があります。</p>',
    '    <p class="en">The page you are looking for could not be found. It may have moved or been removed.</p>',
    '    <ul class="not-found__links">',
    '      <li><a class="button" href="/">Home / ホーム</a></li>',
    '      <li><a class="button" href="/music/">Music Library / 楽曲</a></li>',
    '      <li><a class="button" href="/releases/">Releases / 配信作品</a></li>',
    '    </ul>',
    '  </section>',
  ];
  return withNote(page({
    path: '/404.html',
    title: 'Page not found | zunaari music',
    description: 'The page could not be found. / ページが見つかりません。',
    notFound: true,
    body,
  }));
}

// 検索エンジン向け：登録してよいページ（noindex でないページ）だけを sitemap に載せる
function sitemap(paths) {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...paths.map((p) => `  <url><loc>${esc(BASE + p)}</loc></url>`),
    '</urlset>',
    '',
  ].join('\n');
}
const robots = () => ['User-agent: *', 'Allow: /', '', `Sitemap: ${BASE}/sitemap.xml`, ''].join('\n');

// ---------------------------------------------------------------------------
// 6. 出力
// ---------------------------------------------------------------------------
const outputs = new Map();
{
  const path = join(ROOT, 'index.html');
  let html = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
  html = replaceRegion(html, 'home-latest', [...homeLatest(latest), ...homeFeatured(featured), ...homeMoreVideos(moreVideos(latest))]);
  html = replaceRegion(html, 'home-releases', homeReleases(homeReleaseSlugs));
  html = replaceRegion(html, 'home-popular-tracks', homePopular(popularData));
  html = replaceRegion(html, 'site-nav', navItems({ home: true }));
  // Home の手書き部分（Works の紹介など）から楽曲一覧の絞り込みへ移るリンクは、データにある値だけを指す
  for (const m of html.matchAll(/href="music\/\?(genre|series)=([^"&]+)"/g)) {
    const key = m[1] === 'genre' ? 'genres' : 'series';
    if (![...works.values()].some((w) => musicPages.has(w.slug) && (w[key] || []).some((v) => facetToken(v) === m[2]))) err(`index.html：music/?${m[1]}=${m[2]} に当たる楽曲がない`);
  }
  // Home の手書き部分から特集へのリンク：特集ページがあり、アンカーが実在する特集だけを指す
  for (const m of html.matchAll(/href="collections\/(?:#([^"]*))?"/g)) {
    if (!collections.length) err('index.html：collections/ へのリンクがあるが、特集のデータがない');
    else if (m[1] !== undefined && !collections.some((c) => c.slug === m[1])) err(`index.html：collections/#${m[1]} に当たる特集がない`);
  }
  // Home の手書き部分から長尺作品のページへのリンク：ページがあり、アンカーが実在する作品だけを指す
  for (const m of html.matchAll(/href="mixes\/(?:#([^"]*))?"/g)) {
    if (!mixes.size) err('index.html：mixes/ へのリンクがあるが、長尺作品のデータがない');
    else if (m[1] !== undefined && !mixes.has(m[1])) err(`index.html：mixes/#${m[1]} に当たる長尺作品がない`);
  }
  // Home の手書きの長尺カード（Start here）：動画ID・作品名・名義・副題・尺が mixes.json と同じであること
  for (const [card, id] of html.matchAll(/<a class="start-mix[^>]*href="https:\/\/youtu\.be\/([^"]*)"[\s\S]*?<\/a>/g)) {
    const m = [...mixes.values()].find((x) => x.id === id);
    if (!m) { err(`index.html：長尺カードの動画 ${id} が mixes.json にない`); continue; }
    const text = (cls) => card.match(new RegExp(`class="${cls}">([^<]*)<`))?.[1];
    for (const [cls, want] of [['start-card__title', esc(m.title)], ['start-card__artist', esc(m.artist)], ['start-card__meta', m.subtitle && esc(m.subtitle)], ['start-mix__length', longDuration(m.durationSec)]]) {
      if (text(cls) !== want) err(`index.html：長尺カード ${id} の ${cls}「${text(cls)}」が mixes.json（${want}）と違う`);
    }
  }
  outputs.set('index.html', html);
}
for (const s of musicPages) outputs.set(`music/${s}/index.html`, musicDetail(works.get(s)));
for (const s of releasePages) outputs.set(`releases/${s}/index.html`, releaseDetail(releases.get(s)));
outputs.set('music/index.html', musicIndex());
outputs.set('releases/index.html', releasesIndex());
// アンカー（特集・長尺作品の slug）が、ページの枠や見出しの id と重ならないこと
const uniqueIds = (html, file, what) => {
  const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]);
  for (const x of new Set(ids.filter((v, i) => ids.indexOf(v) !== i))) err(`${file}: id「${x}」が重複（${what}の slug を変える）`);
  return html;
};
if (collections.length) outputs.set('collections/index.html', uniqueIds(collectionsIndex(), 'collections/index.html', '特集'));
if (mixes.size) outputs.set('mixes/index.html', uniqueIds(mixesIndex(), 'mixes/index.html', '長尺作品'));
outputs.set('404.html', notFoundPage());
// sitemap の順：Home、楽曲一覧、楽曲（一覧と同じ順）、音楽特集、長尺作品、配信作品一覧、配信作品（新しい順）
// 特集は楽曲の後・配信作品一覧の前（アンカーは別URLとして載せない）
const indexable = PREVIEW ? ['/'] : ['/', '/music/', ...[...musicPages].map((s) => ({ s, d: datesOf(s)[0] })).sort((a, b) => b.d.localeCompare(a.d) || a.s.localeCompare(b.s)).map(({ s }) => musicUrl(s)),
  ...(collections.length ? ['/collections/'] : []),
  ...(mixes.size ? [MIXES_URL] : []),
  '/releases/', ...[...releasePages].map((s) => releases.get(s)).sort((a, b) => b.releaseDate.localeCompare(a.releaseDate) || a.slug.localeCompare(b.slug)).map((r) => releaseUrl(r.slug))];
outputs.set('sitemap.xml', sitemap(indexable));
outputs.set('robots.txt', robots());
// 生成の途中で見つかった問題（絞り込みの値の重なり、Home から絞り込みへのリンク先など）があれば書き込まない
if (errors.length) {
  console.error(`検査エラー ${errors.length} 件。ファイルは書き込んでいません。`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}

// 範囲外になった古い生成ページがあれば知らせる（自動では削除しない）
const stale = [];
for (const dir of ['music', 'releases']) {
  const d = join(ROOT, dir);
  if (!existsSync(d)) continue;
  for (const name of readdirSync(d)) {
    const p = `${dir}/${name}/index.html`;
    if (statSync(join(d, name)).isDirectory() && existsSync(join(ROOT, p)) && !outputs.has(p)) stale.push(p);
  }
}
for (const p of ['collections/index.html', 'mixes/index.html']) if (existsSync(join(ROOT, p)) && !outputs.has(p)) stale.push(p);

const normalize = (s) => s.replace(/\r\n/g, '\n');
let changed = 0;
const diffs = [];
for (const [rel, content] of outputs) {
  const p = join(ROOT, rel);
  const current = existsSync(p) ? readFileSync(p, 'utf8') : null;
  if (current !== null && normalize(current) === content) continue;
  changed++;
  diffs.push(rel);
  if (!CHECK) {
    mkdirSync(dirname(p), { recursive: true });
    const eol = current && current.includes('\r\n') ? '\r\n' : '\n';
    writeFileSync(p, eol === '\n' ? content : content.replace(/\n/g, '\r\n'));
  }
}

if (CHECK) {
  if (changed || stale.length) {
    console.error(`生成結果と一致しないファイル ${changed} 件${stale.length ? `、範囲外の古い生成ページ ${stale.length} 件` : ''}`);
    for (const d of diffs) console.error('  - ' + d);
    for (const s of stale) console.error('  - 古い生成ページ: ' + s);
    process.exit(1);
  }
  console.log(`OK：生成結果とファイルが一致（${outputs.size} ファイル）`);
} else {
  console.log(`検査OK。${outputs.size} ファイルを生成（変更 ${changed} 件）`);
  for (const d of diffs) console.log('  - ' + d);
  if (stale.length) {
    console.warn('範囲外の古い生成ページ（必要なら手動で削除）:');
    for (const s of stale) console.warn('  - ' + s);
  }
}
