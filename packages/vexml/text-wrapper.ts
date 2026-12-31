/*
 * Breaks a string into lines no wider than a limit, by the measure it is given: at spaces
 * where it can, and inside a word only when that word alone is wider than the limit.
 */
export class TextWrapper {
	constructor(private readonly measure: (text: string) => number) {}

	/** The lines `text` takes within `maxWidth`: the text untouched when it already fits. */
	wrap(text: string, maxWidth: number): string[] {
		if (this.measure(text) <= maxWidth) {
			return [text];
		}
		const lines: string[] = [];
		let line = '';
		for (const word of text.split(BREAKING_SPACE).filter(Boolean)) {
			const joined = line ? `${line} ${word}` : word;
			if (this.measure(joined) <= maxWidth) {
				line = joined;
				continue;
			}
			if (line) {
				lines.push(line);
			}
			const pieces = this.breakWord(word, maxWidth);
			line = pieces.pop() ?? '';
			lines.push(...pieces);
		}
		if (line) {
			lines.push(line);
		}
		return lines.length > 0 ? lines : [text];
	}

	private breakWord(word: string, maxWidth: number): string[] {
		if (this.measure(word) <= maxWidth) {
			return [word];
		}
		const chars = word.match(CHAR_WITH_MARKS) ?? [];
		if (chars.length === 0) {
			return [word];
		}
		const pieces: string[] = [];
		let start = 0;
		while (start < chars.length) {
			const remaining = chars.length - start;
			let lo = 1;
			let hi = 1;
			while (
				hi < remaining &&
				this.measure(chars.slice(start, start + hi).join('')) <= maxWidth
			) {
				lo = hi;
				hi = Math.min(remaining, hi * 2);
			}
			if (
				hi === remaining &&
				this.measure(chars.slice(start, start + hi).join('')) <= maxWidth
			) {
				pieces.push(chars.slice(start, start + hi).join(''));
				break;
			}
			let left = lo;
			let right = hi;
			while (left + 1 < right) {
				const mid = (left + right) >>> 1;
				if (
					this.measure(chars.slice(start, start + mid).join('')) <= maxWidth
				) {
					left = mid;
				} else {
					right = mid;
				}
			}
			pieces.push(chars.slice(start, start + left).join(''));
			start += left;
		}
		return pieces;
	}
}

/* Every whitespace run but the no-break spaces, which hold their neighbors together. */
const BREAKING_SPACE = /[^\S\u00A0\u202F\uFEFF]+/;

/* One character with the combining marks that follow it, so a break never strands an accent. */
const CHAR_WITH_MARKS = /.\p{M}*/gsu;
