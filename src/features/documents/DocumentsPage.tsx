import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  FileText,
  Loader2,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { TextInput } from '@/components/ui/Field';
import { EmptyState } from '@/components/feedback/EmptyState';
import { Dialog } from '@/components/ui/Dialog';
import { useToast } from '@/components/feedback/ToastProvider';
import { ACCEPTED_EXTENSIONS, validateFile } from '@/core/documents/validate';
import { extractDocument, fingerprintFile } from '@/core/documents/extraction-service';
import { findByFingerprint, listDocuments, saveDocument, deleteDocument } from '@/core/storage/repositories/documents';
import { formatBytes, formatRelativeTime } from '@/lib/format';
import { cx } from '@/lib/cx';
import type { StoredDocument } from '@/core/types';

interface PendingImport {
  file: File;
  progress: string;
}

export default function DocumentsPage() {
  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'recent' | 'name' | 'size'>('recent');
  const [importing, setImporting] = useState<PendingImport | null>(null);
  const [dragging, setDragging] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<StoredDocument | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const refresh = useCallback(async () => {
    const result = await listDocuments();
    setDocuments(result.rows);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const importFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (!list.length) return;

      for (const file of list) {
        setImporting({ file, progress: 'Validating file' });

        const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
        const validation = validateFile(file, header);

        if (!validation.ok || !validation.kind) {
          toast.error('Import rejected', validation.error);
          setImporting(null);
          continue;
        }

        const fingerprint = await fingerprintFile(file);
        const existing = await findByFingerprint(fingerprint);
        if (existing) {
          toast.info('Already in your library', `${file.name} was imported ${formatRelativeTime(existing.addedAt)}.`);
          setImporting(null);
          continue;
        }

        try {
          const { document, durationMs } = await extractDocument(file, validation.kind, (progress) =>
            setImporting({ file, progress: progress.stage }),
          );

          if (document.characterCount === 0) {
            throw new Error('No readable text was found in this file.');
          }

          await saveDocument({
            id: crypto.randomUUID(),
            name: file.name,
            kind: validation.kind,
            sizeBytes: file.size,
            fingerprint,
            pages: document.pages,
            text: document.text,
            characterCount: document.characterCount,
            wordCount: document.wordCount,
            pageCount: document.pageCount,
            warnings: document.warnings,
          });

          toast.success('Imported', `${file.name} · ${document.wordCount.toLocaleString()} words in ${(durationMs / 1000).toFixed(1)} s`);
          await refresh();
        } catch (error) {
          toast.error(
            'Could not read that file',
            error instanceof Error ? error.message : 'The extraction worker failed.',
          );
        } finally {
          setImporting(null);
        }
      }
    },
    [refresh, toast],
  );

  const onDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragging(false);
      if (event.dataTransfer.files?.length) void importFiles(event.dataTransfer.files);
    },
    [importFiles],
  );

  const visible = documents
    .filter((doc) => doc.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => {
      if (sort === 'name') return a.name.localeCompare(b.name);
      if (sort === 'size') return b.characterCount - a.characterCount;
      return b.addedAt - a.addedAt;
    });

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    await deleteDocument(pendingDelete.id);
    setPendingDelete(null);
    await refresh();
    toast.success('Deleted', 'The document and its saved summaries were removed from this browser.');
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-5 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Documents</p>
          <h1 className="mt-1.5 text-[1.9rem]">Library</h1>
          <p className="mt-1 text-sm text-[var(--color-ink-muted)]">
            Extraction runs in a worker. Files never leave the device.
          </p>
        </div>
        <Button
          variant="primary"
          leadingIcon={<Plus className="size-4" aria-hidden />}
          onClick={() => inputRef.current?.click()}
          isLoading={importing !== null}
        >
          Import files
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_EXTENSIONS}
          multiple
          className="sr-only"
          aria-label="Import documents"
          onChange={(event) => {
            if (event.target.files) void importFiles(event.target.files);
            event.target.value = '';
          }}
        />
      </header>

      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cx(
          'rounded-[var(--radius-lg)] border border-dashed p-6 transition-colors',
          dragging
            ? 'border-[var(--color-pine)] bg-[var(--color-pine-soft)]'
            : 'border-[var(--color-line-strong)] bg-[var(--color-paper-raised)]',
        )}
      >
        <div className="flex flex-col items-center gap-2 text-center">
          <Upload className="size-5 text-[var(--color-ink-muted)]" aria-hidden />
          <p className="text-sm font-medium">Drop files here, or use Import files</p>
          <p className="max-w-md text-[0.75rem] text-[var(--color-ink-muted)]">
            PDF, DOCX, TXT, MD and CSV up to 40 MB. Scanned PDFs without a text layer are reported, not OCR'd.
          </p>
        </div>
      </div>

      {importing ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-3 rounded-[var(--radius-md)] border border-[var(--color-line)] bg-[var(--color-paper-raised)] px-4 py-3"
        >
          <Loader2 className="size-4 animate-spin text-[var(--color-pine)]" aria-hidden />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{importing.file.name}</p>
            <p className="text-[0.75rem] text-[var(--color-ink-muted)]">
              {importing.progress} · {formatBytes(importing.file.size)}
            </p>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--color-ink-muted)]" aria-hidden />
          <TextInput
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by file name"
            aria-label="Search documents"
            className="pl-8"
          />
        </div>
        <label className="flex items-center gap-2 text-[0.75rem] text-[var(--color-ink-muted)]">
          Sort
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value as typeof sort)}
            className="h-9 rounded-[var(--radius-sm)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] px-2 text-[0.8125rem] text-[var(--color-ink)]"
          >
            <option value="recent">Newest</option>
            <option value="name">Name</option>
            <option value="size">Largest</option>
          </select>
        </label>
      </div>

      {loading ? (
        <p className="py-10 text-center text-sm text-[var(--color-ink-muted)]">Loading local library…</p>
      ) : visible.length === 0 ? (
        <EmptyState
          icon={<FileText className="size-4" aria-hidden />}
          title={query ? 'No matches' : 'Nothing imported yet'}
          description={
            query
              ? `No documents match “${query}”.`
              : 'Import a report, notes or a paper. The text is extracted locally and stored in IndexedDB.'
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <table className="w-full text-sm">
            <caption className="sr-only">Imported documents</caption>
            <thead>
              <tr className="border-b border-[var(--color-line)] text-left text-[0.6875rem] uppercase tracking-wide text-[var(--color-ink-muted)]">
                <th scope="col" className="px-4 py-2.5 font-medium">Name</th>
                <th scope="col" className="hidden px-4 py-2.5 font-medium sm:table-cell">Type</th>
                <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">Words</th>
                <th scope="col" className="hidden px-4 py-2.5 font-medium lg:table-cell">Added</th>
                <th scope="col" className="px-4 py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-line)]">
              {visible.map((doc) => (
                <tr key={doc.id} className="group">
                  <td className="max-w-0 px-4 py-2.5">
                    <Link to={`/app/documents/${doc.id}`} className="block truncate font-medium hover:underline">
                      {doc.name}
                    </Link>
                    {doc.warnings.length > 0 ? (
                      <span className="mt-0.5 inline-flex items-center gap-1 text-[0.6875rem] text-[var(--color-amber)]">
                        <AlertTriangle className="size-3" aria-hidden />
                        {doc.warnings.length} extraction warning{doc.warnings.length === 1 ? '' : 's'}
                      </span>
                    ) : null}
                  </td>
                  <td className="hidden px-4 py-2.5 sm:table-cell">
                    <Badge tone="neutral">{doc.kind.toUpperCase()}</Badge>
                  </td>
                  <td className="hidden px-4 py-2.5 font-mono text-[0.75rem] text-[var(--color-ink-muted)] md:table-cell">
                    {doc.wordCount.toLocaleString()}
                  </td>
                  <td className="hidden px-4 py-2.5 text-[0.75rem] text-[var(--color-ink-muted)] lg:table-cell">
                    {formatRelativeTime(doc.addedAt)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => setPendingDelete(doc)}
                      className="rounded p-1.5 text-[var(--color-ink-muted)] opacity-0 transition-opacity hover:bg-[var(--color-danger-soft)] hover:text-[var(--color-danger)] focus-visible:opacity-100 group-hover:opacity-100"
                      aria-label={`Delete ${doc.name}`}
                    >
                      <Trash2 className="size-3.5" aria-hidden />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Dialog
        open={pendingDelete !== null}
        onClose={() => setPendingDelete(null)}
        title="Delete this document?"
        description="The extracted text and every summary saved from it will be removed from this browser. This cannot be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setPendingDelete(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void confirmDelete()}>
              Delete permanently
            </Button>
          </>
        }
      >
        <p className="text-sm">{pendingDelete?.name}</p>
      </Dialog>
    </div>
  );
}
