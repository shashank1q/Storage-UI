import type { DownloadItem, UploadItem } from '../types'

type TransferStatus = UploadItem['status'] | DownloadItem['status']

/** How long finished transfers stay visible (at 100%) before they are removed. */
export const AUTO_CLEAR_MS = 2000

/** Still running or waiting to run. Failed ones are not: they wait for Retry. */
export function isInFlight(status: TransferStatus): boolean {
  return status !== 'completed' && status !== 'failed' && status !== 'cancelled'
}

/** Nothing left to do or to retry, so the entry can go. */
export function isDismissible(status: TransferStatus): boolean {
  return status === 'completed' || status === 'cancelled'
}

/** Removes completed and cancelled entries; running and failed ones stay. */
export function dropFinished<T extends { status: TransferStatus }>(items: T[]): T[] {
  const kept = items.filter((item) => !isDismissible(item.status))
  return kept.length === items.length ? items : kept
}

/** True once every transfer has stopped and at least one is finished and can be cleared. */
export function readyToAutoClear(...lists: Array<Array<{ status: TransferStatus }>>): boolean {
  const all = lists.flat()
  return (
    all.some((item) => isDismissible(item.status)) &&
    !all.some((item) => isInFlight(item.status))
  )
}
