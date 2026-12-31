#!/usr/bin/env bun
import { ConsoleLogger } from 'core/log';
import { NodeFs, NodePs } from 'core/system';
import { TestShardRunner } from './test-shard-runner';

const ps = new NodePs();
const fs = new NodeFs();
const log = new ConsoleLogger();

const parsed = TestShardRunner.parseArgs(ps.args, ps.env('VEX_TEST_SHARDS'));
const runner = new TestShardRunner({ fs, ps, log });
const exitCode = await runner.run({
	vexmlDir: ps.cwd(),
	...parsed,
});
ps.exit(exitCode);
