import { createBrowserRouter, RouterProvider } from 'react-router';
import { WAKE_CHECK_ENABLED } from './api/wake';
import { ServerWakeNotice } from './components/ui/ServerWakeNotice';
import { ToastProvider } from './components/ui/Toast';
import { AuthProvider } from './context/AuthProvider';
import { NotificationProvider } from './context/NotificationProvider';
import { ThemeProvider } from './context/ThemeProvider';
import { AppRoutes } from './routes/AppRoutes';

function Root() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <NotificationProvider>
            <AppRoutes />
          </NotificationProvider>
        </AuthProvider>
      </ToastProvider>
      {WAKE_CHECK_ENABLED && <ServerWakeNotice />}
    </ThemeProvider>
  );
}

/*
 * A data router (rather than <BrowserRouter>) so screens can use useBlocker, e.g. the
 * article editor's "Leave without saving?" prompt. Routes themselves stay declarative
 * in <AppRoutes>, mounted under a single splat route.
 */
const router = createBrowserRouter([{ path: '*', element: <Root /> }]);

export default function App() {
  return <RouterProvider router={router} />;
}
