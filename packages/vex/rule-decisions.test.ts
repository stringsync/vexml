import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import {
	DECISIONS_FILE,
	parseStandingDecision,
	parseStandingTopics,
} from './rule-decisions';

describe('standing topic decisions', () => {
	it('parses the ## Standing topics table from ledger/decisions.md', () => {
		const md = [
			'# Decisions',
			'',
			'## Standing topics',
			'',
			'| Topic | Treatment | Rule |',
			'| --- | --- | --- |',
			'| `scordatura` | `vexml` | Display text tuning label above the opening notes. |',
			'| harmonics-artificial | behind-bars | Keep touched-pitch diamond noteheads hollow at all durations. |',
			'',
			'## History',
			'',
			'- 2026-11-28, some rule.',
		].join('\n');

		expect(parseStandingTopics(md)).toEqual([
			{
				topic: 'scordatura',
				treatment: 'vexml',
				summary: 'Display text tuning label above the opening notes.',
			},
			{
				topic: 'harmonics-artificial',
				treatment: 'behind-bars',
				summary:
					'Keep touched-pitch diamond noteheads hollow at all durations.',
			},
		]);
		expect(
			parseStandingTopics('# Decisions\n\n- 2026-11-28, flat list.'),
		).toEqual([]);
	});

	it('rejects duplicate topics, invalid topic ids, unknown treatments, and missing summaries', () => {
		expect(() =>
			parseStandingTopics(
				'## Standing topics\n\n| Topic | Treatment | Rule |\n| --- | --- | --- |\n| bad topic | vexml | X. |',
			),
		).toThrow('invalid topic id');
		expect(() =>
			parseStandingTopics(
				'## Standing topics\n\n| Topic | Treatment | Rule |\n| --- | --- | --- |\n| scordatura | vexml | X. |\n| scordatura | behind-bars | Y. |',
			),
		).toThrow('duplicate topic');
		expect(() =>
			parseStandingTopics(
				'## Standing topics\n\n| Topic | Treatment | Rule |\n| --- | --- | --- |\n| scordatura | lilypond | X. |',
			),
		).toThrow('unknown treatment');
		expect(() =>
			parseStandingTopics(
				'## Standing topics\n\n| Topic | Treatment | Rule |\n| --- | --- | --- |\n| scordatura | vexml |  |',
			),
		).toThrow('missing summary');
	});

	it('parses ### Standing decision from a rule note and rejects malformed blocks', () => {
		expect(parseStandingDecision('### The rule\n\nX.\n')).toBeNull();
		expect(
			parseStandingDecision(
				'### The rule\n\nX.\n\n### Standing decision\n\nTopic: scordatura, same tuning label as guitar.\n\n### Checks\n',
			),
		).toEqual({
			topic: 'scordatura',
			detail: 'same tuning label as guitar.',
		});
		expect(
			parseStandingDecision(
				'### Standing decision\n\n- Topic: `harmonics-artificial`\n',
			),
		).toEqual({
			topic: 'harmonics-artificial',
			detail: null,
		});
		expect(() =>
			parseStandingDecision('### Standing decision\n\n### Checks\n'),
		).toThrow('missing Topic line');
		expect(() =>
			parseStandingDecision('### Standing decision\n\nFollows guitar.\n'),
		).toThrow('cannot read');
	});

	it('parses the committed standing topics table in ledger/decisions.md', () => {
		const vexml = path.resolve(import.meta.dir, '../..');
		const markdown = readFileSync(path.join(vexml, DECISIONS_FILE), 'utf8');
		const topics = parseStandingTopics(markdown);
		expect(topics.length).toBeGreaterThanOrEqual(10);
		expect(topics.map((t) => t.topic)).toContain('scordatura');
	});
});
