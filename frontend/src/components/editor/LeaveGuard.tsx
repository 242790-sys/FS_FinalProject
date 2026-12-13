import { useContext, useEffect } from 'react';
import { UNSAFE_DataRouterContext, useBlocker, type BlockerFunction } from 'react-router';
import { ConfirmDialog } from '../ui/ConfirmDialog';

interface LeaveGuardProps {
  /** True while there are changes that haven't been saved. */
  when: boolean;
  /** Extra check per navigation; return false to let it through. */
  shouldBlock?: BlockerFunction;
}

/**
 * Warns before leaving with unsaved changes: the browser's own prompt on reload/close
 * (beforeunload) and a confirm dialog for in-app navigation (router blocker).
 * The blocker needs a data router; under a plain <MemoryRouter> (tests) only the
 * beforeunload part runs.
 */
export function LeaveGuard(props: LeaveGuardProps) {
  const dataRouter = useContext(UNSAFE_DataRouterContext);
  useEffect(() => {
    if (!props.when) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Legacy browsers need returnValue set to show the prompt.
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [props.when]);

  return dataRouter ? <RouterBlocker {...props} /> : null;
}

function RouterBlocker({ when, shouldBlock }: LeaveGuardProps) {
  const blocker = useBlocker((args) => {
    if (!when) return false;
    if (args.currentLocation.pathname === args.nextLocation.pathname) return false;
    return shouldBlock ? shouldBlock(args) : true;
  });

  // If the changes get saved while the dialog is open, let the navigation through.
  useEffect(() => {
    if (blocker.state === 'blocked' && !when) blocker.proceed();
  }, [blocker, when]);

  return (
    <ConfirmDialog
      open={blocker.state === 'blocked'}
      title="Leave without saving?"
      confirmLabel="Leave without saving"
      cancelLabel="Keep editing"
      onConfirm={() => blocker.proceed?.()}
      onCancel={() => blocker.reset?.()}
    >
      <p>You have changes that haven't been saved yet. If you leave now, they'll be lost.</p>
    </ConfirmDialog>
  );
}
