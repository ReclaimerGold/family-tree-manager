// Production server: static files from the client build, everything else through React Router.
// (In development, `npm run dev` runs Vite instead and this file isn't used.)
import { createServer } from 'node:http';
import { createRequestListener } from '@remix-run/node-fetch-server';
import { createRequestHandler, RouterContextProvider } from 'react-router';
import sirv from 'sirv';
import * as build from './build/server/index.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
// Behind Caddy or a tunnel, the address the visitor used (https, the real host) comes in X-Forwarded-* headers.
// Only trust those when a proxy is configured, as before (PROTOCOL_HEADER / ADDRESS_HEADER).
const trustProxy = !!(process.env.PROTOCOL_HEADER || process.env.ADDRESS_HEADER);

// fingerprinted build files can be cached forever; the rest (icon, robots, music) for an hour
const assets = sirv('build/client/assets', { immutable: true, maxAge: 31536000 });
const publicFiles = sirv('build/client', { maxAge: 3600 });

const handle = createRequestHandler(build, process.env.NODE_ENV ?? 'production');
const app = createRequestListener(
	(request, client) => {
		const context = new RouterContextProvider();
		context.set(build.entry.module.clientAddressContext, client.address);
		return handle(request, context);
	},
	{ trustProxy }
);

createServer((req, res) => {
	if (req.url?.startsWith('/assets/')) {
		const original = req.url;
		req.url = original.slice('/assets'.length);
		return assets(req, res, () => {
			req.url = original;
			app(req, res);
		});
	}
	publicFiles(req, res, () => app(req, res));
}).listen(port, host, () => console.log(`Listening on http://${host}:${port}`));
