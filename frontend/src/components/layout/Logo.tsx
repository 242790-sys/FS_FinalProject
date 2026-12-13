import { Link } from 'react-router';
import { useTheme } from '../../context/theme';

/** Horizontal Sonder logo; dark/light variant per docs/07 §1. */
export function Logo({ className }: { className?: string }) {
  const { theme } = useTheme();
  const src =
    theme === 'dark'
      ? '/brand/sonder-primary-horizontal-dark-bg.svg'
      : '/brand/sonder-primary-horizontal.svg';
  return (
    <Link to="/" className={['logo', className].filter(Boolean).join(' ')}>
      <img src={src} alt="Sonder home" width={100} height={32} />
    </Link>
  );
}
