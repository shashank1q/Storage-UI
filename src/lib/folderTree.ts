import type { FolderMeta } from '../types'

export interface FolderNode {
  folder: FolderMeta
  children: FolderNode[]
}

const byName = (a: FolderMeta, b: FolderMeta) =>
  a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })

/** Nests a flat folder list by `parent_id`; siblings are sorted by name. */
export function buildFolderTree(folders: FolderMeta[]): FolderNode[] {
  const known = new Set(folders.map((folder) => folder.id))
  const byParent = new Map<string | null, FolderMeta[]>()
  for (const folder of folders) {
    const parent = folder.parent_id && known.has(folder.parent_id) ? folder.parent_id : null
    const siblings = byParent.get(parent) ?? []
    siblings.push(folder)
    byParent.set(parent, siblings)
  }
  const build = (parent: string | null): FolderNode[] =>
    (byParent.get(parent) ?? [])
      .sort(byName)
      .map((folder) => ({ folder, children: build(folder.id) }))
  return build(null)
}

/** Ids of the folders that contain `folderId`, nearest first (empty for the top level). */
export function ancestorIds(folderId: string | null, folders: FolderMeta[]): string[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const result: string[] = []
  const seen = new Set<string>()
  let cursor = folderId ? byId.get(folderId)?.parent_id ?? null : null
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor)
    result.push(cursor)
    cursor = byId.get(cursor)?.parent_id ?? null
  }
  return result
}

/** Names from the top level down to `folderId`, e.g. ["My Drive", "Photos", "2026"]. */
export function folderPathNames(folderId: string | null, folders: FolderMeta[]): string[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]))
  const names: string[] = []
  const seen = new Set<string>()
  let cursor: string | null = folderId
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor)
    const folder = byId.get(cursor)
    if (!folder) break
    names.unshift(folder.name)
    cursor = folder.parent_id
  }
  return ['My Drive', ...names]
}
