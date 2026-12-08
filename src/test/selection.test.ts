import { describe, expect, it } from 'vitest'
import { applyToAll } from '../lib/batch'
import {
  blockedMoveTargets,
  describeItems,
  itemKey,
  pickSelected,
  pruneSelection,
  toggleKey,
} from '../lib/selection'
import type { DriveItem, FileMeta, FolderMeta } from '../types'

const folder = (id: string, parent: string | null = null): FolderMeta => ({
  id,
  name: id,
  parent_id: parent,
  folder_ids: [],
  file_ids: [],
  created_at: '',
  updated_at: '',
})

const folderItem = (id: string): DriveItem => ({ kind: 'folder', meta: folder(id) })
const fileItem = (id: string): DriveItem => ({
  kind: 'file',
  meta: { id, name: id } as FileMeta,
})

describe('selection helpers', () => {
  it('keys files and folders apart, even with the same id', () => {
    expect(itemKey(fileItem('a'))).not.toBe(itemKey(folderItem('a')))
  })

  it('toggles a key without changing the original set', () => {
    const empty = new Set<string>()
    const one = toggleKey(empty, 'file:a')
    expect([...one]).toEqual(['file:a'])
    expect(empty.size).toBe(0)
    expect(toggleKey(one, 'file:a').size).toBe(0)
  })

  it('picks the selected items in display order', () => {
    const items = [fileItem('a'), folderItem('b'), fileItem('c')]
    const selected = new Set([itemKey(items[2]!), itemKey(items[0]!)])
    expect(pickSelected(items, selected).map((i) => i.meta.id)).toEqual(['a', 'c'])
  })

  it('forgets items that disappeared, and keeps the same set when nothing changed', () => {
    const items = [fileItem('a'), fileItem('b')]
    const all = new Set(items.map(itemKey))
    expect(pruneSelection(all, items)).toBe(all)

    const pruned = pruneSelection(all, [fileItem('b')])
    expect([...pruned]).toEqual(['file:b'])

    const none = new Set<string>()
    expect(pruneSelection(none, items)).toBe(none)
  })

  it('describes a selection in words', () => {
    expect(describeItems([fileItem('a')])).toBe('1 file')
    expect(describeItems([folderItem('a'), folderItem('b')])).toBe('2 folders')
    expect(describeItems([fileItem('a'), fileItem('b'), folderItem('c')])).toBe(
      '2 files and 1 folder',
    )
  })
})

describe('blockedMoveTargets', () => {
  const tree = [
    folder('a'),
    folder('a1', 'a'),
    folder('a1x', 'a1'),
    folder('b'),
    folder('b1', 'b'),
  ]

  it('blocks the moved folders and everything inside them', () => {
    expect([...blockedMoveTargets(['a'], tree)].sort()).toEqual(['a', 'a1', 'a1x'])
  })

  it('combines several moved folders', () => {
    expect([...blockedMoveTargets(['a1', 'b'], tree)].sort()).toEqual([
      'a1',
      'a1x',
      'b',
      'b1',
    ])
  })

  it('blocks nothing when only files are moved', () => {
    expect(blockedMoveTargets([], tree).size).toBe(0)
  })
})

describe('applyToAll', () => {
  it('runs every item and reports failures without stopping', async () => {
    const done: string[] = []
    const failures = await applyToAll(
      ['a', 'b', 'c'],
      async (name) => {
        if (name === 'b') throw new Error('nope')
        done.push(name)
      },
      (name) => name.toUpperCase(),
    )
    expect(done).toEqual(['a', 'c'])
    expect(failures).toEqual(['B: nope'])
  })

  it('returns no failures when everything succeeds, and runs in order', async () => {
    const order: number[] = []
    const failures = await applyToAll(
      [1, 2, 3],
      async (n) => {
        await new Promise((r) => setTimeout(r, 4 - n))
        order.push(n)
      },
      String,
    )
    expect(failures).toEqual([])
    expect(order).toEqual([1, 2, 3])
  })

  it('uses a custom error description', async () => {
    const failures = await applyToAll(
      ['x'],
      async () => {
        throw new Error('secret detail')
      },
      (n) => n,
      () => 'Something went wrong',
    )
    expect(failures).toEqual(['x: Something went wrong'])
  })
})
