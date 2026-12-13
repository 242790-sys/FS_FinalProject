import { useEffect, useState } from 'react';
import { getAiMetrics } from '../../api/ai';
import { getErrorMessage } from '../../api/errors';
import { GroupedBarChart } from '../../components/charts/GroupedBarChart';
import { RightRailContent } from '../../components/layout/RightRail';
import { Button } from '../../components/ui/Button';
import { FormError } from '../../components/ui/Field';
import { PageLoader } from '../../components/ui/Spinner';
import { percent } from '../../lib/ai';
import type { AiMetrics } from '../../types';
import './AiMetricsPage.css';

const NO_DATA = 'No data yet';

type State =
  { kind: 'loading' } | { kind: 'ready'; metrics: AiMetrics } | { kind: 'error'; message: string };

function rate(value: number | null): string {
  return value === null ? NO_DATA : percent(value);
}

/** `/admin/ai` — model version, offline evaluation pointer, live acceptance (docs/06 §6). */
export default function AiMetricsPage() {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getAiMetrics()
      .then((metrics) => !cancelled && setState({ kind: 'ready', metrics }))
      .catch(
        (err) =>
          !cancelled &&
          setState({
            kind: 'error',
            message: getErrorMessage(err, "Couldn't load the AI metrics. Try again in a moment."),
          }),
      );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return (
    <div className="page ai-metrics-page">
      <title>AI metrics · Sonder</title>
      <div className="page-header">
        <div>
          <h1>AI metrics</h1>
          <p>How the category and tag suggestions are doing with writers.</p>
        </div>
      </div>
      <RightRailContent>
        <section className="rail-section">
          <h2>About these numbers</h2>
          <ul>
            <li>Category acceptance: suggestions where the writer used the suggested category.</li>
            <li>Tag acceptance: suggested tags writers added, out of all tags suggested.</li>
            <li>
              Agreement: submitted stories whose final category matches the suggested one, whether
              or not the writer clicked Use.
            </li>
          </ul>
        </section>
        <section className="rail-section">
          <h2>The AI never decides</h2>
          <p>Writers choose whether to use a suggestion, and editors decide what gets published.</p>
        </section>
      </RightRailContent>

      {state.kind === 'loading' && <PageLoader label="Loading AI metrics…" />}
      {state.kind === 'error' && (
        <>
          <FormError>{state.message}</FormError>
          <Button
            className="retry-button"
            onClick={() => {
              setState({ kind: 'loading' });
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </Button>
        </>
      )}
      {state.kind === 'ready' && <Metrics metrics={state.metrics} />}
    </div>
  );
}

function Metrics({ metrics: m }: { metrics: AiMetrics }) {
  const chartData = m.byLabel.map((l) => ({
    name: l.label,
    suggested: l.suggested,
    agreed: l.agreed,
  }));

  return (
    <>
      <section className="metrics-section" aria-labelledby="ai-model-heading">
        <h2 id="ai-model-heading">Model</h2>
        <dl className="readonly-list">
          <dt>Model version</dt>
          <dd>{m.modelVersion ?? 'No suggestions made yet'}</dd>
          <dt>Suggestions made</dt>
          <dd>{m.suggestions.toLocaleString()}</dd>
        </dl>
        <p className="metrics-note">
          Offline evaluation (accuracy, macro F1, baselines and the confusion matrix) is in the
          report. See <code>ai-service/reports/evaluation.md</code>.
        </p>
      </section>

      <section className="metrics-section" aria-labelledby="ai-live-heading">
        <h2 id="ai-live-heading">Live acceptance</h2>
        <dl className="metric-figures">
          <div>
            <dt>Category acceptance</dt>
            <dd>{rate(m.categoryAcceptanceRate)}</dd>
          </div>
          <div>
            <dt>Tag acceptance</dt>
            <dd>{rate(m.tagAcceptanceRate)}</dd>
          </div>
          <div>
            <dt>Agreement with final category</dt>
            <dd>{rate(m.agreementRate)}</dd>
          </div>
        </dl>
      </section>

      <section className="metrics-section" aria-labelledby="ai-labels-heading">
        <h2 id="ai-labels-heading">By label</h2>
        {m.byLabel.length === 0 ? (
          <p className="muted">
            No suggestions yet. Numbers appear once writers ask for suggestions.
          </p>
        ) : (
          <>
            <GroupedBarChart
              data={chartData}
              series={[
                { key: 'suggested', label: 'Suggested', tone: 'neutral' },
                { key: 'agreed', label: 'Agreed with final category', tone: 'accent' },
              ]}
              label="Bar chart of how often each label was suggested and how often the final category agreed. The table below has the same numbers."
            />
            <div className="table-scroll">
              <table className="data-table">
                <caption className="visually-hidden">Suggestions per label</caption>
                <thead>
                  <tr>
                    <th scope="col">Label</th>
                    <th scope="col" className="num">
                      Suggested
                    </th>
                    <th scope="col" className="num">
                      Used by writer
                    </th>
                    <th scope="col" className="num">
                      Agreed
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {m.byLabel.map((l) => (
                    <tr key={l.label}>
                      <th scope="row">{l.label}</th>
                      <td className="num">{l.suggested}</td>
                      <td className="num">{l.accepted}</td>
                      <td className="num">{l.agreed}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </>
  );
}
