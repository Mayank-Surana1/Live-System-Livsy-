import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Eye,
  EyeOff,
  Flag,
  Layers,
  MessageSquareReply,
  MonitorPlay,
  Pause,
  Pencil,
  Pin,
  Play,
  Plus,
  QrCode,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { ReactionTallyRow } from '../components/FloatingReactions';
import { Modal } from '../components/Modal';
import { Navbar } from '../components/Navbar';
import { QrCodeBox } from '../components/QrCodeBox';
import { WordCloudBox } from '../components/WordCloudBox';
import { useSessionSocket, type SessionSocketEvent } from '../hooks/useSessionSocket';
import { authFetch } from '../lib/firebase';
import {
  fetchServerPublicOrigin,
  getSavedPublicOrigin,
  getShareableJoinUrl,
  getSuggestedSharedOrigin,
  isPrivatePreviewOrigin,
  savePublicOrigin,
} from '../lib/shareUrl';
import type {
  HostSessionDetail,
  PollStatus,
  PollType,
  PollView,
  QuestionStatus,
  QuizQuestionView,
  QuizStatus,
  ReactionEmoji,
  SessionStatus,
} from '../types';

type WorkspaceTab = 'polls' | 'qa' | 'participants' | 'quizzes' | 'pulse' | 'settings';

export function SessionManagement() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const [detail, setDetail] = useState<HostSessionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('polls');
  const [qrOpen, setQrOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [publicOriginInput, setPublicOriginInput] = useState(() => getSavedPublicOrigin());
  const [publicOriginSaved, setPublicOriginSaved] = useState(() => getSavedPublicOrigin());
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone?: 'danger' | 'primary';
    action: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [revealedFlaggedIds, setRevealedFlaggedIds] = useState<Record<number, boolean>>({});
  const [liveToast, setLiveToast] = useState<{
    id: number;
    author: string;
    text: string;
    type: string;
  } | null>(null);

  // Poll form & draft edit
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollType, setPollType] = useState<PollType>('single');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [publishNow, setPublishNow] = useState(true);
  const [creatingPoll, setCreatingPoll] = useState(false);
  const [editingPoll, setEditingPoll] = useState<{
    id: number;
    question: string;
    pollType: PollType;
    options: string[];
  } | null>(null);
  const [savingPollEdit, setSavingPollEdit] = useState(false);

  // Q&A filter, replies & AI grouping
  const [qaFilter, setQaFilter] = useState<'all' | 'flagged' | QuestionStatus>('all');
  const [replyingToId, setReplyingToId] = useState<number | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [savingReply, setSavingReply] = useState(false);
  const [groupingQuestions, setGroupingQuestions] = useState(false);

  // Quiz form, host-paced & question edit
  const [quizTitle, setQuizTitle] = useState('');
  const [quizHostPaced, setQuizHostPaced] = useState(false);
  const [quizTimeLimit, setQuizTimeLimit] = useState(20);
  const [creatingQuiz, setCreatingQuiz] = useState(false);
  const [selectedQuizId, setSelectedQuizId] = useState<number | null>(null);
  const [qqText, setQqText] = useState('');
  const [qqOptions, setQqOptions] = useState<string[]>(['', '', '', '']);
  const [qqCorrectIdx, setQqCorrectIdx] = useState(0);
  const [qqPoints, setQqPoints] = useState(10);
  const [qqTimeLimit, setQqTimeLimit] = useState('');
  const [addingQq, setAddingQq] = useState(false);
  const [editingQq, setEditingQq] = useState<{
    quizId: number;
    id: number;
    questionText: string;
    options: string[];
    correctIdx: number;
    points: number;
    timeLimitSeconds: string;
  } | null>(null);
  const [savingQqEdit, setSavingQqEdit] = useState(false);
  const [clockNow, setClockNow] = useState(() => Date.now());

  // Co-host / moderator invite
  const [modEmail, setModEmail] = useState('');
  const [addingMod, setAddingMod] = useState(false);
  const [downloadingAttendance, setDownloadingAttendance] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!sessionId) return;
    try {
      const res = await authFetch(`/api/host/sessions/${sessionId}`);
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to load session');
      setDetail(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load session');
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    loadDetail();
    void fetchServerPublicOrigin().then((serverUrl) => {
      if (serverUrl && !getSavedPublicOrigin()) {
        setPublicOriginSaved(serverUrl);
        setPublicOriginInput(serverUrl);
      } else {
        const current = getSavedPublicOrigin();
        if (current) {
          setPublicOriginSaved(current);
          setPublicOriginInput((prev) => prev || current);
        }
      }
    });
  }, [loadDetail]);

  const handleSocketSync = useCallback(
    (evt?: SessionSocketEvent) => {
      loadDetail();
      if (evt?.eventType === 'question:submitted' && evt.questionText) {
        setLiveToast({
          id: evt.newQuestionId ?? Date.now(),
          author: evt.authorLabel || 'Anonymous',
          text: evt.questionText,
          type: evt.questionType === 'mcq' ? 'MCQ Question' : 'New Question',
        });
        setTimeout(() => {
          setLiveToast((prev) =>
            prev && prev.id === (evt.newQuestionId ?? prev.id) ? null : prev,
          );
        }, 5500);
      }
    },
    [loadDetail],
  );

  const handleReactionEvent = useCallback((emoji: ReactionEmoji) => {
    setDetail((prev) =>
      prev
        ? {
            ...prev,
            reactions: {
              ...prev.reactions,
              [emoji]: prev.reactions[emoji] + 1,
              total: prev.reactions.total + 1,
            },
          }
        : prev,
    );
  }, []);

  const { connected } = useSessionSocket({
    sessionCode: detail?.session.sessionCode,
    role: 'host',
    enabled: Boolean(detail?.session.sessionCode),
    onSync: handleSocketSync,
    onReaction: handleReactionEvent,
  });

  useEffect(() => {
    const hasActiveHostPaced = detail?.quizzes.some(
      (qz) => qz.status === 'active' && qz.isHostPaced && qz.questionStartedAt,
    );
    if (!hasActiveHostPaced) return;
    const timer = window.setInterval(() => setClockNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [detail?.quizzes]);

  const joinUrl = detail
    ? `${(publicOriginSaved || window.location.origin).replace(/\/+$/, '')}/session/${encodeURIComponent(
        detail.session.sessionCode.trim().toUpperCase(),
      )}`
    : '';
  const usingPrivatePreview = isPrivatePreviewOrigin() && !publicOriginSaved;

  const showTempNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  const updateSession = async (patch: Record<string, unknown>) => {
    if (!detail) return;
    try {
      setError(null);
      const res = await authFetch(`/api/host/sessions/${detail.session.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Update failed');
      setDetail(data);
      if (patch.status === 'ended') {
        showTempNotice('Session ended. All participants have been automatically logged out.');
      } else if (patch.status === 'active') {
        showTempNotice('Session is now live for participants.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update session');
    }
  };

  const handleSavePublicOrigin = (value: string) => {
    const normalized = savePublicOrigin(value);
    setPublicOriginSaved(normalized);
    setPublicOriginInput(normalized);
    if (normalized) {
      showTempNotice('Public QR link updated.');
    } else {
      showTempNotice('Reverted QR link to current address.');
    }
  };

  const handleCreatePoll = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const validOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (pollQuestion.trim().length < 2) {
      setError('Enter a poll question.');
      return;
    }
    if (pollType !== 'wordcloud' && validOpts.length < 2) {
      setError('Provide at least 2 answer options for this poll type.');
      return;
    }
    setCreatingPoll(true);
    setError(null);
    try {
      const res = await authFetch(`/api/host/sessions/${detail.session.id}/polls`, {
        method: 'POST',
        body: JSON.stringify({
          question: pollQuestion.trim(),
          pollType,
          options: pollType === 'wordcloud' ? [] : validOpts,
          publishNow,
        }),
      });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to create poll');
      setDetail(data);
      setPollQuestion('');
      setPollOptions(['', '']);
      showTempNotice(publishNow ? 'Poll launched live to participants.' : 'Poll saved as draft.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create poll');
    } finally {
      setCreatingPoll(false);
    }
  };

  const openPollEdit = (poll: PollView) => {
    setEditingPoll({
      id: poll.id,
      question: poll.question,
      pollType: poll.pollType,
      options:
        poll.pollType === 'wordcloud'
          ? ['', '']
          : poll.options.map((o) => o.optionText),
    });
  };

  const handleSavePollEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingPoll) return;
    const cleanOpts = editingPoll.options.map((o) => o.trim()).filter(Boolean);
    if (editingPoll.question.trim().length < 2) {
      setError('Poll question must be at least 2 characters.');
      return;
    }
    if (editingPoll.pollType !== 'wordcloud' && cleanOpts.length < 2) {
      setError('Provide at least 2 non-empty options.');
      return;
    }
    setSavingPollEdit(true);
    setError(null);
    try {
      const res = await authFetch(`/api/host/polls/${editingPoll.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          question: editingPoll.question.trim(),
          pollType: editingPoll.pollType,
          options: editingPoll.pollType === 'wordcloud' ? [] : cleanOpts,
        }),
      });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to update draft poll');
      setDetail(data);
      setEditingPoll(null);
      showTempNotice('Draft poll updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update draft poll');
    } finally {
      setSavingPollEdit(false);
    }
  };

  const handlePollStatus = async (pollId: number, status: PollStatus) => {
    try {
      const res = await authFetch(`/api/host/polls/${pollId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to update poll');
      setDetail(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update poll');
    }
  };

  const handleDeletePoll = async (pollId: number) => {
    try {
      const res = await authFetch(`/api/host/polls/${pollId}`, { method: 'DELETE' });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to delete poll');
      setDetail(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete poll');
    }
  };

  const handleModerateQuestion = async (
    questionId: number,
    patch: { status?: QuestionStatus; isPinned?: boolean },
  ) => {
    try {
      const res = await authFetch(`/api/host/questions/${questionId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Moderation failed');
      setDetail(data);
      if (patch.isPinned) {
        showTempNotice('Question popped onto the Stage Display and participant screens.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update question');
    }
  };

  const handleReportQuestion = async (questionId: number) => {
    try {
      setError(null);
      const res = await authFetch(`/api/host/questions/${questionId}/report`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Abusive or inappropriate language' }),
      });
      const data = (await res.json()) as HostSessionDetail & {
        reportOutcome?: { alreadyReported: boolean; strikes: number; isBlocked: boolean };
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Failed to report question');
      setDetail(data);
      if (data.reportOutcome?.alreadyReported) {
        showTempNotice('You already reported this question.');
      } else if (data.reportOutcome?.isBlocked) {
        showTempNotice(
          'Student reached 3/3 reports and has been automatically removed and blocked from this session.',
        );
      } else if (data.reportOutcome) {
        showTempNotice(
          `Strike recorded (${data.reportOutcome.strikes}/3). At 3 reports the student is removed automatically.`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to report question');
    }
  };

  const handleDeleteQuestion = async (questionId: number) => {
    try {
      const res = await authFetch(`/api/host/questions/${questionId}`, { method: 'DELETE' });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Delete failed');
      setDetail(data);
      showTempNotice('Question deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete question');
    }
  };

  const handleRemoveParticipant = async (participantId: number, label: string) => {
    try {
      setError(null);
      const res = await authFetch(`/api/host/participants/${participantId}/remove`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Removed by session host' }),
      });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to remove participant');
      setDetail(data);
      showTempNotice(`${label} has been removed and blocked from this session.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove participant');
    }
  };

  const handleRestoreParticipant = async (participantId: number, label: string) => {
    try {
      setError(null);
      const res = await authFetch(`/api/host/participants/${participantId}/restore`, {
        method: 'POST',
      });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to restore participant');
      setDetail(data);
      showTempNotice(`${label} has been restored and strikes reset to 0/3.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore participant');
    }
  };

  const handleSaveReply = async (questionId: number) => {
    setSavingReply(true);
    setError(null);
    try {
      const res = await authFetch(`/api/host/questions/${questionId}/reply`, {
        method: 'POST',
        body: JSON.stringify({ reply: replyDraft.trim() }),
      });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to save reply');
      setDetail(data);
      setReplyingToId(null);
      setReplyDraft('');
      showTempNotice(replyDraft.trim() ? 'Reply posted to all participants.' : 'Reply cleared.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save reply');
    } finally {
      setSavingReply(false);
    }
  };

  const handleGroupQuestions = async () => {
    if (!detail) return;
    setGroupingQuestions(true);
    setError(null);
    try {
      const res = await authFetch(`/api/host/sessions/${detail.session.id}/group-questions`, {
        method: 'POST',
      });
      const data = (await res.json()) as {
        questionClusters?: HostSessionDetail['questionClusters'];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Failed to group questions');
      setDetail((prev) =>
        prev ? { ...prev, questionClusters: data.questionClusters ?? null } : prev,
      );
      showTempNotice('Questions clustered by topic.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to group questions');
    } finally {
      setGroupingQuestions(false);
    }
  };

  const handleDownloadAttendance = async () => {
    if (!detail) return;
    setDownloadingAttendance(true);
    try {
      const res = await authFetch(`/api/host/sessions/${detail.session.id}/attendance`);
      if (!res.ok) throw new Error('Failed to export attendance CSV');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `livsy-${detail.session.sessionCode.toLowerCase()}-attendance.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download attendance');
    } finally {
      setDownloadingAttendance(false);
    }
  };

  const handleAddModerator = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !modEmail.trim()) return;
    setAddingMod(true);
    setError(null);
    try {
      const res = await authFetch(`/api/host/sessions/${detail.session.id}/moderators`, {
        method: 'POST',
        body: JSON.stringify({ email: modEmail.trim() }),
      });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to add co-host');
      setDetail(data);
      setModEmail('');
      showTempNotice('Co-host added to this session.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add co-host');
    } finally {
      setAddingMod(false);
    }
  };

  const handleRemoveModerator = async (modId: number) => {
    if (!detail) return;
    setError(null);
    try {
      const res = await authFetch(`/api/host/sessions/${detail.session.id}/moderators/${modId}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to remove co-host');
      setDetail(data);
      showTempNotice('Co-host removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove co-host');
    }
  };

  const handleCreateQuiz = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || quizTitle.trim().length < 2) return;
    setCreatingQuiz(true);
    setError(null);
    try {
      const res = await authFetch(`/api/host/sessions/${detail.session.id}/quizzes`, {
        method: 'POST',
        body: JSON.stringify({
          title: quizTitle.trim(),
          isHostPaced: quizHostPaced,
          timeLimitSeconds: quizHostPaced ? quizTimeLimit : 0,
        }),
      });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to create quiz');
      setDetail(data);
      setQuizTitle('');
      if (data.quizzes.length > 0) {
        setSelectedQuizId(data.quizzes[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create quiz');
    } finally {
      setCreatingQuiz(false);
    }
  };

  const handleAddQuizQuestion = async (e: FormEvent, quizId: number) => {
    e.preventDefault();
    const cleanOpts = qqOptions.map((o) => o.trim()).filter(Boolean);
    const chosenCorrect = qqOptions[qqCorrectIdx]?.trim() || cleanOpts[0] || '';
    if (!qqText.trim() || cleanOpts.length < 2 || !cleanOpts.includes(chosenCorrect)) {
      setError('Enter a question, at least 2 non-empty options, and select a valid correct option.');
      return;
    }
    setAddingQq(true);
    setError(null);
    try {
      const res = await authFetch(`/api/host/quizzes/${quizId}/questions`, {
        method: 'POST',
        body: JSON.stringify({
          questionText: qqText.trim(),
          options: cleanOpts,
          correctAnswer: chosenCorrect,
          points: qqPoints,
          timeLimitSeconds: qqTimeLimit.trim() ? Number(qqTimeLimit) : null,
        }),
      });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to add question');
      setDetail(data);
      setQqText('');
      setQqOptions(['', '', '', '']);
      setQqCorrectIdx(0);
      setQqTimeLimit('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add quiz question');
    } finally {
      setAddingQq(false);
    }
  };

  const openQqEdit = (quizId: number, qq: QuizQuestionView) => {
    const idx = Math.max(0, qq.options.indexOf(qq.correctAnswer || qq.options[0]));
    setEditingQq({
      quizId,
      id: qq.id,
      questionText: qq.questionText,
      options: [...qq.options],
      correctIdx: idx,
      points: qq.points,
      timeLimitSeconds: qq.timeLimitSeconds ? String(qq.timeLimitSeconds) : '',
    });
  };

  const handleSaveQqEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingQq) return;
    const cleanOpts = editingQq.options.map((o) => o.trim()).filter(Boolean);
    const chosenCorrect = editingQq.options[editingQq.correctIdx]?.trim() || cleanOpts[0] || '';
    if (!editingQq.questionText.trim() || cleanOpts.length < 2 || !cleanOpts.includes(chosenCorrect)) {
      setError('Enter a question, at least 2 options, and select a valid correct answer.');
      return;
    }
    setSavingQqEdit(true);
    setError(null);
    try {
      const res = await authFetch(
        `/api/host/quizzes/${editingQq.quizId}/questions/${editingQq.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            questionText: editingQq.questionText.trim(),
            options: cleanOpts,
            correctAnswer: chosenCorrect,
            points: editingQq.points,
            timeLimitSeconds: editingQq.timeLimitSeconds.trim()
              ? Number(editingQq.timeLimitSeconds)
              : null,
          }),
        },
      );
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to update quiz question');
      setDetail(data);
      setEditingQq(null);
      showTempNotice('Quiz question updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update quiz question');
    } finally {
      setSavingQqEdit(false);
    }
  };

  const handleDeleteQq = async (quizId: number, qqId: number) => {
    try {
      const res = await authFetch(`/api/host/quizzes/${quizId}/questions/${qqId}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to delete quiz question');
      setDetail(data);
      showTempNotice('Quiz question deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete quiz question');
    }
  };

  const handleQuizPatch = async (
    quizId: number,
    patch: {
      status?: QuizStatus;
      isHostPaced?: boolean;
      currentQuestionIndex?: number;
      timeLimitSeconds?: number;
    },
  ) => {
    try {
      const res = await authFetch(`/api/host/quizzes/${quizId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to update quiz');
      setDetail(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update quiz');
    }
  };

  const handleQuizStatus = async (quizId: number, status: QuizStatus) => {
    await handleQuizPatch(quizId, { status });
  };

  const handleDeleteQuiz = async (quizId: number) => {
    try {
      const res = await authFetch(`/api/host/quizzes/${quizId}`, { method: 'DELETE' });
      const data = (await res.json()) as HostSessionDetail & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to delete quiz');
      setDetail(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete quiz');
    }
  };

  const filteredQuestions = useMemo(() => {
    if (!detail) return [];
    if (qaFilter === 'all') return detail.questions;
    if (qaFilter === 'flagged') {
      return detail.questions.filter((q) => q.isAutoFlagged || q.reportCount > 0);
    }
    return detail.questions.filter((q) => q.status === qaFilter);
  }, [detail, qaFilter]);

  const pendingCount = useMemo(
    () => detail?.questions.filter((q) => q.status === 'pending').length ?? 0,
    [detail],
  );
  const flaggedCount = useMemo(
    () => detail?.questions.filter((q) => q.isAutoFlagged || q.reportCount > 0).length ?? 0,
    [detail],
  );
  const blockedCount = useMemo(
    () => detail?.participants.filter((p) => p.isBlocked).length ?? 0,
    [detail],
  );

  const copyLink = () => {
    if (!joinUrl) return;
    navigator.clipboard.writeText(joinUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (loading) {
    return (
      <div className="min-h-screen app-canvas">
        <Navbar />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 text-sm text-stone-500">
          Loading session control room...
        </div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="min-h-screen app-canvas">
        <Navbar />
        <div className="max-w-2xl mx-auto px-4 py-16 text-center">
          <h1 className="font-display text-xl font-bold text-stone-900">Session not found</h1>
          <p className="text-sm text-stone-600 mt-2">{error || 'Unable to locate session.'}</p>
          <Link
            to="/host/dashboard"
            className="mt-6 inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  const { session } = detail;
  const statusLabel: Record<SessionStatus, string> = {
    upcoming: 'Lobby Open (Upcoming)',
    active: 'Live Session',
    paused: 'Paused',
    ended: 'Ended',
  };

  return (
    <div className="min-h-screen flex flex-col app-canvas">
      <Navbar />

      {/* Live Incoming Question Pop-Up Toast */}
      {liveToast && (
        <div className="fixed bottom-5 right-5 z-40 max-w-sm w-full bg-stone-900 text-white border border-stone-700 rounded-xl shadow-2xl p-4 animate-toast-pop">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="text-[11px] font-semibold text-teal-700 uppercase tracking-wider">
                {liveToast.type} · {liveToast.author}
              </div>
              <p className="text-sm font-medium text-white line-clamp-2">{liveToast.text}</p>
            </div>
            <button
              type="button"
              onClick={() => setLiveToast(null)}
              className="text-stone-400 hover:text-white cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveTab('qa');
                setLiveToast(null);
              }}
              className="px-2.5 py-1 text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white rounded-md cursor-pointer"
            >
              Open in Q&A
            </button>
          </div>
        </div>
      )}

      {/* Session Header Control Bar */}
      <div className="bg-[#FFFEFB] border-b border-[#E2DDD3]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 mb-1.5">
                <Link
                  to="/host/dashboard"
                  className="inline-flex items-center gap-1 hover:text-stone-900 font-medium"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Dashboard
                </Link>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-semibold ${
                    session.status === 'active'
                      ? 'text-teal-700'
                      : session.status === 'paused'
                        ? 'text-amber-700'
                        : 'text-stone-700'
                  }`}
                >
                  {statusLabel[session.status]}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular font-semibold text-stone-900">
                  Code {session.sessionCode}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{session.participantCount} participants</span>
                <span aria-hidden="true">·</span>
                <span>{connected ? 'Live sync connected' : 'Syncing...'}</span>
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-stone-900">
                {session.title}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={copyLink}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-[#FFFEFB] border border-[#E2DDD3] hover:bg-[#F6F3ED] rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                {copied ? 'Copied URL' : 'Copy Join URL'}
              </button>

              <button
                type="button"
                onClick={() => setQrOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-[#FFFEFB] border border-[#E2DDD3] hover:bg-[#F6F3ED] rounded-lg cursor-pointer whitespace-nowrap"
              >
                <QrCode className="w-3.5 h-3.5" />
                QR Code
              </button>

              <Link
                to={`/host/session/${session.id}/stage`}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-[#FFFEFB] border border-[#E2DDD3] hover:bg-[#F6F3ED] rounded-lg whitespace-nowrap"
              >
                <MonitorPlay className="w-3.5 h-3.5" />
                Stage View
              </Link>

              <Link
                to={`/host/results/${session.id}`}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-[#FFFEFB] border border-[#E2DDD3] hover:bg-[#F6F3ED] rounded-lg whitespace-nowrap"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                Results & AI
              </Link>

              {session.status === 'upcoming' && (
                <button
                  type="button"
                  onClick={() => updateSession({ status: 'active' })}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  Start Session
                </button>
              )}

              {session.status === 'active' && (
                <>
                  <button
                    type="button"
                    onClick={() => updateSession({ status: 'paused' })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 hover:bg-amber-500/20 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    Pause
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingConfirm({
                        title: 'End Live Session',
                        description:
                          'Ending this session will immediately log out all connected participants and lock polls, Q&A, and quizzes. Ended sessions cannot be reopened.',
                        confirmLabel: 'End Session',
                        tone: 'danger',
                        action: async () => {
                          await updateSession({ status: 'ended' });
                        },
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-stone-900 hover:bg-stone-800 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <Square className="w-3.5 h-3.5" />
                    End Session
                  </button>
                </>
              )}

              {session.status === 'paused' && (
                <>
                  <button
                    type="button"
                    onClick={() => updateSession({ status: 'active' })}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Resume Session
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingConfirm({
                        title: 'End Live Session',
                        description:
                          'Ending this session will immediately log out all connected participants and lock polls, Q&A, and quizzes. Ended sessions cannot be reopened.',
                        confirmLabel: 'End Session',
                        tone: 'danger',
                        action: async () => {
                          await updateSession({ status: 'ended' });
                        },
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-stone-900 hover:bg-stone-800 rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    <Square className="w-3.5 h-3.5" />
                    End Session
                  </button>
                </>
              )}

              {session.status === 'ended' && (
                <Link
                  to="/host/create-session"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-stone-700 bg-[#FFFEFB] border border-[#E2DDD3] hover:bg-[#F6F3ED] rounded-lg whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Session
                </Link>
              )}
            </div>
          </div>

          {/* Workspace Navigation Tabs */}
          <div className="mt-5 flex items-center gap-1 p-1 bg-[#EFEBE2] rounded-lg w-fit overflow-x-auto max-w-full">
            {(
              [
                { id: 'polls', label: `Polls (${detail.polls.length})` },
                {
                  id: 'qa',
                  label:
                    flaggedCount > 0 || pendingCount > 0
                      ? `Q&A (${detail.questions.length} · ${pendingCount + flaggedCount} review)`
                      : `Q&A (${detail.questions.length})`,
                },
                {
                  id: 'participants',
                  label:
                    blockedCount > 0
                      ? `Participants (${detail.participants.length} · ${blockedCount} blocked)`
                      : `Participants (${detail.participants.length})`,
                },
                { id: 'quizzes', label: `Quizzes (${detail.quizzes.length})` },
                { id: 'pulse', label: `Pulse & Feedback (${detail.feedback.length})` },
                { id: 'settings', label: 'Settings' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8">
        {error && (
          <div
            className="mb-6 p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-700 flex items-center justify-between gap-4"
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

        {notice && (
          <div className="mb-6 p-4 rounded-xl border border-teal-200 bg-teal-50 text-sm text-teal-700 flex items-center justify-between gap-4">
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-emerald-600 hover:text-teal-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* POLLS TAB */}
        {activeTab === 'polls' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start animate-tab-enter">
            <form
              onSubmit={handleCreatePoll}
              className="lg:col-span-5 bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6 space-y-4"
            >
              <h2 className="font-display text-lg font-semibold text-stone-900">Create Poll</h2>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1.5">
                  Question
                </label>
                <input
                  type="text"
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  maxLength={300}
                  placeholder="e.g. Which topic should we explore next?"
                  className="w-full px-3.5 py-2 text-sm border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-stone-600">Poll Type</span>
                <div className="grid grid-cols-3 gap-1 p-1 bg-[#EFEBE2] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setPollType('single')}
                    className={`px-2 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      pollType === 'single' ? 'bg-[#FFFEFB] text-stone-900 shadow-xs' : 'text-stone-600'
                    }`}
                  >
                    Single
                  </button>
                  <button
                    type="button"
                    onClick={() => setPollType('multiple')}
                    className={`px-2 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      pollType === 'multiple'
                        ? 'bg-[#FFFEFB] text-stone-900 shadow-xs'
                        : 'text-stone-600'
                    }`}
                  >
                    Multiple
                  </button>
                  <button
                    type="button"
                    onClick={() => setPollType('wordcloud')}
                    className={`px-2 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      pollType === 'wordcloud'
                        ? 'bg-[#FFFEFB] text-stone-900 shadow-xs'
                        : 'text-stone-600'
                    }`}
                  >
                    Word Cloud
                  </button>
                </div>
              </div>

              {pollType === 'wordcloud' ? (
                <div className="p-3.5 rounded-lg bg-[#F7F4EE] border border-[#E2DDD3] text-xs text-stone-600 leading-relaxed">
                  Participants submit up to 3 words or short phrases. Repeated words grow larger in
                  real time across your host console and Stage View.
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-stone-600">Answer Options</label>
                  {pollOptions.map((opt, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={opt}
                        onChange={(e) => {
                          const next = [...pollOptions];
                          next[idx] = e.target.value;
                          setPollOptions(next);
                        }}
                        maxLength={160}
                        placeholder={`Option ${idx + 1}`}
                        className="flex-1 px-3 py-2 text-sm border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                      />
                      {pollOptions.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setPollOptions(pollOptions.filter((_, i) => i !== idx))}
                          className="p-2 text-stone-400 hover:text-red-600 cursor-pointer"
                          aria-label="Remove option"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                  {pollOptions.length < 10 && (
                    <button
                      type="button"
                      onClick={() => setPollOptions([...pollOptions, ''])}
                      className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Option
                    </button>
                  )}
                </div>
              )}

              <label className="flex items-center gap-2.5 text-sm text-stone-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={publishNow}
                  onChange={(e) => setPublishNow(e.target.checked)}
                  className="w-4 h-4 rounded border-[#D6D0C4] text-teal-700"
                />
                Publish immediately to participants
              </label>

              <button
                type="submit"
                disabled={creatingPoll}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {creatingPoll ? 'Saving...' : publishNow ? 'Launch Poll' : 'Save as Draft'}
              </button>
            </form>

            <div className="lg:col-span-7 space-y-4">
              {detail.polls.length === 0 ? (
                <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-10 text-center">
                  <h3 className="font-display text-base font-semibold text-stone-900">
                    No polls created yet
                  </h3>
                  <p className="text-sm text-stone-600 mt-1">
                    Create a single or multiple-choice poll on the left to collect live votes.
                  </p>
                </div>
              ) : (
                detail.polls.map((poll) => (
                  <div
                    key={poll.id}
                    className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6 space-y-4 animate-question-pop"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 text-xs text-stone-500 mb-1">
                          <span
                            className={`font-semibold ${
                              poll.status === 'active'
                                ? 'text-teal-700'
                                : poll.status === 'draft'
                                  ? 'text-amber-700'
                                  : 'text-stone-600'
                            }`}
                          >
                            {poll.status === 'active'
                              ? 'Active'
                              : poll.status === 'draft'
                                ? 'Draft'
                                : 'Closed'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {poll.pollType === 'wordcloud'
                              ? 'Word Cloud'
                              : poll.pollType === 'multiple'
                                ? 'Multiple Choice'
                                : 'Single Choice'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{poll.totalRespondents} responses</span>
                        </div>
                        <h3 className="font-display text-lg font-semibold text-stone-900">
                          {poll.question}
                        </h3>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {poll.status === 'draft' && (
                          <button
                            type="button"
                            onClick={() => openPollEdit(poll)}
                            className="p-1.5 text-stone-500 hover:text-teal-700 rounded-lg hover:bg-teal-50 cursor-pointer"
                            title="Edit draft poll"
                            aria-label="Edit draft poll"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                        )}
                        {poll.status !== 'active' && (
                          <button
                            type="button"
                            onClick={() => handlePollStatus(poll.id, 'active')}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                          >
                            Publish
                          </button>
                        )}
                        {poll.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => handlePollStatus(poll.id, 'closed')}
                            className="px-3 py-1.5 text-xs font-medium text-stone-700 border border-[#E2DDD3] hover:bg-[#F6F3ED] rounded-lg cursor-pointer"
                          >
                            Close Poll
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setPendingConfirm({
                              title: 'Delete Poll',
                              description: `Delete poll "${poll.question}" and all its votes? This cannot be undone.`,
                              confirmLabel: 'Delete Poll',
                              tone: 'danger',
                              action: () => handleDeletePoll(poll.id),
                            })
                          }
                          className="p-1.5 text-stone-400 hover:text-red-600 rounded-lg cursor-pointer"
                          aria-label="Delete poll"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {poll.pollType === 'wordcloud' ? (
                      <WordCloudBox entries={poll.wordCloud || []} />
                    ) : (
                      <div className="space-y-3">
                        {poll.options.map((opt) => (
                          <div key={opt.id} className="space-y-1">
                            <div className="flex items-center justify-between text-sm">
                              <span className="font-medium text-stone-800">{opt.optionText}</span>
                              <span className="font-mono-tabular text-xs text-stone-600">
                                {opt.votes} ({opt.percentage}%)
                              </span>
                            </div>
                            <div className="h-2.5 w-full bg-[#EFEBE2] rounded-full overflow-hidden">
                              <div
                                className="h-full bg-teal-700 rounded-full transition-all duration-300"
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
          </div>
        )}

        {/* Q&A TAB */}
        {activeTab === 'qa' && (
          <div className="space-y-6 animate-tab-enter">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-1 p-1 bg-[#EFEBE2] rounded-lg w-fit overflow-x-auto max-w-full">
                {(['all', 'flagged', 'pending', 'approved', 'answered', 'rejected'] as const).map(
                  (status) => (
                    <button
                      key={status}
                      type="button"
                      onClick={() => setQaFilter(status)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer capitalize whitespace-nowrap ${
                        qaFilter === status ? 'bg-[#FFFEFB] text-stone-900 shadow-xs' : 'text-stone-600'
                      }`}
                    >
                      {status === 'flagged' ? `Flagged (${flaggedCount})` : status}
                    </button>
                  ),
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={groupingQuestions || detail.questions.filter((q) => q.status !== 'rejected').length < 2}
                  onClick={() => void handleGroupQuestions()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {groupingQuestions ? 'Grouping...' : 'Group Similar Topics'}
                </button>
                <div className="text-xs text-stone-500">
                  Pre-moderation:{' '}
                  <span className="font-semibold text-stone-900">
                    {session.qaModeration ? 'Enabled' : 'Disabled'}
                  </span>
                </div>
              </div>
            </div>

            {detail.questionClusters && detail.questionClusters.clusters.length > 0 && (
              <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-5 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-teal-800 uppercase tracking-wider">
                  <Layers className="w-3.5 h-3.5" />
                  Topic Clusters
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {detail.questionClusters.clusters.map((cluster, idx) => (
                    <div
                      key={`${cluster.label}-${idx}`}
                      className="rounded-lg border border-[#E2DDD3] bg-[#F8F6F1] p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-display text-sm font-semibold text-stone-900">
                          {cluster.label}
                        </div>
                        <span className="text-[11px] font-mono-tabular font-semibold text-teal-800 shrink-0">
                          {cluster.totalUpvotes} upvotes
                        </span>
                      </div>
                      <p className="text-xs text-stone-600 leading-relaxed">{cluster.summary}</p>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[11px] text-stone-500">
                          {cluster.questionIds.length} question
                          {cluster.questionIds.length === 1 ? '' : 's'}
                        </span>
                        {cluster.questionIds[0] && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleModerateQuestion(cluster.questionIds[0], { isPinned: true })
                            }
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
                          >
                            <Pin className="w-3 h-3" />
                            Pin top
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {filteredQuestions.length === 0 ? (
              <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-12 text-center">
                <h3 className="font-display text-base font-semibold text-stone-900">
                  No questions in this view
                </h3>
                <p className="text-sm text-stone-600 mt-1">
                  Participant open questions and multiple-choice questions will pop in live here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredQuestions.map((q) => {
                  const isRedacted = q.isAutoFlagged && !revealedFlaggedIds[q.id];
                  return (
                    <div
                      key={q.id}
                      className={`bg-[#FFFEFB] border rounded-xl p-5 flex flex-col justify-between gap-4 animate-question-pop ${
                        q.isAutoFlagged
                          ? 'border-red-300 bg-red-50/40'
                          : q.isPinned
                            ? 'border-teal-600 bg-teal-500/12/30 shadow-md'
                            : 'border-[#E2DDD3]'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2 text-stone-500">
                            <span className="font-semibold text-stone-900">{q.authorLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular font-semibold text-stone-700">
                              {q.upvotes} upvotes
                            </span>
                            {q.questionType === 'mcq' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-teal-700">MCQ Poll</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span
                              className={`font-semibold capitalize ${
                                q.status === 'answered'
                                  ? 'text-teal-700'
                                  : q.status === 'pending'
                                    ? 'text-amber-700'
                                    : q.status === 'rejected'
                                      ? 'text-red-600'
                                      : 'text-teal-700'
                              }`}
                            >
                              {q.status}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            {(q.authorStrikes ?? 0) > 0 && (
                              <span
                                className={`inline-flex items-center gap-1 font-mono-tabular font-semibold ${
                                  q.authorIsBlocked ? 'text-red-700' : 'text-amber-700'
                                }`}
                              >
                                <ShieldAlert className="w-3.5 h-3.5" />
                                {q.authorIsBlocked ? 'Blocked' : `${q.authorStrikes}/3`}
                              </span>
                            )}
                          </div>
                        </div>

                        {q.isAutoFlagged && (
                          <div className="flex items-center justify-between gap-2 text-xs font-medium text-red-700">
                            <span>
                              Auto-flagged: {q.flaggedReason || 'Abusive language detected'} (
                              {q.reportCount} report{q.reportCount === 1 ? '' : 's'})
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedFlaggedIds((prev) => ({
                                  ...prev,
                                  [q.id]: !prev[q.id],
                                }))
                              }
                              className="inline-flex items-center gap-1 text-red-700 cursor-pointer shrink-0"
                            >
                              {isRedacted ? (
                                <>
                                  <Eye className="w-3.5 h-3.5" /> Show
                                </>
                              ) : (
                                <>
                                  <EyeOff className="w-3.5 h-3.5" /> Hide
                                </>
                              )}
                            </button>
                          </div>
                        )}

                        {isRedacted ? (
                          <p className="text-sm italic text-red-700/80 py-2">
                            Message hidden by abusive-language filter. Click Show above to inspect
                            before deleting.
                          </p>
                        ) : (
                          <>
                            <p className="text-base font-medium text-stone-900 leading-relaxed">
                              {q.questionText}
                            </p>
                            {q.questionType === 'mcq' && q.mcqOptions.length > 0 && (
                              <div className="space-y-2 pt-1">
                                {q.mcqOptions.map((opt) => (
                                  <div key={opt.option} className="space-y-1">
                                    <div className="flex items-center justify-between text-xs">
                                      <span className="text-stone-700">{opt.option}</span>
                                      <span className="font-mono-tabular text-stone-500">
                                        {opt.votes} ({opt.percentage}%)
                                      </span>
                                    </div>
                                    <div className="h-2 w-full bg-[#EFEBE2] rounded-full overflow-hidden">
                                      <div
                                        className="h-full bg-teal-700 rounded-full transition-all duration-300"
                                        style={{ width: `${opt.percentage}%` }}
                                      />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </>
                        )}

                        {q.hostReply && replyingToId !== q.id && (
                          <div className="mt-2 rounded-lg bg-teal-50/70 border border-teal-200 px-3 py-2 text-xs text-stone-800">
                            <div className="font-semibold text-teal-800 mb-0.5">
                              {q.hostReplyBy || 'Host'} replied:
                            </div>
                            <p className="leading-relaxed">{q.hostReply}</p>
                          </div>
                        )}

                        {replyingToId === q.id && (
                          <div className="mt-2 space-y-2 rounded-lg bg-[#F7F4EE] border border-[#E2DDD3] p-3">
                            <textarea
                              rows={2}
                              value={replyDraft}
                              onChange={(e) => setReplyDraft(e.target.value)}
                              maxLength={600}
                              placeholder="Write a reply visible to all participants..."
                              className="w-full px-3 py-1.5 text-xs bg-[#FFFEFB] border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={savingReply}
                                onClick={() => void handleSaveReply(q.id)}
                                className="px-3 py-1 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md cursor-pointer disabled:opacity-50"
                              >
                                {savingReply ? 'Saving...' : 'Save Reply'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReplyingToId(null);
                                  setReplyDraft('');
                                }}
                                className="px-2.5 py-1 text-xs font-medium text-stone-600 hover:text-stone-900 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="pt-3 border-t border-[#E2DDD3]/80 flex flex-wrap items-center gap-1.5">
                        {q.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => handleModerateQuestion(q.id, { status: 'approved' })}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Approve
                          </button>
                        )}
                        {q.status !== 'answered' && q.status !== 'rejected' && (
                          <button
                            type="button"
                            onClick={() => handleModerateQuestion(q.id, { status: 'answered' })}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-stone-700 border border-[#E2DDD3] bg-[#FFFEFB] hover:bg-[#F6F3ED] rounded-lg cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Answered
                          </button>
                        )}
                        {q.status !== 'rejected' && (
                          <button
                            type="button"
                            onClick={() => {
                              setReplyingToId(q.id);
                              setReplyDraft(q.hostReply || '');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg cursor-pointer"
                          >
                            <MessageSquareReply className="w-3.5 h-3.5" />
                            {q.hostReply ? 'Edit Reply' : 'Reply'}
                          </button>
                        )}
                        {q.status !== 'rejected' && (
                          <button
                            type="button"
                            onClick={() =>
                              handleModerateQuestion(q.id, { isPinned: !q.isPinned })
                            }
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border rounded-lg cursor-pointer ${
                              q.isPinned
                                ? 'border-teal-700 bg-teal-700 text-white'
                                : 'border-[#E2DDD3] bg-[#FFFEFB] text-stone-700 hover:bg-[#F6F3ED]'
                            }`}
                          >
                            <Pin className="w-3.5 h-3.5" />
                            {q.isPinned ? 'Unpin Pop-Up' : 'Pop on Stage'}
                          </button>
                        )}
                        {!q.authorIsBlocked && (
                          <button
                            type="button"
                            onClick={() => handleReportQuestion(q.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 hover:bg-amber-500/20 rounded-lg cursor-pointer"
                            title="Add a report strike (3 strikes auto-remove student)"
                          >
                            <Flag className="w-3.5 h-3.5" />
                            Report (+1 Strike)
                          </button>
                        )}
                        {!q.authorIsBlocked && (
                          <button
                            type="button"
                            onClick={() =>
                              setPendingConfirm({
                                title: 'Remove Student from Session?',
                                description: `${q.authorLabel} will be immediately removed and blocked from rejoining this session.`,
                                confirmLabel: 'Remove Student',
                                tone: 'danger',
                                action: async () => {
                                  await handleRemoveParticipant(q.participantId, q.authorLabel);
                                },
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-500/150/20 rounded-lg cursor-pointer"
                          >
                            <UserX className="w-3.5 h-3.5" />
                            Remove Student
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setPendingConfirm({
                              title: 'Delete Question?',
                              description: 'This message will be permanently removed from the Q&A feed for everyone.',
                              confirmLabel: 'Delete Question',
                              tone: 'danger',
                              action: async () => {
                                await handleDeleteQuestion(q.id);
                              },
                            })
                          }
                          className="p-1.5 text-stone-400 hover:text-red-600 rounded-lg cursor-pointer ml-auto"
                          aria-label="Delete question"
                          title="Delete message"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* PARTICIPANTS TAB */}
        {activeTab === 'participants' && (
          <div className="space-y-4 animate-tab-enter">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-semibold text-stone-900">
                  Joined Participants ({detail.participants.length})
                </h2>
                <p className="text-xs text-stone-500">
                  Participants are automatically removed and blocked on their 3rd report strike.
                  You can also remove or restore anyone manually.
                </p>
              </div>
              <button
                type="button"
                disabled={downloadingAttendance || detail.participants.length === 0}
                onClick={() => void handleDownloadAttendance()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-stone-700 bg-[#FFFEFB] border border-[#E2DDD3] hover:bg-[#F6F3ED] rounded-lg cursor-pointer disabled:opacity-50 self-start sm:self-auto"
              >
                <Download className="w-3.5 h-3.5" />
                {downloadingAttendance ? 'Exporting...' : 'Attendance CSV'}
              </button>
            </div>

            {detail.participants.length === 0 ? (
              <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-10 text-center text-sm text-stone-600">
                No participants have joined this session yet. Share your code or QR code.
              </div>
            ) : (
              <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl divide-y divide-[#E2DDD3]">
                {detail.participants.map((p) => (
                  <div
                    key={p.id}
                    className={`p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                      p.isBlocked ? 'bg-red-50/40' : ''
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
                        <span className="font-display text-sm font-semibold text-stone-900">
                          {p.authorLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{p.questionCount} questions</span>
                        <span aria-hidden="true">·</span>
                        {p.isBlocked ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                            <Ban className="w-3.5 h-3.5" />
                            Blocked & Removed ({p.strikes}/3)
                          </span>
                        ) : p.strikes > 0 ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            Warned ({p.strikes}/3 reports)
                          </span>
                        ) : (
                          <span className="text-teal-700 font-medium">Good standing (0/3)</span>
                        )}
                      </div>
                      {p.blockedReason && (
                        <p className="text-xs text-red-600">{p.blockedReason}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {p.isBlocked ? (
                        <button
                          type="button"
                          onClick={() => handleRestoreParticipant(p.id, p.authorLabel)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-stone-700 bg-[#FFFEFB] border border-[#D6D0C4] hover:bg-[#F6F3ED] rounded-lg cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restore & Reset Strikes
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setPendingConfirm({
                              title: 'Remove & Block Student',
                              description: `Remove "${p.authorLabel}" from this session? They will be blocked and their messages will be hidden.`,
                              confirmLabel: 'Remove Student',
                              tone: 'danger',
                              action: () => handleRemoveParticipant(p.id, p.authorLabel),
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-500/150/20 rounded-lg cursor-pointer"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          Remove & Block
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* QUIZZES TAB */}
        {activeTab === 'quizzes' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start animate-tab-enter">
            <div className="lg:col-span-4 space-y-6">
              <form
                onSubmit={handleCreateQuiz}
                className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6 space-y-4"
              >
                <h2 className="font-display text-lg font-semibold text-stone-900">Create Quiz</h2>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1.5">
                    Quiz Title
                  </label>
                  <input
                    type="text"
                    value={quizTitle}
                    onChange={(e) => setQuizTitle(e.target.value)}
                    placeholder="e.g. Architecture Knowledge Check"
                    className="w-full px-3.5 py-2 text-sm border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                    required
                  />
                </div>
                <label className="flex items-start gap-2.5 text-xs text-stone-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={quizHostPaced}
                    onChange={(e) => setQuizHostPaced(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-[#D6D0C4] text-teal-700"
                  />
                  <span>
                    <strong className="text-stone-900 block">Host-paced timed mode</strong>
                    Reveal one question at a time with countdown timer & speed bonus points.
                  </span>
                </label>
                {quizHostPaced && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-stone-600 font-medium">Default timer per question</span>
                    <select
                      value={quizTimeLimit}
                      onChange={(e) => setQuizTimeLimit(Number(e.target.value))}
                      className="px-2.5 py-1.5 border border-[#D6D0C4] rounded-lg bg-[#FFFEFB] text-xs font-mono-tabular"
                    >
                      <option value={0}>No limit</option>
                      <option value={15}>15s</option>
                      <option value={20}>20s</option>
                      <option value={30}>30s</option>
                      <option value={45}>45s</option>
                      <option value={60}>60s</option>
                    </select>
                  </div>
                )}
                <button
                  type="submit"
                  disabled={creatingQuiz}
                  className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                >
                  {creatingQuiz ? 'Creating...' : 'Create Quiz'}
                </button>
              </form>

              {detail.quizzes.length > 0 && (
                <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl divide-y divide-[#E2DDD3]">
                  {detail.quizzes.map((qz) => (
                    <div
                      key={qz.id}
                      onClick={() => setSelectedQuizId(qz.id)}
                      className={`p-4 cursor-pointer transition-colors ${
                        (selectedQuizId ?? detail.quizzes[0].id) === qz.id
                          ? 'bg-teal-500/12/60'
                          : 'hover:bg-[#F6F3ED]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs text-stone-500 mb-1">
                        <span className="font-semibold capitalize">{qz.status}</span>
                        <span className="tabular-nums">{qz.questions.length} questions</span>
                      </div>
                      <div className="font-display font-semibold text-sm text-stone-900">
                        {qz.title}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-8 space-y-6">
              {detail.quizzes.length === 0 ? (
                <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-10 text-center">
                  <h3 className="font-display text-base font-semibold text-stone-900">
                    No quizzes yet
                  </h3>
                  <p className="text-sm text-stone-600 mt-1">
                    Create a quiz on the left, add scored questions, and launch it live.
                  </p>
                </div>
              ) : (
                (() => {
                  const activeQuiz =
                    detail.quizzes.find((q) => q.id === selectedQuizId) ?? detail.quizzes[0];
                  return (
                    <div className="space-y-6">
                      <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#E2DDD3]">
                          <div>
                            <div className="text-xs text-stone-500 mb-1">
                              Quiz Status:{' '}
                              <span className="font-semibold capitalize text-stone-900">
                                {activeQuiz.status}
                              </span>
                            </div>
                            <h3 className="font-display text-xl font-bold text-stone-900">
                              {activeQuiz.title}
                            </h3>
                          </div>

                          <div className="flex items-center gap-2">
                            {activeQuiz.status !== 'active' && (
                              <button
                                type="button"
                                onClick={() => handleQuizStatus(activeQuiz.id, 'active')}
                                disabled={activeQuiz.questions.length === 0}
                                className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
                              >
                                Launch Quiz
                              </button>
                            )}
                            {activeQuiz.status === 'active' && (
                              <button
                                type="button"
                                onClick={() => handleQuizStatus(activeQuiz.id, 'closed')}
                                className="px-3.5 py-2 text-xs font-medium text-stone-700 border border-[#E2DDD3] hover:bg-[#F6F3ED] rounded-lg cursor-pointer"
                              >
                                Close Quiz
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setPendingConfirm({
                                  title: 'Delete Quiz',
                                  description: `Delete quiz "${activeQuiz.title}" and all student scores? This cannot be undone.`,
                                  confirmLabel: 'Delete Quiz',
                                  tone: 'danger',
                                  action: () => handleDeleteQuiz(activeQuiz.id),
                                })
                              }
                              className="p-2 text-stone-400 hover:text-red-600 rounded-lg cursor-pointer"
                              aria-label="Delete quiz"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/* Host-paced live question stepper */}
                        {activeQuiz.isHostPaced && activeQuiz.questions.length > 0 && (
                          <div className="my-4 p-4 rounded-xl bg-teal-50/70 border border-teal-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="space-y-0.5">
                              <div className="text-xs font-semibold text-teal-800 flex items-center gap-1.5">
                                <Clock className="w-3.5 h-3.5" />
                                Host-Paced Question {activeQuiz.currentQuestionIndex + 1} of{' '}
                                {activeQuiz.questions.length}
                              </div>
                              {activeQuiz.status === 'active' && activeQuiz.questionStartedAt && (() => {
                                const curQ = activeQuiz.questions[activeQuiz.currentQuestionIndex];
                                const limit =
                                  curQ?.timeLimitSeconds && curQ.timeLimitSeconds > 0
                                    ? curQ.timeLimitSeconds
                                    : activeQuiz.timeLimitSeconds;
                                if (!limit) return null;
                                const elapsed =
                                  (clockNow - new Date(activeQuiz.questionStartedAt).getTime()) / 1000;
                                const rem = Math.max(0, Math.ceil(limit - elapsed));
                                return (
                                  <div className="text-xs font-mono-tabular text-teal-900">
                                    Time remaining: <strong>{rem}s</strong> / {limit}s
                                  </div>
                                );
                              })()}
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={activeQuiz.currentQuestionIndex <= 0}
                                onClick={() =>
                                  void handleQuizPatch(activeQuiz.id, {
                                    currentQuestionIndex: activeQuiz.currentQuestionIndex - 1,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold border border-teal-300 bg-[#FFFEFB] text-teal-900 rounded-lg disabled:opacity-40 cursor-pointer"
                              >
                                <ChevronLeft className="w-3.5 h-3.5" />
                                Prev
                              </button>
                              <button
                                type="button"
                                disabled={
                                  activeQuiz.currentQuestionIndex >= activeQuiz.questions.length - 1
                                }
                                onClick={() =>
                                  void handleQuizPatch(activeQuiz.id, {
                                    currentQuestionIndex: activeQuiz.currentQuestionIndex + 1,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-teal-700 text-white hover:bg-teal-800 rounded-lg disabled:opacity-40 cursor-pointer"
                              >
                                Next
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="divide-y divide-[#E2DDD3]">
                          {activeQuiz.questions.map((qq, idx) => (
                            <div key={qq.id} className="py-4 space-y-2">
                              <div className="flex items-center justify-between gap-2 text-xs text-stone-500">
                                <span className="font-mono-tabular">
                                  Question {idx + 1} · {qq.points} pts
                                  {qq.timeLimitSeconds ? ` · ${qq.timeLimitSeconds}s limit` : ''}
                                  {activeQuiz.isHostPaced && activeQuiz.currentQuestionIndex === idx && (
                                    <span className="ml-2 font-semibold text-teal-700">Live now</span>
                                  )}
                                </span>
                                <div className="flex items-center gap-2">
                                  <span className="tabular-nums">
                                    {qq.correctCount ?? 0} / {qq.responseCount ?? 0} correct
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => openQqEdit(activeQuiz.id, qq)}
                                    className="p-1 text-stone-400 hover:text-teal-700 cursor-pointer"
                                    title="Edit question"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteQq(activeQuiz.id, qq.id)}
                                    className="p-1 text-stone-400 hover:text-red-600 cursor-pointer"
                                    title="Delete question"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                              <p className="font-medium text-stone-900">{qq.questionText}</p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                                {qq.options.map((opt) => (
                                  <div
                                    key={opt}
                                    className={`px-3 py-2 text-xs rounded-lg border ${
                                      opt === qq.correctAnswer
                                        ? 'border-teal-300 bg-teal-50 text-teal-900 font-semibold'
                                        : 'border-[#E2DDD3] bg-[#F6F3ED] text-stone-700'
                                    }`}
                                  >
                                    {opt} {opt === qq.correctAnswer ? '(Correct)' : ''}
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>

                        <form
                          onSubmit={(e) => handleAddQuizQuestion(e, activeQuiz.id)}
                          className="mt-6 pt-6 border-t border-[#E2DDD3] space-y-4"
                        >
                          <h4 className="font-display text-sm font-semibold text-stone-900">
                            Add Question to Quiz
                          </h4>
                          <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
                            <input
                              type="text"
                              value={qqText}
                              onChange={(e) => setQqText(e.target.value)}
                              placeholder="Question prompt..."
                              className="sm:col-span-4 px-3 py-2 text-sm border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                            />
                            <input
                              type="number"
                              min={1}
                              max={1000}
                              value={qqPoints}
                              onChange={(e) => setQqPoints(Number(e.target.value) || 10)}
                              placeholder="Points"
                              title="Points"
                              className="px-3 py-2 text-sm font-mono-tabular border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                            />
                            <input
                              type="number"
                              min={0}
                              max={300}
                              value={qqTimeLimit}
                              onChange={(e) => setQqTimeLimit(e.target.value)}
                              placeholder="Sec"
                              title="Optional timer override (seconds)"
                              className="px-3 py-2 text-sm font-mono-tabular border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                            />
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {qqOptions.map((opt, idx) => (
                              <div key={idx} className="flex items-center gap-2">
                                <input
                                  type="radio"
                                  name="correctOption"
                                  checked={qqCorrectIdx === idx}
                                  onChange={() => setQqCorrectIdx(idx)}
                                  title="Mark as correct answer"
                                  className="w-4 h-4 text-teal-700"
                                />
                                <input
                                  type="text"
                                  value={opt}
                                  onChange={(e) => {
                                    const next = [...qqOptions];
                                    next[idx] = e.target.value;
                                    setQqOptions(next);
                                  }}
                                  placeholder={`Option ${idx + 1}`}
                                  className="flex-1 px-3 py-2 text-sm border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                                />
                              </div>
                            ))}
                          </div>
                          <p className="text-xs text-stone-500">
                            Select the radio button next to the correct answer.
                          </p>
                          <button
                            type="submit"
                            disabled={addingQq}
                            className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                          >
                            {addingQq ? 'Adding...' : 'Add Question'}
                          </button>
                        </form>
                      </div>

                      <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6">
                        <h4 className="font-display text-base font-semibold text-stone-900 mb-4">
                          Quiz Leaderboard
                        </h4>
                        {activeQuiz.leaderboard.length === 0 ? (
                          <p className="text-sm text-stone-500">
                            No participant quiz responses yet.
                          </p>
                        ) : (
                          <div className="divide-y divide-[#E2DDD3]">
                            {activeQuiz.leaderboard.map((entry, idx) => (
                              <div
                                key={entry.participantId}
                                className="py-2.5 flex items-center justify-between text-sm"
                              >
                                <div className="flex items-center gap-3">
                                  <span className="font-mono-tabular text-xs font-semibold text-stone-500 w-6">
                                    #{idx + 1}
                                  </span>
                                  <span className="font-medium text-stone-900">
                                    {entry.displayName}
                                  </span>
                                </div>
                                <div className="font-mono-tabular text-xs text-stone-600">
                                  <span className="font-semibold text-stone-900">
                                    {entry.totalPoints} pts
                                  </span>{' '}
                                  · {entry.correctCount}/{entry.answeredCount} correct
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()
              )}
            </div>
          </div>
        )}

        {/* PULSE & FEEDBACK TAB */}
        {activeTab === 'pulse' && (
          <div className="space-y-6 animate-tab-enter">
            <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-stone-900">
                  Live Audience Reactions
                </h2>
                <p className="text-xs text-stone-500">
                  One-tap reactions float onto Stage View and tally here ({detail.reactions.total}{' '}
                  total).
                </p>
              </div>
              <ReactionTallyRow reactions={detail.reactions} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-5 bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6 space-y-4">
                <h2 className="font-display text-lg font-semibold text-stone-900">
                  Live Audience Pace Signals
                </h2>
                <p className="text-xs text-stone-500">
                  Real-time comprehension signals from connected attendees ({detail.pace.total}{' '}
                  active signals).
                </p>

              <div className="space-y-3 pt-2">
                {(
                  [
                    { key: 'great', label: 'Great Pace' },
                    { key: 'clear', label: 'Clear & Following' },
                    { key: 'example', label: 'Need an Example' },
                    { key: 'fast', label: 'Moving Too Fast' },
                  ] as const
                ).map((item) => {
                  const count = detail.pace[item.key];
                  const pct =
                    detail.pace.total > 0 ? Math.round((count / detail.pace.total) * 100) : 0;
                  return (
                    <div key={item.key} className="space-y-1">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-medium text-stone-800">{item.label}</span>
                        <span className="font-mono-tabular text-xs text-stone-600">
                          {count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 bg-[#EFEBE2] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-teal-700 rounded-full transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-7 bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold text-stone-900">
                  Audience Ratings & Feedback
                </h2>
                {detail.averageRating !== null && (
                  <span className="font-mono-tabular text-sm font-semibold text-stone-900">
                    Avg {detail.averageRating} / 5.0
                  </span>
                )}
              </div>

              {detail.feedback.length === 0 ? (
                <p className="text-sm text-stone-500 py-6">
                  No written feedback or session ratings submitted yet.
                </p>
              ) : (
                <div className="divide-y divide-[#E2DDD3]">
                  {detail.feedback.map((fb) => (
                    <div key={fb.id} className="py-4 space-y-1">
                      <div className="flex items-center justify-between text-xs text-stone-500">
                        <span className="font-medium text-stone-800">{fb.authorLabel}</span>
                        <span className="font-mono-tabular font-semibold text-stone-900">
                          {fb.rating} / 5 stars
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
        )}

        {/* SETTINGS TAB */}
        {activeTab === 'settings' && (
          <div className="max-w-2xl space-y-6 animate-tab-enter">
            <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6 space-y-5">
              <h2 className="font-display text-lg font-semibold text-stone-900">Session Settings</h2>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={session.qaModeration}
                  onChange={(e) => updateSession({ qaModeration: e.target.checked })}
                  className="mt-1 w-4 h-4 rounded border-[#D6D0C4] text-teal-700"
                />
                <div>
                  <div className="text-sm font-medium text-stone-900">Pre-moderate Q&A</div>
                  <div className="text-xs text-stone-500">
                    Require your approval before submitted questions appear to other participants.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={session.showResultsToParticipants}
                  onChange={(e) =>
                    updateSession({ showResultsToParticipants: e.target.checked })
                  }
                  className="mt-1 w-4 h-4 rounded border-[#D6D0C4] text-teal-700"
                />
                <div>
                  <div className="text-sm font-medium text-stone-900">
                    Show live poll results to participants
                  </div>
                  <div className="text-xs text-stone-500">
                    Participants see live vote distributions immediately after voting.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={session.showLeaderboard}
                  onChange={(e) => updateSession({ showLeaderboard: e.target.checked })}
                  className="mt-1 w-4 h-4 rounded border-[#D6D0C4] text-teal-700"
                />
                <div>
                  <div className="text-sm font-medium text-stone-900">
                    Show quiz leaderboard to participants
                  </div>
                  <div className="text-xs text-stone-500">
                    Reveal top participant quiz scores on participant devices.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(session.allowVoteChange)}
                  onChange={(e) => updateSession({ allowVoteChange: e.target.checked })}
                  className="mt-1 w-4 h-4 rounded border-[#D6D0C4] text-teal-700"
                />
                <div>
                  <div className="text-sm font-medium text-stone-900">
                    Allow participants to change poll votes
                  </div>
                  <div className="text-xs text-stone-500">
                    Attendees can switch their selected answer until you close the poll.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(session.aiModerationEnabled)}
                  onChange={(e) => updateSession({ aiModerationEnabled: e.target.checked })}
                  className="mt-1 w-4 h-4 rounded border-[#D6D0C4] text-teal-700"
                />
                <div>
                  <div className="text-sm font-medium text-stone-900">
                    Context-aware AI moderation verification
                  </div>
                  <div className="text-xs text-stone-500">
                    Double-checks nuanced questions to reduce false flags on benign classroom words.
                  </div>
                </div>
              </label>

              {detail.isOwner && (
                <label className="flex items-start gap-3 cursor-pointer pt-3 border-t border-[#E2DDD3]">
                  <input
                    type="checkbox"
                    checked={Boolean(session.isArchived)}
                    onChange={(e) => updateSession({ isArchived: e.target.checked })}
                    className="mt-1 w-4 h-4 rounded border-[#D6D0C4] text-teal-700"
                  />
                  <div>
                    <div className="text-sm font-medium text-stone-900">Archive session</div>
                    <div className="text-xs text-stone-500">
                      Moves this session into the Archived tab on your Host Dashboard.
                    </div>
                  </div>
                </label>
              )}
            </div>

            {detail.isOwner && (
              <div className="bg-[#FFFEFB] border border-[#E2DDD3] rounded-xl p-6 space-y-4">
                <div>
                  <h3 className="font-display text-base font-semibold text-stone-900">
                    Co-Hosts & Moderators
                  </h3>
                  <p className="text-xs text-stone-500 mt-1">
                    Invite trusted teaching assistants or co-presenters by email to moderate Q&A,
                    launch polls, and manage quizzes. Only you can delete or duplicate the session.
                  </p>
                </div>

                <form onSubmit={handleAddModerator} className="flex items-center gap-2">
                  <input
                    type="email"
                    value={modEmail}
                    onChange={(e) => setModEmail(e.target.value)}
                    placeholder="colleague@university.edu"
                    required
                    className="flex-1 px-3.5 py-2 text-sm border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                  />
                  <button
                    type="submit"
                    disabled={addingMod}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    {addingMod ? 'Adding...' : 'Add'}
                  </button>
                </form>

                {detail.moderators.length === 0 ? (
                  <p className="text-xs text-stone-500 pt-1">No co-hosts added yet.</p>
                ) : (
                  <div className="divide-y divide-[#E2DDD3] border border-[#E2DDD3] rounded-lg">
                    {detail.moderators.map((mod) => (
                      <div
                        key={mod.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-stone-900 truncate">{mod.email}</div>
                          <div className="text-[11px] text-stone-500">
                            {mod.userId ? 'Linked account' : 'Will link on sign-in'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleRemoveModerator(mod.id)}
                          className="p-1.5 text-stone-400 hover:text-red-600 cursor-pointer"
                          title="Remove co-host"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      <Modal open={qrOpen} onClose={() => setQrOpen(false)} title="Join via QR Code">
        <div className="flex flex-col items-center text-center space-y-4">
          <QrCodeBox value={joinUrl} size={220} label={session.sessionCode} />
          <div className="w-full">
            <div className="text-xs text-stone-500">Session Code</div>
            <div className="font-mono-tabular text-2xl font-bold tracking-widest text-stone-900 mt-1">
              {session.sessionCode}
            </div>
            <p className="text-xs text-stone-500 mt-2 break-all">{joinUrl}</p>
          </div>

          {usingPrivatePreview && (
            <div className="w-full text-left p-3.5 rounded-lg border border-amber-200 bg-amber-50 text-xs text-amber-900 space-y-2">
              <div className="font-semibold">Heads up for phone QR scans</div>
              <p className="leading-relaxed">
                This QR currently uses your private preview link, which shows a{' '}
                <strong>403 access error</strong> on phones not signed into your owner account.
                Publish or share the app first, then open it from your shared link or enter it
                below.
              </p>
              <button
                type="button"
                onClick={() => handleSavePublicOrigin(getSuggestedSharedOrigin())}
                className="text-xs font-semibold text-amber-950 cursor-pointer"
              >
                Use shared app link ({getSuggestedSharedOrigin()})
              </button>
            </div>
          )}

          <div className="w-full text-left pt-3 border-t border-[#E2DDD3] space-y-2">
            <label
              htmlFor="publicOriginInput"
              className="block text-xs font-medium text-stone-600"
            >
              Public / Shared App Link (for QR scans from student phones)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="publicOriginInput"
                type="url"
                value={publicOriginInput}
                onChange={(e) => setPublicOriginInput(e.target.value)}
                placeholder={getSuggestedSharedOrigin() || 'https://your-app-domain.com'}
                className="flex-1 min-w-0 px-3 py-1.5 text-xs border border-[#D6D0C4] rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
              <button
                type="button"
                onClick={() => handleSavePublicOrigin(publicOriginInput)}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer shrink-0"
              >
                Apply
              </button>
              {publicOriginSaved && (
                <button
                  type="button"
                  onClick={() => handleSavePublicOrigin('')}
                  className="px-2.5 py-1.5 text-xs font-medium text-stone-600 hover:text-stone-900 border border-[#E2DDD3] rounded-lg cursor-pointer shrink-0"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(getShareableJoinUrl(session.sessionCode)).catch(() => {});
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-stone-800 bg-[#EFEBE2] hover:bg-[#E2DDD3] rounded-lg cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Join Link Copied' : 'Copy Direct Student Join Link'}</span>
          </button>
        </div>
      </Modal>

      {/* Edit Draft Poll Modal */}
      <Modal
        open={Boolean(editingPoll)}
        onClose={() => setEditingPoll(null)}
        title="Edit Draft Poll"
      >
        {editingPoll && (
          <form onSubmit={handleSavePollEdit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-stone-600 mb-1">Question</label>
              <input
                type="text"
                value={editingPoll.question}
                onChange={(e) =>
                  setEditingPoll({ ...editingPoll, question: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-[#D6D0C4] rounded-lg"
                required
              />
            </div>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#EFEBE2] rounded-lg">
              {(['single', 'multiple', 'wordcloud'] as const).map((pt) => (
                <button
                  key={pt}
                  type="button"
                  onClick={() => setEditingPoll({ ...editingPoll, pollType: pt })}
                  className={`py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    editingPoll.pollType === pt
                      ? 'bg-[#FFFEFB] text-stone-900 shadow-xs'
                      : 'text-stone-600'
                  }`}
                >
                  {pt === 'wordcloud' ? 'Word Cloud' : pt === 'multiple' ? 'Multiple' : 'Single'}
                </button>
              ))}
            </div>
            {editingPoll.pollType !== 'wordcloud' && (
              <div className="space-y-2">
                {editingPoll.options.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) => {
                        const next = [...editingPoll.options];
                        next[idx] = e.target.value;
                        setEditingPoll({ ...editingPoll, options: next });
                      }}
                      placeholder={`Option ${idx + 1}`}
                      className="flex-1 px-3 py-1.5 text-sm border border-[#D6D0C4] rounded-lg"
                    />
                    {editingPoll.options.length > 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditingPoll({
                            ...editingPoll,
                            options: editingPoll.options.filter((_, i) => i !== idx),
                          })
                        }
                        className="p-1.5 text-stone-400 hover:text-red-600 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
                {editingPoll.options.length < 10 && (
                  <button
                    type="button"
                    onClick={() =>
                      setEditingPoll({
                        ...editingPoll,
                        options: [...editingPoll.options, ''],
                      })
                    }
                    className="text-xs font-medium text-teal-700 cursor-pointer"
                  >
                    + Add option
                  </button>
                )}
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingPoll(null)}
                className="px-3.5 py-2 text-xs font-medium text-stone-600 hover:text-stone-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPollEdit}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer disabled:opacity-50"
              >
                {savingPollEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Edit Quiz Question Modal */}
      <Modal
        open={Boolean(editingQq)}
        onClose={() => setEditingQq(null)}
        title="Edit Quiz Question"
      >
        {editingQq && (
          <form onSubmit={handleSaveQqEdit} className="space-y-4">
            <input
              type="text"
              value={editingQq.questionText}
              onChange={(e) => setEditingQq({ ...editingQq, questionText: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-[#D6D0C4] rounded-lg"
              required
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-stone-500 mb-1">Points</label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={editingQq.points}
                  onChange={(e) =>
                    setEditingQq({ ...editingQq, points: Number(e.target.value) || 10 })
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono-tabular border border-[#D6D0C4] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] text-stone-500 mb-1">Timer override (sec)</label>
                <input
                  type="number"
                  min={0}
                  max={300}
                  value={editingQq.timeLimitSeconds}
                  onChange={(e) =>
                    setEditingQq({ ...editingQq, timeLimitSeconds: e.target.value })
                  }
                  placeholder="Default"
                  className="w-full px-3 py-1.5 text-sm font-mono-tabular border border-[#D6D0C4] rounded-lg"
                />
              </div>
            </div>
            <div className="space-y-2">
              {editingQq.options.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="editCorrectOption"
                    checked={editingQq.correctIdx === idx}
                    onChange={() => setEditingQq({ ...editingQq, correctIdx: idx })}
                    className="w-4 h-4 text-teal-700"
                  />
                  <input
                    type="text"
                    value={opt}
                    onChange={(e) => {
                      const next = [...editingQq.options];
                      next[idx] = e.target.value;
                      setEditingQq({ ...editingQq, options: next });
                    }}
                    className="flex-1 px-3 py-1.5 text-sm border border-[#D6D0C4] rounded-lg"
                  />
                </div>
              ))}
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingQq(null)}
                className="px-3.5 py-2 text-xs font-medium text-stone-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingQqEdit}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer disabled:opacity-50"
              >
                {savingQqEdit ? 'Saving...' : 'Save Question'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || 'Confirm Action'}
        description={pendingConfirm?.description || ''}
        confirmLabel={pendingConfirm?.confirmLabel || 'Confirm'}
        tone={pendingConfirm?.tone || 'danger'}
        busy={confirmBusy}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={async () => {
          if (!pendingConfirm) return;
          setConfirmBusy(true);
          try {
            await pendingConfirm.action();
          } finally {
            setConfirmBusy(false);
            setPendingConfirm(null);
          }
        }}
      />
    </div>
  );
}
