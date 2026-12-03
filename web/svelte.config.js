import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
export default {
	preprocess: vitePreprocess(),
	kit: {
		// SPA: bygges til statiske filer, som PocketBase kan serve fra pb_public
		adapter: adapter({ fallback: 'index.html' })
	}
};
