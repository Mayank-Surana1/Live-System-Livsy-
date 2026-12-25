import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, UserCheck } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { authFetch } from '../lib/firebase';

export function JoinSession() {
  const { firebaseUser, hostProfile } = useAuth();
  const [searchParams] = useSearchParams();
  const [sessionCode, setSessionCode] = useState(() =>
    (searchParams.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8),
  );
  const [displayName, setDisplayName] = useState(
    hostProfile?.role === 'student' ? hostProfile.name : '',
  );
  const [anonymous, setAnonymous] = useState(hostProfile?.role !== 'student');
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = sessionCode.trim().toUpperCase();
    if (cleaned.length < 4) {
      setError('Please enter a valid session code.');
      return;
    }

    setError(null);
    setJoining(true);

    try {
      const existingToken = sessionStorage.getItem(`livsy_participant_${cleaned}`) || undefined;
      const body = JSON.stringify({
        displayName: anonymous ? '' : displayName.trim(),
        existingToken,
      });
      const res = firebaseUser
        ? await authFetch(`/api/sessions/${encodeURIComponent(cleaned)}/join`, {
            method: 'POST',
            body,
          })
        : await fetch(`/api/sessions/${encodeURIComponent(cleaned)}/join`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
          });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setError(data.error || 'Could not join session.');
        setJoining(false);
        return;
      }
      sessionStorage.setItem(`livsy_participant_${cleaned}`, data.token);
      navigate(`/session/${cleaned}`);
    } catch {
      setError('Network error while joining session.');
      setJoining(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col app-canvas">
      <Navbar />

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-8">
          <div className="mb-6">
            <p className="text-xs font-medium text-stone-500 mb-2">Audience Entry</p>
            <h1 className="font-display text-2xl font-bold text-stone-900">
              Join a Live Session
            </h1>
            <p className="text-sm text-stone-600 mt-2">
              Enter the code shown on the presenter screen. No account is required.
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

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="joinCode"
                className="block text-sm font-medium text-stone-700 mb-1.5"
              >
                Session Code
              </label>
              <input
                id="joinCode"
                type="text"
                value={sessionCode}
                onChange={(e) =>
                  setSessionCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                }
                maxLength={8}
                placeholder="Enter session code"
                className="w-full px-3.5 py-2.5 text-base font-mono-tabular uppercase tracking-widest border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                required
              />
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-stone-700">Participation Mode</span>
                <div className="flex items-center gap-1 p-1 bg-[#EFEBE2] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setAnonymous(true)}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      anonymous ? 'bg-[#FFFEFB] text-stone-900 shadow-xs' : 'text-stone-600'
                    }`}
                  >
                    Anonymous
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnonymous(false)}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      !anonymous ? 'bg-[#FFFEFB] text-stone-900 shadow-xs' : 'text-stone-600'
                    }`}
                  >
                    Display Name
                  </button>
                </div>
              </div>

              {!anonymous && (
                <div>
                  <label
                    htmlFor="displayName"
                    className="block text-xs font-medium text-stone-600 mb-1.5"
                  >
                    Display Name (shown on quizzes & Q&A)
                  </label>
                  <input
                    id="displayName"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={60}
                    placeholder="e.g. Jordan"
                    className="w-full px-3.5 py-2 text-sm border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                  />
                </div>
              )}

              {anonymous && (
                <div className="flex items-center gap-2 text-xs text-stone-500">
                  <UserCheck className="w-4 h-4 text-stone-400 shrink-0" />
                  <span>Your identity is not shown on public polls or Q&A boards.</span>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={joining}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              <span>{joining ? 'Joining...' : 'Enter Session'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#E2DDD3] text-xs text-stone-500 text-center">
            Presenting today?{' '}
            <Link to="/login" className="text-teal-700 font-medium hover:opacity-80">
              Host Sign In
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
