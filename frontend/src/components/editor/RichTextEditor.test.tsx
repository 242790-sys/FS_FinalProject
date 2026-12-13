import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RichTextEditor } from './RichTextEditor';

describe('RichTextEditor', () => {
  it('renders a labelled editor and an accessible formatting toolbar with one tab stop', async () => {
    render(<RichTextEditor value="<p>Hello</p>" onChange={vi.fn()} />);
    const toolbar = screen.getByRole('toolbar', { name: 'Formatting' });
    const bold = screen.getByRole('button', { name: 'Bold' });
    expect(bold).toHaveAttribute('aria-pressed', 'false');
    expect(bold).toHaveAttribute('tabindex', '0');
    expect(screen.getByRole('button', { name: 'Italic' })).toHaveAttribute('tabindex', '-1');
    expect(await screen.findByRole('textbox', { name: 'Story' })).toHaveTextContent('Hello');

    const user = userEvent.setup();
    bold.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('button', { name: 'Italic' })).toHaveFocus();
    expect(toolbar).toBeInTheDocument();
  });

  it('hides the toolbar when read-only', () => {
    render(<RichTextEditor value="<p>Locked</p>" onChange={vi.fn()} editable={false} />);
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
  });

  it('asks for a safe web address before adding a link', async () => {
    const user = userEvent.setup();
    render(<RichTextEditor value="<p>Hello</p>" onChange={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Link' }));
    const input = screen.getByLabelText('Link address');
    await user.type(input, 'javascript:alert(1)');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(
      screen.getByText('Enter a web address that starts with http:// or https://.'),
    ).toBeInTheDocument();
  });
});
