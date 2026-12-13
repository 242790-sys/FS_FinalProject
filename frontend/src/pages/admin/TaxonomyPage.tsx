import { Plus } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from '../../api/categories';
import { getErrorCode, getErrorMessage, getFieldErrors } from '../../api/errors';
import { deleteTag, listPopularTags, renameTag, searchTags } from '../../api/tags';
import { RightRailContent } from '../../components/layout/RightRail';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { FormError, Input, TextArea } from '../../components/ui/Field';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageLoader } from '../../components/ui/Spinner';
import { useToast } from '../../components/ui/toast-context';
import { useDebounce } from '../../hooks/useDebounce';
import { plural } from '../../lib/articles';
import type { Category, TagRef } from '../../types';
import './TaxonomyPage.css';

const CATEGORY_IN_USE_MESSAGE =
  'This category still has articles, so it can’t be deleted. Move those articles to another category first.';

interface CategoryForm {
  name: string;
  description: string;
  aiLabel: string;
}

const EMPTY: CategoryForm = { name: '', description: '', aiLabel: '' };

/** `/admin/taxonomy` — categories (with AI label mapping) and tags (docs/07 §4.4). */
export default function TaxonomyPage() {
  return (
    <div className="page">
      <title>Categories & tags · Sonder</title>
      <div className="page-header">
        <div>
          <h1>Categories & tags</h1>
          <p>Manage the categories writers choose from and clean up tags.</p>
        </div>
      </div>
      <RightRailContent>
        <section className="rail-section">
          <h2>AI labels</h2>
          <p>
            The AI label links a category to the label the suggestion model predicts (for example
            “tech”). Leave it empty if the model has no matching label.
          </p>
        </section>
        <section className="rail-section">
          <h2>Deleting</h2>
          <ul>
            <li>A category can only be deleted when no articles use it.</li>
            <li>Deleting a tag removes it from every article. Saved versions keep the name.</li>
          </ul>
        </section>
      </RightRailContent>
      <CategoriesSection />
      <TagsSection />
    </div>
  );
}

// ── Categories ───────────────────────────────────────────────────────────────

function CategoriesSection() {
  const toast = useToast();
  const [rows, setRows] = useState<Category[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const [form, setForm] = useState<CategoryForm>(EMPTY);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  const [pendingDelete, setPendingDelete] = useState<Category | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listCategories()
      .then((c) => {
        if (cancelled) return;
        setRows(c);
        setLoadError(null);
      })
      .catch((err) => {
        if (!cancelled)
          setLoadError(getErrorMessage(err, "Couldn't load categories. Try again in a moment."));
      });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  useEffect(() => {
    if (editing) nameRef.current?.focus();
  }, [editing]);

  function startEdit(target: Category | 'new') {
    setEditing(target);
    setFormErrors({});
    setFormError(null);
    setForm(
      target === 'new'
        ? EMPTY
        : {
            name: target.name,
            description: target.description ?? '',
            aiLabel: target.aiLabel ?? '',
          },
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const name = form.name.trim();
    if (!name) {
      setFormErrors({ name: 'Enter a category name.' });
      nameRef.current?.focus();
      return;
    }
    const input = {
      name,
      description: form.description.trim() || null,
      aiLabel: form.aiLabel.trim() || null,
    };
    setSaving(true);
    setFormError(null);
    try {
      if (editing === 'new') {
        const created = await createCategory(input);
        setRows((r) => [...(r ?? []), created]);
        toast(`Category “${created.name}” added`);
      } else {
        const updated = await updateCategory(editing.id, input);
        setRows((r) => r?.map((c) => (c.id === updated.id ? updated : c)) ?? null);
        toast(`Category “${updated.name}” saved`);
      }
      setEditing(null);
    } catch (err) {
      setFormErrors(getFieldErrors(err));
      setFormError(getErrorMessage(err, "Couldn't save the category. Try again."));
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteCategory(pendingDelete.id);
      setRows((r) => r?.filter((c) => c.id !== pendingDelete.id) ?? null);
      toast(`Category “${pendingDelete.name}” deleted`);
      setPendingDelete(null);
    } catch (err) {
      setDeleteError(
        getErrorCode(err) === 'CATEGORY_IN_USE'
          ? CATEGORY_IN_USE_MESSAGE
          : getErrorMessage(err, "Couldn't delete the category. Try again."),
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="form-section taxonomy-section" aria-labelledby="categories-heading">
      <div className="section-header">
        <h2 id="categories-heading">Categories</h2>
        {editing !== 'new' && (
          <Button
            size="sm"
            variant="primary"
            icon={<Plus size={16} aria-hidden="true" />}
            onClick={() => startEdit('new')}
          >
            Add category
          </Button>
        )}
      </div>

      {editing && (
        <form
          className="taxonomy-form"
          onSubmit={submit}
          noValidate
          aria-labelledby="category-form-heading"
        >
          <h3 id="category-form-heading">
            {editing === 'new' ? 'New category' : `Edit “${editing.name}”`}
          </h3>
          {formError && <FormError>{formError}</FormError>}
          <Input
            ref={nameRef}
            label="Name"
            value={form.name}
            maxLength={60}
            error={formErrors.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          />
          <TextArea
            label="Description"
            rows={2}
            value={form.description}
            maxLength={300}
            hint="Optional. Shown on the category page."
            error={formErrors.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />
          <Input
            label="AI label"
            value={form.aiLabel}
            maxLength={60}
            hint="Optional. The model label this category maps to, e.g. “tech”."
            error={formErrors.aiLabel}
            onChange={(e) => setForm((f) => ({ ...f, aiLabel: e.target.value }))}
          />
          <div className="form-actions">
            <Button type="submit" variant="primary" busy={saving}>
              {editing === 'new' ? 'Add category' : 'Save category'}
            </Button>
            <Button onClick={() => setEditing(null)} disabled={saving}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {loadError && (
        <div className="table-state">
          <FormError>{loadError}</FormError>
          <Button className="retry-button" onClick={() => setReload((n) => n + 1)}>
            Try again
          </Button>
        </div>
      )}
      {!loadError && rows === null && <PageLoader label="Loading categories…" />}
      {!loadError && rows?.length === 0 && (
        <EmptyState message="No categories yet. Add the first one so writers can file their stories." />
      )}
      {!loadError && rows && rows.length > 0 && (
        <table className="data-table">
          <caption className="visually-hidden">Categories</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">AI label</th>
              <th scope="col">Articles</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id}>
                <td data-label="Name">
                  <div>
                    <div className="cell-primary">{c.name}</div>
                    <div className="cell-sub">/{c.slug}</div>
                    {c.description && <div className="cell-sub">{c.description}</div>}
                  </div>
                </td>
                <td data-label="AI label">{c.aiLabel || <span className="muted">None</span>}</td>
                <td data-label="Articles">{c.articleCount}</td>
                <td data-label="Actions">
                  <div className="row-actions">
                    <Button size="sm" aria-label={`Edit ${c.name}`} onClick={() => startEdit(c)}>
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      aria-label={`Delete ${c.name}`}
                      onClick={() => {
                        setDeleteError(null);
                        setPendingDelete(c);
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        title="Delete category?"
        confirmLabel="Delete category"
        onConfirm={confirmDelete}
        onCancel={() => !deleting && setPendingDelete(null)}
        busy={deleting}
        error={deleteError}
      >
        <p>“{pendingDelete?.name}” will be removed. Writers won't be able to choose it any more.</p>
      </ConfirmDialog>
    </section>
  );
}

// ── Tags ─────────────────────────────────────────────────────────────────────

interface TagRow extends TagRef {
  count?: number;
}

function TagsSection() {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const q = useDebounce(search.trim(), 250);
  const [rows, setRows] = useState<TagRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const [renaming, setRenaming] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [savingRename, setSavingRename] = useState(false);

  const [pendingDelete, setPendingDelete] = useState<TagRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load: Promise<TagRow[]> = q ? searchTags(q) : listPopularTags();
    load
      .then((t) => {
        if (cancelled) return;
        setRows(t);
        setLoadError(null);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(getErrorMessage(err, "Couldn't load tags. Try again."));
      });
    return () => {
      cancelled = true;
    };
  }, [q, reload]);

  async function saveRename(e: FormEvent, tag: TagRow) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) {
      setRenameError('Enter a tag name.');
      return;
    }
    setSavingRename(true);
    setRenameError(null);
    try {
      const updated = await renameTag(tag.id, name);
      setRows((r) => r?.map((t) => (t.id === tag.id ? { ...t, ...updated } : t)) ?? null);
      toast(`Tag renamed to “${updated.name}”`);
      setRenaming(null);
    } catch (err) {
      setRenameError(getErrorMessage(err, "Couldn't rename the tag. Try again."));
    } finally {
      setSavingRename(false);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteTag(pendingDelete.id);
      setRows((r) => r?.filter((t) => t.id !== pendingDelete.id) ?? null);
      toast(`Tag “${pendingDelete.name}” deleted`);
      setPendingDelete(null);
    } catch (err) {
      setDeleteError(getErrorMessage(err, "Couldn't delete the tag. Try again."));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="form-section taxonomy-section" aria-labelledby="tags-heading">
      <div className="section-header">
        <h2 id="tags-heading">Tags</h2>
      </div>
      <div className="taxonomy-search" role="search" aria-label="Find tags">
        <Input
          label="Find a tag"
          type="search"
          value={search}
          placeholder="Start typing a tag name"
          hint={q ? 'Showing up to 20 matches.' : 'Showing the most used tags.'}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {loadError && (
        <div className="table-state">
          <FormError>{loadError}</FormError>
          <Button className="retry-button" onClick={() => setReload((n) => n + 1)}>
            Try again
          </Button>
        </div>
      )}
      {!loadError && rows === null && <PageLoader label="Loading tags…" />}
      {!loadError && rows?.length === 0 && (
        <EmptyState
          message={
            q ? `No tags match “${q}”.` : 'No tags yet. Writers create them when they tag stories.'
          }
        />
      )}
      {!loadError && rows && rows.length > 0 && (
        <table className="data-table">
          <caption className="visually-hidden">Tags</caption>
          <thead>
            <tr>
              <th scope="col">Tag</th>
              <th scope="col">Used in</th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id}>
                <td data-label="Tag">
                  {renaming === t.id ? (
                    <form className="inline-rename" onSubmit={(e) => saveRename(e, t)} noValidate>
                      <Input
                        label={`New name for ${t.name}`}
                        hideLabel
                        value={newName}
                        maxLength={40}
                        autoFocus
                        error={renameError ?? undefined}
                        onChange={(e) => setNewName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setRenaming(null);
                        }}
                      />
                      <div className="row-actions">
                        <Button size="sm" type="submit" variant="primary" busy={savingRename}>
                          Save
                        </Button>
                        <Button size="sm" onClick={() => setRenaming(null)} disabled={savingRename}>
                          Cancel
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <div>
                      <div className="cell-primary">{t.name}</div>
                      <div className="cell-sub">/{t.slug}</div>
                    </div>
                  )}
                </td>
                <td data-label="Used in">
                  {t.count === undefined ? (
                    <span className="muted">—</span>
                  ) : (
                    plural(t.count, 'article')
                  )}
                </td>
                <td data-label="Actions">
                  {renaming !== t.id && (
                    <div className="row-actions">
                      <Button
                        size="sm"
                        aria-label={`Rename ${t.name}`}
                        onClick={() => {
                          setRenaming(t.id);
                          setNewName(t.name);
                          setRenameError(null);
                        }}
                      >
                        Rename
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        aria-label={`Delete ${t.name}`}
                        onClick={() => {
                          setDeleteError(null);
                          setPendingDelete(t);
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <ConfirmDialog
        open={!!pendingDelete}
        title="Delete tag?"
        confirmLabel="Delete tag"
        onConfirm={confirmDelete}
        onCancel={() => !deleting && setPendingDelete(null)}
        busy={deleting}
        error={deleteError}
      >
        <p>
          “{pendingDelete?.name}” will be removed from{' '}
          {pendingDelete?.count !== undefined
            ? plural(pendingDelete.count, 'article')
            : 'every article that uses it'}
          . Saved versions keep the tag name.
        </p>
      </ConfirmDialog>
    </section>
  );
}
