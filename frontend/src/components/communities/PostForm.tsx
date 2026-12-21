import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getErrorMessage, getFieldErrors } from '../../api/errors';
import type { CommunityPostInput } from '../../types';
import { Button } from '../ui/Button';
import { FormError, Input, TextArea } from '../ui/Field';

/** Title and text, for a new post and for editing one. */
export function PostForm({
  initial = { title: '', body: '' },
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: CommunityPostInput;
  submitLabel: string;
  /** Rejects with the API error when the server refuses. */
  onSubmit: (input: CommunityPostInput) => Promise<void>;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const ref = useRef<HTMLFormElement>(null);

  // Send people to the first field that needs attention.
  useEffect(() => {
    if (Object.keys(errors).length === 0) return;
    ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const input = { title: title.trim(), body: body.trim() };
    const found: Record<string, string> = {};
    if (input.title.length < 3) found.title = 'Enter a title with at least 3 characters.';
    if (!input.body) found.body = 'Write something before you post.';
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      await onSubmit(input);
    } catch (err) {
      const fields = getFieldErrors(err);
      setErrors(fields);
      if (!fields.title && !fields.body) {
        setFormError(getErrorMessage(err, "Couldn't save your post. Try again in a moment."));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form ref={ref} className="community-form post-form" onSubmit={submit} noValidate>
      {formError && <FormError>{formError}</FormError>}
      <Input
        label="Title"
        value={title}
        maxLength={150}
        error={errors.title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <TextArea
        label="Text"
        rows={10}
        value={body}
        maxLength={5000}
        hint="Plain text, up to 5,000 characters."
        error={errors.body}
        onChange={(e) => setBody(e.target.value)}
      />
      <div className="form-actions">
        <Button type="submit" variant="primary" busy={saving}>
          {submitLabel}
        </Button>
        <Button onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
