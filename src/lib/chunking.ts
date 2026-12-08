import { CHUNK_SIZE } from '../types'
import { chunkFileName } from './ids'

export interface ChunkInfo {
  index: number
  name: string
  start: number
  end: number
  size: number
  blob: Blob
}

export function calculateChunkCount(fileSize: number, chunkSize = CHUNK_SIZE): number {
  if (fileSize <= 0) return 1
  return Math.ceil(fileSize / chunkSize)
}

export function splitFile(file: Blob, chunkSize = CHUNK_SIZE): ChunkInfo[] {
  const total = calculateChunkCount(file.size, chunkSize)
  const chunks: ChunkInfo[] = []

  for (let i = 0; i < total; i++) {
    const start = i * chunkSize
    const end = Math.min(start + chunkSize, file.size)
    const blob = file.slice(start, end)
    chunks.push({
      index: i,
      name: chunkFileName(i),
      start,
      end,
      size: end - start,
      blob,
    })
  }

  return chunks
}

export async function concatenateBlobs(blobs: Blob[]): Promise<Blob> {
  return new Blob(blobs)
}
