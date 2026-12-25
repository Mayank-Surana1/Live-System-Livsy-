import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, GraduationCap, Presentation } from 'lucide-react';
import { LivsyLogo } from '../components/LivsyLogo';
import { Navbar } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import type { UserRole } from '../types';

export function Login() {
  const { firebaseUser, hostProfile, loading, signIn, authError } = useAuth();
  const [selectedRole, setSelectedRole] = useState<UserRole>(() => {
    const sp = new URLSearchParams(window.location.search);
    return sp.get('role') === 'student' ? 'student' : 'host';
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const redirectParam = params.get('redirect');
  const safeRedirect =
    redirectParam && redirectParam.startsWith('/') && !redirectParam.startsWith('//')
      ? redirectParam
      : undefined;
  const from = (location.state as { from?: string } | null)?.from || safeRedirect;

  useEffect(() => {
    if (!loading && firebaseUser && hostProfile) {
      if (from) {
        navigate(from, { replace: true });
      } else {
        navigate(hostProfile.role === 'student' ? '/student/dashboard' : '/host/dashboard', {
          replace: true,
        });
      }
    }
  }, [firebaseUser, hostProfile, loading, navigate, from]);

  const handleGoogleLogin = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const profile = await signIn(selectedRole);
      const targetRole = profile?.role ?? selectedRole;
      if (from) {
        navigate(from, { replace: true });
      } else {
        navigate(targetRole === 'student' ? '/student/dashboard' : '/host/dashboard', {
          replace: true,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in could not be completed.');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col app-canvas">
      <Navbar />

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-lg bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-8">
          <div className="mb-6">
            <div className="flex items-center gap-2.5 mb-3">
              <LivsyLogo size="md" />
              <p className="text-xs font-medium text-stone-500">Account Sign In</p>
            </div>
            <h1 className="font-display text-2xl font-bold text-stone-900">
              Sign in to Livsy
            </h1>
            <p className="text-sm text-stone-600 mt-2">
              Choose whether you are signing in as a teacher/host or as a student.
            </p>
          </div>

          {/* Separate Role Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-6">
            <button
              type="button"
              onClick={() => setSelectedRole('student')}
              className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                selectedRole === 'student'
                  ? 'border-teal-700 bg-teal-500/14'
                  : 'border-[#E2DDD3] bg-[#FFFEFB] hover:bg-[#F6F3ED]'
              }`}
            >
              <GraduationCap
                className={`w-5 h-5 mb-2 ${
                  selectedRole === 'student' ? 'text-teal-700' : 'text-stone-500'
                }`}
              />
              <div className="font-display text-sm font-semibold text-stone-900">
                Student Login
              </div>
              <div className="text-xs text-stone-600 mt-0.5">
                Join live classes, ask MCQs & view session history.
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSelectedRole('host')}
              className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                selectedRole === 'host'
                  ? 'border-teal-700 bg-teal-500/14'
                  : 'border-[#E2DDD3] bg-[#FFFEFB] hover:bg-[#F6F3ED]'
              }`}
            >
              <Presentation
                className={`w-5 h-5 mb-2 ${
                  selectedRole === 'host' ? 'text-teal-700' : 'text-stone-500'
                }`}
              />
              <div className="font-display text-sm font-semibold text-stone-900">
                Teacher / Host Login
              </div>
              <div className="text-xs text-stone-600 mt-0.5">
                Create sessions, run polls, moderate & view analytics.
              </div>
            </button>
          </div>

          {(error || authError) && (
            <div
              className="mb-5 p-3.5 rounded-lg border border-red-200 bg-red-50 text-sm text-red-700"
              role="alert"
            >
              {error || authError}
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={submitting || loading}
            className="w-full flex items-center justify-center gap-3 px-4 py-3 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            <span>
              {submitting
                ? 'Signing in...'
                : selectedRole === 'student'
                  ? 'Continue as Student with Google'
                  : 'Continue as Teacher / Host with Google'}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <div className="mt-6 pt-5 border-t border-[#E2DDD3] flex flex-wrap items-center justify-between gap-3 text-xs text-stone-500">
            <span>
              New here?{' '}
              <Link
                to={selectedRole === 'student' ? '/register/student' : '/register/host'}
                className="text-teal-700 font-medium hover:opacity-80"
              >
                Register as {selectedRole === 'student' ? 'Student' : 'Teacher / Host'}
              </Link>
            </span>
            <Link to="/join" className="text-stone-700 font-medium hover:opacity-80">
              Quick join with code
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
