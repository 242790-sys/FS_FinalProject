import { FileText } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getArticleSummary, summariseArticle } from '../../api/ai';
import { getErrorMessage } from '../../api/errors';
import { formatDateTime } from '../../lib/format';
import type { ArticleAiSummary } from '../../types';
import { Button } from '../ui/Button';
import { FormError } from '../ui/Field';
import './SummaryHelper.css';

/**
 * Review workspace: an optional AI summary of the story (docs/06 §10). Runs only when the
 * editor asks, and every failure leaves the rest of the page as it was.
 */
export function SummaryHelper({ articleId }: { articleId: string }) {
  const [summary, setSummary] = useState<ArticleAiSummary | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const focusResult = useRef(false);

  useEffect(() => {
    let cancelled = false;
    getArticleSummary(articleId)
      .then((s) => !cancelled && setSummary(s))
      .catch(() => undefined) // the editor can still ask for one
      .finally(() => !cancelled && setLoaded(true));
    return () => {
      cancelled = true;
    };
  }, [articleId]);

  // The button that was pressed is gone once the summary is up to date.
  useEffect(() => {
    if (!summary || !focusResult.current) return;
    focusResult.current = false;
    resultRef.current?.focus();
  }, [summary]);

  async function ask() {
    setBusy(true);
    setError(null);
    try {
      const next = await summariseArticle(articleId);
      focusResult.current = true;
      setSummary(next);
    } catch (err) {
      setError(
        getErrorMessage(
          err,
          "Summaries aren't available right now. You can review the story as usual.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) return null;

  return (
    <section className="rail-section summary-helper" aria-labelledby="summary-helper-heading">
      <h2 id="summary-helper-heading">
        <FileText size={16} aria-hidden="true" className="title-icon" />
        AI summary (optional)
      </h2>
      {summary && (
        <div ref={resultRef} tabIndex={-1} className="summary-result">
          <p className="summary-text">{summary.summary}</p>
          <ul>
            {summary.keyPoints.map((point, i) => (
              <li key={i}>{point}</li>
            ))}
          </ul>
          {summary.truncated && <p>This covers only the first part of a long story.</p>}
          <p>
            Written by AI ({summary.model}) on {formatDateTime(summary.createdAt)}. It can be wrong,
            so check it against the story.
          </p>
        </div>
      )}
      {(!summary || summary.outdated) && (
        <>
          <p>
            {summary
              ? 'The story has changed since this summary was written. '
              : 'Get the main points of this story. '}
            Its title and text are sent to an outside AI service.
          </p>
          <Button size="sm" className="summary-button" busy={busy} onClick={ask}>
            {busy ? 'Summarising…' : summary ? 'Summarise again' : 'Summarise story'}
          </Button>
        </>
      )}
      {error && <FormError>{error}</FormError>}
    </section>
  );
}
