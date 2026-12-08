import { describe, expect, it } from 'vitest'
import { chunkFileName, createFileId, createFolderId } from '../lib/ids'

describe('ids', () => {
  it('creates unique file and folder ids', () => {
    const a = createFileId()
    const b = createFileId()
    expect(a).toMatch(/^file_/)
    expect(b).toMatch(/^file_/)
    expect(a).not.toBe(b)
    expect(createFolderId()).toMatch(/^folder_/)
  })

  it('names chunks with zero-padded indexes', () => {
    expect(chunkFileName(0)).toBe('chunk_001.part')
    expect(chunkFileName(9)).toBe('chunk_010.part')
  })
})
