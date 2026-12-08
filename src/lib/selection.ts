import type { DriveItem, FolderMeta } from '../types'

/** Stable identity of an item in the current folder (a file and a folder never share one). */
export function itemKey(item: DriveItem): string {
  return `${item.kind}:${item.meta.id}`
}

export function toggleKey(selected: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(selected)
  if (!next.delete(key)) next.add(key)
  return next
}

/** The selected items, in the order they are shown. */
export function pickSelected(items: DriveItem[], selected: ReadonlySet<string>): DriveItem[] {
  return items.filter((item) => selected.has(itemKey(item)))
}

/** Forgets selected items that are no longer listed. Returns the same set when nothing changed. */
export function pruneSelection(
  selected: ReadonlySet<string>,
  items: DriveItem[],
): ReadonlySet<string> {
  if (selected.size === 0) return selected
  const shown = new Set(items.map(itemKey))
  const kept = [...selected].filter((key) => shown.has(key))
  return kept.length === selected.size ? selected : new Set(kept)
}

/** "1 file", "2 folders", "3 files and 1 folder". */
export function describeItems(items: DriveItem[]): string {
  const folders = items.filter((item) => item.kind === 'folder').length
  const files = items.length - folders
  const parts: string[] = []
  if (files) parts.push(`${files} ${files === 1 ? 'file' : 'files'}`)
  if (folders) parts.push(`${folders} ${folders === 1 ? 'folder' : 'folders'}`)
  return parts.join(' and ') || 'nothing'
}

/** Folders that cannot receive the moved folders: the folders themselves and everything inside them. */
export function blockedMoveTargets(
  movingFolderIds: string[],
  allFolders: FolderMeta[],
): Set<string> {
  const children = new Map<string, string[]>()
  for (const folder of allFolders) {
    if (!folder.parent_id) continue
    const list = children.get(folder.parent_id) ?? []
    list.push(folder.id)
    children.set(folder.parent_id, list)
  }
  const blocked = new Set<string>()
  const queue = [...movingFolderIds]
  while (queue.length) {
    const id = queue.pop()!
    if (blocked.has(id)) continue
    blocked.add(id)
    queue.push(...(children.get(id) ?? []))
  }
  return blocked
}
