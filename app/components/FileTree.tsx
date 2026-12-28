import { useMemo, useState } from 'react'
import { ChevronRight, FileCode, Folder, FolderOpen } from 'lucide-react'
import { classifyPath } from '@/lib/scopeFilter'

interface TreeFile { kind: 'file'; name: string; path: string; size: number }
interface TreeFolder { kind: 'folder'; name: string; path: string; children: TreeNode[]; files: string[] }
type TreeNode = TreeFile | TreeFolder

/** Up to this many files, the whole tree starts open; above it, only the first two levels do. */
const EXPAND_ALL_LIMIT = 40

function buildTree(files: { name: string; size: number }[]): TreeNode[] {
  const root: TreeFolder = { kind: 'folder', name: '', path: '', children: [], files: [] }
  const folders = new Map<string, TreeFolder>([['', root]])

  for (const file of files) {
    const parts = file.name.split('/').filter(Boolean)
    let parent = root
    parts.slice(0, -1).forEach((name, i) => {
      const path = parts.slice(0, i + 1).join('/')
      let folder = folders.get(path)
      if (!folder) {
        folder = { kind: 'folder', name, path, children: [], files: [] }
        folders.set(path, folder)
        parent.children.push(folder)
      }
      folder.files.push(file.name)
      parent = folder
    })
    parent.children.push({ kind: 'file', name: parts[parts.length - 1] ?? file.name, path: file.name, size: file.size })
  }

  for (const folder of folders.values()) {
    folder.children.sort((a, b) =>
      a.kind === b.kind ? a.name.localeCompare(b.name, undefined, { numeric: true }) : a.kind === 'folder' ? -1 : 1)
  }
  return root.children
}

const formatSize = (bytes: number) => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`)

/** Expandable tree of uploaded files with a checkbox on every file and folder. */
export function FileTree({ files, selected, onChange, disabled = false }: {
  files: { name: string; size: number }[]
  /** Paths of the ticked files. */
  selected: Set<string>
  onChange: (paths: string[], include: boolean) => void
  disabled?: boolean
}) {
  const tree = useMemo(() => buildTree(files), [files])
  // Only folders the user has opened or closed; the rest follow the default below.
  const [toggled, setToggled] = useState<Record<string, boolean>>({})

  const renderNode = (node: TreeNode, depth: number) => {
    const indent = { paddingLeft: depth * 16 + 4 }

    if (node.kind === 'file') {
      const checked = selected.has(node.path)
      const outOfScope = classifyPath(node.path) === 'excluded'
      return (
        <li key={`file:${node.path}`}>
          <label style={indent} title={node.path} className="flex items-center gap-2 py-1 pr-2 rounded-md cursor-pointer hover:bg-[#EAEFF5]">
            <span className="w-3.5 shrink-0" />
            <input type="checkbox" checked={checked} disabled={disabled} aria-label={node.path}
              onChange={e => onChange([node.path], e.target.checked)} className="shrink-0 accent-[#059669]" />
            <FileCode className={`w-3.5 h-3.5 shrink-0 ${checked ? 'text-[#059669]' : 'text-[#64748B]'}`} />
            <span className={`truncate flex-1 ${checked ? 'text-[#0B1F3A]' : 'text-[#64748B]'}`}>{node.name}</span>
            {outOfScope && <span className="shrink-0 text-[10px] text-[#B45309]" title="Tests, mocks, scripts, libraries and non-contract files are left out by default">outside scope</span>}
            <span className="shrink-0 text-[10px] text-[#64748B]">{formatSize(node.size)}</span>
          </label>
        </li>
      )
    }

    const count = node.files.filter(path => selected.has(path)).length
    const open = toggled[node.path]
      ?? ((files.length <= EXPAND_ALL_LIMIT || depth < 2) && node.files.some(path => classifyPath(path) !== 'excluded'))
    const FolderIcon = open ? FolderOpen : Folder
    return (
      <li key={`folder:${node.path}`}>
        <div style={indent} className="flex items-center gap-2 pr-2 rounded-md hover:bg-[#EAEFF5]">
          <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => setToggled(t => ({ ...t, [node.path]: !open }))} className="shrink-0 cursor-pointer">
            <ChevronRight className={`w-3.5 h-3.5 text-[#475569] transition-transform ${open ? 'rotate-90' : ''}`} />
          </button>
          <input type="checkbox" checked={count === node.files.length} disabled={disabled} aria-label={`All files in ${node.path}`}
            ref={el => { if (el) el.indeterminate = count > 0 && count < node.files.length }}
            onChange={() => onChange(node.files, count < node.files.length)} className="shrink-0 accent-[#059669]" />
          <button type="button" aria-expanded={open} title={node.path} onClick={() => setToggled(t => ({ ...t, [node.path]: !open }))}
            className="flex items-center gap-2 flex-1 min-w-0 py-1 text-left cursor-pointer">
            <FolderIcon className="w-3.5 h-3.5 shrink-0 text-[#B45309]" />
            <span className="truncate flex-1 font-semibold text-[#0B1F3A]">{node.name}</span>
            <span className="shrink-0 text-[10px] text-[#64748B]">{count}/{node.files.length}</span>
          </button>
        </div>
        {open && <ul>{node.children.map(child => renderNode(child, depth + 1))}</ul>}
      </li>
    )
  }

  return <ul aria-label="Files to audit" className="font-mono text-xs">{tree.map(node => renderNode(node, 0))}</ul>
}
