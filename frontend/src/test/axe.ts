import { expect } from 'vitest';
import { configureAxe } from 'vitest-axe';

/**
 * axe-core via vitest-axe. jsdom has no layout or computed colours, so `color-contrast`
 * is off here; contrast is checked against the tokens instead (see UI-CHECKLIST.md).
 */
const runAxe = configureAxe({
  rules: {
    'color-contrast': { enabled: false },
    // A page rendered on its own has no shell landmarks around it.
    region: { enabled: false },
  },
});

/** Fails with a readable list ("rule: help (n nodes)") when axe finds violations. */
export async function expectNoAxeViolations(container: Element): Promise<void> {
  const results = await runAxe(container);
  const summary = results.violations.map(
    (v) =>
      `${v.id}: ${v.help} (${v.nodes.length} node${v.nodes.length === 1 ? '' : 's'}): ${v.nodes
        .slice(0, 3)
        .map((n) => n.html)
        .join(' | ')}`,
  );
  expect(summary).toEqual([]);
}
