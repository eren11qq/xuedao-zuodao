import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// vitest 配置：测试纯逻辑 seam（teachingAgent），无需 DOM 时可省 jsdom
// 若后续测试 UI 组件再加 environment: 'jsdom'
export default defineConfig({
  plugins: [react()],
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});
