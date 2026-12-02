/** The message of a caught value: an `Error`'s message, otherwise the value as a string. */
export function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
