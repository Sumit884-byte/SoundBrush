/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import { localAiPlugin } from './server/vitePlugin.ts';

export default defineConfig(({ mode }) => {
  const env = { ...process.env, ...loadEnv(mode, process.cwd(), ['OLLAMA_', 'KOKORO', 'GEMINI_', 'FIREWORKS_']) };
  return {
    plugins: [localAiPlugin(env)],
    server: {
      port: 3000,
      host: '0.0.0.0',
      allowedHosts: true,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    preview: { port: 3000, host: '0.0.0.0', allowedHosts: true },
    build: { target: 'es2022', sourcemap: true },
    test: {
      include: ['tests/unit/**/*.test.ts'],
      environment: 'node',
    },
  };
});
