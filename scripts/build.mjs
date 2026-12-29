// Node.js 24 の fs.rmSync は Windows で日本語などを含むパスを消そうとすると異常終了する。
// vite は出力先の dist を空にするとき rmSync を使うため、先に自前の方法で dist を消してからビルドする。
// (このプロジェクトのフォルダ名が日本語のため必要。GitHub Actions 上では影響なし)
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

function removeDir(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (lstatSync(p).isDirectory()) removeDir(p);
    else unlinkSync(p);
  }
  rmdirSync(dir);
}

removeDir(fileURLToPath(new URL('../dist', import.meta.url)));
const vite = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const r = spawnSync(process.execPath, [vite, 'build', ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(r.status ?? 1);
