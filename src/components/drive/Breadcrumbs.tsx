import { useDrive } from '../../context/drive-context'
import { parentCrumb } from '../../lib/breadcrumbs'
import { ArrowLeftIcon, ChevronRightIcon } from '../common/Icons'

export function Breadcrumbs() {
  const { breadcrumbs, navigateTo } = useDrive()
  const parent = parentCrumb(breadcrumbs)

  return (
    <div className="flex items-center gap-2">
      {parent && (
        <button
          type="button"
          onClick={() => void navigateTo(parent.id)}
          title={`Back to ${parent.name}`}
          aria-label={`Back to ${parent.name}`}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-medium text-slate-700 shadow-sm hover:border-sky-300 hover:text-sky-700"
        >
          <ArrowLeftIcon className="h-4 w-4" />
          <span className="hidden sm:inline">Back</span>
        </button>
      )}
      <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-sm">
        {breadcrumbs.map((crumb, index) => {
          const isLast = index === breadcrumbs.length - 1
          return (
            <span key={`${crumb.id ?? 'root'}-${index}`} className="flex items-center gap-1">
              {index > 0 && <ChevronRightIcon className="h-4 w-4 text-slate-400" />}
              {isLast ? (
                <span className="font-medium text-slate-900">{crumb.name}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => void navigateTo(crumb.id)}
                  className="rounded px-1 text-slate-600 hover:bg-slate-100 hover:text-sky-700"
                >
                  {crumb.name}
                </button>
              )}
            </span>
          )
        })}
      </nav>
    </div>
  )
}
