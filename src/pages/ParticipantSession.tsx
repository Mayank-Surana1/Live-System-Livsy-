import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Clock,
  EyeOff,
  Flag,
  GraduationCap,
  LogOut,
  MessageSquare,
  Pencil,
  Plus,
  Send,
  ShieldAlert,
  Star,
  ThumbsUp,
  Trash2,
  Trophy,
  UserRound,
  X,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { ReactionBar } from '../components/FloatingReactions';
import { Modal } from '../components/Modal';
import { Navbar } from '../components/Navbar';
import { WordCloudBox } from '../components/WordCloudBox';
import { useAuth } from '../context/AuthContext';
import { useSessionSocket, type SessionSocketEvent } from '../hooks/useSessionSocket';
import { authFetch } from '../lib/firebase';
import type {
  PaceSignal,
  ParticipantSessionSnapshot,
  PollType,
  QuestionType,
  QuestionView,
  ReactionEmoji,
} from '../types';

type ParticipantTab = 'live' | 'quiz' | 'feedback';

export function ParticipantSession() {
  const { sessionCode = '' } = useParams<{ sessionCode: string }>();
  const { firebaseUser, hostProfile } = useAuth();
  const code = sessionCode.trim().toUpperCase();
  const storageKey = `livsy_participant_${code}`;

  const [token, setToken] = useState<string | null>(() => sessionStorage.getItem(storageKey));
  const [snapshot, setSnapshot] = useState<ParticipantSessionSnapshot | null>(null);
  const [sessionPreview, setSessionPreview] = useState<{
    title: string;
    description: string;
    status: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [warningNotice, setWarningNotice] = useState<string | null>(null);
  const [sessionEndedLogout, setSessionEndedLogout] = useState<{
    title: string;
    reason: string;
  } | null>(null);

  // Onboarding for direct QR visitors
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [anonymousMode, setAnonymousMode] = useState(true);
  const [joining, setJoining] = useState(false);

  // Active tab & interactions
  const [activeTab, setActiveTab] = useState<ParticipantTab>('live');
  const [pollDrafts, setPollDrafts] = useState<Record<number, number[]>>({});
  const [editingPollId, setEditingPollId] = useState<number | null>(null);
  const [submittingPollId, setSubmittingPollId] = useState<number | null>(null);
  const [wordDrafts, setWordDrafts] = useState<Record<number, string>>({});
  const [submittingWordPollId, setSubmittingWordPollId] = useState<number | null>(null);

  // Q&A + Student MCQ composer
  const [composerType, setComposerType] = useState<QuestionType>('text');
  const [questionText, setQuestionText] = useState('');
  const [mcqDraftOptions, setMcqDraftOptions] = useState<string[]>(['', '']);
  const [submittingQuestion, setSubmittingQuestion] = useState(false);
  const [qaSort, setQaSort] = useState<'top' | 'recent'>('top');
  const [qaFilter, setQaFilter] = useState<'all' | 'unanswered' | 'mcq' | 'mine'>('all');
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Pop-up toast & spotlight dismiss
  const [livePopup, setLivePopup] = useState<{
    id: string;
    label: string;
    text: string;
  } | null>(null);
  const [dismissedPinnedId, setDismissedPinnedId] = useState<number | null>(null);

  // Report modal
  const [reportingQuestion, setReportingQuestion] = useState<QuestionView | null>(null);
  const [reportReason, setReportReason] = useState('Abusive or offensive language');
  const [submittingReport, setSubmittingReport] = useState(false);

  // Feedback
  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState('');
  const [submittingFeedback, setSubmittingFeedback] = useState(false);
  const [feedbackSaved, setFeedbackSaved] = useState(false);

  // Post-session feedback grace window (keeps token briefly in memory after auto-logout)
  const endedFeedbackTokenRef = useRef<string | null>(null);
  const [endedRating, setEndedRating] = useState<number>(5);
  const [endedComment, setEndedComment] = useState('');
  const [endedFeedbackBusy, setEndedFeedbackBusy] = useState(false);
  const [endedFeedbackDone, setEndedFeedbackDone] = useState(false);
  const [endedFeedbackError, setEndedFeedbackError] = useState<string | null>(null);

  // Live strike warning tracking
  const prevStrikesRef = useRef<number | null>(null);

  // Own-question inline edit & delete confirmation
  const [editingQuestionId, setEditingQuestionId] = useState<number | null>(null);
  const [editQuestionText, setEditQuestionText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingQuestion, setDeletingQuestion] = useState<QuestionView | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    if (hostProfile?.role === 'student' && hostProfile.name && !displayNameInput) {
      setDisplayNameInput(hostProfile.name);
      setAnonymousMode(false);
    }
  }, [hostProfile, displayNameInput]);

  const forceParticipantLogout = useCallback(
    (title?: string, reason?: string, allowFeedback = true) => {
      if (allowFeedback && (token || sessionStorage.getItem(storageKey))) {
        endedFeedbackTokenRef.current = token || sessionStorage.getItem(storageKey);
        setEndedFeedbackDone(false);
        setEndedFeedbackError(null);
      } else {
        endedFeedbackTokenRef.current = null;
      }
      prevStrikesRef.current = null;
      sessionStorage.removeItem(storageKey);
      setToken(null);
      setSnapshot(null);
      setLivePopup(null);
      setWarningNotice(null);
      setSessionEndedLogout({
        title: title || sessionPreview?.title || `Session ${code}`,
        reason:
          reason ||
          'The host has ended this session, so you have been automatically logged out.',
      });
    },
    [storageKey, sessionPreview?.title, code, token],
  );

  const loadSnapshot = useCallback(
    async (activeToken: string) => {
      try {
        const res = await fetch(`/api/sessions/${encodeURIComponent(code)}/snapshot`, {
          credentials: 'same-origin',
          headers: { 'x-participant-token': activeToken },
        });
        if (res.status === 404 || res.status === 401) {
          sessionStorage.removeItem(storageKey);
          setToken(null);
          return false;
        }
        const data = (await res.json()) as ParticipantSessionSnapshot & {
          error?: string;
          sessionEnded?: boolean;
          sessionTitle?: string;
        };
        if (res.status === 410 || data.sessionEnded) {
          forceParticipantLogout(data.sessionTitle, data.error);
          return false;
        }
        if (!res.ok) throw new Error(data.error || 'Failed to load session');
        if (data.session?.status === 'ended') {
          forceParticipantLogout(data.session.title);
          return false;
        }
        const nextStrikes = data.participant.strikes;
        if (prevStrikesRef.current !== null && nextStrikes > prevStrikesRef.current) {
          const msg =
            nextStrikes >= 3
              ? 'You have reached 3/3 reports and have been removed from this session.'
              : `Warning ${nextStrikes}/3: Your message was reported. Reaching 3/3 reports will remove you from this session.`;
          setWarningNotice(msg);
          setLivePopup({
            id: `strike-${nextStrikes}-${Date.now()}`,
            label: `Moderation Warning ${nextStrikes}/3`,
            text: msg,
          });
          setTimeout(() => setLivePopup(null), 6000);
        }
        prevStrikesRef.current = nextStrikes;
        setSnapshot(data);
        setSessionEndedLogout(null);
        if (data.myFeedback) {
          setRating(data.myFeedback.rating);
          setComment(data.myFeedback.comment);
        }
        setError(null);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to refresh session');
        return false;
      }
    },
    [code, storageKey, forceParticipantLogout],
  );

  useEffect(() => {
    let active = true;
    const init = async () => {
      setLoading(true);
      try {
        const infoRes = await fetch(`/api/sessions/${encodeURIComponent(code)}/info`);
        const infoData = (await infoRes.json()) as {
          session?: { title: string; description: string; status: string };
          error?: string;
        };
        if (!infoRes.ok || !infoData.session) {
          if (active) setError(infoData.error || 'Session not found.');
          return;
        }
        if (active) setSessionPreview(infoData.session);

        const stored = sessionStorage.getItem(storageKey);
        if (infoData.session.status === 'ended') {
          if (stored && active) {
            endedFeedbackTokenRef.current = stored;
            setEndedFeedbackDone(false);
            setEndedFeedbackError(null);
            prevStrikesRef.current = null;
            sessionStorage.removeItem(storageKey);
            setToken(null);
            setSnapshot(null);
            setSessionEndedLogout({
              title: infoData.session.title,
              reason:
                'This session has been ended by the host. You have been automatically logged out.',
            });
          }
          return;
        }
        if (stored) {
          await loadSnapshot(stored);
        }
      } catch {
        if (active) setError('Unable to reach session server.');
      } finally {
        if (active) setLoading(false);
      }
    };
    init();
    return () => {
      active = false;
    };
  }, [code, storageKey, loadSnapshot]);

  const handleSync = useCallback(
    (evt?: SessionSocketEvent) => {
      if (evt?.eventType === 'session:ended') {
        forceParticipantLogout(
          evt.sessionTitle,
          'The host has ended this session. You have been automatically logged out.',
        );
        return;
      }
      if (evt?.eventType === 'session:deleted') {
        forceParticipantLogout(
          evt.sessionTitle,
          'This session was closed by the host. You have been automatically logged out.',
          false,
        );
        return;
      }
      if (token) {
        loadSnapshot(token);
      }
      if (evt?.eventType === 'poll:created' && evt.pollQuestion) {
        setLivePopup({
          id: `poll-${evt.timestamp ?? Date.now()}`,
          label: 'New Live Poll Launched',
          text: evt.pollQuestion,
        });
        setActiveTab('live');
        setTimeout(() => setLivePopup(null), 5000);
      } else if (evt?.eventType === 'question:submitted' && evt.questionText) {
        setLivePopup({
          id: `q-${evt.newQuestionId ?? Date.now()}`,
          label:
            evt.questionType === 'mcq'
              ? `New MCQ · ${evt.authorLabel || 'Anonymous'}`
              : `New Question · ${evt.authorLabel || 'Anonymous'}`,
          text: evt.questionText,
        });
        setTimeout(() => setLivePopup(null), 4500);
      } else if (evt?.eventType === 'question:pinned') {
        setDismissedPinnedId(null);
      }
    },
    [token, loadSnapshot, forceParticipantLogout],
  );

  const handleReactionEvent = useCallback((emoji: ReactionEmoji) => {
    setSnapshot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        reactions: {
          ...prev.reactions,
          [emoji]: (prev.reactions[emoji] ?? 0) + 1,
          total: (prev.reactions.total ?? 0) + 1,
        },
      };
    });
  }, []);

  const hasActiveTimedQuiz = Boolean(
    snapshot?.quizzes.some((q) => q.isHostPaced && q.status === 'active' && q.questionStartedAt),
  );

  useEffect(() => {
    if (!hasActiveTimedQuiz) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [hasActiveTimedQuiz]);

  const { connected } = useSessionSocket({
    sessionCode: code,
    role: 'participant',
    participantToken: token,
    enabled: Boolean(token && snapshot),
    onSync: handleSync,
    onReaction: handleReactionEvent,
  });

  const handleJoinNow = async (e: FormEvent) => {
    e.preventDefault();
    setJoining(true);
    setError(null);
    try {
      const payload = JSON.stringify({
        displayName: anonymousMode ? '' : displayNameInput.trim(),
      });
      const res = firebaseUser
        ? await authFetch(`/api/sessions/${encodeURIComponent(code)}/join`, {
            method: 'POST',
            body: payload,
          })
        : await fetch(`/api/sessions/${encodeURIComponent(code)}/join`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
          });
      const data = (await res.json()) as {
        token?: string;
        snapshot?: ParticipantSessionSnapshot;
        sessionEnded?: boolean;
        sessionTitle?: string;
        error?: string;
      };
      if (res.status === 410 || data.sessionEnded) {
        forceParticipantLogout(data.sessionTitle, data.error);
        return;
      }
      if (!res.ok || !data.token || !data.snapshot) {
        throw new Error(data.error || 'Unable to join session');
      }
      sessionStorage.setItem(storageKey, data.token);
      prevStrikesRef.current = data.snapshot.participant.strikes;
      endedFeedbackTokenRef.current = null;
      setToken(data.token);
      setSnapshot(data.snapshot);
      setSessionEndedLogout(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join session');
    } finally {
      setJoining(false);
    }
  };

  const handleManualLeave = () => {
    prevStrikesRef.current = null;
    endedFeedbackTokenRef.current = null;
    sessionStorage.removeItem(storageKey);
    setToken(null);
    setSnapshot(null);
    setLivePopup(null);
    setWarningNotice(null);
    setError(null);
  };

  const toggleOption = (pollId: number, optionId: number, pollType: PollType) => {
    setPollDrafts((prev) => {
      const current = prev[pollId] || [];
      if (pollType === 'single') {
        return { ...prev, [pollId]: [optionId] };
      }
      const exists = current.includes(optionId);
      return {
        ...prev,
        [pollId]: exists ? current.filter((id) => id !== optionId) : [...current, optionId],
      };
    });
  };

  const submitPollVote = async (pollId: number) => {
    if (!token) return;
    const optionIds = pollDrafts[pollId] || [];
    if (optionIds.length === 0) {
      setError('Select an option before submitting.');
      return;
    }
    setSubmittingPollId(pollId);
    setError(null);
    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(code)}/polls/${pollId}/vote`,
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'x-participant-token': token,
          },
          body: JSON.stringify({ optionIds }),
        },
      );
      const data = (await res.json()) as ParticipantSessionSnapshot & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to submit vote');
      setSnapshot(data);
      setEditingPollId((prev) => (prev === pollId ? null : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vote failed');
    } finally {
      setSubmittingPollId(null);
    }
  };

  const submitWordCloud = async (pollId: number) => {
    if (!token) return;
    const raw = wordDrafts[pollId] || '';
    const words = raw
      .split(/[\n,;]+/)
      .map((w) => w.trim())
      .filter(Boolean)
      .slice(0, 3);
    if (words.length === 0) {
      setError('Enter 1 to 3 words or short phrases.');
      return;
    }
    setSubmittingWordPollId(pollId);
    setError(null);
    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(code)}/polls/${pollId}/words`,
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'x-participant-token': token,
          },
          body: JSON.stringify({ words }),
        },
      );
      const data = (await res.json()) as ParticipantSessionSnapshot & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to submit words');
      setSnapshot(data);
      setWordDrafts((prev) => ({ ...prev, [pollId]: '' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Word submission failed');
    } finally {
      setSubmittingWordPollId(null);
    }
  };

  const handleSendReaction = async (emoji: ReactionEmoji) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(code)}/reactions`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'x-participant-token': token,
        },
        body: JSON.stringify({ emoji }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (data.error) setError(data.error);
      }
    } catch {
      // ignore transient reaction failure
    }
  };

  const handleAskQuestion = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || questionText.trim().length < 3) return;
    const cleanOpts = mcqDraftOptions.map((o) => o.trim()).filter(Boolean);
    if (composerType === 'mcq' && cleanOpts.length < 2) {
      setError('Add at least 2 options for your multiple-choice question.');
      return;
    }

    setSubmittingQuestion(true);
    setError(null);
    setWarningNotice(null);
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(code)}/questions`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'x-participant-token': token,
        },
        body: JSON.stringify({
          questionText: questionText.trim(),
          questionType: composerType,
          mcqOptions: composerType === 'mcq' ? cleanOpts : undefined,
        }),
      });
      const data = (await res.json()) as ParticipantSessionSnapshot & {
        flagged?: boolean;
        blocked?: boolean;
        snapshot?: ParticipantSessionSnapshot;
        error?: string;
      };

      if (!res.ok) {
        if (data.snapshot) {
          setSnapshot(data.snapshot);
        }
        if (data.flagged) {
          setWarningNotice(data.error || 'Inappropriate language detected.');
          setQuestionText('');
          setMcqDraftOptions(['', '']);
          return;
        }
        throw new Error(data.error || 'Failed to submit question');
      }

      setSnapshot(data);
      setQuestionText('');
      setMcqDraftOptions(['', '']);
      setComposerType('text');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit question');
    } finally {
      setSubmittingQuestion(false);
    }
  };

  const handleMcqVote = async (questionId: number, option: string) => {
    if (!token) return;
    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(code)}/questions/${questionId}/mcq-vote`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-participant-token': token,
          },
          body: JSON.stringify({ option }),
        },
      );
      const data = (await res.json()) as ParticipantSessionSnapshot & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Vote failed');
      setSnapshot(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record choice');
    }
  };

  const handleUpvote = async (questionId: number) => {
    if (!token) return;
    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(code)}/questions/${questionId}/upvote`,
        {
          method: 'POST',
          headers: { 'x-participant-token': token },
        },
      );
      const data = (await res.json()) as ParticipantSessionSnapshot & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Upvote failed');
      setSnapshot(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update upvote');
    }
  };

  const handleSaveQuestionEdit = async (questionId: number) => {
    if (!token) return;
    const trimmed = editQuestionText.trim();
    if (trimmed.length < 3) {
      setError('Question must be at least 3 characters.');
      return;
    }
    setSavingEdit(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(code)}/questions/${questionId}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-participant-token': token,
          },
          body: JSON.stringify({ questionText: trimmed }),
        },
      );
      const data = (await res.json()) as ParticipantSessionSnapshot & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to update question');
      setSnapshot(data);
      setEditingQuestionId(null);
      setEditQuestionText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to edit question');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDeleteOwnQuestion = async () => {
    if (!token || !deletingQuestion) return;
    setDeleteBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(code)}/questions/${deletingQuestion.id}`,
        {
          method: 'DELETE',
          headers: { 'x-participant-token': token },
        },
      );
      const data = (await res.json()) as ParticipantSessionSnapshot & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to delete question');
      setSnapshot(data);
      setDeletingQuestion(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete question');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleSubmitReport = async (e: FormEvent) => {
    e.preventDefault();
    if (!token || !reportingQuestion) return;
    setSubmittingReport(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(code)}/questions/${reportingQuestion.id}/report`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-participant-token': token,
          },
          body: JSON.stringify({ reason: reportReason }),
        },
      );
      const data = (await res.json()) as {
        snapshot?: ParticipantSessionSnapshot;
        reportOutcome?: { strikes: number; isBlocked: boolean };
        error?: string;
      };
      if (!res.ok || !data.snapshot) {
        throw new Error(data.error || 'Failed to submit report');
      }
      setSnapshot(data.snapshot);
      setReportingQuestion(null);
      setWarningNotice(
        data.reportOutcome?.isBlocked
          ? 'Report submitted. The author reached 3/3 reports and has been automatically removed.'
          : 'Report submitted. Thank you for helping keep this session respectful.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to report message');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleQuizAnswer = async (
    quizId: number,
    quizQuestionId: number,
    selectedAnswer: string,
  ) => {
    if (!token) return;
    setError(null);
    try {
      const res = await fetch(
        `/api/sessions/${encodeURIComponent(code)}/quizzes/${quizId}/answer`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-participant-token': token,
          },
          body: JSON.stringify({ quizQuestionId, selectedAnswer }),
        },
      );
      const data = (await res.json()) as ParticipantSessionSnapshot & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to submit answer');
      setSnapshot(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit answer');
    }
  };

  const handlePace = async (signal: PaceSignal) => {
    if (!token || !snapshot) return;
    const nextSignal = snapshot.participant.paceSignal === signal ? null : signal;
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(code)}/pace`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-participant-token': token,
        },
        body: JSON.stringify({ signal: nextSignal }),
      });
      const data = (await res.json()) as ParticipantSessionSnapshot & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to send pace signal');
      setSnapshot(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Pace signal failed');
    }
  };

  const handleFeedbackSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSubmittingFeedback(true);
    setFeedbackSaved(false);
    setError(null);
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(code)}/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-participant-token': token,
        },
        body: JSON.stringify({ rating, comment: comment.trim() }),
      });
      const data = (await res.json()) as ParticipantSessionSnapshot & {
        error?: string;
        sessionEnded?: boolean;
        sessionTitle?: string;
      };
      if (res.status === 410 || data.sessionEnded) {
        forceParticipantLogout(data.sessionTitle, data.error);
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Failed to save feedback');
      setSnapshot(data);
      setFeedbackSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save feedback');
    } finally {
      setSubmittingFeedback(false);
    }
  };

  const handleEndedFeedbackSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const graceToken = endedFeedbackTokenRef.current;
    if (!graceToken) return;
    setEndedFeedbackBusy(true);
    setEndedFeedbackError(null);
    try {
      const res = await fetch(`/api/sessions/${encodeURIComponent(code)}/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-participant-token': graceToken,
        },
        body: JSON.stringify({ rating: endedRating, comment: endedComment.trim() }),
      });
      const data = (await res.json()) as { saved?: boolean; error?: string };
      if (!res.ok) {
        if (res.status === 410 || res.status === 401 || res.status === 404) {
          endedFeedbackTokenRef.current = null;
        }
        throw new Error(data.error || 'Unable to submit feedback.');
      }
      endedFeedbackTokenRef.current = null;
      setEndedFeedbackDone(true);
    } catch (err) {
      setEndedFeedbackError(err instanceof Error ? err.message : 'Unable to submit feedback.');
    } finally {
      setEndedFeedbackBusy(false);
    }
  };

  const sortedQuestions = useMemo(() => {
    if (!snapshot) return [];
    let list = [...snapshot.questions];
    if (qaFilter === 'unanswered') {
      list = list.filter((q) => q.status !== 'answered');
    } else if (qaFilter === 'mcq') {
      list = list.filter((q) => q.questionType === 'mcq');
    } else if (qaFilter === 'mine') {
      list = list.filter((q) => q.isMine);
    }
    if (qaSort === 'recent') {
      return list.sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
    }
    return list;
  }, [snapshot, qaSort, qaFilter]);

  const pinnedQuestion = useMemo(
    () => snapshot?.questions.find((q) => q.isPinned && q.id !== dismissedPinnedId) ?? null,
    [snapshot, dismissedPinnedId],
  );

  if (loading) {
    return (
      <div className="min-h-screen app-canvas">
        <Navbar />
        <div className="max-w-3xl mx-auto px-4 py-16 text-center text-sm text-stone-500">
          Connecting to session {code}...
        </div>
      </div>
    );
  }

  // Automatic logout screen when host ends or closes the session
  if (sessionEndedLogout) {
    const canSendPostFeedback = Boolean(endedFeedbackTokenRef.current) && !endedFeedbackDone;
    return (
      <div className="min-h-screen flex flex-col app-canvas">
        <Navbar />
        <main className="flex-1 flex items-center justify-center px-4 py-12">
          <div className="w-full max-w-md bg-[#FFFEFB] border border-[#E2DDD3] rounded-2xl p-8 text-center space-y-5 shadow-xs animate-spotlight-pop">
            <div className="w-12 h-12 rounded-full bg-[#EFEBE2] text-stone-700 flex items-center justify-center mx-auto">
              <LogOut className="w-6 h-6" />
            </div>
            <div className="space-y-2">
              <div className="text-xs font-mono-tabular font-semibold text-stone-500">
                Session {code} · Ended
              </div>
              <h1 className="font-display text-2xl font-bold text-stone-900">
                You have been logged out
              </h1>
              <p className="text-sm text-stone-600 leading-relaxed">
                {sessionEndedLogout.reason}
              </p>
              <p className="text-xs text-stone-500 pt-1">
                {sessionEndedLogout.title}
              </p>
            </div>

            {endedFeedbackDone && (
              <div className="p-3.5 rounded-xl border border-teal-200 bg-teal-50 text-sm font-medium text-teal-700">
                Thank you for sharing your feedback!
              </div>
            )}

            {canSendPostFeedback && (
              <form
                onSubmit={handleEndedFeedbackSubmit}
                className="text-left border-t border-[#E2DDD3] pt-5 space-y-4"
              >
                <div>
                  <h2 className="font-display text-sm font-semibold text-stone-900">
                    Quick Post-Session Rating (optional)
                  </h2>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Share one final rating while the 15-minute feedback window is open.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setEndedRating(star)}
                      className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                        star <= endedRating
                          ? 'border-amber-300 bg-amber-50 text-amber-600'
                          : 'border-[#E2DDD3] text-stone-300 hover:text-stone-500'
                      }`}
                      aria-label={`Rate ${star} out of 5`}
                    >
                      <Star className="w-5 h-5 fill-current" />
                    </button>
                  ))}
                  <span className="ml-1.5 font-mono-tabular text-xs font-semibold text-stone-700">
                    {endedRating} / 5
                  </span>
                </div>
                <textarea
                  rows={2}
                  value={endedComment}
                  onChange={(e) => setEndedComment(e.target.value)}
                  maxLength={600}
                  placeholder="Optional takeaway or suggestion..."
                  className="w-full px-3 py-2 text-sm border border-[#D6D0C4] bg-[#FFFEFB] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                />
                {endedFeedbackError && (
                  <p className="text-xs text-red-700">{endedFeedbackError}</p>
                )}
                <button
                  type="submit"
                  disabled={endedFeedbackBusy}
                  className="w-full px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg cursor-pointer transition-colors"
                >
                  {endedFeedbackBusy ? 'Sending...' : 'Send Rating'}
                </button>
              </form>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-2">
              <Link
                to="/join"
                className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
              >
                Join Another Session
              </Link>
              <Link
                to={hostProfile?.role === 'student' ? '/student/dashboard' : '/'}
                className="px-5 py-2.5 text-sm font-semibold text-stone-700 bg-[#EFEBE2] hover:bg-[#E2DDD3] rounded-lg transition-colors"
              >
                {hostProfile?.role === 'student' ? 'My Sessions' : 'Return Home'}
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  if (!sessionPreview && !snapshot) {
    return (
      <div className="min-h-screen app-canvas">
        <Navbar />
        <div className="max-w-md mx-auto px-4 py-16 text-center">
          <h1 className="font-display text-xl font-bold text-stone-900">Session not found</h1>
          <p className="text-sm text-stone-600 mt-2">
            {error || `No session exists with code ${code}.`}
          </p>
          <Link
            to="/join"
            className="mt-6 inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
          >
            Try Another Code
          </Link>
        </div>
      </div>
    );
  }

  // Student Quick-Join gate for direct QR link visitors
  if (!snapshot) {
    const isEnded = sessionPreview?.status === 'ended';
    const redirectBack = encodeURIComponent(`/session/${code}`);
    return (
      <div className="min-h-screen flex flex-col app-canvas">
        <Navbar />
        <main className="flex-1 flex items-center justify-center px-4 py-10">
          <div className="w-full max-w-md bg-[#FFFEFB] border border-[#E2DDD3] rounded-2xl p-6 sm:p-8 shadow-xs">
            <div className="mb-6">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 mb-2">
                <GraduationCap className="w-4 h-4" />
                <span>Student Quick Join · Code {code}</span>
              </div>
              <h1 className="font-display text-2xl font-bold text-stone-900">
                {sessionPreview?.title}
              </h1>
              {sessionPreview?.description && (
                <p className="text-sm text-stone-600 mt-1.5">{sessionPreview.description}</p>
              )}
              {!isEnded && (
                <p className="text-xs text-stone-500 mt-2">
                  No account needed. Choose to stay anonymous or enter your name to jump straight
                  into this session.
                </p>
              )}
            </div>

            {error && (
              <div className="mb-5 p-3.5 rounded-lg border border-red-200 bg-red-50 text-sm text-red-700">
                {error}
              </div>
            )}

            {isEnded ? (
              <div className="space-y-4">
                <div className="p-4 rounded-lg border border-[#E2DDD3] bg-[#F6F3ED] text-sm text-stone-700">
                  This session has already ended. All participants have been logged out and new
                  joins are closed.
                </div>
                <Link
                  to="/join"
                  className="w-full inline-flex items-center justify-center px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  Join a Different Session
                </Link>
              </div>
            ) : (
              <form onSubmit={handleJoinNow} className="space-y-5">
                <div>
                  <span className="block text-sm font-semibold text-stone-800 mb-2.5">
                    Participation Mode
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setAnonymousMode(true)}
                      className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                        anonymousMode
                          ? 'border-teal-700 bg-teal-500/14'
                          : 'border-[#E2DDD3] bg-[#FFFEFB] hover:bg-[#F6F3ED]'
                      }`}
                    >
                      <EyeOff
                        className={`w-5 h-5 mb-2 ${
                          anonymousMode ? 'text-teal-700' : 'text-stone-500'
                        }`}
                      />
                      <div className="font-display text-sm font-semibold text-stone-900">
                        Anonymous
                      </div>
                      <div className="text-xs text-stone-600 mt-0.5">
                        Hide my name from everyone
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setAnonymousMode(false)}
                      className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                        !anonymousMode
                          ? 'border-teal-700 bg-teal-500/14'
                          : 'border-[#E2DDD3] bg-[#FFFEFB] hover:bg-[#F6F3ED]'
                      }`}
                    >
                      <UserRound
                        className={`w-5 h-5 mb-2 ${
                          !anonymousMode ? 'text-teal-700' : 'text-stone-500'
                        }`}
                      />
                      <div className="font-display text-sm font-semibold text-stone-900">
                        Display Name
                      </div>
                      <div className="text-xs text-stone-600 mt-0.5">
                        Show my name on Q&A & quizzes
                      </div>
                    </button>
                  </div>
                </div>

                {!anonymousMode && (
                  <div>
                    <label
                      htmlFor="qrDisplayName"
                      className="block text-xs font-semibold text-stone-700 mb-1.5"
                    >
                      Your Display Name
                    </label>
                    <input
                      id="qrDisplayName"
                      type="text"
                      value={displayNameInput}
                      onChange={(e) => setDisplayNameInput(e.target.value)}
                      maxLength={60}
                      placeholder="e.g. Aarav"
                      autoFocus
                      required
                      className="w-full px-3.5 py-2.5 text-sm border border-[#D6D0C4] bg-[#FFFEFB] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={joining}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg cursor-pointer transition-colors"
                >
                  <span>{joining ? 'Entering session...' : 'Enter Session'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                {!firebaseUser && (
                  <div className="pt-4 border-t border-[#E2DDD3] text-center text-xs text-stone-500">
                    Want to save this session to your account?{' '}
                    <Link
                      to={`/register/student?redirect=${redirectBack}`}
                      className="text-teal-700 font-semibold hover:opacity-80"
                    >
                      Register as Student
                    </Link>
                    {' · '}
                    <Link
                      to={`/login?role=student&redirect=${redirectBack}`}
                      className="text-stone-700 font-medium hover:opacity-80"
                    >
                      Sign In
                    </Link>
                  </div>
                )}
              </form>
            )}
          </div>
        </main>
      </div>
    );
  }

  const { session, participant, polls, questions, quizzes } = snapshot;

  // Immediate Removed / Blocked lockout screen
  if (participant.isBlocked) {
    return (
      <div className="min-h-screen flex flex-col app-canvas">
        <Navbar />
        <main className="flex-1 flex items-center justify-center px-4 py-12">
          <div className="w-full max-w-md bg-[#FFFEFB] border border-red-200 rounded-2xl p-8 text-center space-y-4 shadow-xs animate-spotlight-pop">
            <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
              <Ban className="w-6 h-6" />
            </div>
            <h1 className="font-display text-2xl font-bold text-stone-900">
              Removed from Session
            </h1>
            <p className="text-sm text-stone-600 leading-relaxed">
              {participant.blockedReason ||
                'You have been removed and blocked from participating in this session.'}
            </p>
            <div className="text-xs font-mono-tabular text-red-700 font-semibold">
              Session {session.sessionCode} · Reports: {participant.strikes}/3
            </div>
            <div className="pt-2">
              <Link
                to={hostProfile?.role === 'student' ? '/student/dashboard' : '/'}
                className="inline-flex px-5 py-2.5 text-sm font-semibold text-white bg-stone-900 hover:bg-stone-800 rounded-lg"
              >
                Leave Session
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const isInteractive = session.status === 'active';

  return (
    <div className="min-h-screen flex flex-col app-canvas">
      <Navbar />

      {/* Live Floating Pop-Up Toast */}
      {livePopup && (
        <div className="fixed bottom-5 right-5 z-40 max-w-sm w-full bg-stone-900 text-white border border-stone-700 rounded-xl shadow-2xl p-4 animate-toast-pop">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-[11px] font-semibold text-teal-700 uppercase tracking-wider">
                {livePopup.label}
              </div>
              <p className="text-sm font-medium text-white line-clamp-2">{livePopup.text}</p>
            </div>
            <button
              type="button"
              onClick={() => setLivePopup(null)}
              className="text-stone-400 hover:text-white cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Spotlight Pop-Up Banner when host pins a question */}
      {pinnedQuestion && (
        <div className="bg-stone-900 text-white border-b border-stone-700">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex items-start justify-between gap-4 animate-spotlight-pop">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-teal-700">
                Highlighted Question on Stage · {pinnedQuestion.authorLabel}
              </div>
              <p className="font-display text-base sm:text-lg font-bold text-white">
                {pinnedQuestion.questionText}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDismissedPinnedId(pinnedQuestion.id)}
              className="p-1.5 text-stone-400 hover:text-white rounded-lg cursor-pointer"
              aria-label="Dismiss highlighted question"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Session Header */}
      <div className="bg-[#FFFEFB] border-b border-[#E2DDD3]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 mb-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-tabular font-semibold text-stone-900">
                Code {session.sessionCode}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Joining as{' '}
                <strong className="text-stone-900">
                  {participant.displayName || 'Anonymous'}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>{connected ? 'Live' : 'Reconnecting...'}</span>
              {participant.strikes > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    Warning {participant.strikes}/3
                  </span>
                </>
              )}
            </div>
            <div className="flex items-center gap-3">
              <span className="tabular-nums">{session.participantCount} in room</span>
              <button
                type="button"
                onClick={handleManualLeave}
                className="inline-flex items-center gap-1 text-xs font-medium text-stone-500 hover:text-red-600 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Leave
              </button>
            </div>
          </div>

          <h1 className="font-display text-xl sm:text-2xl font-bold text-stone-900">
            {session.title}
          </h1>
          {session.description && (
            <p className="text-sm text-stone-600 mt-1">{session.description}</p>
          )}

          {/* Status Banners */}
          {session.status === 'upcoming' && (
            <div className="mt-4 p-3.5 rounded-lg border border-teal-200 bg-teal-500/12 text-sm text-teal-900">
              You are in the session lobby. Live polls and Q&A will unlock automatically when the
              host starts the session.
            </div>
          )}
          {session.status === 'paused' && (
            <div className="mt-4 p-3.5 rounded-lg border border-amber-200 bg-amber-50 text-sm text-amber-900">
              This session is temporarily paused by the host. Submissions will resume shortly.
            </div>
          )}
          {session.status === 'ended' && (
            <div className="mt-4 p-3.5 rounded-lg border border-[#E2DDD3] bg-[#EFEBE2] text-sm text-stone-800">
              This session has ended. Logging you out automatically...
            </div>
          )}

          {/* Live Pace Check & Reactions */}
          {isInteractive && (
            <div className="mt-4 pt-4 border-t border-[#E2DDD3] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-medium text-stone-500">Live Pace Check:</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { key: 'great', label: 'Great Pace' },
                      { key: 'clear', label: 'Clear' },
                      { key: 'example', label: 'Need Example' },
                      { key: 'fast', label: 'Too Fast' },
                    ] as const
                  ).map((item) => {
                    const selected = participant.paceSignal === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => handlePace(item.key)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                          selected
                            ? 'bg-teal-700 border-teal-700 text-white'
                            : 'bg-[#FFFEFB] border-[#E2DDD3] text-stone-700 hover:bg-[#F6F3ED]'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-medium text-stone-500">Quick Reactions:</span>
                <ReactionBar onSend={handleSendReaction} counts={snapshot.reactions} />
              </div>
            </div>
          )}

          {/* Navigation Tabs */}
          <div className="mt-5 flex items-center gap-1 p-1 bg-[#EFEBE2] rounded-lg w-fit overflow-x-auto max-w-full">
            {(
              [
                { id: 'live', label: `Polls & Q&A (${polls.length + questions.length})` },
                { id: 'quiz', label: `Quiz (${quizzes.length})` },
                { id: 'feedback', label: 'Feedback' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-[#FFFEFB] text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        {warningNotice && (
          <div
            className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-sm text-amber-900 flex items-start justify-between gap-3 animate-question-pop"
            role="alert"
          >
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <span>{warningNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setWarningNotice(null)}
              className="text-amber-700 hover:text-amber-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {error && (
          <div
            className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-700 flex items-center justify-between gap-3"
            role="alert"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-red-600 hover:text-red-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* SIMULTANEOUS LIVE POLLS & Q&A TAB */}
        {activeTab === 'live' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start animate-tab-enter">
            {/* LEFT COLUMN: Active Host Polls */}
            <section className="lg:col-span-5 space-y-4">
              <h2 className="font-display text-lg font-bold text-stone-900">
                Live Polls ({polls.length})
              </h2>

              {polls.length === 0 ? (
                <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-8 text-center">
                  <h3 className="font-display text-sm font-semibold text-stone-900">
                    No active polls yet
                  </h3>
                  <p className="text-xs text-stone-500 mt-1">
                    Host polls will pop in here automatically while you also participate in Q&A.
                  </p>
                </div>
              ) : (
                polls.map((poll) => {
                  const isWordCloud = poll.pollType === 'wordcloud';
                  const hasVoted = (poll.mySelectedOptionIds?.length ?? 0) > 0;
                  const isEditingThisPoll = editingPollId === poll.id;
                  const draftIds = pollDrafts[poll.id] || [];
                  const showResults =
                    (hasVoted && session.showResultsToParticipants) || poll.status === 'closed';
                  const myWords = poll.myWords || [];

                  return (
                    <div
                      key={poll.id}
                      className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6 space-y-4 animate-question-pop"
                    >
                      <div className="flex items-center justify-between text-xs text-stone-500">
                        <span
                          className={`font-semibold ${
                            poll.status === 'active' ? 'text-teal-700' : 'text-stone-600'
                          }`}
                        >
                          {poll.status === 'active' ? 'Open for Voting' : 'Poll Closed'}
                        </span>
                        <span>
                          {isWordCloud
                            ? 'Word cloud'
                            : poll.pollType === 'multiple'
                              ? 'Multiple choice'
                              : 'Single choice'}
                        </span>
                      </div>

                      <h3 className="font-display text-lg font-semibold text-stone-900">
                        {poll.question}
                      </h3>

                      {isWordCloud ? (
                        <div className="space-y-4">
                          {poll.status === 'active' && isInteractive && (
                            <div className="space-y-2.5">
                              <input
                                type="text"
                                value={wordDrafts[poll.id] || ''}
                                onChange={(e) =>
                                  setWordDrafts((prev) => ({
                                    ...prev,
                                    [poll.id]: e.target.value,
                                  }))
                                }
                                placeholder="Type 1 to 3 words, separated by commas..."
                                maxLength={130}
                                className="w-full px-3.5 py-2.5 text-sm border border-[#D6D0C4] bg-[#FFFEFB] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                              />
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] text-stone-500">
                                  {myWords.length > 0
                                    ? `Your words: ${myWords.join(', ')} (submit again to replace)`
                                    : 'Up to 3 short words or phrases'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => submitWordCloud(poll.id)}
                                  disabled={
                                    submittingWordPollId === poll.id ||
                                    !(wordDrafts[poll.id] || '').trim()
                                  }
                                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
                                >
                                  {submittingWordPollId === poll.id
                                    ? 'Submitting...'
                                    : myWords.length > 0
                                      ? 'Update Words'
                                      : 'Add to Cloud'}
                                </button>
                              </div>
                            </div>
                          )}
                          {(session.showResultsToParticipants ||
                            poll.status === 'closed' ||
                            myWords.length > 0) && (
                            <WordCloudBox
                              entries={poll.wordCloud || []}
                              emptyMessage="Be the first to add a word to the cloud."
                            />
                          )}
                        </div>
                      ) : (!hasVoted || isEditingThisPoll) &&
                        poll.status === 'active' &&
                        isInteractive ? (
                        <div className="space-y-2.5">
                          {poll.options.map((opt) => {
                            const selected = draftIds.includes(opt.id);
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => toggleOption(poll.id, opt.id, poll.pollType)}
                                className={`w-full text-left px-4 py-3 rounded-lg border text-sm font-medium transition-colors cursor-pointer flex items-center justify-between ${
                                  selected
                                    ? 'border-teal-700 bg-teal-500/12 text-teal-900'
                                    : 'border-[#E2DDD3] bg-[#FFFEFB] text-stone-800 hover:bg-[#F6F3ED]'
                                }`}
                              >
                                <span>{opt.optionText}</span>
                                {selected && <CheckCircle2 className="w-4 h-4 text-teal-700" />}
                              </button>
                            );
                          })}

                          <div className="pt-2 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => submitPollVote(poll.id)}
                              disabled={submittingPollId === poll.id || draftIds.length === 0}
                              className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
                            >
                              {submittingPollId === poll.id
                                ? 'Submitting...'
                                : hasVoted
                                  ? 'Update Vote'
                                  : 'Submit Vote'}
                            </button>
                            {isEditingThisPoll && (
                              <button
                                type="button"
                                onClick={() => setEditingPollId(null)}
                                className="px-4 py-2.5 text-sm font-medium text-stone-600 hover:bg-[#EFEBE2] rounded-lg cursor-pointer"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {poll.options.map((opt) => {
                            const myPick = poll.mySelectedOptionIds?.includes(opt.id);
                            return (
                              <div key={opt.id} className="space-y-1">
                                <div className="flex items-center justify-between text-sm">
                                  <span
                                    className={`${
                                      myPick
                                        ? 'font-semibold text-teal-700'
                                        : 'font-medium text-stone-800'
                                    }`}
                                  >
                                    {opt.optionText} {myPick ? '· Your vote' : ''}
                                  </span>
                                  {showResults && (
                                    <span className="font-mono-tabular text-xs text-stone-600">
                                      {opt.percentage}% ({opt.votes})
                                    </span>
                                  )}
                                </div>
                                {showResults && (
                                  <div className="h-2.5 w-full bg-[#EFEBE2] rounded-full overflow-hidden">
                                    <div
                                      className={`h-full rounded-full transition-all duration-300 ${
                                        myPick ? 'bg-teal-700' : 'bg-slate-400'
                                      }`}
                                      style={{ width: `${opt.percentage}%` }}
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                          {hasVoted && !showResults && (
                            <p className="text-xs text-stone-500 pt-1">
                              Vote recorded. Results will be revealed when the host closes the poll.
                            </p>
                          )}
                          {hasVoted &&
                            poll.status === 'active' &&
                            isInteractive &&
                            session.allowVoteChange && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPollDrafts((prev) => ({
                                    ...prev,
                                    [poll.id]: [...(poll.mySelectedOptionIds || [])],
                                  }));
                                  setEditingPollId(poll.id);
                                }}
                                className="mt-1 text-xs font-semibold text-teal-700 hover:text-teal-800 cursor-pointer"
                              >
                                Change my vote
                              </button>
                            )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </section>

            {/* RIGHT COLUMN: Ask Open Question OR Student MCQ + Animated Visual Question Cards */}
            <section className="lg:col-span-7 space-y-5">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-bold text-stone-900">
                    Questions & Student MCQs ({sortedQuestions.length})
                  </h2>
                  <div className="flex items-center gap-1 p-1 bg-[#EFEBE2] rounded-lg">
                    <button
                      type="button"
                      onClick={() => setQaSort('top')}
                      className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                        qaSort === 'top' ? 'bg-[#FFFEFB] text-stone-900 shadow-xs' : 'text-stone-600'
                      }`}
                    >
                      Most Upvoted
                    </button>
                    <button
                      type="button"
                      onClick={() => setQaSort('recent')}
                      className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                        qaSort === 'recent' ? 'bg-[#FFFEFB] text-stone-900 shadow-xs' : 'text-stone-600'
                      }`}
                    >
                      Latest
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'unanswered', label: 'Unanswered' },
                      { id: 'mcq', label: 'MCQs' },
                      { id: 'mine', label: 'My Questions' },
                    ] as const
                  ).map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setQaFilter(chip.id)}
                      className={`px-3 py-1 text-xs font-medium rounded-full border transition-colors cursor-pointer ${
                        qaFilter === chip.id
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'bg-[#FFFEFB] border-[#E2DDD3] text-stone-600 hover:bg-[#F6F3ED]'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>

              {isInteractive && (
                <form
                  onSubmit={handleAskQuestion}
                  className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold text-stone-900">
                      Ask ({participant.displayName || 'Anonymous'})
                    </span>
                    <div className="flex items-center gap-1 p-1 bg-[#EFEBE2] rounded-lg">
                      <button
                        type="button"
                        onClick={() => setComposerType('text')}
                        className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                          composerType === 'text'
                            ? 'bg-[#FFFEFB] text-stone-900 shadow-xs'
                            : 'text-stone-600'
                        }`}
                      >
                        Open Question
                      </button>
                      <button
                        type="button"
                        onClick={() => setComposerType('mcq')}
                        className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                          composerType === 'mcq'
                            ? 'bg-[#FFFEFB] text-stone-900 shadow-xs'
                            : 'text-stone-600'
                        }`}
                      >
                        Multiple-Choice (MCQ)
                      </button>
                    </div>
                  </div>

                  <textarea
                    rows={2}
                    value={questionText}
                    onChange={(e) => setQuestionText(e.target.value)}
                    maxLength={500}
                    placeholder={
                      composerType === 'mcq'
                        ? 'Ask a multiple-choice question for everyone to vote on...'
                        : 'Type your question for the presenter...'
                    }
                    className="w-full px-3.5 py-2.5 text-sm border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                  />

                  {composerType === 'mcq' && (
                    <div className="space-y-2">
                      <div className="text-xs font-medium text-stone-600">
                        Choices (classmates can vote right on your card)
                      </div>
                      {mcqDraftOptions.map((opt, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={opt}
                            onChange={(e) => {
                              const next = [...mcqDraftOptions];
                              next[idx] = e.target.value;
                              setMcqDraftOptions(next);
                            }}
                            maxLength={120}
                            placeholder={`Choice ${idx + 1}`}
                            className="flex-1 px-3 py-2 text-sm border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                          />
                          {mcqDraftOptions.length > 2 && (
                            <button
                              type="button"
                              onClick={() =>
                                setMcqDraftOptions(mcqDraftOptions.filter((_, i) => i !== idx))
                              }
                              className="p-2 text-stone-400 hover:text-red-600 cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      ))}
                      {mcqDraftOptions.length < 6 && (
                        <button
                          type="button"
                          onClick={() => setMcqDraftOptions([...mcqDraftOptions, ''])}
                          className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Choice
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-stone-500">
                      Respectful language enforced (3 reports = automatic removal).
                    </span>
                    <button
                      type="submit"
                      disabled={submittingQuestion || questionText.trim().length < 3}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {submittingQuestion
                        ? 'Sending...'
                        : composerType === 'mcq'
                          ? 'Post MCQ'
                          : 'Post Question'}
                    </button>
                  </div>
                </form>
              )}

              {sortedQuestions.length === 0 ? (
                <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-10 text-center">
                  <MessageSquare className="w-8 h-8 text-stone-300 mx-auto mb-2" />
                  <p className="text-sm text-stone-600">
                    No questions yet. Ask an open question or post a quick MCQ!
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {sortedQuestions.map((q) => (
                    <div
                      key={q.id}
                      className={`p-5 rounded-2xl border bg-[#FFFEFB] shadow-xs transition-all animate-question-pop ${
                        q.isPinned
                          ? 'border-teal-600 bg-teal-500/10 shadow-md'
                          : 'border-[#E2DDD3]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="space-y-1.5 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
                            <span className="font-semibold text-stone-800">{q.authorLabel}</span>
                            {q.questionType === 'mcq' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-teal-700">Student MCQ</span>
                              </>
                            )}
                            {q.isPinned && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-teal-700">
                                  Pinned on Stage
                                </span>
                              </>
                            )}
                            {q.status === 'answered' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-teal-700">Answered</span>
                              </>
                            )}
                            {q.status === 'pending' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-amber-700">
                                  Awaiting Host Approval
                                </span>
                              </>
                            )}
                          </div>
                          {editingQuestionId === q.id ? (
                            <div className="space-y-2 pt-1">
                              <textarea
                                rows={2}
                                value={editQuestionText}
                                onChange={(e) => setEditQuestionText(e.target.value)}
                                maxLength={500}
                                className="w-full px-3 py-2 text-sm border border-[#D6D0C4] bg-[#FFFEFB] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                              />
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={savingEdit || editQuestionText.trim().length < 3}
                                  onClick={() => handleSaveQuestionEdit(q.id)}
                                  className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
                                >
                                  {savingEdit ? 'Saving...' : 'Save'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingQuestionId(null);
                                    setEditQuestionText('');
                                  }}
                                  className="px-3 py-1.5 text-xs font-medium text-stone-700 bg-[#EFEBE2] hover:bg-[#E2DDD3] rounded-lg cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="text-base font-display font-semibold text-stone-900 leading-snug">
                              {q.questionText}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {q.status !== 'pending' && (
                            <button
                              type="button"
                              onClick={() => handleUpvote(q.id)}
                              disabled={!isInteractive}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono-tabular font-semibold transition-colors cursor-pointer ${
                                q.hasUpvoted
                                  ? 'border-teal-700 bg-teal-700 text-white'
                                  : 'border-[#E2DDD3] bg-[#FFFEFB] text-stone-700 hover:bg-[#F6F3ED]'
                              }`}
                            >
                              <ThumbsUp className="w-3.5 h-3.5" />
                              {q.upvotes}
                            </button>
                          )}

                          {q.isMine &&
                            isInteractive &&
                            q.status !== 'answered' &&
                            q.status !== 'rejected' &&
                            q.reportCount === 0 &&
                            !q.isAutoFlagged &&
                            editingQuestionId !== q.id && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingQuestionId(q.id);
                                    setEditQuestionText(q.questionText);
                                  }}
                                  title="Edit your question"
                                  aria-label="Edit your question"
                                  className="p-1.5 rounded-lg border border-[#E2DDD3] text-stone-500 hover:text-teal-800 hover:border-teal-300 transition-colors cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeletingQuestion(q)}
                                  title="Delete your question"
                                  aria-label="Delete your question"
                                  className="p-1.5 rounded-lg border border-[#E2DDD3] text-stone-500 hover:text-red-600 hover:border-red-200 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}

                          {q.status !== 'pending' && !q.isMine && (
                            <button
                              type="button"
                              disabled={q.hasReported || !isInteractive}
                              onClick={() => {
                                setReportingQuestion(q);
                                setReportReason('Abusive or offensive language');
                              }}
                              title={
                                q.hasReported
                                  ? 'Already reported'
                                  : 'Report inappropriate or abusive message'
                              }
                              className={`p-1.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                                q.hasReported
                                  ? 'border-amber-200 bg-amber-50 text-amber-700'
                                  : 'border-[#E2DDD3] text-stone-400 hover:text-red-600 hover:border-red-200'
                              }`}
                              aria-label="Report question"
                            >
                              <Flag className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Interactive Student MCQ Voting Bars */}
                      {q.questionType === 'mcq' && q.mcqOptions.length > 0 && (
                        <div className="mt-4 space-y-2">
                          {q.mcqOptions.map((opt) => {
                            const selected = q.myMcqChoice === opt.option;
                            return (
                              <button
                                key={opt.option}
                                type="button"
                                disabled={!isInteractive}
                                onClick={() => handleMcqVote(q.id, opt.option)}
                                className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                                  selected
                                    ? 'border-teal-600 bg-teal-500/14'
                                    : 'border-[#E2DDD3] bg-[#F6F3ED]/60 hover:bg-[#F6F3ED]'
                                }`}
                              >
                                <div className="flex items-center justify-between text-xs mb-1">
                                  <span
                                    className={
                                      selected
                                        ? 'font-semibold text-teal-900'
                                        : 'font-medium text-stone-800'
                                    }
                                  >
                                    {opt.option}
                                    {selected ? ' · Your pick' : ''}
                                  </span>
                                  <span className="font-mono-tabular text-stone-600">
                                    {opt.percentage}% ({opt.votes})
                                  </span>
                                </div>
                                <div className="h-2 w-full bg-[#EFEBE2] rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all duration-300 ${
                                      selected ? 'bg-teal-700' : 'bg-slate-400'
                                    }`}
                                    style={{ width: `${opt.percentage}%` }}
                                  />
                                </div>
                              </button>
                            );
                          })}
                          <div className="text-[11px] text-stone-500 font-mono-tabular">
                            {q.mcqTotalVotes} total vote{q.mcqTotalVotes === 1 ? '' : 's'}
                          </div>
                        </div>
                      )}
                      {/* Threaded Host Reply */}
                      {q.hostReply && (
                        <div className="mt-4 pl-3.5 border-l-2 border-teal-600 bg-teal-50/60 rounded-r-lg py-2.5 pr-3 space-y-1">
                          <div className="text-[11px] font-semibold text-teal-800">
                            {q.hostReplyBy || 'Host'} replied
                          </div>
                          <p className="text-sm text-stone-800 leading-relaxed">{q.hostReply}</p>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* QUIZ TAB */}
        {activeTab === 'quiz' && (
          <div className="space-y-6 max-w-4xl animate-tab-enter">
            {quizzes.length === 0 ? (
              <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-10 text-center">
                <Trophy className="w-8 h-8 text-stone-300 mx-auto mb-2" />
                <p className="text-sm text-stone-600">
                  No quizzes are active right now. Check back when the host launches one.
                </p>
              </div>
            ) : (
              quizzes.map((qz) => {
                const isTimedHostPaced = qz.isHostPaced && qz.status === 'active';
                const currentIdx = Math.min(
                  Math.max(0, qz.currentQuestionIndex || 0),
                  Math.max(0, qz.questions.length - 1),
                );
                const visibleQuizQuestions = isTimedHostPaced
                  ? qz.questions.slice(currentIdx, currentIdx + 1)
                  : qz.questions;

                return (
                  <div key={qz.id} className="space-y-4">
                    <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6 space-y-5 animate-question-pop">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <span className="text-xs font-semibold text-stone-500 capitalize">
                            {qz.status === 'active'
                              ? qz.isHostPaced
                                ? `Host-Paced Live Quiz · Question ${currentIdx + 1} of ${qz.questions.length}`
                                : 'Live Quiz'
                              : 'Quiz Closed'}
                          </span>
                          <h2 className="font-display text-xl font-bold text-stone-900">
                            {qz.title}
                          </h2>
                        </div>
                        {qz.isHostPaced && qz.status === 'active' && (
                          <span className="text-[11px] font-medium text-teal-700 bg-teal-50 border border-teal-200 px-2.5 py-1 rounded-full">
                            Speed bonus up to +50%
                          </span>
                        )}
                      </div>

                      <div className="space-y-6">
                        {visibleQuizQuestions.map((qq) => {
                          const idx = isTimedHostPaced
                            ? currentIdx
                            : qz.questions.findIndex((item) => item.id === qq.id);
                          const answered =
                            qq.mySelectedAnswer !== null && qq.mySelectedAnswer !== undefined;
                          const limitSec = qq.timeLimitSeconds || qz.timeLimitSeconds || 0;
                          const hasTimer = isTimedHostPaced && limitSec > 0 && Boolean(qz.questionStartedAt);
                          const elapsedSec = hasTimer
                            ? Math.max(0, (nowMs - new Date(qz.questionStartedAt!).getTime()) / 1000)
                            : 0;
                          const remainingSec = hasTimer ? Math.max(0, limitSec - elapsedSec) : 0;
                          const timeExpired = hasTimer && remainingSec <= 0;
                          const timerPct = hasTimer
                            ? Math.min(100, Math.max(0, (remainingSec / limitSec) * 100))
                            : 0;

                          return (
                            <div
                              key={qq.id}
                              className="pt-4 border-t border-[#E2DDD3] first:border-t-0 first:pt-0 space-y-3"
                            >
                              {hasTimer && (
                                <div className="space-y-1.5">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="inline-flex items-center gap-1 font-medium text-stone-600">
                                      <Clock className="w-3.5 h-3.5 text-teal-700" />
                                      {timeExpired ? 'Time is up' : 'Time remaining'}
                                    </span>
                                    <span
                                      className={`font-mono-tabular font-bold ${
                                        timeExpired || remainingSec <= 5
                                          ? 'text-red-600'
                                          : 'text-teal-700'
                                      }`}
                                    >
                                      {Math.ceil(remainingSec)}s
                                    </span>
                                  </div>
                                  <div className="h-2 w-full bg-[#EFEBE2] rounded-full overflow-hidden">
                                    <div
                                      className={`h-full rounded-full transition-all duration-300 ${
                                        timeExpired || remainingSec <= 5
                                          ? 'bg-red-500'
                                          : 'bg-teal-700'
                                      }`}
                                      style={{ width: `${timerPct}%` }}
                                    />
                                  </div>
                                </div>
                              )}

                              <div className="flex items-center justify-between text-xs text-stone-500">
                                <span className="font-mono-tabular">
                                  Question {idx + 1} · {qq.points} pts
                                </span>
                                {answered && (
                                  <span
                                    className={`font-semibold ${
                                      (qq.myScore ?? 0) > 0 ? 'text-teal-700' : 'text-red-600'
                                    }`}
                                  >
                                    {(qq.myScore ?? 0) > 0
                                      ? `Correct (+${qq.myScore} pts)`
                                      : 'Incorrect (0 pts)'}
                                  </span>
                                )}
                              </div>

                              <p className="font-medium text-stone-900">{qq.questionText}</p>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                {qq.options.map((opt) => {
                                  const isMyPick = qq.mySelectedAnswer === opt;
                                  const isCorrect = qq.correctAnswer === opt;
                                  let btnStyle =
                                    'border-[#E2DDD3] bg-[#FFFEFB] text-stone-800 hover:bg-[#F6F3ED]';
                                  if (answered || qz.status === 'closed' || timeExpired) {
                                    if (isCorrect) {
                                      btnStyle =
                                        'border-teal-300 bg-teal-50 text-teal-900 font-semibold';
                                    } else if (isMyPick) {
                                      btnStyle = 'border-red-300 bg-red-50 text-red-900';
                                    }
                                  }
                                  return (
                                    <button
                                      key={opt}
                                      type="button"
                                      disabled={
                                        answered ||
                                        timeExpired ||
                                        qz.status !== 'active' ||
                                        !isInteractive
                                      }
                                      onClick={() => handleQuizAnswer(qz.id, qq.id, opt)}
                                      className={`px-4 py-2.5 text-left text-sm rounded-lg border transition-colors cursor-pointer disabled:cursor-default ${btnStyle}`}
                                    >
                                      {opt}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                  {session.showLeaderboard && qz.leaderboard.length > 0 && (
                    <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6">
                      <h3 className="font-display text-base font-semibold text-stone-900 mb-3">
                        Leaderboard
                      </h3>
                      <div className="divide-y divide-[#E2DDD3]">
                        {qz.leaderboard.map((entry, idx) => (
                          <div
                            key={entry.participantId}
                            className={`py-2.5 flex items-center justify-between text-sm ${
                              entry.participantId === participant.id
                                ? 'font-semibold text-teal-700'
                                : 'text-stone-800'
                            }`}
                          >
                            <span className="font-mono-tabular">
                              #{idx + 1} · {entry.displayName}
                              {entry.participantId === participant.id ? ' (You)' : ''}
                            </span>
                            <span className="font-mono-tabular font-semibold">
                              {entry.totalPoints} pts
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                );
              })
            )}
          </div>
        )}

        {/* FEEDBACK TAB */}
        {activeTab === 'feedback' && (
          <form
            onSubmit={handleFeedbackSubmit}
            className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6 space-y-5 max-w-xl animate-tab-enter"
          >
            <div>
              <h2 className="font-display text-lg font-semibold text-stone-900">
                Session Feedback
              </h2>
              <p className="text-sm text-stone-600 mt-1">
                Share a rating and optional anonymous comments to help the presenter improve.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-600 mb-2">
                Overall Rating
              </label>
              <div className="flex items-center gap-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                      star <= rating
                        ? 'border-amber-300 bg-amber-50 text-amber-600'
                        : 'border-[#E2DDD3] text-stone-300 hover:text-stone-500'
                    }`}
                    aria-label={`Rate ${star} out of 5`}
                  >
                    <Star className="w-5 h-5 fill-current" />
                  </button>
                ))}
                <span className="ml-2 font-mono-tabular text-sm font-semibold text-stone-700">
                  {rating} / 5
                </span>
              </div>
            </div>

            <div>
              <label
                htmlFor="fbComment"
                className="block text-xs font-medium text-stone-600 mb-1.5"
              >
                Comments (optional)
              </label>
              <textarea
                id="fbComment"
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                maxLength={600}
                placeholder="What worked well? What topics need follow-up?"
                className="w-full px-3.5 py-2.5 text-sm border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>

            <div className="flex items-center gap-4">
              <button
                type="submit"
                disabled={submittingFeedback}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                {submittingFeedback ? 'Saving...' : 'Submit Feedback'}
              </button>
              {feedbackSaved && (
                <span className="text-sm font-medium text-teal-700">
                  Thank you, feedback saved.
                </span>
              )}
            </div>
          </form>
        )}
      </main>

      {/* Report Question Modal */}
      <Modal
        open={Boolean(reportingQuestion)}
        onClose={() => setReportingQuestion(null)}
        title="Report Inappropriate Message"
      >
        <form onSubmit={handleSubmitReport} className="space-y-4">
          <p className="text-sm text-stone-600">
            Participants who receive <strong>3 reports</strong> for abusive or inappropriate
            content are automatically removed and blocked from this session.
          </p>

          {reportingQuestion && (
            <div className="p-3 rounded-lg border border-[#E2DDD3] bg-[#F6F3ED] text-sm text-stone-800">
              &ldquo;{reportingQuestion.questionText}&rdquo;
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-stone-600 mb-1.5">Reason</label>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
            >
              <option value="Abusive or offensive language">Abusive or offensive language</option>
              <option value="Harassment or bullying">Harassment or bullying</option>
              <option value="Spam or off-topic disruption">Spam or off-topic disruption</option>
              <option value="Inappropriate content">Inappropriate content</option>
            </select>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setReportingQuestion(null)}
              className="px-4 py-2 text-sm font-medium text-stone-700 hover:bg-[#EFEBE2] rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingReport}
              className="px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {submittingReport ? 'Submitting...' : 'Submit Report'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={Boolean(deletingQuestion)}
        title="Delete Your Question?"
        description="This will remove your question from the session feed for everyone."
        confirmLabel="Delete Question"
        tone="danger"
        busy={deleteBusy}
        onCancel={() => setDeletingQuestion(null)}
        onConfirm={handleConfirmDeleteOwnQuestion}
      />
    </div>
  );
}
