import { useMemo, useState, type ReactNode } from 'react'
import { ancestorIds, buildFolderTree, type FolderNode } from '../../lib/folderTree'
import type { FolderMeta } from '../../types'
import { ChevronRightIcon, FolderIcon } from '../common/Icons'

interface FolderPickerProps {
  folders: FolderMeta[]
  /** Selected destination: "root" for My Drive, otherwise a folder id. */
  value: string
  onChange: (id: string) => void
  /** Folders that cannot be chosen (the ones being moved and everything inside them). */
  disabledIds: ReadonlySet<string>
  /** The folder being browsed now; its parents start expanded. */
  currentId: string | null
}

/** Folder tree where each folder with subfolders opens and closes like an accordion. */
export function FolderPicker({
  folders,
  value,
  onChange,
  disabledIds,
  currentId,
}: FolderPickerProps) {
  const tree = useMemo(() => buildFolderTree(folders), [folders])
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(ancestorIds(currentId, folders)),
  )

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const renderNode = (node: FolderNode): ReactNode => {
    const { folder } = node
    const open = expanded.has(folder.id)
    return (
      <li key={folder.id} role="none">
        <Row
          label={folder.name}
          selected={value === folder.id}
          disabled={disabledIds.has(folder.id)}
          current={folder.id === currentId}
          expandable={node.children.length > 0}
          open={open}
          onToggle={() => toggle(folder.id)}
          onSelect={() => onChange(folder.id)}
        />
        {open && node.children.length > 0 && (
          <ul role="group" className="ml-3.75 border-l border-slate-200 pl-1">
            {node.children.map(renderNode)}
          </ul>
        )}
      </li>
    )
  }

  return (
    <ul
      role="tree"
      aria-label="Destination folder"
      className="max-h-72 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1.5"
    >
      <li role="none">
        <Row
          label="My Drive"
          selected={value === 'root'}
          disabled={false}
          current={currentId === null}
          expandable={false}
          open
          onToggle={() => {}}
          onSelect={() => onChange('root')}
          root
        />
        {tree.length > 0 && (
          <ul role="group" className="ml-3.75 border-l border-slate-200 pl-1">
            {tree.map(renderNode)}
          </ul>
        )}
      </li>
    </ul>
  )
}

function Row({
  label,
  selected,
  disabled,
  current,
  expandable,
  open,
  onToggle,
  onSelect,
  root,
}: {
  label: string
  selected: boolean
  disabled: boolean
  current: boolean
  expandable: boolean
  open: boolean
  onToggle: () => void
  onSelect: () => void
  root?: boolean
}) {
  return (
    <div
      role="treeitem"
      aria-selected={selected}
      aria-disabled={disabled}
      aria-expanded={expandable ? open : undefined}
      className={`flex items-center rounded-lg transition-colors ${
        selected ? 'bg-sky-100 text-sky-900' : 'text-slate-700 hover:bg-slate-100'
      } ${disabled ? 'opacity-45' : ''}`}
    >
      {expandable ? (
        <button
          type="button"
          onClick={onToggle}
          className="flex h-8 w-7 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:text-slate-800"
          aria-label={`${open ? 'Collapse' : 'Expand'} ${label}`}
        >
          <ChevronRightIcon
            className={`h-4 w-4 transition-transform duration-150 ${open ? 'rotate-90' : ''}`}
          />
        </button>
      ) : (
        <span className="h-8 w-7 shrink-0" aria-hidden="true" />
      )}
      <button
        type="button"
        disabled={disabled}
        onClick={onSelect}
        title={disabled ? "A folder can't be moved into itself or its subfolders" : undefined}
        className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-3 text-left text-sm disabled:cursor-not-allowed"
      >
        <FolderIcon
          className={`h-4 w-4 shrink-0 ${root ? 'text-sky-600' : 'text-amber-500'}`}
        />
        <span className="truncate">{label}</span>
        {current && (
          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
            current
          </span>
        )}
      </button>
    </div>
  )
}
