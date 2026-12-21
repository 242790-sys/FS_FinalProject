import { AlertCircle, Eye, History, ImagePlus, Lock, PencilLine, Send } from 'lucide-react';
import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { createArticle, getArticle, updateArticle, uploadCover } from '../../api/articles';
import { listCategories } from '../../api/categories';
import { getErrorCode, getErrorMessage, getFieldErrors, getStatus } from '../../api/errors';
import { listReviews, submitArticle } from '../../api/reviews';
import { AiSuggestionPanel } from '../../components/ai/AiSuggestionPanel';
import { ArticleBody } from '../../components/articles/ArticleBody';
import { CoverImage } from '../../components/articles/CoverImage';
import { StatusBadge } from '../../components/articles/StatusBadge';
import { MAX_TAGS, TagInput } from '../../components/articles/TagInput';
import { LeaveGuard } from '../../components/editor/LeaveGuard';
import { RichTextEditor } from '../../components/editor/RichTextEditor';
import { RightRailContent } from '../../components/layout/RightRail';
import { FeedbackThread } from '../../components/comments/FeedbackThread';
import { ReviewTimeline } from '../../components/reviews/ReviewTimeline';
import { Button, ButtonLink } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { FieldError, FormError, Input, Select, TextArea } from '../../components/ui/Field';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageLoader } from '../../components/ui/Spinner';
import { UnavailableAction } from '../../components/ui/UnavailableAction';
import { useToast } from '../../components/ui/toast-context';
import { useAuth } from '../../context/auth';
import { useNow } from '../../hooks/useNow';
import {
  COVER_MAX_MB,
  isEditable,
  isEmptyHtml,
  lockedMessage,
  normalizeTag,
  relativeTime,
  statusHelp,
  validateCover,
} from '../../lib/articles';
import { formatDateTime } from '../../lib/format';
import { DECISION_LABELS, sortProblems } from '../../lib/reviews';
import type {
  ArticleDetail,
  ArticleInput,
  Category,
  Review,
  SubmitField,
  SubmitProblem,
} from '../../types';
import './ArticleEditorPage.css';

export const AUTOSAVE_DELAY_MS = 3000;
const TITLE_MAX = 150;
const EXCERPT_MAX = 300;
const HISTORY_NEEDS_SAVE = 'Save the draft first to start its version history.';
const RESUBMIT_REASON = 'Make your changes first, then submit it again.';

/** The server names submit problems after DTO fields (`bodyHtml`, `categoryId`); the UI uses short names. */
const FIELD_ALIASES: Record<string, SubmitField> = {
  bodyHtml: 'body',
  bodyText: 'body',
  categoryId: 'category',
};

function submitFieldErrors(err: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [field, message] of Object.entries(getFieldErrors(err))) {
    const key = FIELD_ALIASES[field] ?? field;
    if (!out[key]) out[key] = message;
  }
  return out;
}

/** Submit-check field → the editor form key it belongs to, and the element to focus. */
const PROBLEM_FIELDS: Record<string, { key: keyof FormState; target: string }> = {
  title: { key: 'title', target: 'field-title' },
  body: { key: 'bodyHtml', target: 'field-body' },
  category: { key: 'categoryId', target: 'field-category' },
  tags: { key: 'tags', target: 'field-tags' },
};
const FORM_KEY_TO_FIELD: Partial<Record<keyof FormState, string>> = {
  title: 'title',
  bodyHtml: 'body',
  categoryId: 'category',
  tags: 'tags',
};

/** Focuses the first control inside the field wrapper (input, select, TipTap, textarea). */
function focusField(field: string) {
  const target = PROBLEM_FIELDS[field]?.target;
  if (!target) return;
  const el = document.getElementById(target);
  if (!el) return;
  const control = el.matches('input, select, textarea')
    ? el
    : el.querySelector<HTMLElement>(
        'input:not([type="hidden"]):not([type="file"]), select, textarea, [contenteditable="true"], [role="textbox"]',
      );
  control?.focus();
}

interface FormState {
  title: string;
  excerpt: string;
  bodyHtml: string;
  categoryId: string;
  tags: string[];
}

const EMPTY_FORM: FormState = { title: '', excerpt: '', bodyHtml: '', categoryId: '', tags: [] };

function formFrom(a: ArticleDetail): FormState {
  return {
    title: a.title ?? '',
    excerpt: a.excerpt ?? '',
    bodyHtml: isEmptyHtml(a.bodyHtml) ? '' : a.bodyHtml,
    categoryId: a.category?.id ?? '',
    tags: a.tags.map((t) => t.name),
  };
}

function toPayload(f: FormState): ArticleInput {
  return {
    title: f.title.trim(),
    excerpt: f.excerpt.trim(),
    bodyHtml: f.bodyHtml,
    categoryId: f.categoryId || null,
    tags: f.tags,
  };
}

interface PendingCover {
  file: File;
  url: string;
}

/**
 * Route wrapper for `/write` and `/write/:id`. When the editor creates a draft it
 * replaces the URL with `/write/:id`; that must not remount the editor, but opening a
 * different story (or "Write" again) must start fresh.
 */
export default function ArticleEditorRoute() {
  const { id } = useParams();
  const [session, setSession] = useState<{ key: number; ownId?: string; createdId?: string }>({
    key: 0,
    ownId: id,
  });
  if (id !== session.ownId) {
    // The URL catching up with a draft this editor just created: keep going.
    if (id && id === session.createdId) setSession({ ...session, ownId: id });
    // Anything else (another story, or "Write" for a new one): start fresh.
    else setSession({ key: session.key + 1, ownId: id });
  }
  return (
    <ArticleEditor
      key={session.key}
      initialId={id ?? null}
      onCreated={(newId) => setSession((s) => ({ ...s, createdId: newId }))}
    />
  );
}

function ArticleEditor({
  initialId,
  onCreated,
}: {
  initialId: string | null;
  onCreated: (id: string) => void;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const { user } = useAuth();
  const now = useNow(30_000);
  const titleRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const coverHintId = useId();

  const [articleId, setArticleId] = useState<string | null>(initialId);
  const [article, setArticle] = useState<ArticleDetail | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'notfound' | 'error'>(
    initialId ? 'loading' : 'ready',
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [pendingCover, setPendingCover] = useState<PendingCover | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);

  // Every edit bumps `revision`; a save records the revision it sent.
  const [revision, setRevision] = useState(0);
  const [savedRevision, setSavedRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const inFlight = useRef(false);

  const [preview, setPreview] = useState(false);
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [categoryError, setCategoryError] = useState<string | null>(null);

  // Submit for review (docs/05 T2) and the incomplete-article problem list (docs/07 §4.2).
  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [problems, setProblems] = useState<SubmitProblem[] | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const problemsRef = useRef<HTMLDivElement>(null);
  const [submitted, setSubmitted] = useState(false);
  // "Version history" with unsaved edits saves first, then leaves once the save has rendered.
  const [openHistory, setOpenHistory] = useState(false);
  const [savingForHistory, setSavingForHistory] = useState(false);

  // Editor feedback (CHANGES_REQUESTED / REJECTED, and drafts that were reviewed before).
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [reviewsError, setReviewsError] = useState<string | null>(null);
  const feedbackRef = useRef<HTMLElement>(null);
  const feedbackFocused = useRef(false);

  const readOnly =
    !!article && (!isEditable(article.status) || (!!user && article.author.id !== user.id));
  const dirty = revision !== savedRevision;

  // Load the story being edited. Only the id this editor opened with: after the first
  // save the URL gains the new id, which must not trigger a reload.
  const [loadId] = useState(initialId);
  useEffect(() => {
    if (!loadId) return;
    let cancelled = false;
    getArticle(loadId)
      .then((a) => {
        if (cancelled) return;
        setArticle(a);
        setForm(formFrom(a));
        setLoadState('ready');
      })
      .catch((err) => {
        if (cancelled) return;
        const status = getStatus(err);
        if (status === 404 || status === 403) setLoadState('notfound');
        else {
          setLoadError(getErrorMessage(err, "Couldn't load this story. Try again in a moment."));
          setLoadState('error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [loadId]);

  useEffect(() => {
    let cancelled = false;
    listCategories()
      .then((c) => !cancelled && setCategories(c))
      .catch(
        () =>
          !cancelled &&
          setCategoryError("Couldn't load categories. You can still write and save your draft."),
      );
    return () => {
      cancelled = true;
    };
  }, []);

  const reviewsFor =
    article &&
    (article.status === 'CHANGES_REQUESTED' ||
      article.status === 'REJECTED' ||
      !!article.submittedAt)
      ? article.id
      : null;
  useEffect(() => {
    if (!reviewsFor) return;
    let cancelled = false;
    listReviews(reviewsFor)
      .then((r) => {
        if (cancelled) return;
        setReviews(r);
        setReviewsError(null);
      })
      .catch(
        () =>
          !cancelled && setReviewsError("Couldn't load the editor's notes. Reload to try again."),
      );
    return () => {
      cancelled = true;
    };
  }, [reviewsFor]);

  // "View feedback" from My stories links to #feedback: move focus there once it loads.
  useEffect(() => {
    if (feedbackFocused.current || location.hash !== '#feedback' || !reviews) return;
    if (!feedbackRef.current) return;
    feedbackFocused.current = true;
    feedbackRef.current.focus();
  }, [reviews, location.hash]);

  // Leave after the submitted (now locked) story has rendered, so the leave guard is off.
  useEffect(() => {
    if (!submitted) return;
    toast('Submitted for review');
    navigate('/me/stories?tab=review');
  }, [submitted, toast, navigate]);

  useEffect(() => {
    if (!openHistory || !articleId) return;
    navigate(`/write/${articleId}/versions`);
  }, [openHistory, articleId, navigate]);

  async function goToHistory() {
    if (!articleId) return;
    if (readOnly || (!dirty && !pendingCover)) {
      setOpenHistory(true);
      return;
    }
    setSavingForHistory(true);
    try {
      const id = await save('manual');
      if (id) setOpenHistory(true);
    } finally {
      setSavingForHistory(false);
    }
  }

  // After a 422 the problem list renders; then focus the first problem field.
  useEffect(() => {
    if (focusRequest === 0 || !problems?.length) return;
    const first = problems.find((p) => PROBLEM_FIELDS[p.field]);
    if (first) focusField(first.field);
    else problemsRef.current?.focus();
    // Only when a new focus request is made.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest]);

  // Free the local preview URL when it is replaced or the editor closes.
  useEffect(() => {
    if (!pendingCover) return;
    return () => URL.revokeObjectURL(pendingCover.url);
  }, [pendingCover]);

  function edit(patch: Partial<FormState>) {
    if (readOnly) return;
    setForm((f) => ({ ...f, ...patch }));
    setRevision((r) => r + 1);
    const keys = Object.keys(patch);
    if (problems) {
      const fixed = keys.map((k) => FORM_KEY_TO_FIELD[k as keyof FormState]).filter(Boolean);
      if (problems.some((p) => fixed.includes(p.field))) {
        const left = problems.filter((p) => !fixed.includes(p.field));
        setProblems(left.length ? left : null);
      }
    }
    if (keys.some((k) => fieldErrors[k])) {
      setFieldErrors((errs) => {
        const next = { ...errs };
        keys.forEach((k) => delete next[k]);
        return next;
      });
    }
  }

  /** Saves the draft; resolves with its id, or null if nothing was saved. */
  async function save(trigger: 'manual' | 'auto'): Promise<string | null> {
    if (readOnly || inFlight.current) return null;
    if (!form.title.trim()) {
      if (trigger === 'manual') {
        setFieldErrors((e) => ({ ...e, title: 'Add a title before saving.' }));
        titleRef.current?.focus();
      }
      return null;
    }

    inFlight.current = true;
    const rev = revision;
    const cover = pendingCover;
    const payload = toPayload(form);
    setSaving(true);
    setSaveError(null);

    try {
      let saved = articleId
        ? await updateArticle(articleId, payload)
        : await createArticle(payload);

      if (!articleId) {
        setArticleId(saved.id);
        onCreated(saved.id);
        navigate(`/write/${saved.id}`, { replace: true });
      }

      if (cover) {
        try {
          saved = await uploadCover(saved.id, cover.file);
          setPendingCover((p) => (p === cover ? null : p));
          setCoverError(null);
        } catch (err) {
          const status = getStatus(err);
          if (status === 413 || status === 415) {
            setPendingCover((p) => (p === cover ? null : p));
            setCoverError(
              status === 413
                ? `That image is larger than ${COVER_MAX_MB} MB. Choose a smaller one.`
                : 'That file type isn’t supported. Use a JPG, PNG or WebP image.',
            );
          } else {
            setCoverError(
              getErrorMessage(err, "Your draft was saved, but the cover didn't upload. Try again."),
            );
          }
        }
      }

      setArticle(saved);
      setSavedRevision(rev);
      setSavedAt(Date.now());
      setFieldErrors({});
      return saved.id;
    } catch (err) {
      const code = getErrorCode(err);
      if (code === 'ARTICLE_LOCKED' || getStatus(err) === 409) {
        setSaveError(
          getErrorMessage(
            err,
            "This story can't be edited any more, so your changes weren't saved.",
          ),
        );
        if (articleId) {
          getArticle(articleId)
            .then(setArticle)
            .catch(() => undefined);
        }
      } else if (code === 'TOO_MANY_TAGS') {
        setFieldErrors((e) => ({
          ...e,
          tags: getErrorMessage(err, `Use ${MAX_TAGS} tags or fewer.`),
        }));
        setSaveError(`Couldn't save. Use ${MAX_TAGS} tags or fewer.`);
      } else {
        const fields = getFieldErrors(err);
        if (Object.keys(fields).length) setFieldErrors(fields);
        setSaveError(
          getErrorMessage(err, "Couldn't save your changes. They're still here — try again."),
        );
      }
      return null;
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  /** For AI suggestions: they run on the saved story, so save a new or changed draft first. */
  async function ensureSaved(): Promise<string | null> {
    if (readOnly) return null;
    if (articleId && !dirty && !pendingCover) return articleId;
    return save('manual');
  }

  function openSubmit() {
    if (!form.title.trim()) {
      // Nothing can be saved without a title, so say so before asking to confirm.
      setProblems([{ field: 'title', message: 'Add a title.' }]);
      setPreview(false);
      setFocusRequest((n) => n + 1);
      return;
    }
    setSubmitError(null);
    setSubmitOpen(true);
  }

  async function confirmSubmit() {
    if (submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      let id = articleId;
      // Unsaved edits (or a new story) are saved first, so the submitted version is what you see.
      if (!id || dirty || pendingCover) {
        id = await save('manual');
        if (!id) {
          setSubmitOpen(false);
          return;
        }
      }
      try {
        const submitted = await submitArticle(id);
        setArticle(submitted);
        setProblems(null);
        setSubmitOpen(false);
        setSubmitted(true);
      } catch (err) {
        const status = getStatus(err);
        if (status === 422) {
          const fields = submitFieldErrors(err);
          const list = Object.entries(fields).map(([field, message]) => ({ field, message }));
          setProblems(
            sortProblems(
              list.length
                ? list
                : [
                    {
                      field: '',
                      message: getErrorMessage(err, 'This story is missing something it needs.'),
                    },
                  ],
            ),
          );
          setFieldErrors((e) => {
            const next = { ...e };
            for (const [field, message] of Object.entries(fields)) {
              const key = PROBLEM_FIELDS[field]?.key;
              if (key) next[key] = message;
            }
            return next;
          });
          setSubmitOpen(false);
          setPreview(false);
          setFocusRequest((n) => n + 1);
        } else if (getErrorCode(err) === 'INVALID_TRANSITION' || status === 409) {
          setSubmitOpen(false);
          setSaveError(
            getErrorMessage(err, "This story can't be submitted in its current status."),
          );
          getArticle(id)
            .then(setArticle)
            .catch(() => undefined);
        } else {
          setSubmitError(
            getErrorMessage(err, "Couldn't submit your story. Try again in a moment."),
          );
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  // Autosave: 3 s after the last edit (each edit restarts the timer).
  const autosave = useEffectEvent(() => {
    void save('auto');
  });
  useEffect(() => {
    if (!dirty || saving || readOnly || loadState !== 'ready') return;
    const id = window.setTimeout(autosave, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [revision, dirty, saving, readOnly, loadState]);

  function onSubmitForm(e: FormEvent) {
    e.preventDefault();
    void save('manual');
  }

  function onPickCover(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const problem = validateCover(file);
    if (problem) {
      setCoverError(problem);
      return;
    }
    setCoverError(null);
    setPendingCover({ file, url: URL.createObjectURL(file) });
    setRevision((r) => r + 1);
  }

  function removePendingCover() {
    setPendingCover(null);
    setCoverError(null);
    // Nothing else changed since the last save: the draft is clean again.
    if (revision === savedRevision + 1) setRevision(savedRevision);
    else setRevision((r) => r + 1);
  }

  // ── Render ────────────────────────────────────────────────────────────────

  if (loadState === 'loading') return <PageLoader label="Loading story…" />;
  if (loadState === 'notfound') {
    return (
      <div className="page">
        <title>Story not found · Sonder</title>
        <div className="page-header">
          <h1>Story not found</h1>
        </div>
        <EmptyState
          message="We couldn't find this story, or you don't have access to it."
          action={<ButtonLink to="/me/stories">Go to My stories</ButtonLink>}
        />
      </div>
    );
  }
  if (loadState === 'error') {
    return (
      <div className="page">
        <title>Write · Sonder</title>
        <div className="page-header">
          <h1>Write</h1>
        </div>
        <FormError>{loadError}</FormError>
        <Button className="retry-button" onClick={() => window.location.reload()}>
          Try again
        </Button>
      </div>
    );
  }

  const coverSrc = pendingCover?.url ?? article?.coverImageUrl ?? null;
  const saveLabel = saving
    ? 'Saving…'
    : saveError
      ? "Couldn't save"
      : dirty
        ? form.title.trim()
          ? 'Unsaved changes'
          : 'Add a title to save'
        : savedAt
          ? `Saved · ${relativeTime(savedAt, Math.max(now, savedAt))}`
          : article
            ? `Saved · ${relativeTime(article.updatedAt, Math.max(now, Date.parse(article.updatedAt) || 0))}`
            : 'New draft';

  const latest = reviews?.[0] ?? null;
  // A story that had changes requested becomes a draft on the first edit; keep the notes visible.
  const showFeedback =
    !!article &&
    !!latest &&
    (article.status === 'CHANGES_REQUESTED' ||
      article.status === 'REJECTED' ||
      (article.status === 'DRAFT' && latest.decision === 'CHANGES_REQUESTED'));
  const feedbackHelp =
    article?.status === 'DRAFT'
      ? 'You’re editing after the editor’s notes. Submit for review again when you’re ready.'
      : article
        ? statusHelp(article.status)
        : '';

  const pageTitle = form.title.trim() || (articleId ? 'Untitled story' : 'New story');

  return (
    <div className="page editor-page">
      <title>{`${readOnly ? '' : 'Editing: '}${pageTitle} · Sonder`}</title>
      <LeaveGuard
        when={!readOnly && (dirty || saving)}
        shouldBlock={({ currentLocation, nextLocation }) =>
          !(currentLocation.pathname === '/write' && nextLocation.pathname.startsWith('/write/'))
        }
      />

      <div className="editor-toolbar" role="region" aria-label="Story actions">
        <div className="editor-toolbar-status">
          {article && <StatusBadge status={article.status} />}
          {!readOnly && (
            <p
              className={`save-state${saveError ? ' is-error' : ''}`}
              role="status"
              aria-live="polite"
              data-testid="save-state"
            >
              {saveError && <AlertCircle size={16} aria-hidden="true" />}
              {saveLabel}
            </p>
          )}
        </div>
        <div className="editor-toolbar-actions">
          <Button
            size="sm"
            aria-pressed={preview}
            icon={
              preview ? (
                <PencilLine size={16} aria-hidden="true" />
              ) : (
                <Eye size={16} aria-hidden="true" />
              )
            }
            onClick={() => setPreview((p) => !p)}
          >
            {preview ? (readOnly ? 'Show fields' : 'Back to editing') : 'Preview'}
          </Button>
          {articleId ? (
            <Button
              size="sm"
              icon={<History size={16} aria-hidden="true" />}
              busy={savingForHistory}
              aria-describedby={!readOnly && dirty ? 'history-save-note' : undefined}
              onClick={() => void goToHistory()}
            >
              Version history
            </Button>
          ) : (
            <UnavailableAction
              size="sm"
              reason={HISTORY_NEEDS_SAVE}
              icon={<History size={16} aria-hidden="true" />}
            >
              Version history
            </UnavailableAction>
          )}
          {!readOnly && dirty && articleId && (
            <span id="history-save-note" className="visually-hidden">
              Your changes are saved first.
            </span>
          )}
          {!readOnly && (
            <>
              <Button
                size="sm"
                busy={saving}
                onClick={() => void save('manual')}
                disabled={!dirty && !!articleId && !saveError}
              >
                Save draft
              </Button>
              {article?.status === 'CHANGES_REQUESTED' && !dirty ? (
                <UnavailableAction
                  size="sm"
                  variant="primary"
                  reason={RESUBMIT_REASON}
                  icon={<Send size={16} aria-hidden="true" />}
                >
                  Submit for review
                </UnavailableAction>
              ) : (
                <Button
                  size="sm"
                  variant="primary"
                  icon={<Send size={16} aria-hidden="true" />}
                  disabled={saving || submitting}
                  onClick={openSubmit}
                >
                  Submit for review
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {saveError && (
        <div className="editor-alert">
          <FormError>{saveError}</FormError>
        </div>
      )}

      {problems && problems.length > 0 && (
        <div
          ref={problemsRef}
          className="submit-problems"
          role="alert"
          aria-labelledby="submit-problems-heading"
          tabIndex={-1}
        >
          <h2 id="submit-problems-heading">
            <AlertCircle size={18} aria-hidden="true" />
            Fix {problems.length === 1 ? 'this' : 'these'} before you submit
          </h2>
          <ul>
            {problems.map((p, i) => (
              <li key={`${p.field}-${i}`}>
                {PROBLEM_FIELDS[p.field] ? (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => {
                      setPreview(false);
                      window.setTimeout(() => focusField(p.field), 0);
                    }}
                  >
                    {p.message}
                  </button>
                ) : (
                  p.message
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {readOnly && article && (
        <div className="readonly-banner" role="note">
          <Lock size={18} aria-hidden="true" />
          <p>
            {article.author.id !== user?.id
              ? "You're viewing someone else's story. Only the author can edit it."
              : lockedMessage(article.status)}
          </p>
        </div>
      )}

      {preview && (
        <article className="editor-preview" aria-label="Preview">
          <CoverImage src={coverSrc} variant="hero" />
          <h1 className="preview-title">{form.title.trim() || 'Untitled story'}</h1>
          {form.excerpt.trim() && <p className="preview-excerpt">{form.excerpt}</p>}
          {form.bodyHtml ? (
            <ArticleBody html={form.bodyHtml} />
          ) : (
            <p className="muted">Nothing written yet.</p>
          )}
        </article>
      )}

      <form className="editor-form" onSubmit={onSubmitForm} hidden={preview} noValidate>
        <h1 className="visually-hidden">{readOnly ? pageTitle : 'Write a story'}</h1>
        <Input
          ref={titleRef}
          id="field-title"
          label="Title"
          className="editor-title"
          value={form.title}
          maxLength={TITLE_MAX}
          placeholder="Title"
          disabled={readOnly}
          error={fieldErrors.title}
          hint={readOnly ? undefined : `${form.title.length}/${TITLE_MAX}`}
          onChange={(e) => edit({ title: e.target.value })}
        />
        <TextArea
          label="Excerpt"
          className="editor-excerpt"
          value={form.excerpt}
          maxLength={EXCERPT_MAX}
          rows={2}
          placeholder="A sentence or two that appears in feeds"
          disabled={readOnly}
          error={fieldErrors.excerpt}
          hint={
            readOnly
              ? undefined
              : `Optional. Shown under the title in feeds. ${form.excerpt.length}/${EXCERPT_MAX}`
          }
          onChange={(e) => edit({ excerpt: e.target.value })}
        />

        <section className="cover-field" aria-labelledby={`${coverHintId}-label`}>
          <h2 id={`${coverHintId}-label`} className="field-label">
            Cover image
          </h2>
          {coverSrc ? (
            <CoverImage
              src={coverSrc}
              variant="preview"
              alt={pendingCover ? 'Selected cover image (not saved yet)' : 'Current cover image'}
            />
          ) : (
            !readOnly && <p className="muted cover-empty">No cover image yet.</p>
          )}
          {!readOnly && (
            <>
              <div className="cover-actions">
                <label className="visually-hidden" htmlFor={`${coverHintId}-file`}>
                  Choose cover image
                </label>
                <input
                  ref={fileRef}
                  id={`${coverHintId}-file`}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="visually-hidden"
                  tabIndex={-1}
                  aria-describedby={`${coverHintId}-hint`}
                  onChange={onPickCover}
                />
                <Button
                  size="sm"
                  icon={<ImagePlus size={16} aria-hidden="true" />}
                  onClick={() => fileRef.current?.click()}
                  aria-describedby={`${coverHintId}-hint`}
                >
                  {coverSrc ? 'Replace cover' : 'Add cover'}
                </Button>
                {pendingCover && (
                  <Button size="sm" onClick={removePendingCover}>
                    Remove selected image
                  </Button>
                )}
              </div>
              <p className="field-hint" id={`${coverHintId}-hint`}>
                JPG, PNG or WebP, up to {COVER_MAX_MB} MB.{' '}
                {pendingCover ? 'It uploads when the draft saves.' : ''}
              </p>
              {coverError && <FieldError>{coverError}</FieldError>}
            </>
          )}
        </section>

        <div className="editor-body" id="field-body">
          <RichTextEditor
            label="Story"
            value={form.bodyHtml}
            editable={!readOnly}
            describedBy={fieldErrors.bodyHtml ? 'field-body-error' : undefined}
            onChange={(html) => {
              if (html !== form.bodyHtml) edit({ bodyHtml: html });
            }}
          />
          {fieldErrors.bodyHtml && (
            <FieldError id="field-body-error">{fieldErrors.bodyHtml}</FieldError>
          )}
        </div>
      </form>

      <RightRailContent>
        {article && showFeedback && latest && (
          <section
            ref={feedbackRef}
            id="feedback"
            className="rail-section editor-feedback"
            aria-labelledby="editor-feedback-heading"
            tabIndex={-1}
          >
            <h2 id="editor-feedback-heading">Editor's feedback</h2>
            <p className="feedback-help">{feedbackHelp}</p>
            <p className="feedback-meta">
              <strong>{DECISION_LABELS[latest.decision]}</strong> by {latest.reviewer.name}
              <span aria-hidden="true"> · </span>
              <time dateTime={latest.createdAt}>{formatDateTime(latest.createdAt)}</time>
            </p>
            {latest.feedback?.trim() ? (
              <blockquote className="feedback-text">{latest.feedback}</blockquote>
            ) : (
              <p>The editor didn't leave a note.</p>
            )}
            {reviews && reviews.length > 0 && (
              <details className="feedback-history">
                <summary>Review history ({reviews.length})</summary>
                <ReviewTimeline reviews={reviews} />
              </details>
            )}
          </section>
        )}
        {article && reviewsFor && (
          <FeedbackThread
            articleId={article.id}
            heading="Notes with the editor"
            intro="Ask a question or reply to the editor's notes. Only you and editors can see them."
            canPost={article.status !== 'PUBLISHED'}
          />
        )}
        {article && reviewsError && (
          <section className="rail-section" id={showFeedback ? undefined : 'feedback'}>
            <h2>Editor's feedback</h2>
            <p>{reviewsError}</p>
          </section>
        )}
        {article && (
          <section className="rail-section">
            <h2>Status</h2>
            <p className="rail-status">
              <StatusBadge status={article.status} />
            </p>
            {!(showFeedback && latest) && <p>{statusHelp(article.status, article.publishedAt)}</p>}
          </section>
        )}
        <section className="rail-section editor-rail-fields">
          <h2>Details</h2>
          <Select
            id="field-category"
            label="Category"
            value={form.categoryId}
            disabled={readOnly || (!categories && !categoryError)}
            error={fieldErrors.categoryId ?? categoryError ?? undefined}
            hint={readOnly ? undefined : 'Required before you submit for review.'}
            onChange={(e) => edit({ categoryId: e.target.value })}
          >
            <option value="">{categories ? 'Choose a category' : 'Loading categories…'}</option>
            {(categories ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            {/* Keep the saved category visible even if the list failed to load. */}
            {article?.category &&
              !(categories ?? []).some((c) => c.id === article.category?.id) && (
                <option value={article.category.id}>{article.category.name}</option>
              )}
          </Select>
          <div id="field-tags">
            <TagInput
              value={form.tags}
              onChange={(tags) => edit({ tags })}
              disabled={readOnly}
              error={fieldErrors.tags}
            />
          </div>
        </section>
        <AiSuggestionPanel
          articleId={articleId}
          title={form.title}
          bodyHtml={form.bodyHtml}
          categoryId={form.categoryId}
          tags={form.tags}
          maxTags={MAX_TAGS}
          readOnly={readOnly}
          saved={article}
          ensureSaved={ensureSaved}
          onUseCategory={(categoryId) => edit({ categoryId })}
          onAddTag={(tag) => edit({ tags: [...form.tags, normalizeTag(tag)] })}
        />
      </RightRailContent>
      <ConfirmDialog
        open={submitOpen}
        title="Submit for review?"
        confirmLabel="Submit for review"
        onConfirm={() => void confirmSubmit()}
        onCancel={() => !submitting && setSubmitOpen(false)}
        busy={submitting}
        error={submitError}
      >
        <p>
          An editor will review “{form.title.trim() || 'Untitled story'}”. It will be locked while
          it's in review, so you can't edit it until an editor responds.
        </p>
        {(dirty || !!pendingCover || !articleId) && <p>Your latest changes are saved first.</p>}
      </ConfirmDialog>
    </div>
  );
}
