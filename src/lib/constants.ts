export const APP_NAME = 'GitDrive'
// Persistent names below keep their original "fileshare" spelling on purpose: renaming them would
// orphan data that existing users already have (the .fileshare/ folder in their repo, saved credentials).
export const DB_NAME = 'fileshare-db'
export const DB_VERSION = 2

export const CREDENTIALS_KEY = 'credentials'
export const CACHE_STORE = 'meta-cache'
export const UPLOAD_STATE_STORE = 'upload-state'
export const WORKSPACE_KEY = 'workspace'
export const PENDING_CHUNKS_STORE = 'pending-chunks'

export const PBKDF2_ITERATIONS = 310_000
export const METADATA_ROOT_PATH = '.fileshare/root.json'
export const METADATA_FOLDERS_PREFIX = '.fileshare/folders/'
export const METADATA_FILES_PREFIX = '.fileshare/files/'
export const DATA_PREFIX = 'data/'

/** Transport slice size for GitHub blob API (base64 expands ~33%). */
export const TRANSPORT_SLICE = 8 * 1024 * 1024
