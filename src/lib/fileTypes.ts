import { extensionOf } from './format'

export type FileCategory =
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'archive'
  | 'code'
  | 'other'

const BY_EXTENSION: Record<string, FileCategory> = {}

function register(category: FileCategory, extensions: string) {
  for (const ext of extensions.split(' ')) BY_EXTENSION[ext] = category
}

register('image', 'jpg jpeg png gif webp avif bmp svg ico heic heif tif tiff raw psd')
register('video', 'mp4 m4v mov webm mkv avi wmv flv ogv mpg mpeg 3gp')
register('audio', 'mp3 m4a aac wav flac ogg oga opus wma aiff')
register('pdf', 'pdf')
register('document', 'doc docx odt rtf txt md pages tex epub')
register('spreadsheet', 'xls xlsx ods csv tsv numbers')
register('presentation', 'ppt pptx odp key')
register('archive', 'zip rar 7z tar gz tgz bz2 xz dmg iso')
register(
  'code',
  'js jsx ts tsx json html css scss py rb go rs java c cpp h cs php sh sql yml yaml xml toml ini env',
)

/** Groups a file into a broad type, preferring its MIME type and falling back to the extension. */
export function fileCategory(name: string, mimeType?: string): FileCategory {
  const mime = mimeType?.toLowerCase() ?? ''
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  if (mime === 'application/pdf') return 'pdf'
  return BY_EXTENSION[extensionOf(name)] ?? 'other'
}
