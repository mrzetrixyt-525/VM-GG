import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  ChevronRight,
  Download,
  Edit3,
  File as FileIcon,
  FileArchive,
  FilePlus,
  Folder,
  FolderPlus,
  Home,
  Lock,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { api } from '../services/api';
import type { FileEntry } from '../types/vps';
import { formatBytes } from '../utils/vpsLogic';

export function FileManagerView() {
  const [currentPath, setCurrentPath] = useState('');
  const [rootDir, setRootDir] = useState('');
  const [items, setItems] = useState<FileEntry[]>([]);
  const [searchFilter, setSearchFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Modals
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [editorState, setEditorState] = useState<{ path: string; content: string; isNew: boolean } | null>(null);
  const [newFileName, setNewFileName] = useState('');
  const [chmodTarget, setChmodTarget] = useState<{ entry: FileEntry; mode: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FileEntry | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadDir = useCallback(async (targetPath: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listFiles(targetPath);
      setItems(res.items);
      setCurrentPath(res.currentPath);
      setRootDir(res.rootDir);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load directory');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDir('');
  }, [loadDir]);

  const handleUploadFiles = async (fileList: FileList | File[]) => {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.uploadFiles(currentPath, fileList);
      setNotice(`Uploaded ${res.count} file(s) to /${currentPath}`);
      await loadDir(currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await handleUploadFiles(e.dataTransfer.files);
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setError(null);
    try {
      const fullRel = currentPath ? `${currentPath}/${newFolderName.trim()}` : newFolderName.trim();
      await api.mkdir(fullRel);
      setNewFolderName('');
      setNewFolderOpen(false);
      await loadDir(currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create folder');
    }
  };

  const handleOpenFile = async (entry: FileEntry) => {
    setError(null);
    try {
      const res = await api.readFile(entry.path);
      setEditorState({ path: res.path, content: res.content, isNew: false });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open file');
    }
  };

  const handleSaveEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editorState) return;
    setError(null);
    try {
      const targetPath = editorState.isNew
        ? currentPath
          ? `${currentPath}/${newFileName.trim()}`
          : newFileName.trim()
        : editorState.path;
      if (!targetPath) {
        setError('Filename is required');
        return;
      }
      await api.writeFile(targetPath, editorState.content);
      setEditorState(null);
      setNewFileName('');
      setNotice(`Saved ${targetPath}`);
      await loadDir(currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const handleExtract = async (entry: FileEntry) => {
    setError(null);
    setNotice(null);
    try {
      const res = await api.extractArchive(entry.path);
      setNotice(`Extracted ${entry.name} into /${res.destination || ''}`);
      await loadDir(currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Extract failed');
    }
  };

  const handleCompress = async (entry: FileEntry) => {
    setError(null);
    setNotice(null);
    try {
      const res = await api.compressToZip(entry.path);
      setNotice(`Compressed ${entry.name} to /${res.archivePath}`);
      await loadDir(currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Compression failed');
    }
  };

  const handleChmodSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chmodTarget) return;
    setError(null);
    setNotice(null);
    try {
      await api.chmodFile(chmodTarget.entry.path, chmodTarget.mode.trim());
      setNotice(`Updated permissions on ${chmodTarget.entry.name} to ${chmodTarget.mode.trim()}`);
      setChmodTarget(null);
      await loadDir(currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'chmod failed');
    }
  };

  const handleDownload = async (entry: FileEntry) => {
    try {
      const blob = await api.downloadFileBlob(entry.path);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = entry.name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed');
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setError(null);
    try {
      await api.deleteFile(deleteTarget.path);
      setNotice(`Removed ${deleteTarget.name}`);
      setDeleteTarget(null);
      await loadDir(currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const pathSegments = currentPath ? currentPath.split('/').filter(Boolean) : [];
  const filteredItems = searchFilter.trim()
    ? items.filter((item) => item.name.toLowerCase().includes(searchFilter.trim().toLowerCase()))
    : items;

  return (
    <div
      className="space-y-4 relative"
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setDragActive(false);
      }}
      onDrop={handleDrop}
    >
      {/* Toolbar */}
      <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap text-xs">
            <button
              type="button"
              onClick={() => loadDir('')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#16151C] hover:bg-zinc-800 text-amber-400 cursor-pointer"
            >
              <Home className="w-3.5 h-3.5" />
              <span>root</span>
            </button>
            {pathSegments.map((seg, idx) => {
              const target = pathSegments.slice(0, idx + 1).join('/');
              return (
                <span key={target} className="inline-flex items-center gap-1">
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-600" />
                  <button
                    type="button"
                    onClick={() => loadDir(target)}
                    className="px-2 py-1 rounded-md hover:bg-zinc-800 text-zinc-200 cursor-pointer"
                  >
                    {seg}
                  </button>
                </span>
              );
            })}
          </div>
          <div className="text-[11px] text-zinc-500 font-mono mt-1 truncate">
            Mount: {rootDir || '/root'}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Filter files..."
              aria-label="Filter directory entries"
              className="bg-[#060609] border border-zinc-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-zinc-100 w-40 focus:outline-none focus:border-amber-400"
            />
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) handleUploadFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="px-3.5 py-2 bg-amber-400 hover:bg-amber-300 text-zinc-950 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span>{uploading ? 'Uploading...' : 'Upload'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setNewFileName('');
              setEditorState({ path: '', content: '', isNew: true });
            }}
            className="px-3 py-2 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <FilePlus className="w-3.5 h-3.5 text-amber-400" />
            <span>New File</span>
          </button>

          <button
            type="button"
            onClick={() => setNewFolderOpen(true)}
            className="px-3 py-2 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
            <span>New Folder</span>
          </button>

          <button
            type="button"
            onClick={() => loadDir(currentPath)}
            aria-label="Refresh files"
            className="p-2 bg-[#16151C] hover:bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-amber-300 rounded-lg cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {/* Drag and Drop Zone Hint */}
      <div
        className={`border border-dashed rounded-xl px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 transition-colors ${
          dragActive
            ? 'border-amber-400 bg-amber-500/10 text-amber-200'
            : 'border-zinc-800 bg-[#09090D] text-zinc-400'
        }`}
      >
        <span>
          Drag and drop files anywhere here to upload directly into /{currentPath || 'root'}.
        </span>
        <span className="text-zinc-500">Supports .zip / .tar.gz / .tar extraction · Zip compress · chmod</span>
      </div>

      {notice && (
        <div className="text-xs text-emerald-300 bg-emerald-950/30 border border-emerald-800/50 rounded-lg px-3.5 py-2">
          {notice}
        </div>
      )}
      {error && (
        <div className="text-xs text-red-300 bg-red-950/40 border border-red-900/60 rounded-lg px-3.5 py-2">
          {error}
        </div>
      )}

      {/* File Table */}
      <section className="bg-[#0E0E13] border border-zinc-800/80 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-zinc-800/80 bg-[#09090D] text-zinc-400">
                <th className="py-3 px-4 font-medium">Name</th>
                <th className="py-3 px-4 font-medium">Mode</th>
                <th className="py-3 px-4 font-medium text-right">Size</th>
                <th className="py-3 px-4 font-medium text-right">Modified</th>
                <th className="py-3 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-zinc-500">
                    Loading directory...
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-zinc-500">
                    {items.length === 0
                      ? 'Empty directory. Drop files here or create a new file/folder.'
                      : 'No files match the current filter.'}
                  </td>
                </tr>
              ) : (
                filteredItems.map((entry) => (
                  <tr key={entry.path} className="hover:bg-zinc-800/30 transition-colors">
                    <td className="py-2.5 px-4">
                      {entry.isDirectory ? (
                        <button
                          type="button"
                          onClick={() => loadDir(entry.path)}
                          className="inline-flex items-center gap-2 text-amber-300 hover:text-amber-200 font-medium cursor-pointer"
                        >
                          <Folder className="w-4 h-4 text-amber-400 shrink-0" />
                          <span>{entry.name}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOpenFile(entry)}
                          className="inline-flex items-center gap-2 text-zinc-200 hover:text-amber-200 cursor-pointer"
                        >
                          <FileIcon className="w-4 h-4 text-zinc-400 shrink-0" />
                          <span>{entry.name}</span>
                        </button>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-zinc-400">
                      <button
                        type="button"
                        onClick={() => setChmodTarget({ entry, mode: entry.mode })}
                        aria-label={`Change permissions for ${entry.name}`}
                        className="hover:text-amber-300 cursor-pointer underline decoration-zinc-700 underline-offset-2"
                      >
                        {entry.mode}
                      </button>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-zinc-300">
                      {entry.isDirectory ? '—' : formatBytes(entry.size)}
                    </td>
                    <td className="py-2.5 px-4 text-right tabular-nums text-zinc-400">
                      {new Date(entry.modifiedAt).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1 justify-end">
                        {entry.archiveType && (
                          <button
                            type="button"
                            onClick={() => handleExtract(entry)}
                            aria-label={`Extract ${entry.name}`}
                            className="px-2 py-1 rounded bg-amber-950/60 hover:bg-amber-900/60 border border-amber-700/60 text-amber-300 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Archive className="w-3 h-3" />
                            <span>Extract</span>
                          </button>
                        )}
                        {!entry.archiveType && (
                          <button
                            type="button"
                            onClick={() => handleCompress(entry)}
                            aria-label={`Compress ${entry.name} to zip`}
                            title="Compress to .zip"
                            className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 hover:text-amber-300 cursor-pointer"
                          >
                            <FileArchive className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setChmodTarget({ entry, mode: entry.mode })}
                          aria-label={`Permissions ${entry.name}`}
                          title="Permissions (chmod)"
                          className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 hover:text-amber-300 cursor-pointer"
                        >
                          <Lock className="w-3.5 h-3.5" />
                        </button>
                        {!entry.isDirectory && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOpenFile(entry)}
                              aria-label={`Edit ${entry.name}`}
                              className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 hover:text-amber-300 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownload(entry)}
                              aria-label={`Download ${entry.name}`}
                              className="p-1.5 rounded hover:bg-zinc-800 text-zinc-300 hover:text-amber-300 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(entry)}
                          aria-label={`Delete ${entry.name}`}
                          className="p-1.5 rounded hover:bg-red-950/60 text-zinc-400 hover:text-red-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* New Folder Modal */}
      {newFolderOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateFolder}
            className="w-full max-w-sm bg-[#0E0E13] border border-zinc-700 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-100">Create Folder</h3>
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="folder-name"
              autoFocus
              required
              className="w-full bg-[#060609] border border-zinc-800 rounded-lg px-3 py-2 text-sm text-zinc-100 focus:outline-none focus:border-amber-400"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewFolderOpen(false)}
                className="px-3 py-1.5 text-xs text-zinc-300 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-lg cursor-pointer"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Chmod Permissions Modal */}
      {chmodTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleChmodSubmit}
            className="w-full max-w-sm bg-[#0E0E13] border border-zinc-700 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-100">Permissions (chmod)</h3>
              <button
                type="button"
                onClick={() => setChmodTarget(null)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs font-mono text-zinc-300 truncate">{chmodTarget.entry.path}</div>
            <input
              type="text"
              value={chmodTarget.mode}
              onChange={(e) => setChmodTarget({ ...chmodTarget, mode: e.target.value })}
              placeholder="0755 or 644"
              required
              pattern="[0-7]{3,4}"
              className="w-full bg-[#060609] border border-zinc-800 rounded-lg px-3 py-2 text-sm font-mono text-zinc-100 focus:outline-none focus:border-amber-400"
            />
            <div className="flex items-center gap-2 text-xs">
              {['0755', '0644', '0600'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setChmodTarget({ ...chmodTarget, mode: preset })}
                  className="px-2.5 py-1 bg-[#16151C] hover:bg-zinc-800 border border-zinc-800 rounded font-mono text-amber-300 cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setChmodTarget(null)}
                className="px-3 py-1.5 text-xs text-zinc-300 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-lg cursor-pointer"
              >
                Apply Mode
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inline File Editor Modal */}
      {editorState && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditor}
            className="w-full max-w-3xl bg-[#0E0E13] border border-zinc-700 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-4">
              {editorState.isNew ? (
                <input
                  type="text"
                  value={newFileName}
                  onChange={(e) => setNewFileName(e.target.value)}
                  placeholder="filename.sh"
                  required
                  className="flex-1 bg-[#060609] border border-zinc-800 rounded-lg px-3 py-1.5 text-sm font-mono text-zinc-100 focus:outline-none focus:border-amber-400"
                />
              ) : (
                <div className="text-sm font-mono text-zinc-200 truncate">{editorState.path}</div>
              )}
              <button
                type="button"
                onClick={() => setEditorState(null)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              value={editorState.content}
              onChange={(e) => setEditorState({ ...editorState, content: e.target.value })}
              rows={16}
              className="w-full bg-[#060609] border border-zinc-800 rounded-lg p-3 font-mono text-xs text-zinc-200 focus:outline-none focus:border-amber-400"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditorState(null)}
                className="px-3 py-1.5 text-xs text-zinc-300 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-zinc-950 rounded-lg cursor-pointer"
              >
                Save File
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Explicit Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#0E0E13] border border-zinc-700 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-zinc-100">Confirm Removal</h3>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Permanently remove <span className="font-mono text-white">{deleteTarget.name}</span>?
              {deleteTarget.isDirectory ? ' All contents inside this folder will be deleted.' : ''}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3 py-1.5 text-xs text-zinc-300 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className="px-4 py-1.5 text-xs font-medium bg-red-600 hover:bg-red-500 text-white rounded-lg cursor-pointer"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
