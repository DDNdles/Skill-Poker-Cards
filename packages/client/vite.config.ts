import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";

const DESIGN_ASSETS_DIR = path.resolve(__dirname, "../../design/assets");

const MIME_TYPES: Record<string, string> = {
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".json": "application/json",
  ".opus": "audio/ogg",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".webm": "audio/webm",
};

function copyDirectoryRecursive(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function designAssetsPlugin(basePath: string): Plugin {
  const normalizedBase = basePath.endsWith("/") ? basePath : `${basePath}/`;
  const serveAssets = (reqUrl: string | undefined): string | null => {
    if (!reqUrl) return null;
    const cleanPath = reqUrl.split("?")[0]?.split("#")[0] ?? "";
    const prefix = normalizedBase === "./" ? "/assets/" : `${normalizedBase}assets/`;
    const matchPrefix = cleanPath.startsWith(prefix)
      ? prefix
      : cleanPath.startsWith("/assets/")
        ? "/assets/"
        : null;
    if (!matchPrefix) return null;
    const rel = decodeURIComponent(cleanPath.slice(matchPrefix.length));
    const candidate = path.resolve(DESIGN_ASSETS_DIR, rel);
    if (!candidate.startsWith(DESIGN_ASSETS_DIR)) return null;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
    return null;
  };

  return {
    name: "skill-poker-design-assets",
    transformIndexHtml(html) {
      if (normalizedBase === "/") return html;
      return html.replace(/(href|src)="\/assets\//g, `$1="${normalizedBase}assets/`);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const filePath = serveAssets(req.url);
        if (!filePath) return next();
        const ext = path.extname(filePath).toLowerCase();
        res.setHeader("Content-Type", MIME_TYPES[ext] ?? "application/octet-stream");
        res.setHeader("Cache-Control", "no-cache");
        fs.createReadStream(filePath).pipe(res);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const filePath = serveAssets(req.url);
        if (!filePath) return next();
        const ext = path.extname(filePath).toLowerCase();
        res.setHeader("Content-Type", MIME_TYPES[ext] ?? "application/octet-stream");
        fs.createReadStream(filePath).pipe(res);
      });
    },
    closeBundle() {
      const distAssets = path.resolve(__dirname, "dist/assets");
      if (fs.existsSync(DESIGN_ASSETS_DIR)) {
        copyDirectoryRecursive(DESIGN_ASSETS_DIR, distAssets);
      }
    },
  };
}

const BASE_PATH = process.env.VITE_BASE_PATH?.trim() || "/";

export default defineConfig({
  base: BASE_PATH,
  plugins: [designAssetsPlugin(BASE_PATH)],
  server: {
    port: Number(process.env.VITE_PORT ?? 5173),
    fs: {
      allow: [path.resolve(__dirname, "../..")],
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
  },
});
