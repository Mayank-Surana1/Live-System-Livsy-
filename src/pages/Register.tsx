import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, GraduationCap, Presentation } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import type { UserRole } from '../types';

interface RegisterProps {
  presetRole?: UserRole;
}

export function Register({ presetRole }: RegisterProps) {
  const [searchParams] = useSearchParams();
  const paramRole = searchParams.get('role');
  const redirectParam = searchParams.get('redirect');
  const safeRedirect =
    redirectParam && redirectParam.startsWith('/') && !redirectParam.startsWith('//')
      ? redirectParam
      : undefined;
  const initialRole: UserRole =
    presetRole ?? (paramRole === 'student' ? 'student' : paramRole === 'host' ? 'host' : 'student');

  const [role, setRole] = useState<UserRole>(initialRole);
  const [roleConfirmed, setRoleConfirmed] = useState<boolean>(
    Boolean(presetRole || paramRole === 'student' || paramRole === 'host'),
  );
  const { firebaseUser, hostProfile, signIn, updateProfile, loading } = useAuth();
  const [displayName, setDisplayName] = useState(hostProfile?.name || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const handleGoogleSignUp = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const profile = await signIn(role);
      if (profile && !displayName) {
        setDisplayName(profile.name);
      }
      setSubmitting(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register account.');
      setSubmitting(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    const finalName = (displayName || hostProfile?.name || '').trim();
    if (finalName.length < 2) {
      setError('Enter a name of at least 2 characters.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await updateProfile({ name: finalName, role });
      navigate(safeRedirect || (role === 'student' ? '/student/dashboard' : '/host/dashboard'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile.');
      setSubmitting(false);
    }
  };

  // Dedicated role chooser if visiting /register without choosing student or host
  if (!roleConfirmed && !firebaseUser) {
    return (
      <div className="min-h-screen flex flex-col app-canvas">
        <Navbar />
        <main className="flex-1 flex items-center justify-center px-4 py-12">
          <div className="w-full max-w-3xl space-y-6">
            <div className="text-center">
              <p className="text-xs font-medium text-stone-500 mb-2">Separate Registration</p>
              <h1 className="font-display text-3xl font-bold text-stone-900">
                Choose how you want to register
              </h1>
              <p className="text-sm text-stone-600 mt-2">
                Students and Teachers / Hosts have separate registration paths and dashboards.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Link
                to="/register/student"
                onClick={() => {
                  setRole('student');
                  setRoleConfirmed(true);
                }}
                className="group bg-[#FFFEFB] border border-[#E2DDD3] hover:border-teal-700 rounded-xl p-8 transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="w-11 h-11 rounded-lg bg-teal-500/12 text-teal-700 flex items-center justify-center mb-5">
                    <GraduationCap className="w-6 h-6" />
                  </div>
                  <h2 className="font-display text-xl font-bold text-stone-900">
                    Register as Student
                  </h2>
                  <p className="text-sm text-stone-600 mt-2 leading-relaxed">
                    Join classes with your saved profile, ask open or multiple-choice questions,
                    vote in polls, and track all sessions you attend.
                  </p>
                </div>
                <div className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-teal-700">
                  Continue as Student
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                </div>
              </Link>

              <Link
                to="/register/host"
                onClick={() => {
                  setRole('host');
                  setRoleConfirmed(true);
                }}
                className="group bg-[#FFFEFB] border border-[#E2DDD3] hover:border-teal-700 rounded-xl p-8 transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="w-11 h-11 rounded-lg bg-[#EFEBE2] text-stone-900 flex items-center justify-center mb-5">
                    <Presentation className="w-6 h-6" />
                  </div>
                  <h2 className="font-display text-xl font-bold text-stone-900">
                    Register as Teacher / Host
                  </h2>
                  <p className="text-sm text-stone-600 mt-2 leading-relaxed">
                    Create live sessions, generate QR codes, launch polls and quizzes, moderate
                    messages, remove disruptive users, and export AI reports.
                  </p>
                </div>
                <div className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-teal-700">
                  Continue as Teacher / Host
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                </div>
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const isStudent = role === 'student';

  return (
    <div className="min-h-screen flex flex-col app-canvas">
      <Navbar />

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-8">
          <div className="mb-6">
            <div className="flex items-center justify-between mb-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700">
                {isStudent ? (
                  <>
                    <GraduationCap className="w-4 h-4" />
                    Student Registration
                  </>
                ) : (
                  <>
                    <Presentation className="w-4 h-4" />
                    Teacher / Host Registration
                  </>
                )}
              </span>
              <Link
                to={isStudent ? '/register/host' : '/register/student'}
                onClick={() => setRole(isStudent ? 'host' : 'student')}
                className="text-xs text-stone-500 hover:text-stone-900 "
              >
                Switch to {isStudent ? 'Host' : 'Student'}
              </Link>
            </div>
            <h1 className="font-display text-2xl font-bold text-stone-900">
              {firebaseUser
                ? `Complete ${isStudent ? 'Student' : 'Host'} Profile`
                : `Create ${isStudent ? 'Student' : 'Teacher / Host'} Account`}
            </h1>
            <p className="text-sm text-stone-600 mt-2">
              {isStudent
                ? 'Save your student identity to track sessions, participate in quizzes, and submit questions.'
                : 'Authenticate with Google to create sessions, polls, and live moderated Q&A rooms.'}
            </p>
          </div>

          {error && (
            <div
              className="mb-5 p-3.5 rounded-lg border border-red-200 bg-red-50 text-sm text-red-700"
              role="alert"
            >
              {error}
            </div>
          )}

          {!firebaseUser ? (
            <>
              <button
                type="button"
                onClick={handleGoogleSignUp}
                disabled={submitting || loading}
                className="w-full flex items-center justify-center gap-3 px-4 py-3 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                <span>
                  {submitting
                    ? 'Connecting...'
                    : `Sign up as ${isStudent ? 'Student' : 'Teacher / Host'} with Google`}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {isStudent && (
                <div className="mt-5 pt-5 border-t border-[#E2DDD3] text-center space-y-3">
                  <p className="text-xs text-stone-600">
                    On your phone for a live class? Join right away with Anonymous or Display Name
                    mode—no Google account needed.
                  </p>
                  <Link
                    to="/join"
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-stone-900 bg-[#F2EFE9] hover:bg-[#E7E2D8] border border-[#DDD7CB] rounded-lg transition-colors"
                  >
                    Join Live Session Directly
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              )}

              <p className="mt-6 text-xs text-stone-500 text-center">
                Already have an account?{' '}
                <Link
                  to={`/login?role=${role}${safeRedirect ? `&redirect=${encodeURIComponent(safeRedirect)}` : ''}`}
                  className="text-teal-700 font-semibold hover:text-teal-800"
                >
                  Sign in here
                </Link>
              </p>
            </>
          ) : (
            <form onSubmit={handleSaveProfile} className="space-y-5">
              <div className="flex items-center gap-2 text-sm text-teal-700 font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Signed in as {hostProfile?.email || firebaseUser.email}</span>
              </div>

              <div>
                <label
                  htmlFor="displayName"
                  className="block text-sm font-medium text-stone-700 mb-1.5"
                >
                  {isStudent ? 'Student Full Name' : 'Presenter / Teacher Name'}
                </label>
                <input
                  id="displayName"
                  type="text"
                  value={displayName || hostProfile?.name || ''}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={isStudent ? 'e.g. Aarav Sharma' : 'e.g. Prof. Maya Lin'}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                <span>
                  {submitting
                    ? 'Saving...'
                    : isStudent
                      ? 'Go to Student Dashboard'
                      : 'Go to Host Dashboard'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
