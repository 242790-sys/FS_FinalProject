import { render, type RenderOptions } from '@testing-library/react';
import { useState, type ReactElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { RightRailTargetContext } from '../components/layout/rightRailContext';
import { ToastProvider } from '../components/ui/Toast';
import { AuthContext, type AuthValue } from '../context/auth';
import { ThemeProvider } from '../context/ThemeProvider';
import type { Role, UserDto } from '../types';

export function makeUser(role: Role, overrides: Partial<UserDto> = {}): UserDto {
  return {
    id: `${role.toLowerCase()}-1`,
    name: `${role.charAt(0)}${role.slice(1).toLowerCase()} User`,
    email: `${role.toLowerCase()}@sonder.test`,
    role,
    bio: null,
    avatarUrl: null,
    isActive: true,
    createdAt: '2026-01-01T00:00:00Z',
    lastLoginAt: null,
    ...overrides,
  };
}

export function fakeAuth(overrides: Partial<AuthValue> = {}): AuthValue {
  return {
    user: null,
    status: 'anonymous',
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
    updateUser: vi.fn(),
    ...overrides,
  };
}

interface Options extends Omit<RenderOptions, 'wrapper'> {
  auth?: Partial<AuthValue>;
  route?: string;
  /** Render <RightRailContent> into a stand-in right rail (an <aside>). */
  withRail?: boolean;
}

/** Stand-in for the shell's right rail so pages can portal content into it. */
function RailHost({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  return (
    <RightRailTargetContext.Provider value={target}>
      {children}
      <aside aria-label="Context" className="on-rail" ref={setTarget} />
    </RightRailTargetContext.Provider>
  );
}

export function renderWithProviders(
  ui: ReactElement,
  { auth, route = '/', withRail = false, ...options }: Options = {},
) {
  const value = fakeAuth(auth);
  function Wrapper({ children }: { children: ReactNode }) {
    const content = withRail ? <RailHost>{children}</RailHost> : children;
    return (
      <MemoryRouter initialEntries={[route]}>
        <ThemeProvider>
          <ToastProvider>
            <AuthContext.Provider value={value}>{content}</AuthContext.Provider>
          </ToastProvider>
        </ThemeProvider>
      </MemoryRouter>
    );
  }
  return { auth: value, ...render(ui, { wrapper: Wrapper, ...options }) };
}
