import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Clock, ThumbsUp, X } from 'lucide-react';
import { FloatingReactionsOverlay } from '../components/FloatingReactions';
import { LivsyLogo } from '../components/LivsyLogo';
import { QrCodeBox } from '../components/QrCodeBox';
import { WordCloudBox } from '../components/WordCloudBox';
import { useSessionSocket, type SessionSocketEvent } from '../hooks/useSessionSocket';
import { authFetch } from '../lib/firebase';
import {
  fetchServerPublicOrigin,
  getSavedPublicOrigin,
  getShareableJoinUrl,
  isPrivatePreviewOrigin,
} from '../lib/shareUrl';
import type { HostSessionDetail, QuestionView, ReactionEmoji } from '../types';

type StageMode = 'qr' | 'poll' | 'qa' | 'quiz';

export function StageDisplay() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const [detail, setDetail] = useState<HostSessionDetail | null>(null);
  const [mode, setMode] = useState<StageMode>('qa');
  const [loading, setLoading] = useState(true);
  const [publicOriginReady, setPublicOriginReady] = useState(false);
  const [poppedQuestion, setPoppedQuestion] = useState<{
    id: number;
    author: string;
    text: string;
    questionType: string;
  } | null>(null);
  const [latestBurst, setLatestBurst] = useState<{ id: number; emoji: ReactionEmoji } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const popTimerRef = useRef<number | null>(null);

  const loadDetail = useCallback(async () => {
    if (!sessionId) return;
    try {
      const res = await authFetch(`/api/host/sessions/${sessionId}`);
      if (!res.ok) return;
      const data = (await res.json()) as HostSessionDetail;
      setDetail(data);
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    loadDetail();
    void fetchServerPublicOrigin().then(() => setPublicOriginReady(true));
    return () => {
      if (popTimerRef.current) window.clearTimeout(popTimerRef.current);
    };
  }, [loadDetail]);

  const handleSocketEvent = useCallback(
    (evt?: SessionSocketEvent) => {
      loadDetail();
      if (evt?.eventType === 'question:submitted' && evt.questionText) {
        if (popTimerRef.current) window.clearTimeout(popTimerRef.current);
        const popId = evt.newQuestionId ?? Date.now();
        setPoppedQuestion({
          id: popId,
          author: evt.authorLabel || 'Anonymous',
          text: evt.questionText,
          questionType: evt.questionType || 'text',
        });
        popTimerRef.current = window.setTimeout(() => {
          setPoppedQuestion((prev) => (prev && prev.id === popId ? null : prev));
          popTimerRef.current = null;
        }, 7000);
      }
    },
    [loadDetail],
  );

  const handleReaction = useCallback((emoji: ReactionEmoji) => {
    setLatestBurst({ id: Date.now() + Math.random(), emoji });
  }, []);

  const hasActiveTimedQuiz = Boolean(
    detail?.quizzes.some((q) => q.isHostPaced && q.status === 'active' && q.questionStartedAt),
  );

  useEffect(() => {
    if (!hasActiveTimedQuiz) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [hasActiveTimedQuiz]);

  useSessionSocket({
    sessionCode: detail?.session.sessionCode,
    role: 'host',
    enabled: Boolean(detail?.session.sessionCode),
    onSync: handleSocketEvent,
    onReaction: handleReaction,
  });

  if (loading) {
    return (
      <div className="min-h-screen bg-[#141918] text-white flex items-center justify-center">
        <span className="text-sm text-stone-400">Preparing Stage Display...</span>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="min-h-screen bg-[#141918] text-white flex flex-col items-center justify-center gap-4">
        <p className="text-stone-300">Session not found.</p>
        <Link to="/host/dashboard" className="text-teal-300 text-sm">
          Back to Dashboard
        </Link>
      </div>
    );
  }

  const { session, polls, questions, quizzes } = detail;
  // publicOriginReady triggers re-render once server public origin is cached
  const joinUrl = getShareableJoinUrl(session.sessionCode);
  void publicOriginReady;
  const usingPrivatePreview = isPrivatePreviewOrigin() && !getSavedPublicOrigin();
  const activePoll = polls.find((p) => p.status === 'active') ?? polls[0];
  const visibleQuestions = questions.filter(
    (q) => q.status === 'approved' || q.status === 'answered',
  );
  const pinnedQuestion: QuestionView | undefined = visibleQuestions.find((q) => q.isPinned);
  const activeQuiz = quizzes.find((q) => q.status === 'active') ?? quizzes[0];

  return (
    <div className="min-h-screen bg-[#141918] text-stone-100 flex flex-col relative overflow-x-hidden">
      <FloatingReactionsOverlay latestBurst={latestBurst} />
      {/* Live Floating Incoming Question Pop-Up */}
      {poppedQuestion && !pinnedQuestion && (
        <div className="fixed inset-x-0 bottom-8 z-40 flex justify-center px-4 pointer-events-none">
          <div className="pointer-events-auto max-w-2xl w-full bg-teal-700 text-white rounded-2xl shadow-2xl border border-teal-300/50 p-6 animate-spotlight-pop">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold uppercase tracking-wider text-teal-300">
                  {poppedQuestion.questionType === 'mcq'
                    ? 'New Student MCQ Popped In'
                    : 'New Question Popped In'}{' '}
                  · {poppedQuestion.author}
                </div>
                <p className="font-display text-2xl font-bold leading-snug text-stone-100">
                  {poppedQuestion.text}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPoppedQuestion(null)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                aria-label="Dismiss pop-up"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top Projector Bar */}
      <header className="px-6 sm:px-10 py-4 border-b border-stone-800 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link
            to={`/host/session/${session.id}`}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Exit Stage View
          </Link>
          <span className="text-stone-700" aria-hidden="true">
            |
          </span>
          <span className="inline-flex items-center gap-2 font-display font-semibold text-white">
            <LivsyLogo size="sm" />
            <span>{session.title}</span>
          </span>
        </div>

        <div className="flex items-center gap-1 p-1 bg-stone-800 rounded-lg">
          {(
            [
              { id: 'qr', label: 'Join & QR' },
              { id: 'poll', label: 'Live Poll' },
              { id: 'qa', label: 'Audience Q&A' },
              { id: 'quiz', label: 'Leaderboard' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setMode(item.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                mode === item.id
                  ? 'bg-teal-700 text-white'
                  : 'text-stone-300 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="font-mono-tabular text-sm text-stone-300">
          Code <span className="font-bold text-white tracking-wider">{session.sessionCode}</span> ·{' '}
          {session.participantCount} joined
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 sm:px-10 py-10 flex items-center">
        {mode === 'qr' && (
          <div className="w-full grid grid-cols-1 md:grid-cols-12 gap-10 items-center animate-question-pop">
            <div className="md:col-span-7 space-y-5">
              <p className="text-sm font-medium text-teal-300">Join the interactive session</p>
              <h1 className="font-display text-4xl sm:text-5xl font-bold text-white leading-tight">
                {session.title}
              </h1>
              {session.description && (
                <p className="text-lg text-stone-300 max-w-xl">{session.description}</p>
              )}
              <div className="pt-4">
                <div className="text-xs text-stone-400 mb-1">Enter Session Code</div>
                <div className="font-mono-tabular text-5xl sm:text-6xl font-bold tracking-widest text-white">
                  {session.sessionCode}
                </div>
                <p className="text-sm text-stone-400 mt-3 break-all">{joinUrl}</p>
                {usingPrivatePreview && (
                  <p className="text-xs text-amber-300 mt-3 max-w-lg leading-relaxed">
                    Private preview link: phones without owner access may see a 403 error. Open
                    from your published app link or set your public link in the QR Code modal.
                  </p>
                )}
              </div>
            </div>
            <div className="md:col-span-5 flex justify-center">
              <QrCodeBox value={joinUrl} size={280} showDownload={false} dark />
            </div>
          </div>
        )}

        {mode === 'poll' && (
          <div className="w-full space-y-8 animate-question-pop">
            {!activePoll ? (
              <div className="text-center py-16 text-stone-400">
                No polls published yet. Create or publish a poll from your Host Control Room.
              </div>
            ) : (
              <>
                <div>
                  <div className="text-sm text-teal-300 font-medium mb-2 tabular-nums">
                    {activePoll.pollType === 'wordcloud' ? 'Live Word Cloud' : 'Live Poll'} ·{' '}
                    {activePoll.totalRespondents} responses
                  </div>
                  <h2 className="font-display text-3xl sm:text-4xl font-bold text-white">
                    {activePoll.question}
                  </h2>
                </div>
                {activePoll.pollType === 'wordcloud' ? (
                  <WordCloudBox
                    entries={activePoll.wordCloud || []}
                    size="large"
                    emptyMessage="Waiting for audience words..."
                  />
                ) : (
                  <div className="space-y-5">
                    {activePoll.options.map((opt) => (
                      <div key={opt.id} className="space-y-2">
                        <div className="flex items-center justify-between text-lg sm:text-xl">
                          <span className="font-medium text-white">{opt.optionText}</span>
                          <span className="font-mono-tabular font-semibold text-teal-300">
                            {opt.percentage}% ({opt.votes})
                          </span>
                        </div>
                        <div className="h-5 w-full bg-stone-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-teal-600 rounded-full transition-all duration-300"
                            style={{ width: `${opt.percentage}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {mode === 'qa' && (
          <div className="w-full space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-3xl font-bold text-white">Audience Questions</h2>
              <span className="font-mono-tabular text-sm text-stone-400">
                {visibleQuestions.length} approved questions
              </span>
            </div>

            {pinnedQuestion && (
              <div
                key={pinnedQuestion.id}
                className="p-8 rounded-2xl border border-teal-300 bg-gradient-to-br from-teal-900/80 to-stone-900 shadow-2xl space-y-4 animate-spotlight-pop"
              >
                <div className="flex items-center justify-between text-sm font-semibold text-teal-300">
                  <span>
                    Spotlight Question · {pinnedQuestion.authorLabel}
                    {pinnedQuestion.questionType === 'mcq' ? ' · Student MCQ' : ''}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono-tabular">
                    <ThumbsUp className="w-4 h-4" />
                    {pinnedQuestion.upvotes}
                  </span>
                </div>
                <p className="text-3xl sm:text-4xl font-display font-bold text-white leading-tight">
                  {pinnedQuestion.questionText}
                </p>
                {pinnedQuestion.questionType === 'mcq' && pinnedQuestion.mcqOptions.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    {pinnedQuestion.mcqOptions.map((opt) => (
                      <div
                        key={opt.option}
                        className="p-3.5 rounded-xl bg-slate-950/60 border border-stone-700 space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-sm">
                          <span className="font-medium text-white">{opt.option}</span>
                          <span className="font-mono-tabular text-teal-300">
                            {opt.percentage}%
                          </span>
                        </div>
                        <div className="h-2 bg-stone-800 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-teal-600 rounded-full transition-all duration-300"
                            style={{ width: `${opt.percentage}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {visibleQuestions.length === 0 ? (
              <div className="text-center py-16 text-stone-400">
                Waiting for audience questions...
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {visibleQuestions
                  .filter((q) => !q.isPinned)
                  .slice(0, 6)
                  .map((q) => (
                    <div
                      key={q.id}
                      className="p-6 rounded-2xl border border-stone-700 bg-stone-900/90 space-y-3 shadow-lg animate-question-pop"
                    >
                      <div className="flex items-center justify-between text-xs text-stone-400">
                        <span className="font-medium text-stone-300">
                          {q.authorLabel}
                          {q.questionType === 'mcq' ? ' · MCQ' : ''}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono-tabular font-semibold text-teal-300">
                          <ThumbsUp className="w-3.5 h-3.5" />
                          {q.upvotes}
                        </span>
                      </div>
                      <p className="text-xl font-display font-semibold text-white leading-snug">
                        {q.questionText}
                      </p>
                      {q.questionType === 'mcq' && q.mcqOptions.length > 0 && (
                        <div className="space-y-2 pt-1">
                          {q.mcqOptions.map((opt) => (
                            <div key={opt.option} className="space-y-1">
                              <div className="flex justify-between text-xs text-stone-300">
                                <span>{opt.option}</span>
                                <span className="font-mono-tabular">{opt.percentage}%</span>
                              </div>
                              <div className="h-1.5 bg-stone-800 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-teal-600 rounded-full transition-all duration-300"
                                  style={{ width: `${opt.percentage}%` }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}

        {mode === 'quiz' && (
          <div className="w-full space-y-6 animate-question-pop">
            {!activeQuiz ? (
              <div className="text-center py-16 text-stone-400">
                No quizzes created for this session yet.
              </div>
            ) : (
              <>
                <div>
                  <div className="text-sm text-teal-300 font-medium mb-1">Quiz Leaderboard</div>
                  <h2 className="font-display text-3xl font-bold text-white">
                    {activeQuiz.title}
                  </h2>
                </div>
                {activeQuiz.isHostPaced &&
                  activeQuiz.status === 'active' &&
                  activeQuiz.questions[activeQuiz.currentQuestionIndex] && (() => {
                    const qItem = activeQuiz.questions[activeQuiz.currentQuestionIndex];
                    const limitSec = qItem.timeLimitSeconds || activeQuiz.timeLimitSeconds || 0;
                    const hasTimer = limitSec > 0 && Boolean(activeQuiz.questionStartedAt);
                    const elapsedSec = hasTimer
                      ? Math.max(
                          0,
                          (nowMs - new Date(activeQuiz.questionStartedAt!).getTime()) / 1000,
                        )
                      : 0;
                    const remainingSec = hasTimer ? Math.max(0, limitSec - elapsedSec) : 0;
                    const pct = hasTimer
                      ? Math.min(100, Math.max(0, (remainingSec / limitSec) * 100))
                      : 0;
                    return (
                      <div className="p-6 rounded-2xl border border-teal-500/40 bg-stone-900/80 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                          <span className="text-teal-300 font-semibold">
                            Question {activeQuiz.currentQuestionIndex + 1} of{' '}
                            {activeQuiz.questions.length} · {qItem.points} pts
                          </span>
                          {hasTimer && (
                            <span
                              className={`inline-flex items-center gap-1.5 font-mono-tabular font-bold ${
                                remainingSec <= 5 ? 'text-red-400' : 'text-teal-300'
                              }`}
                            >
                              <Clock className="w-4 h-4" />
                              {remainingSec <= 0 ? 'Time up' : `${Math.ceil(remainingSec)}s`}
                            </span>
                          )}
                        </div>
                        {hasTimer && (
                          <div className="h-2.5 w-full bg-stone-800 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                remainingSec <= 5 ? 'bg-red-500' : 'bg-teal-500'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        )}
                        <p className="font-display text-2xl sm:text-3xl font-bold text-white leading-snug">
                          {qItem.questionText}
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          {qItem.options.map((opt) => (
                            <div
                              key={opt}
                              className="px-4 py-3 rounded-xl border border-stone-700 bg-stone-950/60 text-base text-stone-100"
                            >
                              {opt}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                {activeQuiz.leaderboard.length === 0 ? (
                  <p className="text-stone-400">Waiting for participants to answer...</p>
                ) : (
                  <div className="divide-y divide-slate-800 border border-stone-800 rounded-xl bg-stone-900/60">
                    {activeQuiz.leaderboard.slice(0, 10).map((entry, idx) => (
                      <div
                        key={entry.participantId}
                        className="px-6 py-4 flex items-center justify-between text-lg"
                      >
                        <div className="flex items-center gap-4">
                          <span className="font-mono-tabular font-bold text-teal-300 w-8">
                            #{idx + 1}
                          </span>
                          <span className="font-semibold text-white">{entry.displayName}</span>
                        </div>
                        <span className="font-mono-tabular font-bold text-white">
                          {entry.totalPoints} pts
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
