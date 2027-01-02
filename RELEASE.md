# つみき家計簿 リリース手順（push ガード込み）

つみき家計簿は `index.html` 1ファイル＋データ JSON の静的サイトで、Cloudflare Pages の
`tsumiki-kakeibo` プロジェクトが **GitHub main への push を自動ビルド** して本番反映する。
設定は `wrangler.toml`（`name = "tsumiki-kakeibo"`, `pages_build_output_dir = "./"`）だけを使う。

## 絶対に守ること

リポジトリ直下に **`wrangler.jsonc` / `wrangler.json` / `dist/` を置かない**。
同居すると `wrangler.jsonc` が `wrangler.toml` より優先され、別アプリ（たまごフレンズ）の
`dist/` が本番に配信される（2027-01-01・2027-01-02 に発生）。

たまごフレンズのファイル一式（`sw.js` `_headers` `robots.txt` `guide.html` `parent.html`
`css/` `js/` `data/` `assets/` `vendor/` `dist/`）もリポジトリ直下に置かない。

## リリース手順

1. **毎回まっさらなディレクトリに clone する**（前回の作業コピーや古い zip を使い回さない）。
   ```bash
   WORK=$(mktemp -d)
   git clone https://github.com/tamaki-2183431/tsumiki-kakeibo.git "$WORK/repo"
   cd "$WORK/repo"
   ```
2. **リリース zip は今回指定のものだけを展開する**。payload の構成（`index.html` / `transit-okinawa.json` /
   `etc-tolls.json`）と、`index.html` のサイズ・期待文言（`<title>つみき家計簿</title>` と今回の機能文言）を
   展開前に照合し、違ったら停止する。
3. payload のファイルをリポジトリ直下へ配置する（`wrangler.jsonc` や `dist/` は配置しない）。
4. **`index.html` の app-version を今回のリリース時刻に刻印する**（`YYYY.MM.DD-HH:MM`、日本時間）。
   payload の `<meta name="app-version" content="__APP_VERSION__">` はソース側のプレースホルダで、
   そのまま出すとアプリの設定画面が「開発版」になり更新確認も効かなくなる（2027-01-02 に実際に発生）。
   リリース zip 名の `0102101623` → `2027.01.02-10:16` のように zip 名の日時を使う。
   ```bash
   # 例: 2027.01.02-10:16
   sed -i 's|<meta name="app-version" content="[^"]*">|<meta name="app-version" content="2027.01.02-10:16">|' index.html
   ```
5. **push 前にガードを実行する**（この2つが通らなければ commit / push しない）:
   ```bash
   node scripts/check-release.mjs   # wrangler.toml のみ・wrangler.jsonc/dist/たまごファイル不在・index.html がつみき家計簿・app-version が実日時
   node --test                      # ガードのテスト
   ```
6. `git add -A` → `git status --short` で意図したファイルだけか確認 → commit → `git push origin main`。
   この push がそのまま Cloudflare Pages の自動ビルドを起動する（手動 wrangler deploy は不要）。
7. **本番を実測で確認する**（キャッシュバスター付き）:
   ```bash
   curl -s "https://tsumiki-kakeibo.pages.dev/?cb=$(date +%s)" | grep -c '<title>つみき家計簿</title>'   # 1
   curl -s "https://tsumiki-kakeibo.pages.dev/?cb=$(date +%s)" | grep -c '<今回の機能文言>'                 # 1
   curl -s "https://tsumiki-kakeibo.pages.dev/?cb=$(date +%s)" | grep -o '<meta name="app-version" content="[^"]*"'  # 刻印した日時
   curl -s "https://tamago-friends.pages.dev/?cb=$(date +%s)" | grep -o '<title>[^<]*</title>'            # たまごフレンズ
   ```
   push から反映まで約30秒。切り替わるまで最大3分ほど待って再取得する。

## ガードの仕組み

- `scripts/check-release.mjs` … 上の禁止項目と index.html の app-version が実日時かを検査して 0/1 で終了する。ルート指定可（引数にディレクトリ）。
- `test/release-guard.test.mjs` … `node --test` でガードの正負ケースを検証する。
- `.gitignore` … `wrangler.jsonc` / `dist/` / たまごフレンズのパスを無視し、`git add -A` での再混入を防ぐ。
- `.github/workflows/release-guard.yml` … main への push / PR ごとにガードとテストを実行する。
  CI が赤い＝不正なファイルが入った合図。main のブランチ保護で必須チェックにすると、
  ガードが通るまで main に取り込まれない（オーナーが GitHub の Branch protection で設定）。
