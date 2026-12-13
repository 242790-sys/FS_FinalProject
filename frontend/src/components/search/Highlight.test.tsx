import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Highlight } from './Highlight';

describe('Highlight', () => {
  it('wraps matches in <mark>', () => {
    const { container } = render(
      <p>
        <Highlight text="How «AI» reads «news»" />
      </p>,
    );
    const marks = container.querySelectorAll('mark');
    expect([...marks].map((m) => m.textContent)).toEqual(['AI', 'news']);
    expect(container.querySelector('p')).toHaveTextContent('How AI reads news');
  });

  it('shows markup in the headline as text instead of running it', () => {
    const { container } = render(
      <p>
        <Highlight text={'<script>alert(1)</script> «<b>bold</b>» <img src=x onerror=alert(1)>'} />
      </p>,
    );
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('b')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('p')).toHaveTextContent('<script>alert(1)</script>');
    expect(container.querySelector('mark')).toHaveTextContent('<b>bold</b>');
  });
});
