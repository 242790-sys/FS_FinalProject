import { X } from 'lucide-react';
import { useContext, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../ui/Button';
import { RightRailTargetContext } from './rightRailContext';
import './RightRail.css';

interface RightRailProps {
  slotRef: Ref<HTMLDivElement>;
  /** Tablet only: whether the collapsible panel is open. */
  open: boolean;
  onClose: () => void;
}

/** Contextual white rail. Pages fill it with <RightRailContent>. */
export function RightRail({ slotRef, open, onClose }: RightRailProps) {
  return (
    <aside
      id="right-rail"
      className={`right-rail on-rail${open ? ' is-open' : ''}`}
      aria-label="Context"
    >
      <div className="right-rail-close">
        <Button variant="ghost" aria-label="Hide side panel" onClick={onClose}>
          <X size={20} aria-hidden="true" />
        </Button>
      </div>
      <div ref={slotRef} className="right-rail-slot" />
      <div className="right-rail-default">
        <section className="rail-section">
          <h2>About Sonder</h2>
          <p>
            A place to read, write and discover stories, reviewed by editors before they go live.
          </p>
        </section>
        <p className="rail-tagline">Read • Write • Discover</p>
      </div>
    </aside>
  );
}

/** Renders its children inside the right rail of the current shell. */
export function RightRailContent({ children }: { children: ReactNode }) {
  const target = useContext(RightRailTargetContext);
  if (!target) return null;
  return createPortal(children, target);
}
