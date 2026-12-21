import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { publishWaking } from '../../api/wake';
import { ServerWakeNotice } from './ServerWakeNotice';

describe('ServerWakeNotice', () => {
  it('tells people the server is starting, only while it is', () => {
    render(<ServerWakeNotice />);
    expect(screen.queryByText(/Starting Sonder/)).toBeNull();

    act(() => publishWaking(true));
    expect(screen.getByRole('status')).toHaveTextContent(/Starting Sonder/);

    act(() => publishWaking(false));
    expect(screen.queryByText(/Starting Sonder/)).toBeNull();
  });
});
