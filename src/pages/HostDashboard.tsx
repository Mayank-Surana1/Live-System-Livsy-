import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Archive,
  ArchiveRestore,
  BarChart3,
  Copy,
  CopyPlus,
  MonitorPlay,
  Plus,
  Search,
  Settings2,
  Trash2,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { Navbar } from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { authFetch } from '../lib/firebase';
import { fetchServerPublicOrigin, getShareableJoinUrl } from '../lib/shareUrl';
import type { SessionStatus, SessionSummary } from '../types';

const STATUS_LABELS: Record<SessionStatus, string> = {
  upcoming: 'Upcoming',
  active: 'Active',
  paused: 'Paused',
  ended: 'Ended',
};

const STATUS_COLORS: Record<SessionStatus, string> = {
  upcoming: 'text-stone-600',
  active: 'text-teal-700',
  paused: 'text-amber-700',
  ended: 'text-stone-500',
};

export function HostDashboard() {
  const { hostProfile } = useAuth();
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'archived' | SessionStatus>('all');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ id: number; title: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [duplicatingId, setDuplicatingId] = useState<number | null>(null);

  const loadSessions = useCallback(async () => {
    try {
      setError(null);
      const res = await authFetch('/api/host/sessions');
      const data = (await res.json()) as { sessions?: SessionSummary[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to load sessions');
      setSessions(data.sessions || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch sessions');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
    void fetchServerPublicOrigin();
  }, [loadSessions]);

  const handleDeleteConfirmed = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/host/sessions/${confirmDelete.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `Failed to delete ${confirmDelete.title}`);
      }
      setSessions((prev) => prev.filter((s) => s.id !== confirmDelete.id));
      setConfirmDelete(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete session');
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyLink = (code: string) => {
    const url = getShareableJoinUrl(code);
    navigator.clipboard.writeText(url).catch(() => {});
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };

  const handleDuplicate = async (id: number) => {
    setDuplicatingId(id);
    setError(null);
    try {
      const res = await authFetch(`/api/host/sessions/${id}/duplicate`, { method: 'POST' });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to duplicate session');
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to duplicate session');
    } finally {
      setDuplicatingId(null);
    }
  };

  const handleToggleArchive = async (s: SessionSummary) => {
    setError(null);
    try {
      const res = await authFetch(`/api/host/sessions/${s.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isArchived: !s.isArchived }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Failed to update archive status');
      }
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update archive status');
    }
  };

  const filtered = useMemo(() => {
    return sessions.filter((s) => {
      const matchesStatus =
        filter === 'archived'
          ? Boolean(s.isArchived)
          : !s.isArchived && (filter === 'all' || s.status === filter);
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        s.title.toLowerCase().includes(q) ||
        s.sessionCode.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [sessions, filter, search]);

  const totals = useMemo(() => {
    const visible = sessions.filter((s) => !s.isArchived);
    return {
      sessions: visible.length,
      active: visible.filter((s) => s.status === 'active').length,
      participants: visible.reduce((sum, s) => sum + s.participantCount, 0),
      questions: visible.reduce((sum, s) => sum + s.questionCount, 0),
    };
  }, [sessions]);

  return (
    <div className="min-h-screen flex flex-col app-canvas">
      <Navbar />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <p className="text-xs font-medium text-stone-500 mb-1">
              Host Workspace · {hostProfile?.name || 'Presenter'}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-stone-900">
              Your Sessions
            </h1>
          </div>

          <Link
            to="/host/create-session"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Create New Session
          </Link>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#E2DDD3] bg-[#FFFEFB] rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-[#E2DDD3] mb-8">
          <div className="p-5">
            <div className="text-xs font-medium text-stone-500">Total Sessions</div>
            <div className="font-mono-tabular text-2xl font-bold text-stone-900 mt-1">
              {totals.sessions}
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-stone-500">Live Now</div>
            <div className="font-mono-tabular text-2xl font-bold text-teal-700 mt-1">
              {totals.active}
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-stone-500">Total Participants</div>
            <div className="font-mono-tabular text-2xl font-bold text-stone-900 mt-1">
              {totals.participants}
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs font-medium text-stone-500">Questions Collected</div>
            <div className="font-mono-tabular text-2xl font-bold text-stone-900 mt-1">
              {totals.questions}
            </div>
          </div>
        </div>

        {/* Search & Filter Controls */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by title or session code..."
              className="w-full pl-10 pr-4 py-2 text-sm bg-[#FFFEFB] border border-[#E2DDD3] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#EFEBE2] rounded-lg self-start overflow-x-auto max-w-full">
            {(['all', 'active', 'upcoming', 'paused', 'ended', 'archived'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  filter === tab
                    ? 'bg-[#FFFEFB] text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {tab === 'all' ? 'All' : tab === 'archived' ? 'Archived' : STATUS_LABELS[tab]}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div
            className="mb-6 p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-700"
            role="alert"
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-24 bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl animate-pulse"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-12 text-center">
            <h2 className="font-display text-lg font-semibold text-stone-900">
              {sessions.length === 0 ? 'No presentation sessions yet' : 'No matching sessions'}
            </h2>
            <p className="text-sm text-stone-600 mt-2 max-w-md mx-auto">
              {sessions.length === 0
                ? 'Create your first interactive session to generate a joining code, QR code, live polls, and Q&A queue.'
                : 'Try adjusting your search query or status filter.'}
            </p>
            {sessions.length === 0 && (
              <Link
                to="/host/create-session"
                className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
              >
                <Plus className="w-4 h-4" />
                Create First Session
              </Link>
            )}
          </div>
        ) : (
          <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl divide-y divide-[#E2DDD3]">
            {filtered.map((s) => (
              <div
                key={s.id}
                className="p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-[#F6F3ED]/70 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs mb-1.5">
                    <span className={`font-semibold ${STATUS_COLORS[s.status]}`}>
                      {STATUS_LABELS[s.status]}
                    </span>
                    {s.isCoHost && (
                      <>
                        <span className="text-stone-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-semibold text-amber-700">Co-Host</span>
                      </>
                    )}
                    <span className="text-stone-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono-tabular font-semibold text-stone-900">
                      Code {s.sessionCode}
                    </span>
                    <span className="text-stone-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-stone-500 tabular-nums">
                      {s.participantCount} participants
                    </span>
                    <span className="text-stone-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-stone-500 tabular-nums">{s.pollCount} polls</span>
                    <span className="text-stone-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-stone-500 tabular-nums">
                      {s.questionCount} questions
                    </span>
                  </div>

                  <Link
                    to={`/host/session/${s.id}`}
                    className="font-display text-lg font-semibold text-stone-900 hover:text-teal-800 transition-colors block truncate"
                  >
                    {s.title}
                  </Link>
                  {s.description && (
                    <p className="text-sm text-stone-600 mt-1 line-clamp-1">{s.description}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleCopyLink(s.sessionCode)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-[#FFFEFB] border border-[#E2DDD3] hover:bg-[#F6F3ED] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiedCode === s.sessionCode ? 'Copied Link' : 'Copy Link'}
                  </button>

                  <Link
                    to={`/host/session/${s.id}/stage`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-[#FFFEFB] border border-[#E2DDD3] hover:bg-[#F6F3ED] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <MonitorPlay className="w-3.5 h-3.5" />
                    Stage View
                  </Link>

                  <Link
                    to={`/host/results/${s.id}`}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-[#FFFEFB] border border-[#E2DDD3] hover:bg-[#F6F3ED] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    Results
                  </Link>

                  <Link
                    to={`/host/session/${s.id}`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    Manage
                  </Link>

                  {!s.isCoHost && (
                    <>
                      <button
                        type="button"
                        disabled={duplicatingId === s.id}
                        onClick={() => void handleDuplicate(s.id)}
                        className="p-2 text-stone-500 hover:text-teal-700 rounded-lg hover:bg-teal-50 transition-colors cursor-pointer disabled:opacity-50"
                        aria-label={`Duplicate ${s.title}`}
                        title="Duplicate as draft template"
                      >
                        <CopyPlus className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleToggleArchive(s)}
                        className="p-2 text-stone-500 hover:text-amber-700 rounded-lg hover:bg-amber-50 transition-colors cursor-pointer"
                        aria-label={s.isArchived ? `Unarchive ${s.title}` : `Archive ${s.title}`}
                        title={s.isArchived ? 'Unarchive session' : 'Archive session'}
                      >
                        {s.isArchived ? (
                          <ArchiveRestore className="w-4 h-4" />
                        ) : (
                          <Archive className="w-4 h-4" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setConfirmDelete({ id: s.id, title: s.title })}
                        className="p-2 text-stone-400 hover:text-red-600 rounded-lg hover:bg-red-500/15 transition-colors cursor-pointer"
                        aria-label={`Delete ${s.title}`}
                        title="Delete session"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>

      <ConfirmModal
        open={Boolean(confirmDelete)}
        title="Delete Session"
        description={
          confirmDelete
            ? `Permanently delete "${confirmDelete.title}" along with all polls, questions, quizzes, and results? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Session"
        busy={deleting}
        onConfirm={() => void handleDeleteConfirmed()}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
}
