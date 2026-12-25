import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { execFileSync } from "node:child_process";
import { defineConfig } from "vite";

function resolveAppVersion(): string {
  const fromEnv = process.env.SKYRA_VERSION_NAME?.trim();
  if (fromEnv) return fromEnv.replace(/^v/i, "");
  try {
    const tag = execFileSync(
      "git",
      ["describe", "--tags", "--abbrev=0", "--match", "v[0-9]*.[0-9]*.[0-9]*"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    ).trim();
    if (tag) return tag.replace(/^v/i, "");
  } catch {
    // Fall back when building outside a git checkout.
  }
  return "0.6.0";
}

export default defineConfig({
  base: "./",
  define: {
    __SKYRA_APP_VERSION__: JSON.stringify(resolveAppVersion()),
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
