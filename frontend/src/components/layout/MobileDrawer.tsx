import { X } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { Button } from '../ui/Button';
import './MobileDrawer.css';

/** < 768 px navigation drawer: focus-trapped, Esc closes, focus returns to the menu button. */
export function MobileDrawer({
  open,
  onClose,
  id,
  children,
}: {
  open: boolean;
  onClose: () => void;
  id: string;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, open, { onEscape: onClose });
  if (!open) return null;
  return (
    <div className="drawer-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={panelRef}
        id={id}
        className="drawer on-rail"
        role="dialog"
        aria-modal="true"
        aria-label="Navigation"
      >
        <div className="drawer-header">
          <img src="/brand/sonder-quill-mark-white.svg" alt="" width={28} height={28} />
          <Button variant="ghost" aria-label="Close menu" onClick={onClose}>
            <X size={22} aria-hidden="true" />
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}
