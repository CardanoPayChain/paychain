import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import wasm from "vite-plugin-wasm";
import { nodePolyfills } from "vite-plugin-node-polyfills";

// MeshJS needs Buffer/process polyfills and WASM support in the browser.
// target "esnext" keeps top-level await (used by the WASM modules).
export default defineConfig({
  plugins: [react(), tailwindcss(), wasm(), nodePolyfills()],
  envPrefix: "VITE_",
  server: { port: 5173 },
  build: { target: "esnext" },
  optimizeDeps: { esbuildOptions: { target: "esnext" } },
});
