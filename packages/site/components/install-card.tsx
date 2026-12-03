import { Duration, SystemTimer } from 'core/time';
import { CheckIcon, CopyIcon, TerminalIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

// How long the copy button holds its check before falling back to the copy icon.
const COPIED_MS = 1500;

const COMMANDS = [
	{
		id: 'skill',
		command: 'npx skills add stringsync/vexml@vexml',
		label: 'Copy the vexml skill install command',
	},
	{
		id: 'npm',
		command: 'npm install @stringsync/vexml',
		label: 'Copy the npm install command',
	},
] as const;

export function InstallCard() {
	return (
		<Card className="mt-auto shrink-0 gap-2.5 rounded-xl px-3.5 py-3.5 shadow-none">
			<div className="flex items-center gap-1.5">
				<TerminalIcon className="size-3.5 shrink-0 text-muted-foreground" />
				<h2 className="text-sm font-semibold text-foreground">
					Use with a coding agent
				</h2>
			</div>
			<p className="text-xs leading-relaxed text-muted-foreground">
				Install the vexml skill to integrate sheet music rendering into your
				app.
			</p>
			<div className="flex flex-col gap-2">
				{COMMANDS.map((item) => (
					<CommandRow key={item.id} command={item.command} label={item.label} />
				))}
			</div>
		</Card>
	);
}

function CommandRow({ command, label }: { command: string; label: string }) {
	const [copied, setCopied] = useState(false);

	useEffect(() => {
		if (!copied) {
			return;
		}
		const timeout = new SystemTimer().setTimeout(
			() => setCopied(false),
			Duration.ms(COPIED_MS),
		);
		return () => timeout.dispose();
	}, [copied]);

	return (
		<div className="flex items-center gap-1.5 rounded-lg border border-border bg-muted py-1.5 pr-1.5 pl-2.5 font-mono text-[11px] text-secondary-foreground">
			<span className="min-w-0 flex-1 truncate" title={command}>
				<span className="text-brand">$</span> {command}
			</span>
			<Button
				type="button"
				variant="ghost"
				size="icon-xs"
				className="size-6 shrink-0 text-faint hover:text-foreground"
				onClick={() => {
					navigator.clipboard.writeText(command).then(
						() => setCopied(true),
						// A refused clipboard is the browser's call, not a fault here:
						// leave the icon alone so the button doesn't claim a copy that
						// never happened.
						() => {},
					);
				}}
				aria-label={label}
			>
				{copied ? <CheckIcon /> : <CopyIcon />}
			</Button>
		</div>
	);
}
