import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

function renameHtmlEntryPlugin(outDir: string, entryFile: string): Plugin {
  return {
    name: "rename-html-entry",
    apply: "build",
    closeBundle() {
      const outPath = path.resolve(rootDir, outDir);
      const sourceHtml = path.join(outPath, entryFile);
      const targetHtml = path.join(outPath, "index.html");

      if (!fs.existsSync(sourceHtml)) {
        return;
      }
      if (fs.existsSync(targetHtml)) {
        fs.rmSync(targetHtml, { force: true });
      }
      fs.renameSync(sourceHtml, targetHtml);
    },
  };
}

export default defineConfig(({ mode }) => {
  const isInternal = mode === "internal";
  const outDir = isInternal ? "dist-internal" : "dist-client";
  const entryFile = isInternal ? "internal.html" : "client.html";

  return {
    base: "./",
    plugins: [
      react(),
      tailwindcss(),
      renameHtmlEntryPlugin(outDir, entryFile),
    ],
    optimizeDeps: {
      include: ["exceljs"],
    },
    build: {
      outDir,
      emptyOutDir: true,
      commonjsOptions: {
        transformMixedEsModules: true,
      },
      rollupOptions: {
        input: path.resolve(rootDir, entryFile),
      },
    },
  };
});
