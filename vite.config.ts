import { reactRouter } from '@react-router/dev/vite';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [reactRouter()],
	// several dev servers can run side by side, each with its own dependency cache
	cacheDir: process.env.VITE_CACHE_DIR ?? 'node_modules/.vite',
	server: { port: 5173 }
});
