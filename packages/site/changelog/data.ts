import {
	type ChangelogRelease,
	compareReleasesDesc,
	parseChangelogMarkdown,
} from './parse';

// Mono stores one file per release under changelog/releases/*.md; the public mirror omits
// changelog/releases/** and stitches a single root CHANGELOG.md instead. Both globs are safe
// when empty, so the site builds identically in mono and in the public mirror.
const releaseModules = import.meta.glob<string>(
	'../../../changelog/releases/*.md',
	{
		eager: true,
		query: '?raw',
		import: 'default',
	},
);

const stitchedModules = import.meta.glob<string>('../../../CHANGELOG.md', {
	eager: true,
	query: '?raw',
	import: 'default',
});

const mediaModules = import.meta.glob<string>('../../../changelog/media/*', {
	eager: true,
	query: '?url',
	import: 'default',
});

export function loadChangelogReleases(): ChangelogRelease[] {
	const mediaUrls = buildMediaUrlMap();
	const releaseFiles = Object.values(releaseModules);
	const sources =
		releaseFiles.length > 0 ? releaseFiles : Object.values(stitchedModules);

	const releases: ChangelogRelease[] = [];
	for (const markdown of sources) {
		releases.push(...parseChangelogMarkdown(markdown, mediaUrls));
	}
	return releases.sort(compareReleasesDesc);
}

function buildMediaUrlMap(): Map<string, string> {
	const map = new Map<string, string>();
	for (const [filePath, url] of Object.entries(mediaModules)) {
		const name = filePath.slice(filePath.lastIndexOf('/') + 1);
		if (name) {
			map.set(name, url);
		}
	}
	return map;
}
