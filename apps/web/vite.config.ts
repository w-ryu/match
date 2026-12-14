import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // 배포 시 Vercel rewrite와 같은 구조: 브라우저는 같은 도메인의 /api 로만 요청
    proxy: { "/api": "http://localhost:4000" },
  },
});
