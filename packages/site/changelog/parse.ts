export interface ChangelogMedia {
	kind: 'media';
	src: string;
	alt: string;
	isGif: boolean;
}

export interface ChangelogCodeBlock {
	kind: 'code';
	language: string;
	code: string;
}

export type ChangelogAttachment = ChangelogMedia | ChangelogCodeBlock;

export interface ChangelogItem {
	text: string;
	attachments: ChangelogAttachment[];
}

export interface ChangelogSection {
	title: string;
	items: ChangelogItem[];
}

export interface ChangelogRelease {
	version: string;
	major: number;
	minor: number;
	patch: number;
	date: string;
	intro: string[];
	sections: ChangelogSection[];
	summary: string;
}

export function parseChangelogMarkdown(
	markdown: string,
	mediaUrls: ReadonlyMap<string, string>,
): ChangelogRelease[] {
	const lines = markdown.replace(/\r\n/g, '\n').split('\n');
	const chunks: Array<{ header: string; body: string[] }> = [];
	let active: { header: string; body: string[] } | undefined;

	for (const line of lines) {
		if (RELEASE_HEADING.test(line.trim())) {
			active = { header: line, body: [] };
			chunks.push(active);
			continue;
		}
		if (active) {
			active.body.push(line);
		}
	}

	const releases: ChangelogRelease[] = [];
	for (const chunk of chunks) {
		const parsed = parseSingleRelease(chunk.header, chunk.body, mediaUrls);
		if (parsed) {
			releases.push(parsed);
		}
	}
	return releases;
}

export function compareReleasesDesc(
	a: ChangelogRelease,
	b: ChangelogRelease,
): number {
	if (a.major !== b.major) {
		return b.major - a.major;
	}
	if (a.minor !== b.minor) {
		return b.minor - a.minor;
	}
	return b.patch - a.patch;
}

export function isMaintenanceRelease(release: ChangelogRelease): boolean {
	return release.sections.length === 0 && release.intro.length <= 1;
}

export function formatReleaseDate(isoDate: string): string {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
	if (!match) {
		return isoDate;
	}
	const year = Number(match[1]);
	const month = MONTHS[Number(match[2]) - 1];
	const day = Number(match[3]);
	return month ? `${month} ${day}, ${year}` : isoDate;
}

const RELEASE_HEADING =
	/^##\s+v?(\d+)\.(\d+)\.(\d+)\s+\((\d{4}-\d{2}-\d{2})\)\s*$/;
const SECTION_HEADING = /^###\s+(.+?)\s*$/;
const HTML_IMG = /^<img\s+([^>]+?)\s*\/?>$/i;
const MARKDOWN_IMG = /^!\[([^\]]*)\]\(([^)]+)\)$/;
const FENCE_OPEN = /^```([a-zA-Z0-9_-]*)\s*$/;
const FENCE_CLOSE = /^```\s*$/;
const PRE_1_NOTE = /^\*Pre-1\.0 releases\b/;

const MONTHS = [
	'Jan',
	'Feb',
	'Mar',
	'Apr',
	'May',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Oct',
	'Nov',
	'Dec',
];

function readAttr(attrs: string, name: string): string {
	const match = new RegExp(`${name}=(?:"([^"]*)"|'([^']*)')`, 'i').exec(attrs);
	return match?.[1] ?? match?.[2] ?? '';
}

function resolveMediaUrl(
	rawSrc: string,
	mediaUrls: ReadonlyMap<string, string>,
): string {
	const clean = rawSrc.trim();
	const mediaMatch = /(?:^|\/)media\/([^/?#]+)$/.exec(clean);
	if (mediaMatch?.[1]) {
		return mediaUrls.get(mediaMatch[1]) ?? clean;
	}
	return mediaUrls.get(clean) ?? clean;
}

function parseMediaLine(
	trimmed: string,
	mediaUrls: ReadonlyMap<string, string>,
): ChangelogMedia | undefined {
	const htmlMatch = HTML_IMG.exec(trimmed);
	if (htmlMatch?.[1]) {
		const rawSrc = readAttr(htmlMatch[1], 'src');
		if (!rawSrc) {
			return undefined;
		}
		const alt = readAttr(htmlMatch[1], 'alt');
		return {
			kind: 'media',
			src: resolveMediaUrl(rawSrc, mediaUrls),
			alt,
			isGif: /\.gif(?:$|[?#])/i.test(rawSrc),
		};
	}

	const mdMatch = MARKDOWN_IMG.exec(trimmed);
	if (mdMatch?.[2]) {
		const rawSrc = mdMatch[2].trim();
		return {
			kind: 'media',
			src: resolveMediaUrl(rawSrc, mediaUrls),
			alt: mdMatch[1] ?? '',
			isGif: /\.gif(?:$|[?#])/i.test(rawSrc),
		};
	}

	return undefined;
}

function stripInlineFormatting(text: string): string {
	return text
		.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
		.replace(/\*\*([^*]+)\*\*/g, '$1')
		.replace(/\*([^*]+)\*/g, '$1')
		.replace(/`([^`]+)`/g, '$1')
		.trim();
}

function summarizeRelease(
	sections: readonly ChangelogSection[],
	intro: readonly string[],
): string {
	const leads: string[] = [];
	for (const section of sections) {
		for (const item of section.items) {
			const boldLead = /^\*\*([^*]+)\*\*/.exec(item.text.trim());
			const raw = boldLead?.[1] ?? item.text;
			const clean = stripInlineFormatting(raw).replace(/\.$/, '');
			if (clean) {
				leads.push(clean);
			}
			if (leads.length >= 3) {
				break;
			}
		}
		if (leads.length >= 3) {
			break;
		}
	}
	if (leads.length > 0) {
		return leads.join(' · ');
	}
	return intro[0] ? stripInlineFormatting(intro[0]) : '';
}

function parseSingleRelease(
	headerLine: string,
	bodyLines: readonly string[],
	mediaUrls: ReadonlyMap<string, string>,
): ChangelogRelease | undefined {
	const header = RELEASE_HEADING.exec(headerLine.trim());
	if (!header) {
		return undefined;
	}
	const major = Number(header[1]);
	const minor = Number(header[2]);
	const patch = Number(header[3]);
	const version = `${major}.${minor}.${patch}`;
	const date = header[4] ?? '';

	const intro: string[] = [];
	const sections: ChangelogSection[] = [];
	let currentSection: ChangelogSection | undefined;
	let currentItem: ChangelogItem | undefined;
	let codeFence:
		| { language: string; lines: string[]; indent: number }
		| undefined;

	for (const rawLine of bodyLines) {
		const trimmed = rawLine.trim();

		if (codeFence) {
			if (FENCE_CLOSE.test(trimmed)) {
				const block: ChangelogCodeBlock = {
					kind: 'code',
					language: codeFence.language,
					code: codeFence.lines.join('\n'),
				};
				if (currentItem) {
					currentItem.attachments.push(block);
				}
				codeFence = undefined;
			} else {
				const dedented =
					codeFence.indent > 0 &&
					rawLine.startsWith(' '.repeat(codeFence.indent))
						? rawLine.slice(codeFence.indent)
						: rawLine;
				codeFence.lines.push(dedented);
			}
			continue;
		}

		if (!trimmed || PRE_1_NOTE.test(trimmed)) {
			continue;
		}

		const sectionMatch = SECTION_HEADING.exec(trimmed);
		if (sectionMatch?.[1]) {
			currentSection = { title: sectionMatch[1], items: [] };
			sections.push(currentSection);
			currentItem = undefined;
			continue;
		}

		const fenceMatch = FENCE_OPEN.exec(trimmed);
		if (fenceMatch) {
			const indent = rawLine.length - rawLine.trimStart().length;
			codeFence = { language: fenceMatch[1] ?? '', lines: [], indent };
			continue;
		}

		const media = parseMediaLine(trimmed, mediaUrls);
		if (media) {
			if (currentItem) {
				currentItem.attachments.push(media);
			}
			continue;
		}

		if (trimmed.startsWith('- ')) {
			if (!currentSection) {
				currentSection = { title: 'Changes', items: [] };
				sections.push(currentSection);
			}
			currentItem = { text: trimmed.slice(2).trim(), attachments: [] };
			currentSection.items.push(currentItem);
			continue;
		}

		if (!currentSection) {
			intro.push(trimmed);
		} else if (currentItem) {
			currentItem.text = `${currentItem.text} ${trimmed}`;
		}
	}

	return {
		version,
		major,
		minor,
		patch,
		date,
		intro,
		sections,
		summary: summarizeRelease(sections, intro),
	};
}
