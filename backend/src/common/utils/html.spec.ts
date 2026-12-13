import {
  countWords,
  deriveExcerpt,
  htmlToText,
  isOwnUploadUrl,
  readingMinutes,
  sanitizeArticleHtml,
} from './html';

const OWN_IMG = '/api/v1/uploads/3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b.png';

describe('sanitizeArticleHtml', () => {
  it('strips an <img onerror> XSS payload', () => {
    const out = sanitizeArticleHtml('<p>Hi</p><img src=x onerror=alert(1)>');
    expect(out).toBe('<p>Hi</p>');
    expect(out).not.toMatch(/onerror|alert/);
  });

  it('removes <script> and its content', () => {
    const out = sanitizeArticleHtml(
      '<p>Safe</p><script>alert("x")</script><style>p{}</style>',
    );
    expect(out).toBe('<p>Safe</p>');
  });

  it('drops event handlers, styles and javascript: links', () => {
    const out = sanitizeArticleHtml(
      '<p onclick="x()" style="color:red">A <a href="javascript:alert(1)">b</a></p>',
    );
    expect(out).not.toMatch(/onclick|style|javascript/);
    expect(out).toContain(
      '<p>A <a rel="noopener noreferrer nofollow">b</a></p>',
    );
  });

  it('keeps the allow-list and forces rel on links', () => {
    const html =
      '<h2>T</h2><p><strong>b</strong> <em>i</em> <a href="https://example.com" rel="opener" target="_blank">l</a></p>' +
      '<ul><li>1</li></ul><ol><li>2</li></ol><blockquote>q</blockquote><pre><code>c</code></pre>';
    const out = sanitizeArticleHtml(html);
    expect(out).toContain('<h2>T</h2>');
    expect(out).toContain('<strong>b</strong>');
    expect(out).toContain(
      '<a href="https://example.com" rel="noopener noreferrer nofollow">l</a>',
    );
    expect(out).not.toContain('target');
    expect(out).toContain('<pre><code>c</code></pre>');
  });

  it('only keeps images served from our uploads path', () => {
    expect(sanitizeArticleHtml(`<img src="${OWN_IMG}" alt="a">`)).toBe(
      `<img src="${OWN_IMG}" alt="a" />`,
    );
    for (const src of [
      'https://evil.example/x.png',
      '//evil.example/x.png',
      'data:image/png;base64,AAAA',
      '/api/v1/uploads/../../etc/passwd',
      '/api/v1/uploads/not-a-uuid.png',
      `${OWN_IMG}?x=1`,
    ]) {
      expect(sanitizeArticleHtml(`<img src="${src}">`)).toBe('');
    }
  });

  it('removes iframes, forms and svg', () => {
    const out = sanitizeArticleHtml(
      '<iframe src="https://x"></iframe><form><input></form><svg onload="x()"></svg><p>ok</p>',
    );
    expect(out).toBe('<p>ok</p>');
  });
});

describe('isOwnUploadUrl', () => {
  it('accepts only uuid file names with an image extension', () => {
    expect(isOwnUploadUrl(OWN_IMG)).toBe(true);
    expect(isOwnUploadUrl(OWN_IMG.replace('.png', '.svg'))).toBe(false);
    expect(isOwnUploadUrl(undefined)).toBe(false);
  });
});

describe('htmlToText', () => {
  it('removes tags, decodes entities and separates blocks', () => {
    expect(htmlToText('<p>Fish &amp; chips</p><p>2 &lt; 3</p>')).toBe(
      'Fish & chips 2 < 3',
    );
    expect(htmlToText('<h2>A</h2><ul><li>b</li><li>c</li></ul>')).toBe('A b c');
  });
});

describe('reading time', () => {
  it('counts words', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('  one two\nthree ')).toBe(3);
  });

  it('is 0 for an empty body and at least 1 otherwise, at ~225 wpm', () => {
    expect(readingMinutes('')).toBe(0);
    expect(readingMinutes('word')).toBe(1);
    expect(readingMinutes(Array(225).fill('w').join(' '))).toBe(1);
    expect(readingMinutes(Array(226).fill('w').join(' '))).toBe(2);
    expect(readingMinutes(Array(1000).fill('w').join(' '))).toBe(5);
  });
});

describe('deriveExcerpt', () => {
  it('returns short text unchanged', () => {
    expect(deriveExcerpt('Short body.')).toBe('Short body.');
  });

  it('cuts long text at a word boundary with an ellipsis', () => {
    const text = Array(100).fill('lorem').join(' ');
    const out = deriveExcerpt(text);
    expect(out.length).toBeLessThanOrEqual(201);
    expect(out.endsWith('…')).toBe(true);
    expect(out).not.toMatch(/\s…$/);
    expect(
      out
        .slice(0, -1)
        .split(' ')
        .every((w) => w === 'lorem'),
    ).toBe(true);
  });
});
