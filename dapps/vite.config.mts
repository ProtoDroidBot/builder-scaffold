import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  // Docker Desktop bind mounts do not reliably forward Windows file events.
  server: { watch: { usePolling: true, interval: 300 } },
});
