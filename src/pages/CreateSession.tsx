import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { authFetch } from '../lib/firebase';

export function CreateSession() {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [qaModeration, setQaModeration] = useState(false);
  const [showResultsToParticipants, setShowResultsToParticipants] = useState(true);
  const [showLeaderboard, setShowLeaderboard] = useState(true);
  const [allowVoteChange, setAllowVoteChange] = useState(false);
  const [aiModerationEnabled, setAiModerationEnabled] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2) {
      setError('Session title must be at least 2 characters.');
      return;
    }
    setError(null);
    setSubmitting(true);

    try {
      const res = await authFetch('/api/host/sessions', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          qaModeration,
          showResultsToParticipants,
          showLeaderboard,
          allowVoteChange,
          aiModerationEnabled,
        }),
      });
      const data = (await res.json()) as { session?: { id: number }; error?: string };
      if (!res.ok || !data.session) {
        throw new Error(data.error || 'Failed to create session');
      }
      navigate(`/host/session/${data.session.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create session');
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col app-canvas">
      <Navbar />

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-8">
        <Link
          to="/host/dashboard"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-stone-900 mb-6"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Dashboard
        </Link>

        <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6 sm:p-8">
          <div className="mb-6">
            <h1 className="font-display text-2xl font-bold text-stone-900">
              Create Presentation Session
            </h1>
            <p className="text-sm text-stone-600 mt-1">
              A unique 6-character session code and QR code will be generated automatically.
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

          <form onSubmit={handleCreate} className="space-y-6">
            <div>
              <label htmlFor="title" className="block text-sm font-medium text-stone-700 mb-1.5">
                Session Title
              </label>
              <input
                id="title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={140}
                placeholder="e.g. Q4 Product Strategy Town Hall"
                className="w-full px-3.5 py-2.5 text-sm border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                required
              />
            </div>

            <div>
              <label
                htmlFor="description"
                className="block text-sm font-medium text-stone-700 mb-1.5"
              >
                Description (optional)
              </label>
              <textarea
                id="description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={600}
                placeholder="Brief agenda or instructions shown to participants in the lobby."
                className="w-full px-3.5 py-2.5 text-sm border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <div className="pt-2 border-t border-[#E2DDD3] space-y-4">
              <h2 className="font-display text-sm font-semibold text-stone-900">
                Participation Controls
              </h2>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={qaModeration}
                  onChange={(e) => setQaModeration(e.target.checked)}
                  className="mt-1 w-4 h-4 rounded border-[#D6D0C4] text-teal-700 focus:ring-teal-700"
                />
                <div>
                  <div className="text-sm font-medium text-stone-900">
                    Pre-moderate Q&A questions
                  </div>
                  <div className="text-xs text-stone-500">
                    Hold incoming questions in a pending queue until you approve them for the
                    audience.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showResultsToParticipants}
                  onChange={(e) => setShowResultsToParticipants(e.target.checked)}
                  className="mt-1 w-4 h-4 rounded border-[#D6D0C4] text-teal-700 focus:ring-teal-700"
                />
                <div>
                  <div className="text-sm font-medium text-stone-900">
                    Show live poll results to participants
                  </div>
                  <div className="text-xs text-stone-500">
                    When disabled, vote percentages remain hidden until you close a poll.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showLeaderboard}
                  onChange={(e) => setShowLeaderboard(e.target.checked)}
                  className="mt-1 w-4 h-4 rounded border-[#D6D0C4] text-teal-700 focus:ring-teal-700"
                />
                <div>
                  <div className="text-sm font-medium text-stone-900">
                    Display quiz leaderboard to participants
                  </div>
                  <div className="text-xs text-stone-500">
                    Allow attendees to view top quiz scores alongside their personal results.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowVoteChange}
                  onChange={(e) => setAllowVoteChange(e.target.checked)}
                  className="mt-1 w-4 h-4 rounded border-[#D6D0C4] text-teal-700 focus:ring-teal-700"
                />
                <div>
                  <div className="text-sm font-medium text-stone-900">
                    Allow participants to change poll votes
                  </div>
                  <div className="text-xs text-stone-500">
                    Attendees can update their selected poll answer until you close the poll.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={aiModerationEnabled}
                  onChange={(e) => setAiModerationEnabled(e.target.checked)}
                  className="mt-1 w-4 h-4 rounded border-[#D6D0C4] text-teal-700 focus:ring-teal-700"
                />
                <div>
                  <div className="text-sm font-medium text-stone-900">
                    Context-aware AI moderation verification
                  </div>
                  <div className="text-xs text-stone-500">
                    Uses AI to double-check nuanced questions and avoid false-positive flags on benign terms.
                  </div>
                </div>
              </label>
            </div>

            <div className="pt-2 flex items-center justify-end gap-3">
              <Link
                to="/host/dashboard"
                className="px-4 py-2.5 text-sm font-medium text-stone-700 hover:bg-[#EFEBE2] rounded-lg transition-colors"
              >
                Cancel
              </Link>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                <span>{submitting ? 'Creating...' : 'Create Session'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}
