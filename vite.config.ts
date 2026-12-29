import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base: './' にしておくと GitHub Pages のリポジトリ名に関係なく動く(URLはハッシュ形式)
export default defineConfig({
  base: './',
  plugins: [react()],
});
