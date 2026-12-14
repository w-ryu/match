import { defineConfig } from "vitest/config";

// 화면과 무관한 순수 로직(선택 순위 계산 등)만 테스트한다
export default defineConfig({
  test: { include: ["src/**/*.test.ts"] },
});
