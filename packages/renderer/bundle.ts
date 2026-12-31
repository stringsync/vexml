import { extname, resolve, sep } from 'node:path';
import type { BunPlugin } from 'bun';
import { type Fs, NodeFs } from 'core/system';

/** The made-up origin a bundled module's `import.meta.url` points into: the module's own
 * path on disk under it. PlaywrightBrowser serves it from the filesystem, so a
 * `new URL('./asset', import.meta.url)` in a bundled module (vexml's shipped Bravura)
 * fetches the real file, as it would from a consumer's bundler. */
export const FILE_ORIGIN = 'https://files.vexml.invalid';

/** The URL a rendered page fetches the file at this absolute path from, for config that
 * takes a URL (a notation font's woff2). */
export function fileUrl(path: string): string {
	return `${FILE_ORIGIN}${path}`;
}

const FONT_CONTENT_TYPES: Record<string, string> = {
	'.woff2': 'font/woff2',
	'.woff': 'font/woff',
	'.ttf': 'font/ttf',
	'.otf': 'font/otf',
};

const DEFAULT_ALLOWED_ROOTS = [resolve(import.meta.dir, '../..')];

/** Bundle a browser-side entry file and everything it imports into one script to pass
 * in OpenOptions.scripts. Whatever it registers on globalThis is ready by the time
 * open() returns. */
export async function bundle(entrypoint: string): Promise<string> {
	// IIFE, not ESM: an injected classic script executes synchronously, so its globalThis
	// registrations exist before open() returns.
	const result = await Bun.build({
		entrypoints: [entrypoint],
		target: 'browser',
		format: 'iife',
		plugins: [importMetaUrl],
	});
	const artifact = result.outputs[0];
	if (!result.success || !artifact) {
		throw new AggregateError(
			result.logs,
			`bundle: failed to build ${entrypoint}`,
		);
	}
	// Bun's browser IIFE bundler rewrites jszip's Browserify `require` probes to
	// `__require` without emitting `var __require` when a workspace package uses a
	// `sideEffects` array instead of `false`. Declare it inside an outer IIFE so
	// classic-script injection doesn't throw ReferenceError before registering globals.
	const text = await artifact.text();
	return `(() => {\nvar __require;\n${text}\n})();\n`;
}

/** The response fields for a file served under FILE_ORIGIN: 403 when outside the
 * allowlisted roots or extensions, 404 when missing. */
export async function readServedFile(
	fs: Fs,
	path: string,
	allowedRoots: readonly string[] = DEFAULT_ALLOWED_ROOTS,
): Promise<{ status: number; contentType: string; body: Buffer }> {
	if (path.includes('\0')) {
		return { status: 403, contentType: 'text/plain', body: Buffer.alloc(0) };
	}
	const ext = extname(path).toLowerCase();
	const contentType = FONT_CONTENT_TYPES[ext];
	if (!contentType) {
		return { status: 403, contentType: 'text/plain', body: Buffer.alloc(0) };
	}
	const resolved = resolve(path);
	const canonicalRoots = allowedRoots.map((root) => resolve(root));
	if (!isWithinRoots(resolved, canonicalRoots)) {
		return { status: 403, contentType: 'text/plain', body: Buffer.alloc(0) };
	}
	if (!(await fs.exists(resolved))) {
		return { status: 404, contentType: 'text/plain', body: Buffer.alloc(0) };
	}
	return {
		status: 200,
		contentType,
		body: Buffer.from(await fs.readBytes(resolved)),
	};
}

// A classic script cannot mention import.meta at all (a SyntaxError for the whole
// bundle), so each module's is replaced with its path under FILE_ORIGIN.
const fs: Fs = new NodeFs();

const importMetaUrl: BunPlugin = {
	name: 'import-meta-url',
	setup(build) {
		build.onLoad({ filter: /\.[cm]?[jt]s$/ }, async ({ path, loader }) => {
			const source = await fs.read(path);
			if (!source.includes('import.meta.url')) {
				return undefined;
			}
			const url = JSON.stringify(fileUrl(path));
			return {
				contents: source.replaceAll('import.meta.url', url),
				loader,
			};
		});
	},
};

function isWithinRoots(candidate: string, roots: readonly string[]): boolean {
	for (const root of roots) {
		const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
		if (candidate.startsWith(prefix)) {
			return true;
		}
	}
	return false;
}
