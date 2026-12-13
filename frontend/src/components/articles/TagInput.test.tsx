import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as tagsApi from '../../api/tags';
import { renderWithProviders } from '../../test/utils';
import { TagInput } from './TagInput';

vi.mock('../../api/tags', () => ({
  searchTags: vi.fn(),
}));

function Harness({ initial = [] as string[] }) {
  const [tags, setTags] = useState(initial);
  return <TagInput value={tags} onChange={setTags} />;
}

function chips(): string[] {
  const list = screen.queryByRole('list', { name: 'Added tags' });
  if (!list) return [];
  return Array.from(list.querySelectorAll('li > span')).map((s) => s.textContent ?? '');
}

describe('TagInput', () => {
  beforeEach(() => {
    vi.mocked(tagsApi.searchTags).mockResolvedValue([]);
  });

  it('adds tags with Enter and comma, normalised to lowercase', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness />);
    const input = screen.getByRole('combobox', { name: 'Tags' });
    await user.type(input, 'Machine Learning{Enter}');
    await user.type(input, 'AI,');
    expect(chips()).toEqual(['machine learning', 'ai']);
  });

  it('stops at 5 tags and says why', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness initial={['a', 'b', 'c', 'd', 'e']} />);
    await user.type(screen.getByRole('combobox', { name: 'Tags' }), 'sixth{Enter}');
    expect(chips()).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(screen.getByText(/5 of 5 tags added/)).toBeInTheDocument();
    expect(screen.getByText(/You can add up to 5 tags/)).toBeInTheDocument();
  });

  it('removes chips from the keyboard', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Harness initial={['one', 'two', 'three']} />);
    const input = screen.getByRole('combobox', { name: 'Tags' });

    // Backspace in the empty field removes the last tag.
    await user.click(input);
    await user.keyboard('{Backspace}');
    expect(chips()).toEqual(['one', 'two']);

    // Delete on a focused chip's remove button removes that tag.
    screen.getByRole('button', { name: 'Remove tag one' }).focus();
    await user.keyboard('{Delete}');
    expect(chips()).toEqual(['two']);

    // Enter on the remove button works too (it's a real button).
    screen.getByRole('button', { name: 'Remove tag two' }).focus();
    await user.keyboard('{Enter}');
    expect(chips()).toEqual([]);
  });

  it('suggests existing tags and picks one with the arrow keys', async () => {
    vi.mocked(tagsApi.searchTags).mockResolvedValue([
      { id: '1', name: 'design', slug: 'design' },
      { id: '2', name: 'design systems', slug: 'design-systems' },
    ]);
    const user = userEvent.setup();
    renderWithProviders(<Harness />);
    const input = screen.getByRole('combobox', { name: 'Tags' });
    await user.type(input, 'des');
    expect(await screen.findByRole('option', { name: 'design systems' })).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(chips()).toEqual(['design systems']);
    expect(tagsApi.searchTags).toHaveBeenCalledWith('des', expect.anything());
  });
});
