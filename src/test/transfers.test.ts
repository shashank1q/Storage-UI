import { describe, expect, it } from 'vitest'
import {
  dropFinished,
  isDismissible,
  isInFlight,
  readyToAutoClear,
} from '../services/transfers'

const t = (status: Parameters<typeof isInFlight>[0], id = status) => ({ id, status })

describe('transfer status helpers', () => {
  it('treats waiting and running statuses as in flight, not failed or finished ones', () => {
    for (const status of ['pending', 'hashing', 'chunking', 'uploading', 'finalizing'] as const) {
      expect(isInFlight(status)).toBe(true)
    }
    for (const status of ['fetching', 'reconstructing', 'verifying', 'saving'] as const) {
      expect(isInFlight(status)).toBe(true)
    }
    for (const status of ['completed', 'failed', 'cancelled'] as const) {
      expect(isInFlight(status)).toBe(false)
    }
  })

  it('lets completed and cancelled entries be cleared, but not failed ones', () => {
    expect(isDismissible('completed')).toBe(true)
    expect(isDismissible('cancelled')).toBe(true)
    expect(isDismissible('failed')).toBe(false)
    expect(isDismissible('uploading')).toBe(false)
  })
})

describe('dropFinished', () => {
  it('removes only completed and cancelled entries', () => {
    const items = [t('completed', 'a'), t('uploading', 'b'), t('failed', 'c'), t('cancelled', 'd')]
    expect(dropFinished(items).map((i) => i.id)).toEqual(['b', 'c'])
  })

  it('keeps in-progress entries when some others are finished', () => {
    const kept = dropFinished([t('completed', 'a'), t('hashing', 'b'), t('pending', 'c')])
    expect(kept.map((i) => i.id)).toEqual(['b', 'c'])
  })

  it('returns the same array when nothing is removed', () => {
    const items = [t('uploading'), t('failed')]
    expect(dropFinished(items)).toBe(items)
  })
})

describe('readyToAutoClear', () => {
  it('is true when every transfer has stopped and some completed', () => {
    expect(readyToAutoClear([t('completed'), t('completed')], [])).toBe(true)
    expect(readyToAutoClear([t('completed')], [t('completed')])).toBe(true)
  })

  it('stays false while anything is still running or waiting', () => {
    expect(readyToAutoClear([t('completed'), t('uploading')], [])).toBe(false)
    expect(readyToAutoClear([t('completed')], [t('fetching')])).toBe(false)
    expect(readyToAutoClear([t('completed'), t('pending')], [])).toBe(false)
  })

  it('is false when nothing is finished yet, including failed-only lists', () => {
    expect(readyToAutoClear([], [])).toBe(false)
    expect(readyToAutoClear([t('failed')], [])).toBe(false)
  })

  it('still clears the completed ones when a failed one is waiting for retry', () => {
    expect(readyToAutoClear([t('completed'), t('failed')], [])).toBe(true)
    expect(dropFinished([t('completed', 'a'), t('failed', 'b')]).map((i) => i.id)).toEqual(['b'])
  })
})
