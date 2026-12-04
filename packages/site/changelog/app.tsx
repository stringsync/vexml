import {
	ChevronRightIcon,
	CircleHelpIcon,
	ExternalLinkIcon,
} from 'lucide-react';
import { Header } from '@/components/header';
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from '@/components/ui/popover';
import { loadChangelogReleases } from './data';
import { InlineMarkdown } from './inline-markdown';
import {
	type ChangelogAttachment,
	type ChangelogRelease,
	formatReleaseDate,
	isMaintenanceRelease,
} from './parse';

const RELEASES_URL = 'https://github.com/stringsync/vexml/releases';
const RELEASES = loadChangelogReleases();

export default function ChangelogApp() {
	const detailed = RELEASES.filter((release) => release.major >= 2);
	const legacy = RELEASES.filter((release) => release.major === 1);

	return (
		<div className="min-h-dvh bg-card text-foreground">
			<div className="sticky top-0 z-20">
				<Header activePage="changelog" />
			</div>

			<main className="mx-auto w-full max-w-[960px] px-4 py-8 md:px-8 md:py-12">
				<div className="pb-8 md:grid md:grid-cols-[180px_minmax(0,1fr)] md:gap-10 md:pb-10">
					<div className="hidden md:block" />
					<div>
						<h1 className="text-[26px] leading-tight font-semibold tracking-tight text-foreground md:text-[32px]">
							Changelog
						</h1>
						<p className="mt-2 text-sm text-muted-foreground">
							Engraving, playback, and API releases for{' '}
							<code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.9em] text-foreground">
								@stringsync/vexml
							</code>
							.
						</p>
					</div>
				</div>

				<div>
					{detailed.map((release, index) =>
						isMaintenanceRelease(release) ? (
							<MaintenanceReleaseRow
								key={release.version}
								release={release}
								latest={index === 0}
							/>
						) : (
							<MajorReleaseRow
								key={release.version}
								release={release}
								latest={index === 0}
							/>
						),
					)}
				</div>

				{legacy.length > 0 && (
					<section
						aria-labelledby="v1-releases-heading"
						className="border-t border-border pt-8 md:grid md:grid-cols-[180px_minmax(0,1fr)] md:gap-10 md:pt-10"
					>
						<div className="mb-4 md:mb-0">
							<h2
								id="v1-releases-heading"
								className="text-sm font-medium text-muted-foreground"
							>
								v1.x releases
							</h2>
							<p className="mt-0.5 text-xs text-faint">Grouped by minor</p>
						</div>

						<div className="min-w-0">
							<div className="divide-y divide-border border-b border-border">
								{legacy.map((release) => (
									<LegacyMinorRow key={release.version} release={release} />
								))}
							</div>

							<p className="mt-6 text-xs text-faint">
								Earlier pre-1.0 tags are archived on{' '}
								<a
									href={RELEASES_URL}
									target="_blank"
									rel="noreferrer"
									className="text-secondary-foreground underline decoration-border underline-offset-2 hover:text-foreground"
								>
									GitHub Releases
								</a>
								.
							</p>
						</div>
					</section>
				)}
			</main>
		</div>
	);
}

function tagUrl(version: string): string {
	return `${RELEASES_URL}/tag/v${version}`;
}

function AttachmentView({ attachment }: { attachment: ChangelogAttachment }) {
	if (attachment.kind === 'code') {
		return (
			<pre className="overflow-x-auto rounded-lg border border-border bg-muted/60 px-4 py-3 font-mono text-xs leading-relaxed text-foreground">
				<code>{attachment.code}</code>
			</pre>
		);
	}

	return (
		<figure className="overflow-hidden rounded-xl border border-border bg-muted/40">
			<div className="flex items-center justify-center bg-white p-4 md:p-6">
				<img
					src={attachment.src}
					alt={attachment.alt}
					loading="lazy"
					className="block max-h-[380px] max-w-full object-contain"
				/>
			</div>
			{(attachment.alt || attachment.isGif) && (
				<figcaption className="flex items-center justify-between gap-3 border-t border-border bg-muted/50 px-3.5 py-2 text-xs text-muted-foreground">
					<span className="min-w-0 truncate">{attachment.alt}</span>
					{attachment.isGif && (
						<span className="shrink-0 font-mono text-[11px] font-medium tracking-wide text-faint uppercase">
							GIF
						</span>
					)}
				</figcaption>
			)}
		</figure>
	);
}

function ReleaseBody({ release }: { release: ChangelogRelease }) {
	return (
		<div className="space-y-5">
			{release.intro.map((paragraph, index) => (
				<p
					key={index}
					className="text-sm leading-relaxed text-secondary-foreground"
				>
					<InlineMarkdown text={paragraph} />
				</p>
			))}

			{release.sections.map((section) => (
				<div key={section.title} className="space-y-3">
					<h3 className="text-2xs font-medium tracking-wider text-faint uppercase">
						{section.title}
					</h3>
					<ul className="space-y-4">
						{section.items.map((item, itemIndex) => (
							<li key={itemIndex} className="space-y-3">
								<div className="flex items-start gap-2.5">
									<span
										aria-hidden="true"
										className="mt-2 size-1 shrink-0 rounded-full bg-faded"
									/>
									<p className="min-w-0 flex-1 text-sm leading-relaxed text-secondary-foreground">
										<InlineMarkdown text={item.text} />
									</p>
								</div>
								{item.attachments.length > 0 && (
									<div className="space-y-3 pl-3.5">
										{item.attachments.map((attachment, attachmentIndex) => (
											<AttachmentView
												key={attachmentIndex}
												attachment={attachment}
											/>
										))}
									</div>
								)}
							</li>
						))}
					</ul>
				</div>
			))}
		</div>
	);
}

function MaintenanceReleaseRow({
	release,
	latest,
}: {
	release: ChangelogRelease;
	latest: boolean;
}) {
	const formattedDate = formatReleaseDate(release.date);
	const href = tagUrl(release.version);
	const label = (release.intro[0] ?? 'Maintenance release').replace(/\.$/, '');

	return (
		<article
			id={`v${release.version}`}
			className="flex items-center gap-2 border-t border-border py-3.5 md:grid md:grid-cols-[180px_minmax(0,1fr)] md:items-baseline md:gap-10"
		>
			<h2 className="inline-flex shrink-0 items-center gap-1.5 font-mono text-sm font-semibold text-foreground md:gap-2">
				{latest && (
					<span aria-hidden="true" className="size-1.5 rounded-full bg-brand" />
				)}
				v{release.version}
			</h2>

			<div className="flex min-w-0 flex-1 items-center gap-2 md:gap-4">
				<div className="flex min-w-0 items-center gap-1">
					<span className="truncate text-sm text-muted-foreground">
						<InlineMarkdown text={label} />
					</span>
					<Popover>
						<PopoverTrigger asChild>
							<button
								type="button"
								aria-label="What is a maintenance release?"
								className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-faint transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 data-[state=open]:bg-muted data-[state=open]:text-foreground"
							>
								<CircleHelpIcon className="size-3.5" />
							</button>
						</PopoverTrigger>
						<PopoverContent
							align="start"
							sideOffset={6}
							collisionPadding={16}
							className="w-64 rounded-lg px-3 py-2.5 text-xs leading-relaxed text-secondary-foreground"
						>
							Internal housekeeping, dependency updates, or packaging fixes with
							no user-facing API or rendering changes.
						</PopoverContent>
					</Popover>
				</div>

				<div className="ml-auto flex shrink-0 items-center gap-2.5 text-xs text-faint tabular-nums md:gap-4">
					<time dateTime={release.date}>{formattedDate}</time>
					<a
						href={href}
						target="_blank"
						rel="noreferrer"
						aria-label={`v${release.version} on GitHub`}
						className="inline-flex items-center gap-1 text-faint hover:text-foreground"
					>
						<span className="hidden md:inline">GitHub</span>
						<ExternalLinkIcon className="size-3" />
					</a>
				</div>
			</div>
		</article>
	);
}

function MajorReleaseRow({
	release,
	latest,
}: {
	release: ChangelogRelease;
	latest: boolean;
}) {
	const formattedDate = formatReleaseDate(release.date);
	const href = tagUrl(release.version);

	return (
		<article
			id={`v${release.version}`}
			className="border-t border-border py-8 md:grid md:grid-cols-[180px_minmax(0,1fr)] md:gap-10 md:py-10"
		>
			{/* Mobile single-line metadata header */}
			<div className="mb-4 flex items-center gap-2.5 md:hidden">
				<span className="inline-flex items-center gap-1.5 font-mono text-sm font-semibold text-foreground">
					{latest && (
						<span
							aria-hidden="true"
							className="size-1.5 rounded-full bg-brand"
						/>
					)}
					v{release.version}
				</span>
				<time dateTime={release.date} className="text-xs text-muted-foreground">
					{formattedDate}
				</time>
				<a
					href={href}
					target="_blank"
					rel="noreferrer"
					className="ml-auto inline-flex items-center gap-1 text-xs text-faint hover:text-foreground"
				>
					GitHub
					<ExternalLinkIcon className="size-3" />
				</a>
			</div>

			{/* Desktop left timeline rail */}
			<div className="hidden md:block">
				<div className="sticky top-20">
					<h2 className="inline-flex items-center gap-2 font-mono text-sm font-semibold text-foreground">
						{latest && (
							<span
								aria-hidden="true"
								className="size-1.5 rounded-full bg-brand"
							/>
						)}
						v{release.version}
					</h2>
					<time
						dateTime={release.date}
						className="mt-1 block text-xs text-muted-foreground"
					>
						{formattedDate}
					</time>
					<a
						href={href}
						target="_blank"
						rel="noreferrer"
						className="mt-2.5 inline-flex items-center gap-1 text-xs text-faint hover:text-foreground"
					>
						GitHub
						<ExternalLinkIcon className="size-3" />
					</a>
				</div>
			</div>

			<div className="min-w-0">
				<ReleaseBody release={release} />
			</div>
		</article>
	);
}

function LegacyMinorRow({ release }: { release: ChangelogRelease }) {
	const formattedDate = formatReleaseDate(release.date);
	const minorLabel = `v${release.major}.${release.minor}`;

	return (
		<Collapsible id={`v${release.version}`} className="group">
			<CollapsibleTrigger className="flex w-full items-center gap-3 rounded-md py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40">
				<ChevronRightIcon className="size-3.5 shrink-0 text-faint transition-transform group-data-[state=open]:rotate-90" />
				<span className="w-11 shrink-0 font-mono text-sm font-semibold text-foreground">
					{minorLabel}
				</span>
				<span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
					{release.summary}
				</span>
				<time
					dateTime={release.date}
					className="hidden shrink-0 text-xs text-faint tabular-nums sm:inline"
				>
					{formattedDate}
				</time>
			</CollapsibleTrigger>
			<CollapsibleContent className="space-y-4 pt-2 pb-6 pl-6">
				<div className="flex items-center gap-3 text-xs text-faint">
					<time dateTime={release.date} className="sm:hidden">
						{formattedDate}
					</time>
					<a
						href={tagUrl(release.version)}
						target="_blank"
						rel="noreferrer"
						className="inline-flex items-center gap-1 hover:text-foreground"
					>
						v{release.version} on GitHub
						<ExternalLinkIcon className="size-3" />
					</a>
				</div>
				<ReleaseBody release={release} />
			</CollapsibleContent>
		</Collapsible>
	);
}
