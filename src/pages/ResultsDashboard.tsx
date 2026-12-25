import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Printer, RefreshCw, Sparkles, Users } from 'lucide-react';
import { ReactionTallyRow } from '../components/FloatingReactions';
import { Navbar } from '../components/Navbar';
import { WordCloudBox } from '../components/WordCloudBox';
import { authFetch } from '../lib/firebase';
import type { AiInsights, HostSessionDetail } from '../types';

export function ResultsDashboard() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const [detail, setDetail] = useState<HostSessionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportingAttendance, setExportingAttendance] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!sessionId) return;
    try {
      const res = await authFetch(`/api/host/sessions/${sessionId}`);
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to load results');
      setDetail(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load session results');
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleGenerateAi = async () => {
    if (!detail) return;
    setGeneratingAi(true);
    setAiError(null);
    try {
      const res = await authFetch(`/api/host/sessions/${detail.session.id}/ai-insights`, {
        method: 'POST',
      });
      const data = (await res.json()) as { aiInsights?: AiInsights; error?: string };
      if (!res.ok || !data.aiInsights) {
        throw new Error(data.error || 'Failed to generate AI analysis');
      }
      setDetail((prev) => (prev ? { ...prev, aiInsights: data.aiInsights! } : prev));
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI analysis failed');
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleExportCsv = async () => {
    if (!detail) return;
    setExporting(true);
    try {
      const res = await authFetch(`/api/host/sessions/${detail.session.id}/export`);
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `livsy-${detail.session.sessionCode.toLowerCase()}-report.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export CSV');
    } finally {
      setExporting(false);
    }
  };

  const handleExportAttendance = async () => {
    if (!detail) return;
    setExportingAttendance(true);
    try {
      const res = await authFetch(`/api/host/sessions/${detail.session.id}/attendance`);
      if (!res.ok) throw new Error('Attendance export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `livsy-${detail.session.sessionCode.toLowerCase()}-attendance.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export attendance CSV');
    } finally {
      setExportingAttendance(false);
    }
  };

  const metrics = useMemo(() => {
    if (!detail) return null;
    const totalPollResponses = detail.polls.reduce((acc, p) => acc + p.totalRespondents, 0);
    const totalQuestions = detail.questions.filter((q) => q.status !== 'rejected').length;
    const answeredQuestions = detail.questions.filter((q) => q.status === 'answered').length;
    return { totalPollResponses, totalQuestions, answeredQuestions };
  }, [detail]);

  if (loading) {
    return (
      <div className="min-h-screen app-canvas">
        <Navbar />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 text-sm text-stone-500">
          Loading session analytics...
        </div>
      </div>
    );
  }

  if (!detail || !metrics) {
    return (
      <div className="min-h-screen app-canvas">
        <Navbar />
        <div className="max-w-xl mx-auto px-4 py-16 text-center">
          <h1 className="font-display text-xl font-bold text-stone-900">Results unavailable</h1>
          <p className="text-sm text-stone-600 mt-2">{error || 'Session not found.'}</p>
          <Link
            to="/host/dashboard"
            className="mt-6 inline-flex px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const {
    session,
    polls,
    questions,
    quizzes,
    feedback,
    averageRating,
    aiInsights,
    pace,
    reactions,
    questionClusters,
  } = detail;

  return (
    <div className="min-h-screen flex flex-col app-canvas">
      <Navbar />

      <div className="bg-[#FFFEFB] border-b border-[#E2DDD3]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-stone-500 mb-1.5">
              <Link
                to={`/host/session/${session.id}`}
                className="inline-flex items-center gap-1 hover:text-stone-900 font-medium"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Control Room
              </Link>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular font-semibold text-stone-900">
                Code {session.sessionCode}
              </span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{session.status}</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-stone-900">
              Results & Audience Insights: {session.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 print-hide">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-stone-700 bg-[#FFFEFB] border border-[#E2DDD3] hover:bg-[#F6F3ED] rounded-lg cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print / PDF
            </button>
            <button
              type="button"
              onClick={handleExportAttendance}
              disabled={exportingAttendance}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-stone-700 bg-[#FFFEFB] border border-[#E2DDD3] hover:bg-[#F6F3ED] rounded-lg cursor-pointer"
            >
              <Users className="w-3.5 h-3.5" />
              {exportingAttendance ? 'Exporting...' : 'Attendance CSV'}
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-stone-700 bg-[#FFFEFB] border border-[#E2DDD3] hover:bg-[#F6F3ED] rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {exporting ? 'Exporting...' : 'Full CSV'}
            </button>
            <button
              type="button"
              onClick={handleGenerateAi}
              disabled={generatingAi}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {generatingAi ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {generatingAi
                ? 'Analyzing Session...'
                : aiInsights
                  ? 'Refresh AI Analysis'
                  : 'Generate AI Analysis'}
            </button>
          </div>
        </div>
      </div>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 space-y-8">
        {error && (
          <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-5 border border-[#E2DDD3] bg-[#FFFEFB] rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-[#E2DDD3]">
          <div className="p-5">
            <div className="text-xs font-medium text-stone-500">Participants</div>
            <div className="font-mono-tabular text-2xl font-bold text-stone-900 mt-1">
              {session.participantCount}
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-stone-500">Poll Responses</div>
            <div className="font-mono-tabular text-2xl font-bold text-stone-900 mt-1">
              {metrics.totalPollResponses}
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-stone-500">Questions Asked</div>
            <div className="font-mono-tabular text-2xl font-bold text-stone-900 mt-1">
              {metrics.totalQuestions}
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-stone-500">Questions Answered</div>
            <div className="font-mono-tabular text-2xl font-bold text-teal-700 mt-1">
              {metrics.answeredQuestions}
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-stone-500">Average Rating</div>
            <div className="font-mono-tabular text-2xl font-bold text-stone-900 mt-1">
              {averageRating !== null ? `${averageRating} / 5` : '—'}
            </div>
          </div>
        </div>

        {/* Audience Reactions Summary */}
        <section className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-5 space-y-3 print-card">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-stone-900">
              Live Audience Reactions
            </h2>
            <span className="font-mono-tabular text-xs text-stone-500">
              {reactions.total} total reactions
            </span>
          </div>
          <ReactionTallyRow reactions={reactions} />
        </section>

        {/* AI Feedback Analysis Section */}
        <section className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6 space-y-5 print-card">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#E2DDD3]">
            <div>
              <h2 className="font-display text-lg font-semibold text-stone-900">
                AI Feedback & Thematic Analysis
              </h2>
              <p className="text-xs text-stone-500 mt-0.5">
                Automated interpretation synthesized from polls, questions, pace signals, and
                written feedback. Raw participant responses remain separate below.
              </p>
            </div>
            {aiInsights && (
              <span className="font-mono-tabular text-xs text-stone-500">
                Generated {new Date(aiInsights.generatedAt).toLocaleString()}
              </span>
            )}
          </div>

          {aiError && (
            <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-sm text-red-700">
              {aiError}
            </div>
          )}

          {!aiInsights ? (
            <div className="py-6 text-center space-y-3">
              <p className="text-sm text-stone-600 max-w-lg mx-auto">
                Run AI analysis to summarize audience sentiment, cluster recurring questions, and
                surface topics that may need follow-up clarification.
              </p>
              <button
                type="button"
                onClick={handleGenerateAi}
                disabled={generatingAi}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {generatingAi ? 'Generating Summary...' : 'Generate AI Session Summary'}
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              <div>
                <h3 className="text-xs font-semibold text-stone-500 uppercase tracking-wider mb-1.5">
                  Executive Summary
                </h3>
                <p className="text-sm sm:text-base text-stone-800 leading-relaxed">
                  {aiInsights.executiveSummary}
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <h3 className="text-xs font-semibold text-stone-500 uppercase tracking-wider">
                    Recurring Themes
                  </h3>
                  {aiInsights.recurringThemes.length === 0 ? (
                    <p className="text-sm text-stone-500">No recurring themes identified.</p>
                  ) : (
                    <div className="divide-y divide-[#E2DDD3] border border-[#E2DDD3] rounded-lg">
                      {aiInsights.recurringThemes.map((item, idx) => (
                        <div key={idx} className="p-3.5 space-y-1">
                          <div className="flex items-center justify-between text-sm">
                            <span className="font-semibold text-stone-900">{item.theme}</span>
                            <span className="font-mono-tabular text-xs text-stone-500">
                              {item.frequency}
                            </span>
                          </div>
                          <p className="text-xs text-stone-600 leading-relaxed">
                            {item.description}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-5">
                  <div>
                    <h3 className="text-xs font-semibold text-stone-500 uppercase tracking-wider mb-2">
                      Audience Sentiment
                    </h3>
                    <p className="text-sm text-stone-800">{aiInsights.audienceSentiment}</p>
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold text-stone-500 uppercase tracking-wider mb-2">
                      Common Concerns & Questions
                    </h3>
                    <ul className="list-disc pl-5 space-y-1 text-sm text-stone-700">
                      {aiInsights.commonConcerns.map((c, idx) => (
                        <li key={idx}>{c}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold text-stone-500 uppercase tracking-wider mb-2">
                      Areas Needing Clarification
                    </h3>
                    <ul className="list-disc pl-5 space-y-1 text-sm text-stone-700">
                      {aiInsights.areasNeedingClarification.map((a, idx) => (
                        <li key={idx}>{a}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold text-stone-500 uppercase tracking-wider mb-2">
                      Recommended Follow-Ups
                    </h3>
                    <ul className="list-disc pl-5 space-y-1 text-sm text-stone-700">
                      {aiInsights.recommendedFollowUps.map((f, idx) => (
                        <li key={idx}>{f}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Raw Observed Results */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Polls Summary */}
          <div className="lg:col-span-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-stone-900">
              Observed Poll Results ({polls.length})
            </h2>
            {polls.length === 0 ? (
              <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6 text-sm text-stone-500">
                No polls were run in this session.
              </div>
            ) : (
              polls.map((poll) => (
                <div
                  key={poll.id}
                  className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-5 space-y-3 print-card"
                >
                  <div className="flex items-center justify-between text-xs text-stone-500">
                    <span className="capitalize font-medium">
                      {poll.status} · {poll.pollType === 'wordcloud' ? 'Word cloud' : poll.pollType}
                    </span>
                    <span className="font-mono-tabular">{poll.totalRespondents} respondents</span>
                  </div>
                  <h3 className="font-display font-semibold text-stone-900">{poll.question}</h3>
                  {poll.pollType === 'wordcloud' ? (
                    <WordCloudBox entries={poll.wordCloud || []} />
                  ) : (
                    <div className="space-y-2.5">
                      {poll.options.map((opt) => (
                        <div key={opt.id} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-stone-800">{opt.optionText}</span>
                            <span className="font-mono-tabular text-stone-600">
                              {opt.votes} ({opt.percentage}%)
                            </span>
                          </div>
                          <div className="h-2 w-full bg-[#EFEBE2] rounded-full overflow-hidden">
                            <div
                              className="h-full bg-teal-700 rounded-full"
                              style={{ width: `${opt.percentage}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Q&A Summary */}
          <div className="lg:col-span-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-stone-900">
              Observed Q&A Transcript ({questions.length})
            </h2>
            {questionClusters && questionClusters.clusters.length > 0 && (
              <div className="bg-[#FFFEFB] border border-teal-200 rounded-xl p-4 space-y-3 print-card">
                <div className="text-xs font-semibold text-teal-800 uppercase tracking-wider">
                  AI Topic Clusters
                </div>
                <div className="space-y-2.5">
                  {questionClusters.clusters.map((cluster, idx) => (
                    <div key={idx} className="text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-stone-900">{cluster.label}</span>
                        <span className="font-mono-tabular text-stone-500">
                          {cluster.questionIds.length} Qs · {cluster.totalUpvotes} upvotes
                        </span>
                      </div>
                      <p className="text-stone-600">{cluster.summary}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {questions.length === 0 ? (
              <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6 text-sm text-stone-500">
                No questions were submitted.
              </div>
            ) : (
              <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl divide-y divide-[#E2DDD3] print-card">
                {questions.map((q) => (
                  <div key={q.id} className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-stone-500">
                      <span>
                        {q.authorLabel} · <span className="capitalize">{q.status}</span>
                      </span>
                      <span className="font-mono-tabular font-semibold text-stone-700">
                        {q.upvotes} upvotes
                      </span>
                    </div>
                    <p className="text-sm text-stone-900">{q.questionText}</p>
                    {q.hostReply && (
                      <div className="pl-3 border-l-2 border-teal-600 bg-teal-50/50 py-1.5 pr-2 rounded-r text-xs text-stone-700">
                        <span className="font-semibold text-teal-800">
                          {q.hostReplyBy || 'Host'}:
                        </span>{' '}
                        {q.hostReply}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Quizzes & Feedback Row */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-stone-900">
              Quiz Performance ({quizzes.length})
            </h2>
            {quizzes.length === 0 ? (
              <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6 text-sm text-stone-500">
                No quizzes in this session.
              </div>
            ) : (
              quizzes.map((qz) => (
                <div
                  key={qz.id}
                  className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-5 space-y-3"
                >
                  <h3 className="font-display font-semibold text-stone-900">{qz.title}</h3>
                  {qz.leaderboard.length === 0 ? (
                    <p className="text-xs text-stone-500">No quiz submissions.</p>
                  ) : (
                    <div className="divide-y divide-[#E2DDD3]">
                      {qz.leaderboard.slice(0, 8).map((entry, idx) => (
                        <div
                          key={entry.participantId}
                          className="py-2 flex items-center justify-between text-sm"
                        >
                          <span className="font-mono-tabular text-stone-800">
                            #{idx + 1} · {entry.displayName}
                          </span>
                          <span className="font-mono-tabular text-xs font-semibold text-stone-900">
                            {entry.totalPoints} pts ({entry.correctCount}/{entry.answeredCount})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="lg:col-span-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-stone-900">
              Pace Signals & Direct Feedback ({feedback.length})
            </h2>
            <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-5 space-y-4">
              <div className="grid grid-cols-4 gap-2 text-center border-b border-[#E2DDD3] pb-4">
                <div>
                  <div className="font-mono-tabular text-lg font-bold text-stone-900">
                    {pace.great}
                  </div>
                  <div className="text-xs text-stone-500">Great Pace</div>
                </div>
                <div>
                  <div className="font-mono-tabular text-lg font-bold text-stone-900">
                    {pace.clear}
                  </div>
                  <div className="text-xs text-stone-500">Clear</div>
                </div>
                <div>
                  <div className="font-mono-tabular text-lg font-bold text-stone-900">
                    {pace.example}
                  </div>
                  <div className="text-xs text-stone-500">Need Example</div>
                </div>
                <div>
                  <div className="font-mono-tabular text-lg font-bold text-stone-900">
                    {pace.fast}
                  </div>
                  <div className="text-xs text-stone-500">Too Fast</div>
                </div>
              </div>

              {feedback.length === 0 ? (
                <p className="text-sm text-stone-500">No direct feedback comments submitted.</p>
              ) : (
                <div className="divide-y divide-[#E2DDD3]">
                  {feedback.map((fb) => (
                    <div key={fb.id} className="py-3 space-y-1">
                      <div className="flex items-center justify-between text-xs text-stone-500">
                        <span className="font-medium text-stone-800">{fb.authorLabel}</span>
                        <span className="font-mono-tabular font-semibold text-stone-900">
                          {fb.rating} / 5
                        </span>
                      </div>
                      {fb.comment && <p className="text-sm text-stone-700">{fb.comment}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
