import { Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';
import type { UserRole } from '../types';

interface ProtectedRouteProps {
  children: ReactNode;
  allowedRole?: UserRole;
}

export function ProtectedRoute({ children, allowedRole }: ProtectedRouteProps) {
  const { firebaseUser, hostProfile, loading, authError, refreshProfile, signOut } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen app-canvas flex items-center justify-center">
        <div className="text-sm text-stone-500 font-medium">Verifying account access...</div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (allowedRole && !hostProfile) {
    return (
      <div className="min-h-screen app-canvas flex items-center justify-center px-6">
        <div className="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-lg font-semibold text-stone-900">Unable to verify your account</h1>
          <p className="mt-2 text-sm text-stone-500">
            {authError || 'Account synchronization is currently unavailable.'}
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <button
              type="button"
              onClick={() => void refreshProfile()}
              className="rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white"
            >
              Try again
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (allowedRole && hostProfile && hostProfile.role !== allowedRole) {
    const fallback =
      hostProfile.role === 'student' ? '/student/dashboard' : '/host/dashboard';
    return <Navigate to={fallback} replace />;
  }

  return <>{children}</>;
}
