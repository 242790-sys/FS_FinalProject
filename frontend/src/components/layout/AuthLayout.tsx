import type { ReactNode } from 'react';
import { Logo } from './Logo';
import './AuthLayout.css';

/** Centred form on the neutral canvas, no rails (docs/07 §4.1). */
export function AuthLayout({
  title,
  intro,
  children,
  footer,
}: {
  title: string;
  intro?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="auth-page">
      <header className="auth-header">
        <Logo />
      </header>
      <main id="main" className="auth-main">
        <h1>{title}</h1>
        {intro && <p className="auth-intro">{intro}</p>}
        {children}
        {footer && <div className="auth-footer">{footer}</div>}
      </main>
    </div>
  );
}
