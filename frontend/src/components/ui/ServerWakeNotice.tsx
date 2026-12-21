import { useEffect, useState } from 'react';
import { subscribeWaking } from '../../api/wake';
import { Spinner } from './Spinner';
import './Toast.css';

/** Shown while a hosted server that fell asleep starts again (see api/wake.ts). */
export function ServerWakeNotice() {
  const [waking, setWaking] = useState(false);
  useEffect(() => subscribeWaking(setWaking), []);
  return (
    <div className="toast-region wake-region" role="status" aria-live="polite">
      {waking && (
        <div className="toast">
          <Spinner size={16} label="" />
          <span>Starting Sonder. The first visit after a quiet spell can take up to a minute.</span>
        </div>
      )}
    </div>
  );
}
