/** A file is made from a locked copy of what was reviewed, and handed over only if nothing has changed since. Making it takes seconds, and in that time an alert
 *  can change or a person can edit the words, the paper or the approval. The last check and the download run together, with no wait between them.
 *  @param state everything the file depends on, as one text, read fresh each time it is called
 *  @returns false when the file was thrown away */
export async function exportReviewed<Snapshot extends { state: string }, File>({ snapshot, state, make, save }: { snapshot: Snapshot; state(): string; make(snapshot: Readonly<Snapshot>): Promise<File>; save(file: File): void }): Promise<boolean> {
  const locked = Object.freeze({ ...snapshot });
  if (state() !== locked.state) return false;
  const file = await make(locked);
  if (state() !== locked.state) return false;
  save(file);
  return true;
}
