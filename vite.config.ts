import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

// 결과물은 dist/index.html 파일 하나. 서버 없이 바로 열린다.
export default defineConfig({
  plugins: [viteSingleFile()],
  build: { minify: false },
  test: { include: ['tests/**/*.test.ts'] },
});
