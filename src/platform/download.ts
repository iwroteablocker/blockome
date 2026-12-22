/** Hands the user a JSON file, named with today's date. */

/** The link that starts the download sits in `parent` for a moment, never in Erome's own page. */
export function downloadJson(name: string, value: unknown, parent: ParentNode): void {
  const blob = new Blob([`${JSON.stringify(value, null, 2)}\n`], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${name}-${new Date().toISOString().slice(0, 10)}.json`;
  parent.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
