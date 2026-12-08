import { describe, expect, it } from 'vitest'
import { parentCrumb } from '../lib/breadcrumbs'

const root = { id: null, name: 'My Drive' }

describe('parentCrumb', () => {
  it('has no parent at the top level', () => {
    expect(parentCrumb([root])).toBeNull()
    expect(parentCrumb([])).toBeNull()
  })

  it('goes back to My Drive from a top-level folder', () => {
    expect(parentCrumb([root, { id: 'a', name: 'A' }])).toEqual(root)
  })

  it('goes back to the containing folder from a nested one', () => {
    const a = { id: 'a', name: 'A' }
    expect(parentCrumb([root, a, { id: 'b', name: 'B' }])).toEqual(a)
  })
})
