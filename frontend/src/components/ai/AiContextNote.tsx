import { Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { getLatestSuggestion } from '../../api/ai';
import { contextLine } from '../../lib/ai';
import type { AiSuggestion } from '../../types';

/**
 * Review workspace: the latest stored AI suggestion, as context only (docs/06 §5). It never
 * offers actions. Hidden when the story has no suggestion (404) or it can't be loaded.
 */
export function AiContextNote({ articleId }: { articleId: string }) {
  const [result, setResult] = useState<{ id: string; suggestion: AiSuggestion | null } | null>(
    null,
  );

  useEffect(() => {
    let cancelled = false;
    getLatestSuggestion(articleId)
      .then((s) => !cancelled && setResult({ id: articleId, suggestion: s }))
      .catch(() => !cancelled && setResult({ id: articleId, suggestion: null }));
    return () => {
      cancelled = true;
    };
  }, [articleId]);

  const suggestion = result?.id === articleId ? result.suggestion : null;
  if (!suggestion) return null;

  return (
    <section className="rail-section" aria-labelledby="review-ai-heading">
      <h2 id="review-ai-heading">
        <Sparkles size={16} aria-hidden="true" className="title-icon" />
        AI suggestion (context only)
      </h2>
      <p>{contextLine(suggestion)}</p>
      <p>Suggestions never decide what gets published.</p>
    </section>
  );
}
