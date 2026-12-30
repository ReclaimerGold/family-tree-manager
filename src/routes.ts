import { index, layout, route, type RouteConfig } from '@react-router/dev/routes';

export default [
	// resource routes (no page)
	route('healthz', 'routes/healthz.ts'),
	route('logout', 'routes/logout.ts'),
	route('media/:file', 'routes/media.$file.ts'),
	route('api/media', 'routes/api.media.ts'),
	route('api/memories', 'routes/api.memories.ts'),
	route('api/people', 'routes/api.people.ts'),
	route('api/pets', 'routes/api.pets.ts'),
	route('api/people/:id/life', 'routes/api.people.$id.life.ts'),

	// signed out, or waiting for approval
	route('login', 'routes/login.tsx'),
	route('register', 'routes/register.tsx'),
	route('pending', 'routes/pending.tsx'),

	// members only
	layout('routes/members.tsx', [
		index('routes/home.tsx'),
		route('people', 'routes/people.tsx'),
		route('people/new', 'routes/people.new.tsx'),
		route('people/:id', 'routes/people.$id.tsx'),
		route('people/:id/edit', 'routes/people.$id.edit.tsx'),
		route('people/:id/tree', 'routes/people.$id.tree.ts'),
		route('pets', 'routes/pets.tsx'),
		route('pets/new', 'routes/pets.new.tsx'),
		route('pets/:id', 'routes/pets.$id.tsx'),
		route('pets/:id/edit', 'routes/pets.$id.edit.tsx'),
		route('memories', 'routes/memories.tsx'),
		route('places', 'routes/places.tsx'),
		route('print', 'routes/print.tsx'),
		route('import', 'routes/import.tsx'),
		route('import/review', 'routes/import.review.tsx'),
		route('admin/users', 'routes/admin.users.tsx'),
		route('admin/activity', 'routes/admin.activity.tsx'),
		route('export.ged', 'routes/export.ged.ts')
	])
] satisfies RouteConfig;
