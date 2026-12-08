import type { BreadcrumbItem } from '../types'

/** The folder one level up from the current one, or null when already at the top (My Drive). */
export function parentCrumb(breadcrumbs: BreadcrumbItem[]): BreadcrumbItem | null {
  return breadcrumbs.length > 1 ? breadcrumbs[breadcrumbs.length - 2]! : null
}
