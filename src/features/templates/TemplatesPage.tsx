import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Library, Plus, Star, StarOff, Trash2 } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Textarea } from '@/components/ui/Field';
import { Dialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/feedback/EmptyState';
import { useToast } from '@/components/feedback/ToastProvider';
import type { PromptTemplate } from '@/core/storage/database';
import {
  TEMPLATE_CATEGORIES,
  deleteTemplate,
  duplicateTemplate,
  listTemplates,
  saveTemplate,
  toggleFavorite,
} from '@/core/storage/repositories/templates';
import { cx } from '@/lib/cx';

interface DraftTemplate {
  id: string | null;
  name: string;
  category: string;
  description: string;
  system: string;
  prompt: string;
}

const EMPTY: DraftTemplate = {
  id: null,
  name: '',
  category: 'Writing',
  description: '',
  system: '',
  prompt: '',
};

export default function TemplatesPage() {
  const toast = useToast();
  const [templates, setTemplates] = useState<PromptTemplate[]>([]);
  const [category, setCategory] = useState<string>('All');
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  const [draft, setDraft] = useState<DraftTemplate | null>(null);
  const [detail, setDetail] = useState<PromptTemplate | null>(null);

  const refresh = useCallback(async () => {
    setTemplates(await listTemplates());
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const visible = useMemo(() => {
    return templates.filter((template) => {
      if (favouritesOnly && !template.isFavorite) return false;
      if (category !== 'All' && template.category !== category) return false;
      return true;
    });
  }, [templates, category, favouritesOnly]);

  const categories = useMemo(
    () => ['All', ...new Set(templates.map((template) => template.category))],
    [templates],
  );

  const save = async () => {
    if (!draft) return;
    if (!draft.name.trim() || !draft.prompt.trim()) {
      toast.error('Name and prompt are required');
      return;
    }

    const existing = draft.id ? templates.find((template) => template.id === draft.id) : undefined;
    const record: PromptTemplate = {
      id: draft.id ?? crypto.randomUUID(),
      name: draft.name.trim(),
      category: draft.category,
      description: draft.description.trim(),
      system: draft.system.trim(),
      prompt: draft.prompt.trim(),
      isFavorite: existing?.isFavorite ?? false,
      builtIn: existing?.builtIn ?? false,
      createdAt: existing?.createdAt ?? Date.now(),
    };

    await saveTemplate(record);
    await refresh();
    setDraft(null);
    toast.success(existing ? 'Template updated' : 'Template created');
  };

  const remove = async (id: string) => {
    const target = templates.find((template) => template.id === id);
    if (target?.builtIn) {
      toast.info('Built-in templates cannot be deleted', 'Duplicate it and edit the copy instead.');
      return;
    }
    await deleteTemplate(id);
    await refresh();
    setDetail(null);
    toast.success('Template deleted');
  };

  const insertIntoClipboard = async (template: PromptTemplate) => {
    try {
      await navigator.clipboard.writeText(template.prompt);
      toast.success('Prompt copied', 'Paste it into Writing Studio or a document workspace.');
    } catch {
      toast.error('Clipboard blocked');
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-5 lg:p-8">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Templates</p>
          <h1 className="mt-1.5 text-[1.9rem]">Prompt library</h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--color-ink-muted)]">
            Reusable prompts stored locally. Ten are built in; yours sit alongside them.
          </p>
        </div>
        <Button
          variant="primary"
          leadingIcon={<Plus className="size-4" aria-hidden />}
          onClick={() => setDraft({ ...EMPTY })}
        >
          New template
        </Button>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        {categories.map((entry) => (
          <button
            key={entry}
            type="button"
            onClick={() => setCategory(entry)}
            className={cx(
              'rounded-full border px-2.5 py-1 text-[0.75rem]',
              entry === category
                ? 'border-[var(--color-pine)] bg-[var(--color-pine-soft)] font-medium text-[var(--color-pine-strong)]'
                : 'border-[var(--color-line)] text-[var(--color-ink-soft)]',
            )}
          >
            {entry}
          </button>
        ))}
        <label className="ml-auto flex items-center gap-1.5 text-[0.75rem] text-[var(--color-ink-soft)]">
          <input
            type="checkbox"
            checked={favouritesOnly}
            onChange={(event) => setFavouritesOnly(event.target.checked)}
            className="size-3.5 accent-[var(--color-pine)]"
          />
          Favourites only
        </label>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={<Library className="size-4" aria-hidden />}
          title="No templates match"
          description="Clear the filters, or create a template."
          action={
            <Button variant="secondary" size="sm" onClick={() => setDraft({ ...EMPTY })}>
              New template
            </Button>
          }
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((template) => (
            <Card key={template.id} className="flex flex-col p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[0.875rem] font-medium">{template.name}</p>
                  <p className="mt-0.5 line-clamp-2 text-[0.75rem] text-[var(--color-ink-muted)]">
                    {template.description}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={template.isFavorite ? 'Remove from favourites' : 'Add to favourites'}
                  onClick={async () => {
                    await toggleFavorite(template.id);
                    await refresh();
                  }}
                  className="rounded p-1 text-[var(--color-ink-muted)] hover:text-[var(--color-amber)]"
                >
                  {template.isFavorite ? (
                    <Star className="size-3.5 fill-current" aria-hidden />
                  ) : (
                    <StarOff className="size-3.5" aria-hidden />
                  )}
                </button>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <Badge tone="neutral">{template.category}</Badge>
                {template.builtIn ? <Badge tone="muted">built-in</Badge> : null}
              </div>

              <div className="mt-auto flex items-center gap-1 pt-3">
                <Button variant="secondary" size="sm" onClick={() => setDetail(template)}>
                  View
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Copy prompt from ${template.name}`}
                  onClick={() => void insertIntoClipboard(template)}
                >
                  <Copy className="size-3.5" aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Duplicate ${template.name}`}
                  onClick={async () => {
                    await duplicateTemplate(template.id);
                    await refresh();
                    toast.success('Duplicated');
                  }}
                >
                  Duplicate
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={draft !== null}
        onClose={() => setDraft(null)}
        title={draft?.id ? 'Edit template' : 'New template'}
        description="Stored in this browser. Built-in templates can be duplicated instead of edited."
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDraft(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void save()}>
              Save template
            </Button>
          </>
        }
      >
        {draft ? (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-[0.75rem]">
                <span className="font-medium">Name</span>
                <input
                  value={draft.name}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                  className="h-9 rounded-[var(--radius-sm)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] px-2 text-[0.8125rem]"
                />
              </label>
              <label className="flex flex-col gap-1 text-[0.75rem]">
                <span className="font-medium">Category</span>
                <select
                  value={draft.category}
                  onChange={(event) => setDraft({ ...draft, category: event.target.value })}
                  className="h-9 rounded-[var(--radius-sm)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] px-2 text-[0.8125rem]"
                >
                  {TEMPLATE_CATEGORIES.map((entry) => (
                    <option key={entry} value={entry}>
                      {entry}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1 text-[0.75rem]">
              <span className="font-medium">Description</span>
              <input
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                className="h-9 rounded-[var(--radius-sm)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] px-2 text-[0.8125rem]"
              />
            </label>

            <label className="flex flex-col gap-1 text-[0.75rem]">
              <span className="font-medium">System instruction (optional)</span>
              <Textarea
                value={draft.system}
                onChange={(event) => setDraft({ ...draft, system: event.target.value })}
                rows={3}
                className="min-h-16"
              />
            </label>

            <label className="flex flex-col gap-1 text-[0.75rem]">
              <span className="font-medium">Prompt</span>
              <Textarea
                value={draft.prompt}
                onChange={(event) => setDraft({ ...draft, prompt: event.target.value })}
                rows={8}
                className="min-h-40 font-mono text-[0.8125rem]"
              />
            </label>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={detail !== null}
        onClose={() => setDetail(null)}
        title={detail?.name ?? ''}
        description={detail?.description}
        size="lg"
        footer={
          detail ? (
            <>
              <Button
                variant="ghost"
                className="text-[var(--color-danger)]"
                leadingIcon={<Trash2 className="size-3.5" aria-hidden />}
                onClick={() => void remove(detail.id)}
              >
                Delete
              </Button>
              {!detail.builtIn ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setDraft({
                      id: detail.id,
                      name: detail.name,
                      category: detail.category,
                      description: detail.description,
                      system: detail.system,
                      prompt: detail.prompt,
                    });
                    setDetail(null);
                  }}
                >
                  Edit
                </Button>
              ) : null}
              <Button
                variant="primary"
                onClick={async () => {
                  await duplicateTemplate(detail.id);
                  await refresh();
                  setDetail(null);
                  toast.success('Duplicated for editing');
                }}
              >
                Duplicate &amp; customise
              </Button>
            </>
          ) : null
        }
      >
        {detail ? (
          <div className="space-y-3">
            <div>
              <p className="eyebrow">System</p>
              <p className="mt-1 whitespace-pre-wrap text-[0.8125rem] text-[var(--color-ink-soft)]">
                {detail.system || 'None'}
              </p>
            </div>
            <div>
              <p className="eyebrow">Prompt</p>
              <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--color-line)] bg-[var(--color-paper)] p-2.5 font-mono text-[0.75rem]">
                {detail.prompt}
              </pre>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
