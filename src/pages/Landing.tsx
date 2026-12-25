import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, BarChart3, CheckCircle2, MessageSquare, QrCode, Trophy } from 'lucide-react';
import { LivsyLogo } from '../components/LivsyLogo';
import { Navbar } from '../components/Navbar';
import { RevealSection } from '../components/RevealSection';
import { useAuth } from '../context/AuthContext';

export function Landing() {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const navigate = useNavigate();
  const { firebaseUser, hostProfile } = useAuth();
  const isStudent = hostProfile?.role === 'student';
  const dashboardPath = isStudent ? '/student/dashboard' : '/host/dashboard';

  const handleQuickJoin = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase();
    if (cleaned.length < 4) {
      setError('Enter your 6-character session code.');
      return;
    }
    setError(null);
    setChecking(true);
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(cleaned)}/info`);
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Session not found.');
        setChecking(false);
        return;
      }
      navigate(`/session/${cleaned}`);
    } catch {
      setError('Unable to reach server. Please try again.');
      setChecking(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col app-canvas text-stone-900">
      <Navbar />

      <main className="flex-1">
        {/* Hero Split with Interactive Cursor-Reactive Dot-Wave Visual */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-10 pb-14 lg:pt-16 lg:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center">
              <p className="text-xs font-medium text-stone-500 mb-3 tracking-wide">
                Live Audience Engagement · Anonymous Q&amp;A · Instant Polls
              </p>
              <h1
                className="font-display font-bold tracking-tight text-stone-900 leading-[1.08] mb-5"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)', textWrap: 'balance' }}
              >
                Turn quiet rooms into active conversations.
              </h1>
              <p className="text-base sm:text-lg text-stone-600 leading-relaxed max-w-xl mb-8">
                Launch live polls, moderated anonymous Q&amp;A, interactive quizzes, and real-time
                pace checks in seconds. Audience members join with a 6-character code or QR scan—no
                account required.
              </p>

              {/* Direct Participant Join Form */}
              <form
                onSubmit={handleQuickJoin}
                className="bg-[#FFFEFB]/95 border border-[#E2DDD3] rounded-xl p-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 max-w-lg mb-4 shadow-sm"
              >
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  maxLength={8}
                  placeholder="Enter session code"
                  aria-label="Session code"
                  className="flex-1 px-3.5 py-2.5 text-sm font-mono-tabular uppercase tracking-wider text-stone-900 placeholder:text-stone-400 placeholder:normal-case placeholder:tracking-normal bg-transparent focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={checking}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {checking ? 'Checking...' : 'Join Session'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
              {error && (
                <p className="text-sm text-red-600 font-medium mb-4" role="alert">
                  {error}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-4 pt-2 text-sm">
                <Link
                  to="/register/student"
                  className="font-semibold text-teal-700 hover:text-teal-800 transition-colors whitespace-nowrap"
                >
                  Register as Student
                </Link>
                <span className="text-stone-300" aria-hidden="true">
                  ·
                </span>
                <Link
                  to={firebaseUser ? dashboardPath : '/register/host'}
                  className="font-semibold text-stone-900 hover:text-teal-700 transition-colors whitespace-nowrap"
                >
                  {firebaseUser
                    ? isStudent
                      ? 'Go to My Sessions'
                      : 'Go to Dashboard'
                    : 'Register as Teacher / Host'}
                </Link>
                <span className="text-stone-300" aria-hidden="true">
                  ·
                </span>
                <Link
                  to="/join"
                  className="text-stone-600 hover:text-stone-900 transition-colors whitespace-nowrap"
                >
                  Join with name
                </Link>
              </div>
            </div>

            <div className="lg:col-span-6 flex">
              <div className="w-full rounded-2xl overflow-hidden border border-[#E2DDD3] bg-stone-900 relative min-h-[280px] lg:min-h-[420px] shadow-md">
                {!imgFailed ? (
                  <img
                    src="/src/assets/images/hero_audience_stage_1797609173118.jpg"
                    alt="Live conference auditorium audience participating in an interactive session"
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover transition-transform duration-700 hover:scale-[1.03]"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-stone-900 via-stone-800 to-teal-950 flex flex-col items-center justify-center p-8 text-white">
                    <BarChart3 className="w-12 h-12 text-teal-300 mb-3" />
                    <p className="font-display text-lg font-semibold">Live Auditorium Sync</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 4-column Architectural Strip */}
          <RevealSection delayMs={90}>
            <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 border border-[#E2DDD3] bg-[#FFFEFB]/95 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-[#E2DDD3] shadow-sm">
              <div className="p-5">
                <div className="font-mono-tabular text-xs text-stone-500 mb-1">01 · ACCESS</div>
                <div className="font-display font-semibold text-stone-900 text-base">
                  Code &amp; QR Entry
                </div>
                <p className="text-sm text-stone-600 mt-1">
                  Zero sign-up friction for audience members on mobile or desktop.
                </p>
              </div>
              <div className="p-5">
                <div className="font-mono-tabular text-xs text-stone-500 mb-1">02 · PRIVACY</div>
                <div className="font-display font-semibold text-stone-900 text-base">
                  Anonymous by Default
                </div>
                <p className="text-sm text-stone-600 mt-1">
                  Participants ask candid questions without public attribution.
                </p>
              </div>
              <div className="p-5">
                <div className="font-mono-tabular text-xs text-stone-500 mb-1">03 · SYNC</div>
                <div className="font-display font-semibold text-stone-900 text-base">
                  Live WebSocket State
                </div>
                <p className="text-sm text-stone-600 mt-1">
                  Polls, upvotes, and leaderboards update across screens instantly.
                </p>
              </div>
              <div className="p-5">
                <div className="font-mono-tabular text-xs text-stone-500 mb-1">04 · INSIGHTS</div>
                <div className="font-display font-semibold text-stone-900 text-base">
                  AI Feedback Digest
                </div>
                <p className="text-sm text-stone-600 mt-1">
                  Synthesize recurring questions, concerns, and pace gaps in one click.
                </p>
              </div>
            </div>
          </RevealSection>
        </section>

        {/* Core Capabilities */}
        <section id="capabilities" className="border-t border-[#E2DDD3] bg-[#FFFEFB]/90 py-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <RevealSection>
              <div className="max-w-2xl mb-12">
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-stone-900">
                  Built for both the stage and every seat in the room
                </h2>
                <p className="text-stone-600 mt-3 text-base">
                  Separate host moderation controls and participant views keep presentations focused
                  while capturing every question and vote.
                </p>
              </div>
            </RevealSection>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <RevealSection delayMs={40}>
                <div className="p-6 rounded-xl border border-[#E2DDD3] app-canvas h-full transition-transform duration-300 hover:-translate-y-1">
                  <div className="flex items-center justify-between mb-4">
                    <span className="font-mono-tabular text-xs font-medium text-stone-500">
                      01. LIVE POLLING
                    </span>
                    <BarChart3 className="w-5 h-5 text-teal-700" />
                  </div>
                  <h3 className="font-display text-lg font-semibold text-stone-900 mb-2">
                    Single &amp; Multiple-Choice Polls
                  </h3>
                  <p className="text-sm text-stone-600 leading-relaxed">
                    Prepare draft polls ahead of time, launch them on cue, prevent duplicate votes,
                    and project clean percentage bars on the auditorium screen.
                  </p>
                </div>
              </RevealSection>

              <RevealSection delayMs={100}>
                <div className="p-6 rounded-xl border border-[#E2DDD3] app-canvas h-full transition-transform duration-300 hover:-translate-y-1">
                  <div className="flex items-center justify-between mb-4">
                    <span className="font-mono-tabular text-xs font-medium text-stone-500">
                      02. MODERATED Q&amp;A
                    </span>
                    <MessageSquare className="w-5 h-5 text-teal-700" />
                  </div>
                  <h3 className="font-display text-lg font-semibold text-stone-900 mb-2">
                    Upvoted &amp; Moderated Questions
                  </h3>
                  <p className="text-sm text-stone-600 leading-relaxed">
                    Participants submit questions anonymously and upvote the most pressing topics.
                    Hosts can pre-moderate, pin the current question, and mark items answered.
                  </p>
                </div>
              </RevealSection>

              <RevealSection delayMs={140}>
                <div className="p-6 rounded-xl border border-[#E2DDD3] app-canvas h-full transition-transform duration-300 hover:-translate-y-1">
                  <div className="flex items-center justify-between mb-4">
                    <span className="font-mono-tabular text-xs font-medium text-stone-500">
                      03. INTERACTIVE QUIZZES
                    </span>
                    <Trophy className="w-5 h-5 text-teal-700" />
                  </div>
                  <h3 className="font-display text-lg font-semibold text-stone-900 mb-2">
                    Scored Quizzes &amp; Leaderboards
                  </h3>
                  <p className="text-sm text-stone-600 leading-relaxed">
                    Test comprehension with multi-question quizzes, configurable point values,
                    automatic grading, and optional live rankings.
                  </p>
                </div>
              </RevealSection>

              <RevealSection delayMs={200}>
                <div className="p-6 rounded-xl border border-[#E2DDD3] app-canvas h-full transition-transform duration-300 hover:-translate-y-1">
                  <div className="flex items-center justify-between mb-4">
                    <span className="font-mono-tabular text-xs font-medium text-stone-500">
                      04. PROJECTOR &amp; REPORTS
                    </span>
                    <QrCode className="w-5 h-5 text-teal-700" />
                  </div>
                  <h3 className="font-display text-lg font-semibold text-stone-900 mb-2">
                    Dedicated Stage Display, CSV Export &amp; AI Summary
                  </h3>
                  <p className="text-sm text-stone-600 leading-relaxed">
                    Project a distraction-free Stage View on the big screen, monitor live audience
                    pace signals, export full CSV reports, and generate AI thematic summaries.
                  </p>
                </div>
              </RevealSection>
            </div>
          </div>
        </section>

        {/* Workflow */}
        <section id="workflow" className="border-t border-[#E2DDD3] app-canvas py-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
              <RevealSection className="lg:col-span-5">
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-stone-900">
                  From setup to post-session insights
                </h2>
                <p className="text-stone-600 mt-3 text-base leading-relaxed">
                  Every session moves smoothly from lobby preparation to live interaction and
                  preserved analytics.
                </p>
                <div className="mt-6">
                  <Link
                    to={
                      firebaseUser
                        ? isStudent
                          ? '/student/dashboard'
                          : '/host/create-session'
                        : '/register/host'
                    }
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
                  >
                    {firebaseUser
                      ? isStudent
                        ? 'Open My Sessions'
                        : 'Create a New Session'
                      : 'Get Started as Host'}
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </RevealSection>

              <RevealSection delayMs={110} className="lg:col-span-7">
                <div className="divide-y divide-[#E2DDD3] border border-[#E2DDD3] bg-[#FFFEFB]/95 rounded-xl shadow-sm">
                  {[
                    {
                      step: 'Step 1',
                      title: 'Create a session & share the QR code',
                      desc: 'Sign in with Google as a host, configure moderation rules, and display your unique 6-character code and downloadable QR code.',
                    },
                    {
                      step: 'Step 2',
                      title: 'Engage live without friction',
                      desc: 'Start the session to open polls, moderated Q&A, quizzes, and 1-tap pace checks. Pause or resume at any time.',
                    },
                    {
                      step: 'Step 3',
                      title: 'Review results, export CSV & run AI analysis',
                      desc: 'End the session to lock submissions while preserving full poll breakdowns, Q&A transcripts, quiz rankings, and AI-generated insights.',
                    },
                  ].map((item) => (
                    <div key={item.step} className="p-6 flex items-start gap-4">
                      <CheckCircle2 className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
                      <div>
                        <div className="text-xs font-mono-tabular text-stone-500 mb-1">
                          {item.step}
                        </div>
                        <h3 className="font-display font-semibold text-stone-900 text-base">
                          {item.title}
                        </h3>
                        <p className="text-sm text-stone-600 mt-1 leading-relaxed">{item.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </RevealSection>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E2DDD3] bg-[#FFFEFB]/95 py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-stone-500">
          <Link to="/" className="inline-flex items-center gap-2 font-display font-semibold text-stone-900">
            <LivsyLogo size="sm" />
            <span>Livsy</span>
          </Link>
          <div className="flex items-center gap-6">
            <Link to="/join" className="hover:text-stone-900 transition-colors">
              Join Session
            </Link>
            <Link to="/register/student" className="hover:text-stone-900 transition-colors">
              Student Sign Up
            </Link>
            <Link to="/register/host" className="hover:text-stone-900 transition-colors">
              Teacher / Host Sign Up
            </Link>
            <Link to="/login" className="hover:text-stone-900 transition-colors">
              Sign In
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
