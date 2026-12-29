# スマホでパーティー

同じ部屋に集まった人たちが、各自のスマホのブラウザだけで遊べるパーティーゲーム集です。
設計書: [docs/DESIGN.md](docs/DESIGN.md)

## 遊び方

1. 1人が「部屋を作る」を押す(この人がホスト)
2. ほかの人は 4けたの部屋番号を入力するか、QRコードを読み取って参加
3. ホストがモードを選んで「はじめる!」
   - **パーティー**: すごろく + ミニゲーム。王冠を一番集めた人の勝ち
   - **フリープレイ**: ミニゲームを1つ選んで遊ぶ(1対1のゲームは3人以上ならトーナメント)

ホストのスマホがゲームの進行役になるので、ホストは画面を閉じないでください。

## 開発

```bash
npm install
npm run dev      # http://localhost:5173 (同じWi-Fiのスマホからは表示されるIPアドレスで開ける)
npm run build    # 型チェック + dist/ に出力
```

### 1台で動作確認する

URL に `?net=local` を付けると、インターネットを使わずに同じブラウザのタブ同士で通信します。
タブを複数開けば、1人でも複数人プレイを確認できます。

例: `http://localhost:5173/?net=local`

### ミニゲームを追加する

1. `src/games/<名前>/index.tsx` に `GameDef` を実装する(`src/games/types.ts` 参照)
2. `src/games/registry.ts` の `GAMES` に追加する

これでフリープレイにもパーティーモードにも自動で出てきます。

## 公開(GitHub Pages)

`main` ブランチに push すると、GitHub Actions(`.github/workflows/deploy.yml`)が自動でビルドして公開します。
初回だけ、リポジトリの Settings → Pages → Source を「GitHub Actions」にしてください。
