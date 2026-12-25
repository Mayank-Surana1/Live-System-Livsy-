import { Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';
import type { UserRole } from '../types';

interface ProtectedRouteProps {
  children: ReactNode;
  allowedRole?: UserRole;
}

export function ProtectedRoute({ children, allowedRole }: ProtectedRouteProps) {
  const { firebaseUser, hostProfile, loading } = useAuth();
  const location = useLocation();

  if (loading || (firebaseUser && allowedRole && !hostProfile)) {
    return (
      <div className="min-h-screen app-canvas flex items-center justify-center">
        <div className="text-sm text-stone-500 font-medium">Verifying account access...</div>
      </div>
    );
  }

  if (!firebaseUser) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (allowedRole && hostProfile && hostProfile.role !== allowedRole) {
    const fallback =
      hostProfile.role === 'student' ? '/student/dashboard' : '/host/dashboard';
    return <Navigate to={fallback} replace />;
  }

  return <>{children}</>;
}
