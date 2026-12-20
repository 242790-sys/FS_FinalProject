import { useEffect, useRef, useState, type FormEvent } from 'react';
import { listCategories } from '../../api/categories';
import { getErrorMessage, getFieldErrors } from '../../api/errors';
import type { CommunityInput } from '../../types';
import { Button } from '../ui/Button';
import { FormError, Input, Select, TextArea } from '../ui/Field';
import { useLoad } from './useLoad';

const EMPTY: CommunityInput = { name: '', description: '', categoryId: '' };
const FIELDS = ['name', 'description', 'categoryId'] as const;

/** Name, description and topic, for a new community and for editing one. */
export function CommunityForm({
  initial = EMPTY,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: CommunityInput;
  submitLabel: string;
  /** Rejects with the API error when the server refuses. */
  onSubmit: (input: CommunityInput) => Promise<void>;
  onCancel?: () => void;
}) {
  const topics = useLoad('topics', listCategories, "Couldn't load topics. Try again.");
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const ref = useRef<HTMLFormElement>(null);

  // Send people to the first field that needs attention.
  useEffect(() => {
    if (Object.keys(errors).length === 0) return;
    ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);

  const set = (patch: Partial<CommunityInput>) => setForm((f) => ({ ...f, ...patch }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const input = { ...form, name: form.name.trim(), description: form.description.trim() };
    const found: Record<string, string> = {};
    if (input.name.length < 3) found.name = 'Enter a name with at least 3 characters.';
    if (!input.description) found.description = 'Say what the community is about.';
    if (!input.categoryId) found.categoryId = 'Choose a topic.';
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      await onSubmit(input);
    } catch (err) {
      const fields = getFieldErrors(err);
      setErrors(fields);
      // Say it next to the field when there is one, otherwise above the form.
      if (!FIELDS.some((f) => fields[f])) {
        setFormError(getErrorMessage(err, "Couldn't save the community. Try again."));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form ref={ref} className="community-form" onSubmit={submit} noValidate>
      {formError && <FormError>{formError}</FormError>}
      <Input
        label="Name"
        value={form.name}
        maxLength={80}
        error={errors.name}
        onChange={(e) => set({ name: e.target.value })}
      />
      <TextArea
        label="Description"
        rows={3}
        value={form.description}
        maxLength={500}
        hint="What the community is about. Everyone can read this."
        error={errors.description}
        onChange={(e) => set({ description: e.target.value })}
      />
      <Select
        label="Topic"
        value={form.categoryId}
        disabled={!topics.data}
        error={errors.categoryId ?? topics.error?.message}
        onChange={(e) => set({ categoryId: e.target.value })}
      >
        <option value="">{topics.loading ? 'Loading topics…' : 'Choose a topic'}</option>
        {topics.data?.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </Select>
      <div className="form-actions">
        <Button type="submit" variant="primary" busy={saving}>
          {submitLabel}
        </Button>
        {topics.error && <Button onClick={topics.reload}>Reload topics</Button>}
        {onCancel && (
          <Button onClick={onCancel} disabled={saving}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
