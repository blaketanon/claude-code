import { defineConfig } from 'vitest/config';

// Server tests run in plain Node against the Hono app (Web-standard Request / Response).
// The evaluation suite under evals/ calls the real, billed models and is never part of `vitest run`.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
