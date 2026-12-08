import { describe, expect, it } from 'vitest'
import { fileCategory } from '../lib/fileTypes'

describe('fileCategory', () => {
  it('prefers the MIME type', () => {
    expect(fileCategory('x.bin', 'image/png')).toBe('image')
    expect(fileCategory('x.bin', 'video/mp4')).toBe('video')
    expect(fileCategory('x.bin', 'audio/mpeg')).toBe('audio')
    expect(fileCategory('x.bin', 'application/pdf')).toBe('pdf')
  })

  it('falls back to the extension, case-insensitively', () => {
    expect(fileCategory('IMG_1552.HEIC', '')).toBe('image')
    expect(fileCategory('clip.mkv', 'application/octet-stream')).toBe('video')
    expect(fileCategory('notes.docx')).toBe('document')
    expect(fileCategory('data.csv')).toBe('spreadsheet')
    expect(fileCategory('deck.pptx')).toBe('presentation')
    expect(fileCategory('backup.zip')).toBe('archive')
    expect(fileCategory('main.tsx')).toBe('code')
  })

  it('uses a generic category for unknown files', () => {
    expect(fileCategory('README')).toBe('other')
    expect(fileCategory('file.xyz123')).toBe('other')
  })
})
