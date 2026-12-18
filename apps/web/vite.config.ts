import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  define: {
    __SKYRA_APP_VERSION__: JSON.stringify(
      (process.env.SKYRA_VERSION_NAME ?? "0.4.4").replace(/^v/i, "")
    ),
  },
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    exclude: ["@skyra/sky-engine", "@skyra/astro-core", "@skyra/ui"],
    esbuildOptions: {
      target: "es2022",
    },
  },
  worker: {
    format: "es",
  },
  build: {
    target: "es2022",
    rollupOptions: {
      output: {
        manualChunks(id: string): string | undefined {
          if (
            id.includes("/node_modules/three/") ||
            id.includes("\\node_modules\\three\\")
          ) {
            return "vendor-three";
          }
          if (
            id.includes("/node_modules/react") ||
            id.includes("\\node_modules\\react")
          ) {
            return "vendor-react";
          }
          return undefined;
        },
      },
    },
  },
  server: {
    host: true,
    allowedHosts: [".trycloudflare.com", ".lhr.life", ".localhost.run"],
    port: 5173,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on("error", (_err, _req, res) => {
            if ("writeHead" in res && !res.headersSent) {
              res.writeHead(503, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "API offline", fallback: true }));
            }
          });
        },
      },
    },
  },
});
