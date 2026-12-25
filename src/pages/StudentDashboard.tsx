import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Ban, CheckCircle2, GraduationCap, ShieldAlert } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { authFetch } from '../lib/firebase';
import type { StudentSessionHistoryItem } from '../types';

export function StudentDashboard() {
  const { hostProfile } = useAuth();
  const [sessions, setSessions] = useState<StudentSessionHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);
  const navigate = useNavigate();

  const loadHistory = useCallback(async () => {
    try {
      setError(null);
      const res = await authFetch('/api/student/sessions');
      const data = (await res.json()) as {
        sessions?: StudentSessionHistoryItem[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Failed to load sessions');
      setSessions(data.sessions || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load joined sessions');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleJoinCode = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase();
    if (cleaned.length < 4) {
      setError('Enter a valid session code.');
      return;
    }
    setJoining(true);
    setError(null);
    try {
      const existingToken = sessionStorage.getItem(`livsy_participant_${cleaned}`) || undefined;
      const res = await authFetch(`/api/sessions/${encodeURIComponent(cleaned)}/join`, {
        method: 'POST',
        body: JSON.stringify({
          displayName: hostProfile?.name || '',
          existingToken,
        }),
      });
      const data = (await res.json()) as { token?: string; error?: string; blocked?: boolean };
      if (!res.ok || !data.token) {
        setError(data.error || 'Unable to join session.');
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

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 mb-1">
              <GraduationCap className="w-4 h-4" />
              Student Workspace
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-stone-900">
              Welcome, {hostProfile?.name || 'Student'}
            </h1>
          </div>
          <Link
            to="/join"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-stone-700 bg-[#FFFEFB] border border-[#E2DDD3] hover:bg-[#F6F3ED] rounded-lg self-start"
          >
            Join Anonymously Instead
          </Link>
        </div>

        {/* Join Live Session Card */}
        <section className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6">
          <h2 className="font-display text-lg font-semibold text-stone-900 mb-1">
            Join a Live Session
          </h2>
          <p className="text-sm text-stone-600 mb-4">
            Enter your teacher&apos;s session code to participate using your student account.
          </p>
          <form onSubmit={handleJoinCode} className="flex flex-col sm:flex-row gap-3 max-w-xl">
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              maxLength={8}
              placeholder="Enter session code"
              className="flex-1 px-3.5 py-2.5 text-sm font-mono-tabular uppercase tracking-widest border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
            <button
              type="submit"
              disabled={joining}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap"
            >
              {joining ? 'Joining...' : 'Join Class'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </section>

        {error && (
          <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Session History */}
        <section className="space-y-4">
          <h2 className="font-display text-lg font-semibold text-stone-900">
            Your Joined Sessions ({sessions.length})
          </h2>

          {loading ? (
            <div className="space-y-3">
              {[1, 2].map((i) => (
                <div
                  key={i}
                  className="h-20 bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl animate-pulse"
                />
              ))}
            </div>
          ) : sessions.length === 0 ? (
            <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-10 text-center">
              <p className="text-sm text-stone-600">
                You haven&apos;t joined any sessions with your student account yet. Enter a
                session code above to get started.
              </p>
            </div>
          ) : (
            <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl divide-y divide-[#E2DDD3]">
              {sessions.map((s) => (
                <div
                  key={s.sessionId}
                  className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 mb-1">
                      <span className="font-mono-tabular font-semibold text-stone-900">
                        Code {s.sessionCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{s.status}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {s.isBlocked ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-600">
                            <Ban className="w-3.5 h-3.5" />
                            Removed / Blocked
                          </span>
                        ) : s.strikes > 0 ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            {s.strikes}/3 Reports
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-teal-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Good Standing
                          </span>
                        )}
                      </span>
                    </div>
                    <h3 className="font-display text-base font-semibold text-stone-900">
                      {s.title}
                    </h3>
                    {s.isBlocked && s.blockedReason && (
                      <p className="text-xs text-red-600 mt-1">{s.blockedReason}</p>
                    )}
                  </div>

                  {!s.isBlocked && (
                    <Link
                      to={`/session/${s.sessionCode}`}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg self-start sm:self-center whitespace-nowrap"
                    >
                      Open Session
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
