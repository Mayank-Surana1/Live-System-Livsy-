import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  role: text('role').notNull().default('host'), // host | student
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const sessions = pgTable('sessions', {
  id: serial('id').primaryKey(),
  hostId: integer('host_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  sessionCode: text('session_code').notNull().unique(),
  status: text('status').notNull().default('upcoming'), // upcoming | active | paused | ended
  qaModeration: boolean('qa_moderation').notNull().default(false),
  showResultsToParticipants: boolean('show_results_to_participants').notNull().default(true),
  showLeaderboard: boolean('show_leaderboard').notNull().default(true),
  allowVoteChange: boolean('allow_vote_change').notNull().default(false),
  aiModerationEnabled: boolean('ai_moderation_enabled').notNull().default(false),
  isArchived: boolean('is_archived').notNull().default(false),
  aiInsightsJson: text('ai_insights_json'),
  questionClustersJson: text('question_clusters_json'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  endedAt: timestamp('ended_at'),
});

export const sessionModerators = pgTable(
  'session_moderators',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .references(() => sessions.id, { onDelete: 'cascade' })
      .notNull(),
    email: text('email').notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    addedByUserId: integer('added_by_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('session_moderators_unique_idx').on(table.sessionId, table.email)],
);

export const participants = pgTable(
  'participants',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .references(() => sessions.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    displayName: text('display_name'),
    anonymousId: text('anonymous_id').notNull(),
    paceSignal: text('pace_signal'), // clear | fast | example | great
    strikes: integer('strikes').notNull().default(0),
    isBlocked: boolean('is_blocked').notNull().default(false),
    blockedReason: text('blocked_reason'),
    blockedAt: timestamp('blocked_at'),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('participants_session_anon_idx').on(table.sessionId, table.anonymousId)],
);

export const polls = pgTable('polls', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  question: text('question').notNull(),
  pollType: text('poll_type').notNull().default('single'), // single | multiple | wordcloud
  status: text('status').notNull().default('draft'), // draft | active | closed
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const pollOptions = pgTable('poll_options', {
  id: serial('id').primaryKey(),
  pollId: integer('poll_id')
    .references(() => polls.id, { onDelete: 'cascade' })
    .notNull(),
  optionText: text('option_text').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const pollResponses = pgTable(
  'poll_responses',
  {
    id: serial('id').primaryKey(),
    pollId: integer('poll_id')
      .references(() => polls.id, { onDelete: 'cascade' })
      .notNull(),
    participantId: integer('participant_id')
      .references(() => participants.id, { onDelete: 'cascade' })
      .notNull(),
    selectedOptionId: integer('selected_option_id')
      .references(() => pollOptions.id, { onDelete: 'cascade' })
      .notNull(),
    submittedAt: timestamp('submitted_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('poll_responses_unique_idx').on(
      table.pollId,
      table.participantId,
      table.selectedOptionId,
    ),
  ],
);

export const pollWordResponses = pgTable(
  'poll_word_responses',
  {
    id: serial('id').primaryKey(),
    pollId: integer('poll_id')
      .references(() => polls.id, { onDelete: 'cascade' })
      .notNull(),
    participantId: integer('participant_id')
      .references(() => participants.id, { onDelete: 'cascade' })
      .notNull(),
    wordText: text('word_text').notNull(),
    submittedAt: timestamp('submitted_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('poll_word_responses_unique_idx').on(
      table.pollId,
      table.participantId,
      table.wordText,
    ),
  ],
);

export const questions = pgTable('questions', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  participantId: integer('participant_id')
    .references(() => participants.id, { onDelete: 'cascade' })
    .notNull(),
  questionText: text('question_text').notNull(),
  questionType: text('question_type').notNull().default('text'), // text | mcq
  mcqOptionsJson: text('mcq_options_json'),
  status: text('status').notNull().default('approved'), // pending | approved | answered | rejected
  isPinned: boolean('is_pinned').notNull().default(false),
  upvotes: integer('upvotes').notNull().default(0),
  reportCount: integer('report_count').notNull().default(0),
  isAutoFlagged: boolean('is_auto_flagged').notNull().default(false),
  flaggedReason: text('flagged_reason'),
  hostReply: text('host_reply'),
  hostReplyBy: text('host_reply_by'),
  hostRepliedAt: timestamp('host_replied_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const questionUpvotes = pgTable(
  'question_upvotes',
  {
    id: serial('id').primaryKey(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    participantId: integer('participant_id')
      .references(() => participants.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('question_upvotes_unique_idx').on(table.questionId, table.participantId),
  ],
);

export const questionMcqVotes = pgTable(
  'question_mcq_votes',
  {
    id: serial('id').primaryKey(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    participantId: integer('participant_id')
      .references(() => participants.id, { onDelete: 'cascade' })
      .notNull(),
    selectedOption: text('selected_option').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('question_mcq_votes_unique_idx').on(table.questionId, table.participantId),
  ],
);

export const questionReports = pgTable(
  'question_reports',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .references(() => sessions.id, { onDelete: 'cascade' })
      .notNull(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    reportedParticipantId: integer('reported_participant_id')
      .references(() => participants.id, { onDelete: 'cascade' })
      .notNull(),
    reporterKey: text('reporter_key').notNull(), // 'system' | 'host:<userId>' | 'participant:<id>'
    reason: text('reason').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('question_reports_unique_idx').on(table.questionId, table.reporterKey),
  ],
);

export const quizzes = pgTable('quizzes', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  status: text('status').notNull().default('draft'), // draft | active | closed
  isHostPaced: boolean('is_host_paced').notNull().default(false),
  currentQuestionIndex: integer('current_question_index').notNull().default(0),
  questionStartedAt: timestamp('question_started_at'),
  timeLimitSeconds: integer('time_limit_seconds').notNull().default(30),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const quizQuestions = pgTable('quiz_questions', {
  id: serial('id').primaryKey(),
  quizId: integer('quiz_id')
    .references(() => quizzes.id, { onDelete: 'cascade' })
    .notNull(),
  questionText: text('question_text').notNull(),
  optionsJson: text('options_json').notNull(),
  correctAnswer: text('correct_answer').notNull(),
  points: integer('points').notNull().default(10),
  timeLimitSeconds: integer('time_limit_seconds').notNull().default(0),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const quizResponses = pgTable(
  'quiz_responses',
  {
    id: serial('id').primaryKey(),
    quizQuestionId: integer('quiz_question_id')
      .references(() => quizQuestions.id, { onDelete: 'cascade' })
      .notNull(),
    participantId: integer('participant_id')
      .references(() => participants.id, { onDelete: 'cascade' })
      .notNull(),
    selectedAnswer: text('selected_answer').notNull(),
    score: integer('score').notNull().default(0),
    submittedAt: timestamp('submitted_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('quiz_responses_unique_idx').on(table.quizQuestionId, table.participantId),
  ],
);

export const reactionEvents = pgTable('reaction_events', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .references(() => sessions.id, { onDelete: 'cascade' })
    .notNull(),
  participantId: integer('participant_id')
    .references(() => participants.id, { onDelete: 'cascade' })
    .notNull(),
  emoji: text('emoji').notNull(), // clap | thumbsup | heart | fire | confused
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const sessionFeedback = pgTable(
  'session_feedback',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .references(() => sessions.id, { onDelete: 'cascade' })
      .notNull(),
    participantId: integer('participant_id')
      .references(() => participants.id, { onDelete: 'cascade' })
      .notNull(),
    rating: integer('rating').notNull(),
    comment: text('comment').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('session_feedback_unique_idx').on(table.sessionId, table.participantId)],
);

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
}));

export const sessionsRelations = relations(sessions, ({ one, many }) => ({
  host: one(users, {
    fields: [sessions.hostId],
    references: [users.id],
  }),
  moderators: many(sessionModerators),
  participants: many(participants),
  polls: many(polls),
  questions: many(questions),
  quizzes: many(quizzes),
  reactions: many(reactionEvents),
  feedback: many(sessionFeedback),
}));

export const pollsRelations = relations(polls, ({ one, many }) => ({
  session: one(sessions, {
    fields: [polls.sessionId],
    references: [sessions.id],
  }),
  options: many(pollOptions),
  responses: many(pollResponses),
  wordResponses: many(pollWordResponses),
}));

export const quizzesRelations = relations(quizzes, ({ one, many }) => ({
  session: one(sessions, {
    fields: [quizzes.sessionId],
    references: [sessions.id],
  }),
  questions: many(quizQuestions),
}));
