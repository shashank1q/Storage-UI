import { nanoid } from 'nanoid'

export function createFileId(): string {
  return `file_${nanoid(12)}`
}

export function createFolderId(): string {
  return `folder_${nanoid(12)}`
}

export function createLocalId(): string {
  return `local_${nanoid(10)}`
}

export function chunkFileName(index: number): string {
  return `chunk_${String(index + 1).padStart(3, '0')}.part`
}
