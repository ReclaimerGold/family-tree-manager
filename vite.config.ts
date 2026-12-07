import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: { include: ['src/**/*.test.ts'] },
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			adapter: adapter(),
			// Without ORIGIN the app takes its address from the request (so it works behind a tunnel whose URL changes),
			// and assumes https. Allow form posts from the plain-http local addresses too.
			csrf: { trustedOrigins: ['http://localhost:3100', 'http://localhost:3300', 'http://localhost:3000'] }
		})
	]
});
