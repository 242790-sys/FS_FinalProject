import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/utils';
import { SearchField } from './SearchField';

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}

function renderField(route = '/') {
  return renderWithProviders(
    <>
      <SearchField />
      <input aria-label="Other field" />
      <div contentEditable suppressContentEditableWarning data-testid="editor" />
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
    </>,
    { route },
  );
}

describe('SearchField', () => {
  it('"/" focuses the field, but not while typing elsewhere', async () => {
    const user = userEvent.setup();
    renderField();
    const field = screen.getByRole('searchbox', { name: 'Search Sonder' });

    await user.click(screen.getByLabelText('Other field'));
    await user.keyboard('/');
    expect(field).not.toHaveFocus();
    expect(screen.getByLabelText('Other field')).toHaveValue('/');

    fireEvent.keyDown(screen.getByTestId('editor'), { key: '/' });
    expect(field).not.toHaveFocus();

    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(document.body, { key: '/' });
    expect(field).toHaveFocus();
  });

  it('Esc clears the field; Enter goes to /search', async () => {
    const user = userEvent.setup();
    renderField();
    const field = screen.getByRole('searchbox', { name: 'Search Sonder' });
    await user.type(field, 'slow news');
    await user.keyboard('{Escape}');
    expect(field).toHaveValue('');
    await user.type(field, ' ai {Enter}');
    expect(screen.getByTestId('where')).toHaveTextContent('/search?q=ai');
  });

  it('an empty search on /search keeps the filters', async () => {
    const user = userEvent.setup();
    renderField('/search?q=ai&category=tech&page=3');
    const field = screen.getByRole('searchbox', { name: 'Search Sonder' });
    expect(field).toHaveValue('ai');
    await user.clear(field);
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/search\?category=tech$/);
  });
});
