import { defineConfig } from "vite";
import topLevelAwait from "vite-plugin-top-level-await";

export default defineConfig({
  // server: {
  //   host: true,
  // },
  server: {
    port: 3000, // 開発環境用のポート
    host: "0.0.0.0",
  },
  preview: {
    port: 5000, // build後preview環境用のポート
    host: "0.0.0.0",
  },
  plugins: [topLevelAwait()],
  base: "./",
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          // 起動に必要なものだけをまとめる。使うときに読む部品（モデルの読み込みなど）は含めない
          if (/node_modules\/(three\/build|nipplejs)\//.test(id)) {
            return "vendor";
          }
        },
      },
    },
    chunkSizeWarningLimit: 1000, // 警告サイズを大きくする場合
  },
});
