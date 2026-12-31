import type { ReactNode } from 'react';

const INLINE_TOKEN = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*]+\*)/g;
const SAFE_LINK_HREF = /^(https?:\/\/|\/(?!\/)|#)/i;

export function isSafeMarkdownHref(href: string): boolean {
	return SAFE_LINK_HREF.test(href.trim());
}

export function InlineMarkdown({ text }: { text: string }) {
	const nodes: ReactNode[] = [];
	let lastIndex = 0;

	for (const match of text.matchAll(INLINE_TOKEN)) {
		const index = match.index ?? 0;
		if (index > lastIndex) {
			nodes.push(text.slice(lastIndex, index));
		}
		const token = match[0];
		if (token.startsWith('**') && token.endsWith('**')) {
			nodes.push(
				<strong key={index} className="font-semibold text-foreground">
					<InlineMarkdown text={token.slice(2, -2)} />
				</strong>,
			);
		} else if (token.startsWith('`') && token.endsWith('`')) {
			nodes.push(
				<code
					key={index}
					className="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.88em] text-foreground"
				>
					{token.slice(1, -1)}
				</code>,
			);
		} else if (token.startsWith('[')) {
			const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
			if (linkMatch?.[1] && linkMatch[2] && isSafeMarkdownHref(linkMatch[2])) {
				nodes.push(
					<a
						key={index}
						href={linkMatch[2]}
						target="_blank"
						rel="noreferrer"
						className="text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground"
					>
						{linkMatch[1]}
					</a>,
				);
			} else {
				nodes.push(token);
			}
		} else if (token.startsWith('*') && token.endsWith('*')) {
			nodes.push(
				<em key={index} className="italic">
					{token.slice(1, -1)}
				</em>,
			);
		} else {
			nodes.push(token);
		}
		lastIndex = index + token.length;
	}

	if (lastIndex < text.length) {
		nodes.push(text.slice(lastIndex));
	}

	return <>{nodes}</>;
}
