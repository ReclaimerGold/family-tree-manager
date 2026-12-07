import { defineConfig } from 'vitest/config';

// Kept apart from vite.config.ts: the React Router plugin isn't meant to run under Vitest.
export default defineConfig({
	test: { include: ['src/**/*.test.ts'] }
});
