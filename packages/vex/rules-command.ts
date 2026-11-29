import { color, type Logger } from 'core/log';
import type { Fs } from 'core/system';
import type { RuleReviewStatus, RuleTreatment } from './rule-ledger';
import {
	type LedgerSyncResult,
	type RuleStatusEntry,
	RuleVerdicts,
} from './rule-verdicts';

export interface RulesStatusOptions {
	json?: boolean;
	check?: boolean;
	fs: Fs;
	log: Logger;
}

export interface RulesCheckOptions {
	fs: Fs;
	log: Logger;
}

export interface RulesSyncOptions {
	check?: boolean;
	fs: Fs;
	log: Logger;
}

/** Lists every Behind Bars rule as new, changed, rejected, needs-decision, approved, or out of scope. */
export async function rulesStatus(opts: RulesStatusOptions): Promise<void> {
	const verdicts = new RuleVerdicts(opts.fs);
	const entries = await verdicts.statuses();
	if (opts.json) {
		opts.log.info(JSON.stringify(entries, null, 2));
	} else {
		const ordered = orderByPriority(entries);

		if (ordered.length === 0) {
			opts.log.info('no rules in the engraving ledger');
		} else {
			const idWidth = Math.max(...ordered.map((entry) => entry.id.length));
			for (const entry of ordered) {
				opts.log.info(formatEntryLine(entry, idWidth));
			}
			opts.log.info(formatSummary(ordered));
		}
	}

	if (opts.check) {
		const sync = await verdicts.syncLedger({ check: true, entries });
		assertRulesClean(entries, sync, {
			log: opts.log,
			logFailing: false,
			logLedgerDrift: !opts.json,
		});
	}
}

/**
 * Verifies every Behind Bars rule is approved (or out of scope) at its recorded
 * fingerprint and that the engraving ledger is in sync, throwing otherwise.
 */
export async function rulesCheck(opts: RulesCheckOptions): Promise<void> {
	const verdicts = new RuleVerdicts(opts.fs);
	const entries = await verdicts.statuses();
	const sync = await verdicts.syncLedger({ check: true, entries });
	assertRulesClean(entries, sync, {
		log: opts.log,
		logFailing: true,
		logLedgerDrift: true,
	});
	opts.log.info(`${formatSummary(entries)}; engraving ledger is up to date`);
}

/** Updates the ledger's Status cells and the index's Rules counts from verdicts and check results. */
export async function rulesSync(opts: RulesSyncOptions): Promise<void> {
	const result = await new RuleVerdicts(opts.fs).syncLedger({
		check: opts.check,
	});
	const drift = result.changed.length + result.counts.length;
	if (drift === 0) {
		opts.log.info('the engraving ledger is up to date');
		return;
	}
	for (const diff of result.changed) {
		opts.log.info(`${diff.id}: ${diff.from} -> ${diff.to}`);
	}
	for (const diff of result.counts) {
		opts.log.info(`${diff.file}: ${diff.from ?? '?'} -> ${diff.to} rules`);
	}
	if (opts.check) {
		throw new Error(
			`${drift} row(s) out of step in the engraving ledger: run \`vex rules sync\``,
		);
	}
	opts.log.info(`updated ${drift} row(s) in the engraving ledger`);
}

export interface RulesSettleOptions {
	check?: boolean;
	fs: Fs;
	log: Logger;
}

/** Records agent verdicts for the rules their measured checks decide, and lists what is left for the user. */
export async function rulesSettle(opts: RulesSettleOptions): Promise<void> {
	const { settled, left } = await new RuleVerdicts(opts.fs).settle({
		check: opts.check,
	});
	for (const rule of settled) {
		const badge =
			rule.verdict === 'approved'
				? color.green('approved'.padEnd(10))
				: color.red('rejected'.padEnd(10));
		const task = rule.task !== undefined ? ` #${rule.task}` : '';
		opts.log.info(`${badge}${rule.id}${task}`);
	}
	for (const rule of left) {
		const checks =
			rule.openChecks && rule.openChecks.length > 0
				? ` [checks ${rule.openChecks.join(', ')}]`
				: '';
		opts.log.info(
			`${color.blue('for user'.padEnd(10))}${rule.id}: ${rule.reason}${checks}`,
		);
	}
	const verb = opts.check ? 'would settle' : 'settled';
	opts.log.info(
		`${verb} ${settled.length} rule(s); ${left.length} left for the user`,
	);
}

export interface RulesApproveOptions {
	ids: readonly string[];
	note?: string;
	treatment?: RuleTreatment;
	task?: number;
	fs: Fs;
	log: Logger;
}

/** Records user approval at the current fingerprint for one or more rules. */
export async function rulesApprove(opts: RulesApproveOptions): Promise<void> {
	const approved = await new RuleVerdicts(opts.fs).approve(opts.ids, {
		note: opts.note,
		treatment: opts.treatment,
		task: opts.task,
	});
	for (const rule of approved) {
		const parts = [rule.id];
		if (rule.treatment !== undefined) {
			parts.push(`[${rule.treatment}]`);
		}
		if (rule.task !== undefined) {
			parts.push(`#${rule.task}`);
		}
		opts.log.info(`${color.green('approved'.padEnd(10))}${parts.join(' ')}`);
	}
	opts.log.info(`approved ${approved.length} rule(s)`);
}

const STATUS_ORDER: Record<RuleReviewStatus, number> = {
	changed: 0,
	rejected: 1,
	'needs-decision': 2,
	new: 3,
	approved: 4,
	'out-of-scope': 5,
};

function formatEntryLine(entry: RuleStatusEntry, idWidth: number): string {
	const badge = formatBadge(entry.status);
	const page = entry.page ? color.dim(`p. ${entry.page}`) : '';
	const detail = formatDetail(entry);
	const cols = [badge, entry.id.padEnd(idWidth), page, detail].filter(Boolean);
	return cols.join('  ');
}

function formatBadge(status: RuleReviewStatus): string {
	const label = status.padEnd(14);
	switch (status) {
		case 'changed':
			return color.yellow(label);
		case 'rejected':
			return color.red(label);
		case 'needs-decision':
			return color.magenta(label);
		case 'new':
			return color.blue(label);
		case 'approved':
			return color.green(label);
		case 'out-of-scope':
			return color.dim(label);
	}
}

function formatDetail(entry: RuleStatusEntry): string {
	if (entry.status === 'changed') {
		const moved = `(${entry.changedParts.join(', ')})`;
		const prior =
			entry.verdict && entry.verdict.verdict !== 'approved'
				? ` was ${entry.verdict.verdict}`
				: '';
		return `${moved}${prior}`;
	}
	if (entry.status === 'rejected' || entry.status === 'needs-decision') {
		const parts: string[] = entry.verdict?.by === 'agent' ? ['by agent'] : [];
		if (entry.verdict?.treatment) {
			parts.push(`[${entry.verdict.treatment}]`);
		}
		if (entry.verdict?.task !== undefined) {
			parts.push(`#${entry.verdict.task}`);
		}
		if (entry.verdict?.note) {
			parts.push(entry.verdict.note);
		}
		return parts.join(' ');
	}
	if (entry.status === 'approved') {
		const parts: string[] = [];
		if (entry.verdict?.by === 'agent') {
			parts.push('by agent');
		}
		if (entry.verdict?.treatment) {
			parts.push(`[${entry.verdict.treatment}]`);
		}
		return parts.join(' ');
	}
	if (entry.status === 'new') {
		const checksSuffix =
			entry.checkCount > 1 &&
			entry.openChecks.length > 0 &&
			entry.openChecks.length < entry.checkCount
				? ` [checks ${entry.openChecks.join(', ')}]`
				: '';
		if (entry.standingDecision !== null) {
			return `standing decision (${entry.standingDecision.topic})`;
		}
		if (
			entry.rendererAgreement?.status === 'book-only' &&
			entry.checkState !== 'active'
		) {
			return `${entry.rendererAgreement.summary ?? 'only Behind Bars available'}${checksSuffix}`;
		}
		if (
			entry.rendererAgreement?.status === 'digital-consensus' &&
			entry.checkState !== 'active'
		) {
			return `${entry.rendererAgreement.summary ?? 'digital consensus'}${checksSuffix}`;
		}
		if (entry.rendererAgreement?.status === 'disagree') {
			const base = entry.rendererAgreement.summary
				? `renderers disagree: ${entry.rendererAgreement.summary}`
				: 'renderers disagree';
			return `${base}${checksSuffix}`;
		}
		if (entry.subjective !== null) {
			return `subjective${checksSuffix}`;
		}
		if (entry.rendererAgreement === null) {
			return `no renderer agreement${checksSuffix}`;
		}
	}
	return '';
}

const MAX_ERROR_RULES = 25;

function orderByPriority(
	entries: readonly RuleStatusEntry[],
): RuleStatusEntry[] {
	return [...entries].sort(
		(a, b) =>
			STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
			a.pageNumber - b.pageNumber ||
			a.id.localeCompare(b.id),
	);
}

interface AssertRulesCleanOptions {
	log: Logger;
	logFailing: boolean;
	logLedgerDrift: boolean;
}

function assertRulesClean(
	entries: readonly RuleStatusEntry[],
	sync: LedgerSyncResult,
	opts: AssertRulesCleanOptions,
): void {
	const failing = orderByPriority(
		entries.filter(
			(entry) => entry.status !== 'approved' && entry.status !== 'out-of-scope',
		),
	);
	const drift = sync.changed.length + sync.counts.length;
	if (failing.length === 0 && drift === 0) {
		return;
	}

	if (opts.logFailing && failing.length > 0) {
		const idWidth = Math.max(...failing.map((entry) => entry.id.length));
		for (const entry of failing) {
			opts.log.info(formatEntryLine(entry, idWidth));
		}
	}
	if (opts.logLedgerDrift) {
		for (const diff of sync.changed) {
			opts.log.info(`${diff.id}: ${diff.from} -> ${diff.to}`);
		}
		for (const diff of sync.counts) {
			opts.log.info(`${diff.file}: ${diff.from ?? '?'} -> ${diff.to} rules`);
		}
	}

	const messages: string[] = [];
	if (failing.length > 0) {
		const listed = failing.slice(0, MAX_ERROR_RULES).map((entry) => {
			if (entry.status === 'changed') {
				return `${entry.id} (changed: ${entry.changedParts.join(', ')})`;
			}
			return `${entry.id} (${entry.status})`;
		});
		const extra =
			failing.length > MAX_ERROR_RULES
				? `, and ${failing.length - MAX_ERROR_RULES} more`
				: '';
		messages.push(
			`${failing.length} Behind Bars rule(s) failed verdict check: ${listed.join(', ')}${extra}. Fix the regression or re-approve with \`vex rules approve <id...>\``,
		);
	}
	if (drift > 0) {
		messages.push(
			`${drift} row(s) out of step in the engraving ledger: run \`vex rules sync\``,
		);
	}
	throw new Error(messages.join('; '));
}

function formatSummary(entries: readonly RuleStatusEntry[]): string {
	const count = (status: RuleReviewStatus) =>
		entries.filter((entry) => entry.status === status).length;
	const parts = [
		`${count('new')} new`,
		`${count('changed')} changed`,
		`${count('rejected')} rejected`,
		`${count('needs-decision')} needs-decision`,
		`${count('approved')} approved`,
	];
	const outOfScope = count('out-of-scope');
	if (outOfScope > 0) {
		parts.push(`${outOfScope} out-of-scope`);
	}
	const noun = entries.length === 1 ? 'rule' : 'rules';
	return `${entries.length} ${noun}: ${parts.join(', ')}`;
}
