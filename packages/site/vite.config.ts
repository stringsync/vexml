import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const siteDir = dirname(fileURLToPath(import.meta.url));
const allowRoot =
	!existsSync(resolve(siteDir, '../../packages/core/package.json')) &&
	existsSync(resolve(siteDir, '../../../core/packages/core/package.json'))
		? '../../..'
		: '../..';

export default defineConfig({
	plugins: [react(), tailwindcss()],
	// Mirrors the "@/*" paths entry in this package's tsconfig, which is what the aliases in
	// components.json resolve through.
	resolve: {
		alias: { '@': siteDir },
	},
	build: {
		rollupOptions: {
			input: {
				main: resolve(siteDir, 'index.html'),
				changelog: resolve(siteDir, 'changelog/index.html'),
			},
		},
	},
	server: { fs: { allow: [allowRoot] } },
});
