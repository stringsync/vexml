import { describe, expect, it } from 'bun:test';
import { MemoryLogger } from 'core/log';
import { FakePs } from 'core/system/testing';
import { fix } from './fix';

function setup() {
	const ps = new FakePs();
	ps.setCwd('/repo/vexml');
	return {
		ps,
		log: new MemoryLogger(),
	};
}

describe('fix', () => {
	it('writes fixes, typechecks every package, and validates XML', async () => {
		const { ps, log } = setup();

		await fix({ check: false, log, ps });

		expect(ps.getCalls()).toEqual([
			'bunx biome check --write --unsafe .',
			'bunx tsc --noEmit -p packages/benchmarks/tsconfig.json',
			'bunx tsc --noEmit -p packages/integration/tsconfig.json',
			'bunx tsc --noEmit -p packages/renderer/tsconfig.json',
			'bunx tsc --noEmit -p packages/site/tsconfig.json',
			'bunx tsc --noEmit -p packages/vex/tsconfig.json',
			'bunx tsc --noEmit -p packages/vexml/tsconfig.json',
			'./packages/vex/xmllint/validate.sh',
		]);
	});

	it('reports without writing when given --check', async () => {
		const { ps, log } = setup();

		await fix({ check: true, log, ps });

		expect(ps.getCalls()[0]).toBe('bunx biome check .');
	});
});
