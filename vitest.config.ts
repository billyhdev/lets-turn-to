import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['parser/**/*.test.ts', 'electron/**/*.test.ts', 'data/**/*.test.ts', 'ui/**/*.test.ts'],
    environment: 'node',
  },
});
