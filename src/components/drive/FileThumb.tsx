import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useDrive } from '../../context/drive-context'
import { previewKind } from '../../services/preview'
import { canThumbnail, thumbnails } from '../../services/thumbnails'
import type { FileMeta } from '../../types'

interface FileThumbProps {
  file: FileMeta
  className: string
  fallback: ReactNode
  /** `contain` shows the whole picture; `cover` fills the box and crops the edges. */
  fit?: 'contain' | 'cover'
}

/** Shows a cached thumbnail once the row scrolls into view; the generic icon until then. */
export function FileThumb({ file, className, fallback, fit = 'cover' }: FileThumbProps) {
  const { readChunk } = useDrive()
  const holder = useRef<HTMLDivElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  const eligible = canThumbnail(file)
  const isVideo = previewKind(file) === 'video'

  useEffect(() => {
    if (!eligible || !holder.current) return
    let cancelled = false
    let objectUrl: string | null = null

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer.disconnect()
        void thumbnails.load(file, readChunk).then((blob) => {
          if (cancelled || !blob) return
          objectUrl = URL.createObjectURL(blob)
          setUrl(objectUrl)
        })
      },
      { rootMargin: '120px' },
    )
    observer.observe(holder.current)

    return () => {
      cancelled = true
      observer.disconnect()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      setUrl(null)
    }
  }, [file, eligible, readChunk])

  return (
    <div
      ref={holder}
      className={`relative flex shrink-0 items-center justify-center overflow-hidden ${className}`}
    >
      {url ? (
        <>
          <img
            src={url}
            alt=""
            draggable={false}
            className={`h-full w-full ${fit === 'contain' ? 'object-contain' : 'object-cover'}`}
          />
          {isVideo && (
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-black/55 text-[8px] text-white">
                ▶
              </span>
            </span>
          )}
        </>
      ) : (
        fallback
      )}
    </div>
  )
}
