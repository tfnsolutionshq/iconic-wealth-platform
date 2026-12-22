import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { CtaBand, SiteFooter, SiteHeader } from '../features/website/components/SiteChrome';
import { useAuth } from '../contexts/AuthContext';
import { paths } from '../routes/paths';

const PASSWORD_RECOVERY: string[] = [paths.forgotPassword, paths.resetPassword];

/** Public website pages: header, page, call to action, footer. */
export function SiteLayout() {
  const { session } = useAuth();
  if (session?.kind === 'admin') return <Navigate to={paths.admin.home} replace />;
  return <div className="min-w-0 overflow-x-clip"><SiteHeader /><main className="min-w-0 overflow-x-clip"><Outlet /></main><CtaBand /><SiteFooter /></div>;
}

/**
 * Log in and register: their own split layout, footer only.
 * Redirects already-authenticated users straight to their dashboard
 * so they never see the login form while a session is active. Password
 * recovery pages always open, so an emailed reset link works while signed in.
 */
export function AuthLayout() {
  const { session } = useAuth();
  const { pathname } = useLocation();
  const redirect = !PASSWORD_RECOVERY.includes(pathname.replace(/\/+$/, ''));
  if (redirect && session?.kind === 'admin') return <Navigate to={paths.admin.home} replace />;
  if (redirect && session?.kind === 'member') return <Navigate to={paths.member.home} replace />;
  return <div className="min-w-0 overflow-x-clip"><main className="min-w-0 overflow-x-clip"><Outlet /></main><SiteFooter /></div>;
}
