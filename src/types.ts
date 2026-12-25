export type UserRole = 'host' | 'student';
export type SessionStatus = 'upcoming' | 'active' | 'paused' | 'ended';
export type PollStatus = 'draft' | 'active' | 'closed';
export type PollType = 'single' | 'multiple' | 'wordcloud';
export type QuestionStatus = 'pending' | 'approved' | 'answered' | 'rejected';
export type QuestionType = 'text' | 'mcq';
export type QuizStatus = 'draft' | 'active' | 'closed';
export type PaceSignal = 'clear' | 'fast' | 'example' | 'great';
export type ReactionEmoji = 'clap' | 'thumbsup' | 'heart' | 'fire' | 'confused';

export interface HostUser {
  id: number;
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface StudentSessionHistoryItem {
  sessionId: number;
  sessionCode: string;
  title: string;
  description: string;
  status: SessionStatus;
  joinedAt: string;
  displayName: string | null;
  strikes: number;
  isBlocked: boolean;
  blockedReason: string | null;
}

export interface SessionSummary {
  id: number;
  hostId: number;
  title: string;
  description: string;
  sessionCode: string;
  status: SessionStatus;
  qaModeration: boolean;
  showResultsToParticipants: boolean;
  showLeaderboard: boolean;
  allowVoteChange: boolean;
  aiModerationEnabled: boolean;
  isArchived: boolean;
  isCoHost?: boolean;
  createdAt: string;
  endedAt: string | null;
  participantCount: number;
  pollCount: number;
  questionCount: number;
  quizCount: number;
}

export interface SessionModeratorView {
  id: number;
  email: string;
  userId: number | null;
  createdAt: string;
}

export interface PollOptionView {
  id: number;
  pollId: number;
  optionText: string;
  sortOrder: number;
  votes: number;
  percentage: number;
}

export interface WordCloudEntry {
  word: string;
  count: number;
}

export interface PollView {
  id: number;
  sessionId: number;
  question: string;
  pollType: PollType;
  status: PollStatus;
  createdAt: string;
  totalVotes: number;
  totalRespondents: number;
  options: PollOptionView[];
  wordCloud?: WordCloudEntry[];
  mySelectedOptionIds?: number[];
  myWords?: string[];
}

export interface QuestionMcqOptionStat {
  option: string;
  votes: number;
  percentage: number;
}

export interface QuestionView {
  id: number;
  sessionId: number;
  participantId: number;
  authorLabel: string;
  authorStrikes?: number;
  authorIsBlocked?: boolean;
  questionText: string;
  questionType: QuestionType;
  mcqOptions: QuestionMcqOptionStat[];
  mcqTotalVotes: number;
  myMcqChoice?: string | null;
  status: QuestionStatus;
  isPinned: boolean;
  upvotes: number;
  reportCount: number;
  isAutoFlagged: boolean;
  flaggedReason: string | null;
  hostReply: string | null;
  hostReplyBy: string | null;
  hostRepliedAt: string | null;
  createdAt: string;
  hasUpvoted?: boolean;
  hasReported?: boolean;
  isMine?: boolean;
}

export interface QuestionCluster {
  label: string;
  summary: string;
  questionIds: number[];
  totalUpvotes: number;
}

export interface QuestionClustersData {
  clusters: QuestionCluster[];
  generatedAt: string;
}

export interface ParticipantRecordView {
  id: number;
  displayName: string | null;
  authorLabel: string;
  anonymousIdSuffix: string;
  paceSignal: PaceSignal | null;
  strikes: number;
  isBlocked: boolean;
  blockedReason: string | null;
  blockedAt: string | null;
  joinedAt: string;
  questionCount: number;
}

export interface QuizQuestionView {
  id: number;
  quizId: number;
  questionText: string;
  options: string[];
  correctAnswer?: string;
  points: number;
  timeLimitSeconds: number;
  sortOrder: number;
  mySelectedAnswer?: string | null;
  myScore?: number | null;
  responseCount?: number;
  correctCount?: number;
}

export interface LeaderboardEntry {
  participantId: number;
  displayName: string;
  totalPoints: number;
  correctCount: number;
  answeredCount: number;
}

export interface QuizView {
  id: number;
  sessionId: number;
  title: string;
  status: QuizStatus;
  isHostPaced: boolean;
  currentQuestionIndex: number;
  questionStartedAt: string | null;
  timeLimitSeconds: number;
  createdAt: string;
  questions: QuizQuestionView[];
  leaderboard: LeaderboardEntry[];
}

export interface PaceSummary {
  clear: number;
  fast: number;
  example: number;
  great: number;
  total: number;
}

export interface ReactionCounts {
  clap: number;
  thumbsup: number;
  heart: number;
  fire: number;
  confused: number;
  total: number;
}

export interface FeedbackEntryView {
  id: number;
  rating: number;
  comment: string;
  authorLabel: string;
  createdAt: string;
}

export interface AiInsights {
  executiveSummary: string;
  recurringThemes: Array<{
    theme: string;
    frequency: string;
    description: string;
  }>;
  commonConcerns: string[];
  areasNeedingClarification: string[];
  audienceSentiment: string;
  recommendedFollowUps: string[];
  generatedAt: string;
}

export interface HostSessionDetail {
  session: SessionSummary;
  isOwner: boolean;
  moderators: SessionModeratorView[];
  participants: ParticipantRecordView[];
  polls: PollView[];
  questions: QuestionView[];
  quizzes: QuizView[];
  pace: PaceSummary;
  reactions: ReactionCounts;
  feedback: FeedbackEntryView[];
  averageRating: number | null;
  aiInsights: AiInsights | null;
  questionClusters: QuestionClustersData | null;
}

export interface ParticipantSessionSnapshot {
  session: {
    id: number;
    title: string;
    description: string;
    sessionCode: string;
    status: SessionStatus;
    qaModeration: boolean;
    showResultsToParticipants: boolean;
    showLeaderboard: boolean;
    allowVoteChange: boolean;
    createdAt: string;
    endedAt: string | null;
    participantCount: number;
  };
  participant: {
    id: number;
    displayName: string | null;
    anonymousId: string;
    paceSignal: PaceSignal | null;
    strikes: number;
    isBlocked: boolean;
    blockedReason: string | null;
    blockedAt: string | null;
  };
  polls: PollView[];
  questions: QuestionView[];
  quizzes: QuizView[];
  reactions: ReactionCounts;
  myFeedback: {
    rating: number;
    comment: string;
  } | null;
}
