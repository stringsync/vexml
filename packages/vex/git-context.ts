import { resolve } from 'node:path';
import type { Ps } from 'core/system';

interface GitContext {
	repoRoot: string;
	commonDir: string;
	head: string;
}

export async function resolveGitContext(ps: Ps): Promise<GitContext | null> {
	const [top, common, head] = await Promise.all([
		ps.spawnCapture(['git', 'rev-parse', '--show-toplevel']),
		ps.spawnCapture(['git', 'rev-parse', '--git-common-dir']),
		ps.spawnCapture(['git', 'rev-parse', 'HEAD']),
	]);
	if (
		top.exitCode !== 0 ||
		common.exitCode !== 0 ||
		head.exitCode !== 0 ||
		top.stdout.trim() === '' ||
		common.stdout.trim() === '' ||
		head.stdout.trim() === ''
	) {
		return null;
	}
	return {
		repoRoot: resolve(ps.cwd(), top.stdout.trim()),
		commonDir: resolve(ps.cwd(), common.stdout.trim()),
		head: head.stdout.trim(),
	};
}
