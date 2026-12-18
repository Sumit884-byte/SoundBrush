/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import { localAiPlugin } from './server/vitePlugin.ts';

export default defineConfig(({ mode }) => {
  const env = { ...process.env, ...loadEnv(mode, process.cwd(), ['OLLAMA_', 'KOKORO', 'FIREWORKS_']) };
  return {
    plugins: [localAiPlugin(env)],
    // Localhost only by default. To try it on a phone on the same Wi-Fi: npm run dev -- --host
    server: { port: 5180, strictPort: true },
    preview: { port: 5180, strictPort: true },
    build: { target: 'es2022', sourcemap: true },
    test: {
      include: ['tests/unit/**/*.test.ts'],
      environment: 'node',
    },
  };
});
