import { cn } from 'cn';
import { ExternalLinkIcon, SlidersHorizontalIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

export type SitePage = 'playground' | 'changelog';

const REPO = 'https://github.com/stringsync/vexml';

const NAV_ITEMS: ReadonlyArray<{
	page: SitePage;
	label: string;
	href: string;
}> = [
	{ page: 'playground', label: 'Playground', href: '/' },
	{ page: 'changelog', label: 'Changelog', href: '/changelog/' },
];

export function Header({
	activePage = 'playground',
	controlsOpen = false,
	onOpenControls,
}: {
	activePage?: SitePage;
	controlsOpen?: boolean;
	onOpenControls?: () => void;
}) {
	const sibling = NAV_ITEMS.find((item) => item.page !== activePage);

	return (
		<header className="flex shrink-0 items-center gap-3 border-b bg-card px-4 py-3 md:h-14 md:gap-5 md:px-5 md:py-0">
			{/* The x is the one letter that carries the brand, so it is the one letter in pink. */}
			<a
				href="/"
				className="font-display text-[20px] leading-none font-black tracking-[-0.5px] italic font-stretch-125% text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 md:text-[22px]"
			>
				ve<span className="text-brand">x</span>ml
			</a>

			<div
				aria-hidden="true"
				className="hidden h-5 w-px shrink-0 bg-border md:block"
			/>

			<nav
				aria-label="Primary"
				className="hidden h-full items-center gap-6 md:flex"
			>
				{NAV_ITEMS.map((item) => {
					const active = item.page === activePage;
					return (
						<a
							key={item.page}
							href={item.href}
							aria-current={active ? 'page' : undefined}
							className={cn(
								'relative inline-flex h-full items-center text-sm transition-colors',
								active
									? 'font-medium text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-brand'
									: 'text-muted-foreground hover:text-foreground',
							)}
						>
							{item.label}
						</a>
					);
				})}
			</nav>

			<div className="ml-auto flex items-center gap-3.5 md:gap-[18px]">
				{sibling && (
					<a
						href={sibling.href}
						className="text-sm font-medium text-secondary-foreground hover:text-foreground md:hidden"
					>
						{sibling.label}
					</a>
				)}

				{/* A bare link, not a Button: it leaves the site, and button chrome would put it
				    on a level with the controls that act on the score. */}
				<a
					href={REPO}
					target="_blank"
					rel="noreferrer"
					className="inline-flex items-center gap-1.5 text-sm font-medium text-secondary-foreground hover:text-foreground"
				>
					GitHub
					<ExternalLinkIcon className="size-[13px]" />
				</a>

				{/* Below md the control panel is a Sheet, and this is the only way to reach it. */}
				{onOpenControls && (
					<Button
						type="button"
						variant="outline"
						size="icon-lg"
						onClick={onOpenControls}
						aria-label="Show controls"
						className={cn(
							'bg-muted text-secondary-foreground md:hidden',
							controlsOpen &&
								'border-transparent bg-brand-wash text-brand-ink hover:bg-brand-wash hover:text-brand-ink',
						)}
					>
						<SlidersHorizontalIcon />
					</Button>
				)}
			</div>
		</header>
	);
}
