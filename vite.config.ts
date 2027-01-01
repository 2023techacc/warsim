import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

// 소스는 src/index.html, 결과물은 저장소 맨 위의 index.html 파일 하나.
// 깃허브 페이지가 main 가지의 맨 위 폴더를 그대로 내보내므로 빌드한 파일을 함께 커밋한다.
export default defineConfig({
  plugins: [viteSingleFile()],
  build: { minify: false, outDir: '..', emptyOutDir: false },
  test: { include: ['tests/**/*.test.ts'] },
});
