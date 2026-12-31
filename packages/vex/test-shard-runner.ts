import { availableParallelism, tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { color, type Logger } from 'core/log';
import { type Fs, type Ps, walk } from 'core/system';
import { type Clock, SystemClock } from 'core/time';

/**
 * Runs vexml's `bun test` suite across parallel file-sharded worker processes inside
 * the Docker test container, keeping browser shards balanced by file size, running
 * unit shards without launching Chromium, and reconciling `__diffs__/` and
 * `__screenshots__/` once across all shards.
 */
export class TestShardRunner {
	private readonly clock: Clock;
	private readonly cpus: number;
	private readonly tempDir: string;

	constructor(private readonly deps: ShardRunnerDeps) {
		this.clock = deps.clock ?? new SystemClock();
		this.cpus = Math.max(1, deps.cpus ?? availableParallelism());
		this.tempDir = deps.tempDir ?? tmpdir();
	}

	/**
	 * Parses CLI arguments passed to `run-test-shards.ts` (`--timeout <ms>`, `-t <pattern>`,
	 * `--shards <n>`).
	 */
	static parseArgs(
		args: readonly string[],
		envShards?: string,
	): Omit<ShardRunOptions, 'vexmlDir'> {
		let timeoutMs = 30000;
		let pattern: string | undefined;
		let shards = parsePositiveInt(envShards);

		for (let i = 0; i < args.length; i++) {
			const arg = args[i];
			if (arg === '--timeout' && args[i + 1]) {
				timeoutMs = parsePositiveInt(args[++i]) ?? timeoutMs;
			} else if (arg === '-t' && args[i + 1]) {
				pattern = args[++i];
			} else if (arg === '--shards' && args[i + 1]) {
				shards = parsePositiveInt(args[++i]) ?? shards;
			}
		}

		return {
			timeoutMs,
			...(pattern !== undefined ? { pattern } : {}),
			...(shards !== undefined ? { shards } : {}),
		};
	}

	/** Runs the suite and returns the process exit code (0 on pass, non-zero on failure). */
	async run(opts: ShardRunOptions): Promise<number> {
		const { ps, fs, log } = this.deps;
		// Filtered runs (`vex test <pattern>`) pay only one Chromium startup when run in a
		// single process; explicit `--shards 1` / `VEX_TEST_SHARDS=1` also opts out.
		const singleProcess =
			opts.shards === 1 ||
			(opts.pattern !== undefined && (opts.shards ?? 1) <= 1);
		if (singleProcess) {
			const argv = [
				'bun',
				'test',
				'--timeout',
				String(opts.timeoutMs),
				...(opts.pattern ? ['-t', opts.pattern] : []),
			];
			const { exitCode } = await ps.spawn(argv, { cwd: opts.vexmlDir });
			return exitCode;
		}

		const files = await this.discoverTestFiles(opts.vexmlDir);
		if (files.length === 0) {
			const { exitCode } = await ps.spawn(
				['bun', 'test', '--timeout', String(opts.timeoutMs)],
				{ cwd: opts.vexmlDir },
			);
			return exitCode;
		}

		const shards = this.planShards(files, opts.shards);
		if (shards.length <= 1) {
			const { exitCode } = await ps.spawn(
				['bun', 'test', '--timeout', String(opts.timeoutMs)],
				{ cwd: opts.vexmlDir },
			);
			return exitCode;
		}

		const started = this.clock.now();
		log.info(
			`Running ${files.length} test files across ${shards.length} shards (${shards
				.map((s) => `${s.name}:${s.files.length}`)
				.join(', ')})`,
		);

		const stateDir = join(this.tempDir, `vex-test-shards-${ps.pid}`);
		await fs.mkdir(stateDir);
		try {
			const outcomes = await Promise.all(
				shards.map((shard, index) =>
					this.runShard(shard, index, stateDir, opts),
				),
			);

			const failed = outcomes.filter((o) => o.exitCode !== 0);
			for (const outcome of failed) {
				log.error(
					color.red(
						`\n--- ${outcome.shard.name} failed (exit ${outcome.exitCode}) ---`,
					),
				);
				if (outcome.stdout.trim()) {
					log.error(outcome.stdout.trimEnd());
				}
				if (outcome.stderr.trim()) {
					log.error(outcome.stderr.trimEnd());
				}
			}

			await this.reconcileScreenshots(opts.vexmlDir, outcomes);

			const elapsed = this.clock.now().subtract(started).secs;
			const status =
				failed.length === 0
					? color.green(`all ${shards.length} shards passed`)
					: color.red(`${failed.length}/${shards.length} shard(s) failed`);
			log.info(`\nSharded run finished in ${elapsed.toFixed(1)}s: ${status}`);
			return failed.length === 0 ? 0 : 1;
		} finally {
			await fs.rm(stateDir, { recursive: true, force: true }).catch(() => {});
		}
	}

	/**
	 * Groups test files into browser shards (integration + renderer) and Chromium-free
	 * unit shards using longest-processing-time-first balancing by file byte size.
	 */
	planShards(
		files: readonly WeightedFile[],
		explicitBrowserShards?: number,
	): PlannedShard[] {
		const browserFiles = files.filter((entry) => isBrowserTest(entry.file));
		const unitFiles = files.filter((entry) => !isBrowserTest(entry.file));
		const shards: PlannedShard[] = [];

		if (browserFiles.length > 0) {
			const target =
				explicitBrowserShards ??
				Math.min(MAX_BROWSER_SHARDS, Math.max(1, Math.floor(this.cpus / 2)));
			const count = Math.max(1, Math.min(target, browserFiles.length));
			const tabPoolSize =
				count === 1
					? DEFAULT_TAB_POOL_SIZE
					: Math.max(
							3,
							Math.min(
								DEFAULT_TAB_POOL_SIZE,
								Math.ceil((this.cpus * 1.5) / count),
							),
						);
			const buckets = packLpt(browserFiles, count);
			for (const [i, bucket] of buckets.entries()) {
				shards.push({
					name: `browser-${i + 1}`,
					kind: 'browser',
					files: bucket,
					tabPoolSize,
				});
			}
		}

		if (unitFiles.length > 0) {
			const unitCount =
				this.cpus >= 8 && unitFiles.length > 1 && shards.length > 1 ? 2 : 1;
			const buckets = packLpt(unitFiles, unitCount);
			for (const [i, bucket] of buckets.entries()) {
				shards.push({
					name: unitCount === 1 ? 'unit' : `unit-${i + 1}`,
					kind: 'unit',
					files: bucket,
				});
			}
		}

		return shards;
	}

	private async discoverTestFiles(vexmlDir: string): Promise<WeightedFile[]> {
		const packagesDir = join(vexmlDir, 'packages');
		if (!(await this.deps.fs.exists(packagesDir))) {
			return [];
		}
		const found: WeightedFile[] = [];
		for await (const fullPath of walk(packagesDir, { fs: this.deps.fs })) {
			const rel = relative(vexmlDir, fullPath).replaceAll('\\', '/');
			if (rel.includes('/dist/') || !TEST_FILE_PATTERN.test(rel)) {
				continue;
			}
			const { size } = await this.deps.fs.stat(fullPath);
			found.push({ file: rel, weight: Math.max(1, size) });
		}
		found.sort((a, b) => a.file.localeCompare(b.file));
		return found;
	}

	private async runShard(
		shard: PlannedShard,
		index: number,
		stateDir: string,
		opts: ShardRunOptions,
	): Promise<ShardOutcome> {
		const statePath = join(stateDir, `shard-${index}.json`);
		const env: Record<string, string> = {
			VEX_TEST_SHARD_STATE: statePath,
		};
		if (shard.kind === 'unit') {
			env.VEX_TEST_SKIP_WARMUP = '1';
		} else if (shard.tabPoolSize !== undefined) {
			env.VEX_TAB_POOL_SIZE = String(shard.tabPoolSize);
		}

		const argv = [
			'bun',
			'test',
			'--timeout',
			String(opts.timeoutMs),
			...(opts.pattern ? ['-t', opts.pattern] : []),
			...shard.files,
		];
		const start = this.clock.now();
		const { exitCode, stdout, stderr } = await this.deps.ps.spawnCapture(argv, {
			cwd: opts.vexmlDir,
			env,
		});
		const elapsedSecs = this.clock.now().subtract(start).secs;
		const summary = summarizeBunOutput(stdout + stderr);
		const icon = exitCode === 0 ? color.green('✓') : color.red('✗');
		this.deps.log.info(
			`${icon} ${shard.name} (${shard.files.length} files) ${
				exitCode === 0 ? 'passed' : `failed (exit ${exitCode})`
			} in ${elapsedSecs.toFixed(1)}s${summary ? ` (${summary})` : ''}`,
		);
		return { shard, exitCode, stdout, stderr, elapsedSecs, statePath };
	}

	private async reconcileScreenshots(
		vexmlDir: string,
		outcomes: readonly ShardOutcome[],
	): Promise<void> {
		const { fs, ps, log } = this.deps;
		const integrationDir = join(vexmlDir, 'packages/integration');
		const screenshotsDir = join(integrationDir, '__screenshots__');
		const diffDir = join(integrationDir, '__diffs__');

		const seen = new Set<string>();
		const seenDiffs = new Set<string>();
		const added = new Set<string>();
		const updated = new Set<string>();
		const deleted = new Set<string>();

		let allReported = true;
		for (const outcome of outcomes) {
			if (!(await fs.exists(outcome.statePath))) {
				allReported = false;
				continue;
			}
			const parsed = JSON.parse(await fs.read(outcome.statePath)) as ShardState;
			for (const f of parsed.seen) {
				seen.add(f);
			}
			for (const f of parsed.seenDiffs) {
				seenDiffs.add(f);
			}
			for (const f of parsed.added) {
				added.add(f);
			}
			for (const f of parsed.updated) {
				updated.add(f);
			}
		}
		// If one shard added a baseline before another saw it, keep it classified as added.
		for (const f of added) {
			updated.delete(f);
		}

		if (allReported) {
			if (await fs.exists(diffDir)) {
				for (const f of (await fs.readdir(diffDir)).sort()) {
					const png = f.replace(/\.json$/, '.png');
					if (
						(f.endsWith('.png') || f.endsWith('.json')) &&
						!seenDiffs.has(png)
					) {
						await fs.rm(join(diffDir, f));
						if (f.endsWith('.png')) {
							log.info(`removed stale diff ${f}`);
						}
					}
				}
			}

			if (
				ps.env('CLEANUP_ORPHANED_SCREENSHOTS') === '1' &&
				(await fs.exists(screenshotsDir))
			) {
				for (const f of (await fs.readdir(screenshotsDir)).sort()) {
					if (f.endsWith('.png') && !seen.has(f)) {
						await fs.rm(join(screenshotsDir, f));
						deleted.add(f);
					}
				}
			}
		} else {
			log.info(
				color.yellow(
					'skipping stale-diff and orphan-screenshot cleanup because a shard did not complete',
				),
			);
		}

		let first = true;
		const report = (
			icon: string,
			label: string,
			set: Set<string>,
			dir: string,
		) => {
			if (set.size === 0) {
				return;
			}
			if (!first) {
				log.info('');
			}
			first = false;
			log.info(`${icon} ${label} ${set.size} screenshot(s):`);
			for (const f of [...set].sort()) {
				log.info(`    ${relative(vexmlDir, join(dir, f))}`);
			}
		};
		log.info(color.bold('\nScreenshot report'));
		report(color.green('✓'), 'added', added, screenshotsDir);
		report(color.yellow('↻'), 'updated', updated, screenshotsDir);
		report(color.red('✗'), 'deleted', deleted, screenshotsDir);
		report(color.red('Δ'), 'diffed', seenDiffs, diffDir);
		if (added.size + updated.size + deleted.size === 0) {
			log.info(`${color.green('✓')} no screenshot changes`);
		}
	}
}

function isBrowserTest(relPath: string): boolean {
	return (
		relPath.startsWith('packages/integration/') ||
		relPath.startsWith('packages/renderer/')
	);
}

function packLpt(files: readonly WeightedFile[], count: number): string[][] {
	const sorted = [...files].sort(
		(a, b) => b.weight - a.weight || a.file.localeCompare(b.file),
	);
	const buckets: Array<{ files: string[]; weight: number }> = Array.from(
		{ length: count },
		() => ({ files: [], weight: 0 }),
	);
	for (const entry of sorted) {
		let lightest = buckets[0] as { files: string[]; weight: number };
		for (const bucket of buckets) {
			if (bucket.weight < lightest.weight) {
				lightest = bucket;
			}
		}
		lightest.files.push(entry.file);
		lightest.weight += entry.weight;
	}
	return buckets
		.map((b) => b.files.sort())
		.filter((bucket) => bucket.length > 0);
}

function parsePositiveInt(raw?: string): number | undefined {
	if (!raw) {
		return undefined;
	}
	const parsed = Number.parseInt(raw, 10);
	return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function summarizeBunOutput(output: string): string {
	const pass = /(\d+)\s+pass\b/.exec(output)?.[1];
	const fail = /(\d+)\s+fail\b/.exec(output)?.[1];
	if (pass === undefined && fail === undefined) {
		return '';
	}
	return fail && Number(fail) > 0
		? `${pass ?? '0'} pass, ${fail} fail`
		: `${pass ?? '0'} pass`;
}

export interface ShardRunnerDeps {
	fs: Fs;
	ps: Ps;
	log: Logger;
	clock?: Clock;
	/** Available CPU count; defaults to `os.availableParallelism()`. */
	cpus?: number;
	/** Directory for per-shard screenshot state files; defaults to `os.tmpdir()`. */
	tempDir?: string;
}

export interface ShardRunOptions {
	/** Root of the vexml workspace (where `bunfig.toml` and `packages/` live). */
	vexmlDir: string;
	/** Per-test timeout passed to `bun test --timeout`. */
	timeoutMs: number;
	/** Optional `-t <pattern>` filter. */
	pattern?: string;
	/** Explicit browser-shard count override (`VEX_TEST_SHARDS`). */
	shards?: number;
}

export interface PlannedShard {
	readonly name: string;
	readonly kind: 'browser' | 'unit';
	readonly files: readonly string[];
	readonly tabPoolSize?: number;
}

interface WeightedFile {
	readonly file: string;
	readonly weight: number;
}

interface ShardState {
	readonly seen: string[];
	readonly seenDiffs: string[];
	readonly added: string[];
	readonly updated: string[];
}

interface ShardOutcome {
	readonly shard: PlannedShard;
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
	readonly elapsedSecs: number;
	readonly statePath: string;
}

const TEST_FILE_PATTERN = /\.(test|spec)\.[cm]?[jt]sx?$/;
const MAX_BROWSER_SHARDS = 4;
const DEFAULT_TAB_POOL_SIZE = 8;
