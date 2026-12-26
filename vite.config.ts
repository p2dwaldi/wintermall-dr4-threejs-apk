import { defineConfig, type Plugin } from "vite";

const PUBLISHED_ASSET_PREFIX = "/__cursor/assets";

function rewritePublishedAssetUrls(): Plugin {
  const rewrite = (code: string): string =>
    code
      .replaceAll("/models/", `${PUBLISHED_ASSET_PREFIX}/models/`)
      .replaceAll("/textures/", `${PUBLISHED_ASSET_PREFIX}/textures/`);

  return {
    name: "rewrite-published-asset-urls",
    apply: "build",
    renderChunk(code) {
      return rewrite(code);
    }
  };
}

export default defineConfig({
  base: "./",
  plugins: [rewritePublishedAssetUrls()],
  build: {
    target: "es2022",
    sourcemap: false,
    chunkSizeWarningLimit: 900
  }
});
