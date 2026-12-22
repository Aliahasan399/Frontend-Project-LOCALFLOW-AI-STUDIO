import { useCallback, useEffect, useState } from 'react';
import { Download, HardDrive, ShieldCheck, Trash2, Database, Lock } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { useToast } from '@/components/feedback/ToastProvider';
import { countDocuments, storedDocumentBytes } from '@/core/storage/repositories/documents';
import { countSummaries, deleteAllSummaries } from '@/core/storage/repositories/summaries';
import { totalModelCacheBytes, purgeModelCache } from '@/core/ai/model-cache';
import { MODEL_REGISTRY } from '@/core/ai/model-registry/models';
import { getDatabase } from '@/core/storage/database';
import { formatBytes } from '@/lib/format';

export default function PrivacyPage() {
  const toast = useToast();
  const [stats, setStats] = useState<{
    documents: number;
    documentBytes: number;
    summaries: number;
    modelBytes: number | null;
    persisted: boolean;
  } | null>(null);
  const [confirm, setConfirm] = useState<'summaries' | 'models' | 'everything' | null>(null);

  const refresh = useCallback(async () => {
    const [documents, documentBytes, summaries, modelBytes, persisted] = await Promise.all([
      countDocuments(),
      storedDocumentBytes(),
      countSummaries(),
      totalModelCacheBytes(),
      navigator.storage?.persisted?.().catch(() => false) ?? Promise.resolve(false),
    ]);

    setStats({ documents, documentBytes, summaries, modelBytes, persisted });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const clearSummaries = async () => {
    const removed = await deleteAllSummaries();
    setConfirm(null);
    await refresh();
    toast.success(`${removed} summaries deleted`);
  };

  const clearModels = async () => {
    let removed = 0;
    for (const model of MODEL_REGISTRY) removed += await purgeModelCache(model.id);
    setConfirm(null);
    await refresh();
    toast.success('Model cache cleared', `${removed} cached files removed. The next run downloads again.`);
  };

  const clearEverything = async () => {
    const db = getDatabase();
    await db.transaction('rw', db.documents, db.summaries, async () => {
      await db.documents.clear();
      await db.summaries.clear();
    });
    for (const model of MODEL_REGISTRY) await purgeModelCache(model.id);
    localStorage.clear();
    setConfirm(null);
    await refresh();
    toast.success('Local data cleared', 'Documents, summaries, model cache and preferences were removed.');
  };

  const exportData = async () => {
    const db = getDatabase();
    const [documents, summaries] = await Promise.all([db.documents.toArray(), db.summaries.toArray()]);
    const payload = {
      exportedAt: new Date().toISOString(),
      note: 'LocalFlow backup. Model weights are not included.',
      documents,
      summaries,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `localflow-backup-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success('Backup exported', 'Model weights are not part of the backup.');
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-5 lg:p-8">
      <header>
        <p className="eyebrow">Privacy</p>
        <h1 className="mt-1.5 text-[1.9rem]">Local data centre</h1>
        <p className="mt-1 max-w-2xl text-sm text-[var(--color-ink-muted)]">
          Everything below lives in this browser profile. Clearing site data will remove it permanently.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={Database} label="Documents" value={stats ? String(stats.documents) : '…'} sub={stats ? formatBytes(stats.documentBytes) : ''} />
        <Stat icon={HardDrive} label="Saved results" value={stats ? String(stats.summaries) : '…'} sub="Summaries on this device" />
        <Stat
          icon={Lock}
          label="Model cache"
          value={stats?.modelBytes === null ? 'Unavailable' : stats ? formatBytes(stats.modelBytes) : '…'}
          sub="Browser-managed HTTP cache"
        />
        <Stat
          icon={ShieldCheck}
          label="Persistent storage"
          value={stats?.persisted ? 'Granted' : 'Not granted'}
          sub="Prevents eviction under pressure"
        />
      </div>

      <Card>
        <CardHeader title="What the network is used for" eyebrow="Boundary" />
        <div className="space-y-3 p-4 text-[0.8125rem] leading-relaxed text-[var(--color-ink-soft)]">
          <p>
            <strong className="text-[var(--color-ink)]">Permitted:</strong> static application assets on first
            load, and model weight files when you approve a download. Nothing else.
          </p>
          <p>
            <strong className="text-[var(--color-ink)]">Never sent:</strong> document text, extracted text,
            prompts, embeddings, summaries or chat history.
          </p>
          <p>
            There is no analytics script, no error-reporting service, no account system and no application
            server. Requests can be inspected in DevTools → Network while summarising; only model asset
            requests to <code className="font-mono text-[0.75rem]">huggingface.co</code> should appear.
          </p>
          <p className="text-[0.75rem] text-[var(--color-ink-muted)]">
            Limits: browser extensions and a compromised device sit outside this application's control.
            IndexedDB is not encrypted at rest; anyone with access to this browser profile can read it.
          </p>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="flex flex-col p-4">
          <p className="eyebrow">Export</p>
          <p className="mt-1.5 text-[0.8125rem] text-[var(--color-ink-soft)]">
            Download documents and summaries as JSON. Model weights are not included.
          </p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-auto pt-0"
            leadingIcon={<Download className="size-3.5" aria-hidden />}
            onClick={() => void exportData()}
          >
            Export backup
          </Button>
        </Card>

        <Card className="flex flex-col p-4">
          <p className="eyebrow">Clear results</p>
          <p className="mt-1.5 text-[0.8125rem] text-[var(--color-ink-soft)]">
            Delete every saved summary while keeping the documents themselves.
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="mt-auto text-[var(--color-danger)]"
            leadingIcon={<Trash2 className="size-3.5" aria-hidden />}
            onClick={() => setConfirm('summaries')}
          >
            Delete all summaries
          </Button>
        </Card>

        <Card className="flex flex-col p-4">
          <p className="eyebrow">Clear model cache</p>
          <p className="mt-1.5 text-[0.8125rem] text-[var(--color-ink-soft)]">
            Remove downloaded model files. The next run downloads them again.
          </p>
          <Button
            variant="ghost"
            size="sm"
            className="mt-auto text-[var(--color-danger)]"
            leadingIcon={<Trash2 className="size-3.5" aria-hidden />}
            onClick={() => setConfirm('models')}
          >
            Delete cached models
          </Button>
        </Card>
      </div>

      <Card className="border-[var(--color-danger)] bg-[var(--color-danger-soft)] p-4">
        <p className="text-[0.8125rem] font-medium text-[var(--color-danger)]">Remove everything</p>
        <p className="mt-1 text-[0.8125rem] text-[var(--color-ink-soft)]">
          Deletes documents, summaries, cached models and preferences from this browser. There is no undo and
          no server copy.
        </p>
        <Button variant="danger" size="sm" className="mt-3" onClick={() => setConfirm('everything')}>
          Clear all LocalFlow data
        </Button>
      </Card>

      <Dialog
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={
          confirm === 'everything'
            ? 'Clear all LocalFlow data?'
            : confirm === 'models'
              ? 'Delete cached model files?'
              : 'Delete all summaries?'
        }
        description="This cannot be undone and there is no cloud copy."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (confirm === 'summaries') void clearSummaries();
                else if (confirm === 'models') void clearModels();
                else if (confirm === 'everything') void clearEverything();
              }}
            >
              Confirm
            </Button>
          </>
        }
      >
        <p className="text-[0.8125rem] text-[var(--color-ink-soft)]">
          {confirm === 'everything'
            ? 'Documents, summaries, model files and preferences will be removed.'
            : confirm === 'models'
              ? 'Model files will be removed. Documents and summaries stay.'
              : 'Saved summaries will be removed. Documents stay.'}
        </p>
      </Dialog>
    </div>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: typeof Database;
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--color-line)] bg-[var(--color-paper-raised)] p-4">
      <Icon className="size-4 text-[var(--color-ink-muted)]" aria-hidden />
      <p className="mt-2.5 text-[0.6875rem] uppercase tracking-wide text-[var(--color-ink-muted)]">{label}</p>
      <p className="mt-0.5 text-lg font-semibold">{value}</p>
      <p className="text-[0.6875rem] text-[var(--color-ink-muted)]">{sub}</p>
    </div>
  );
}
