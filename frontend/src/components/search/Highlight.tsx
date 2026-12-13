import { parseHighlight } from '../../lib/search';
import './Highlight.css';

/**
 * Renders a search headline: text between « and » becomes <mark>. Everything is
 * rendered as React text, so markup in the headline is shown, never run.
 */
export function Highlight({ text }: { text: string }) {
  return (
    <>
      {parseHighlight(text).map((part, i) =>
        part.match ? (
          <mark key={i} className="search-mark">
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}
