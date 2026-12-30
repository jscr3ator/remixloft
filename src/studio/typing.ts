/** True when a key press belongs to a text box or an open dialog. */
export const busyTyping = (e: KeyboardEvent) => (e.target as HTMLElement).matches("input:not([type=range]), textarea, select") || !!document.querySelector("dialog[open]");
