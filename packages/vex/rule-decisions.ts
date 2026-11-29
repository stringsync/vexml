import { RULE_TREATMENTS, type RuleTreatment } from './rule-ledger';

/** Where user decisions and cross-chapter standing topics live, linked from `ENGRAVING.md`. */
export const DECISIONS_FILE = 'packages/integration/ledger/decisions.md';

/** The heading in `decisions.md` that indexes cross-chapter standing topic decisions. */
export const STANDING_TOPICS_HEADING = '## Standing topics';

/** The heading a rule note uses to inherit a cross-chapter standing topic decision. */
export const STANDING_DECISION_HEADING = '### Standing decision';

/** One cross-chapter treatment decision recorded in `ledger/decisions.md`. */
export interface StandingTopic {
	topic: string;
	treatment: RuleTreatment;
	summary: string;
}

/** A rule note's reference to a standing topic decision. */
export interface StandingDecisionRef {
	topic: string;
	detail: string | null;
}

/** A resolved standing decision matched against `ledger/decisions.md`. */
export interface ResolvedStandingDecision {
	topic: string;
	treatment: RuleTreatment;
	summary: string;
	detail: string | null;
}

/**
 * Parses the `## Standing topics` table in `ledger/decisions.md` (`| Topic | Treatment | Rule |`).
 * Returns [] when the section is absent; throws on malformed rows, unknown treatments, or duplicate topics.
 */
export function parseStandingTopics(markdown: string): StandingTopic[] {
	const lines = markdown.split('\n');
	const start = lines.findIndex(
		(line) => line.trim() === STANDING_TOPICS_HEADING,
	);
	if (start === -1) {
		return [];
	}
	const topics: StandingTopic[] = [];
	const seen = new Set<string>();
	let inTable = false;
	for (const raw of lines.slice(start + 1)) {
		const trimmed = raw.trim();
		if (/^#{1,2} /.test(trimmed)) {
			break;
		}
		if (!trimmed.startsWith('|')) {
			if (inTable) {
				inTable = false;
			}
			continue;
		}
		const cells = trimmed
			.split('|')
			.slice(1, -1)
			.map((cell) => cell.trim());
		if (cells[0] === 'Topic') {
			inTable = true;
			continue;
		}
		if (!inTable || !cells[0] || /^-+$/.test(cells[0])) {
			continue;
		}
		const topic = cells[0].replace(/^`|`$/g, '').trim();
		const rawTreatment = (cells[1] ?? '')
			.replace(/^`|`$/g, '')
			.trim()
			.toLowerCase();
		const summary = (cells[2] ?? '').trim();
		if (!/^[a-z0-9-]+$/.test(topic)) {
			throw new Error(
				`standing topics: invalid topic id ${JSON.stringify(topic)} (expected kebab-case)`,
			);
		}
		if (seen.has(topic)) {
			throw new Error(
				`standing topics: duplicate topic ${JSON.stringify(topic)}`,
			);
		}
		if (!(RULE_TREATMENTS as readonly string[]).includes(rawTreatment)) {
			throw new Error(
				`standing topics: unknown treatment ${JSON.stringify(cells[1] ?? '')} for topic ${JSON.stringify(topic)}`,
			);
		}
		if (!summary) {
			throw new Error(
				`standing topics: missing summary for topic ${JSON.stringify(topic)}`,
			);
		}
		seen.add(topic);
		topics.push({
			topic,
			treatment: rawTreatment as RuleTreatment,
			summary,
		});
	}
	return topics;
}

/**
 * Parses a rule note's `### Standing decision` section (`Topic: <id>` with optional reason).
 * Returns null when the section is absent; throws when present without a readable topic.
 */
export function parseStandingDecision(
	note: string,
): StandingDecisionRef | null {
	const lines = note.split('\n');
	const start = lines.findIndex(
		(line) => line.trim() === STANDING_DECISION_HEADING,
	);
	if (start === -1) {
		return null;
	}
	const body: string[] = [];
	for (const raw of lines.slice(start + 1)) {
		if (/^#{1,3} /.test(raw)) {
			break;
		}
		const trimmed = raw.trim();
		if (trimmed) {
			body.push(trimmed);
		}
	}
	if (body.length === 0) {
		throw new Error(
			'standing decision: missing Topic line (expected "Topic: <topic-id>")',
		);
	}
	const first = (body[0] ?? '').replace(/^[-*]\s+/, '');
	const match = /^Topic:\s*`?([a-z0-9-]+)`?(.*)$/i.exec(first);
	if (!match?.[1]) {
		throw new Error(
			`standing decision: cannot read ${JSON.stringify(body[0])} (expected "Topic: <topic-id>")`,
		);
	}
	const topic = match[1].toLowerCase();
	const restFirst = (match[2] ?? '')
		.replace(/^[\s:\u2014\u2013,-]+/, '')
		.trim();
	const detail =
		[restFirst, ...body.slice(1)].filter(Boolean).join(' ') || null;
	return { topic, detail };
}
