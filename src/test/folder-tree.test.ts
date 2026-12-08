import { describe, expect, it } from 'vitest'
import { ancestorIds, buildFolderTree, folderPathNames } from '../lib/folderTree'
import type { FolderMeta } from '../types'

const folder = (id: string, name: string, parent: string | null = null): FolderMeta => ({
  id,
  name,
  parent_id: parent,
  folder_ids: [],
  file_ids: [],
  created_at: '',
  updated_at: '',
})

const folders = [
  folder('p', 'Photos'),
  folder('p26', '2026', 'p'),
  folder('p26b', 'Beach', 'p26'),
  folder('d', 'Docs'),
  folder('p25', '2025', 'p'),
]

describe('buildFolderTree', () => {
  it('nests folders under their parents', () => {
    const tree = buildFolderTree(folders)
    expect(tree.map((n) => n.folder.name)).toEqual(['Docs', 'Photos'])
    const photos = tree.find((n) => n.folder.id === 'p')!
    expect(photos.children.map((n) => n.folder.name)).toEqual(['2025', '2026'])
    expect(photos.children[1]!.children.map((n) => n.folder.name)).toEqual(['Beach'])
  })

  it('sorts names naturally, ignoring case', () => {
    const tree = buildFolderTree([
      folder('a', 'folder 10'),
      folder('b', 'Folder 2'),
      folder('c', 'folder 1'),
    ])
    expect(tree.map((n) => n.folder.name)).toEqual(['folder 1', 'Folder 2', 'folder 10'])
  })

  it('shows a folder at the top level when its parent is not in the list', () => {
    const tree = buildFolderTree([folder('x', 'Orphan', 'missing')])
    expect(tree.map((n) => n.folder.id)).toEqual(['x'])
  })

  it('handles an empty list', () => {
    expect(buildFolderTree([])).toEqual([])
  })
})

describe('ancestorIds', () => {
  it('lists the containing folders, nearest first', () => {
    expect(ancestorIds('p26b', folders)).toEqual(['p26', 'p'])
  })

  it('is empty for the top level, top-level folders and unknown ids', () => {
    expect(ancestorIds(null, folders)).toEqual([])
    expect(ancestorIds('p', folders)).toEqual([])
    expect(ancestorIds('nope', folders)).toEqual([])
  })

  it('stops on a parent cycle instead of looping forever', () => {
    const loop = [folder('a', 'A', 'b'), folder('b', 'B', 'a')]
    expect(ancestorIds('a', loop)).toEqual(['b', 'a'])
  })
})

describe('folderPathNames', () => {
  it('builds the path from My Drive down', () => {
    expect(folderPathNames('p26b', folders)).toEqual(['My Drive', 'Photos', '2026', 'Beach'])
    expect(folderPathNames(null, folders)).toEqual(['My Drive'])
  })
})
