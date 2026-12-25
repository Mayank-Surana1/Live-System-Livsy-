import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  participants,
  pollOptions,
  pollResponses,
  pollWordResponses,
  polls,
  questionMcqVotes,
  questionReports,
  questionUpvotes,
  questions,
  quizQuestions,
  quizResponses,
  quizzes,
  reactionEvents,
  sessionFeedback,
  sessionModerators,
  sessions,
  users,
} from './schema.ts';
import type {
  AiInsights,
  FeedbackEntryView,
  HostSessionDetail,
  LeaderboardEntry,
  PaceSignal,
  PaceSummary,
  ParticipantRecordView,
  ParticipantSessionSnapshot,
  PollView,
  QuestionClustersData,
  QuestionMcqOptionStat,
  QuestionType,
  QuestionView,
  QuizView,
  ReactionCounts,
  SessionModeratorView,
  SessionStatus,
  SessionSummary,
  StudentSessionHistoryItem,
  UserRole,
  WordCloudEntry,
} from '../types.ts';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateSessionCode(length = 6): string {
  return Array.from({ length }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join(
    '',
  );
}

export async function getOrCreateUser(
  uid: string,
  name: string,
  email: string,
  requestedRole?: UserRole,
) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const cleanEmail = email.trim().toLowerCase();
      const cleanName = name.trim() || cleanEmail.split('@')[0] || 'User';
      const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
      if (existing.length > 0) {
        const updated = await db
          .update(users)
          .set({ name: cleanName, email: cleanEmail })
          .where(eq(users.uid, uid))
          .returning();
        return updated[0];
      }
      const initialRole: UserRole = requestedRole === 'student' ? 'student' : 'host';
      const inserted = await db
        .insert(users)
        .values({ uid, name: cleanName, email: cleanEmail, role: initialRole })
        .onConflictDoUpdate({
          target: users.uid,
          set: { name: cleanName, email: cleanEmail },
        })
        .returning();
      return inserted[0];
    } catch (error) {
      lastError = error;
      if (attempt === 1) {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }
  }
  console.error('Database user upsert failed:', lastError);
  throw new Error('Failed to synchronize account.', { cause: lastError });
}

export async function updateUserProfile(uid: string, patch: { name?: string; role?: UserRole }) {
  try {
    const updates: { name?: string; role?: UserRole } = {};
    if (patch.name !== undefined && patch.name.trim().length >= 2) {
      updates.name = patch.name.trim().slice(0, 80);
    }
    if (patch.role === 'host' || patch.role === 'student') {
      updates.role = patch.role;
    }
    if (Object.keys(updates).length === 0) {
      const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
      return existing[0] ?? null;
    }
    const updated = await db.update(users).set(updates).where(eq(users.uid, uid)).returning();
    return updated[0] ?? null;
  } catch (error) {
    console.error('Failed to update user profile:', error);
    throw new Error('Failed to update profile.', { cause: error });
  }
}

export async function canManageSession(
  sessionId: number,
  userId: number,
  userEmail: string,
): Promise<{ session: typeof sessions.$inferSelect; isOwner: boolean } | null> {
  const rows = await db.select().from(sessions).where(eq(sessions.id, sessionId)).limit(1);
  if (rows.length === 0) return null;
  const session = rows[0];
  if (session.hostId === userId) {
    return { session, isOwner: true };
  }
  const cleanEmail = userEmail.trim().toLowerCase();
  const modRows = await db
    .select()
    .from(sessionModerators)
    .where(
      and(
        eq(sessionModerators.sessionId, sessionId),
        or(eq(sessionModerators.userId, userId), eq(sessionModerators.email, cleanEmail)),
      ),
    )
    .limit(1);
  if (modRows.length > 0) {
    return { session, isOwner: false };
  }
  return null;
}

export async function listSessionsForStudent(userId: number): Promise<StudentSessionHistoryItem[]> {
  try {
    const rows = await db
      .select({
        sessionId: sessions.id,
        sessionCode: sessions.sessionCode,
        title: sessions.title,
        description: sessions.description,
        status: sessions.status,
        joinedAt: participants.joinedAt,
        displayName: participants.displayName,
        strikes: participants.strikes,
        isBlocked: participants.isBlocked,
        blockedReason: participants.blockedReason,
      })
      .from(participants)
      .innerJoin(sessions, eq(participants.sessionId, sessions.id))
      .where(eq(participants.userId, userId))
      .orderBy(desc(participants.joinedAt));

    return rows.map((r) => ({
      sessionId: r.sessionId,
      sessionCode: r.sessionCode,
      title: r.title,
      description: r.description,
      status: r.status as SessionStatus,
      joinedAt: r.joinedAt.toISOString(),
      displayName: r.displayName,
      strikes: r.strikes,
      isBlocked: r.isBlocked,
      blockedReason: r.blockedReason,
    }));
  } catch (error) {
    console.error('Failed to list student sessions:', error);
    throw new Error('Failed to load joined sessions.', { cause: error });
  }
}

export async function listSessionsForHost(
  hostId: number,
  userEmail = '',
): Promise<SessionSummary[]> {
  try {
    const cleanEmail = userEmail.trim().toLowerCase();
    const modSessionRows = await db
      .select({ sessionId: sessionModerators.sessionId })
      .from(sessionModerators)
      .where(
        cleanEmail
          ? or(eq(sessionModerators.userId, hostId), eq(sessionModerators.email, cleanEmail))
          : eq(sessionModerators.userId, hostId),
      );
    const modIds = modSessionRows.map((r) => r.sessionId);

    const sessionRows = await db
      .select()
      .from(sessions)
      .where(
        modIds.length > 0
          ? or(eq(sessions.hostId, hostId), inArray(sessions.id, modIds))
          : eq(sessions.hostId, hostId),
      )
      .orderBy(desc(sessions.createdAt));

    if (sessionRows.length === 0) return [];

    const sessionIds = sessionRows.map((s) => s.id);

    const [pCounts, pollCounts, qCounts, quizCounts] = await Promise.all([
      db
        .select({
          sessionId: participants.sessionId,
          count: sql<number>`count(*)::int`,
        })
        .from(participants)
        .where(inArray(participants.sessionId, sessionIds))
        .groupBy(participants.sessionId),
      db
        .select({
          sessionId: polls.sessionId,
          count: sql<number>`count(*)::int`,
        })
        .from(polls)
        .where(inArray(polls.sessionId, sessionIds))
        .groupBy(polls.sessionId),
      db
        .select({
          sessionId: questions.sessionId,
          count: sql<number>`count(*)::int`,
        })
        .from(questions)
        .where(inArray(questions.sessionId, sessionIds))
        .groupBy(questions.sessionId),
      db
        .select({
          sessionId: quizzes.sessionId,
          count: sql<number>`count(*)::int`,
        })
        .from(quizzes)
        .where(inArray(quizzes.sessionId, sessionIds))
        .groupBy(quizzes.sessionId),
    ]);

    const pMap = new Map(pCounts.map((r) => [r.sessionId, r.count]));
    const pollMap = new Map(pollCounts.map((r) => [r.sessionId, r.count]));
    const qMap = new Map(qCounts.map((r) => [r.sessionId, r.count]));
    const quizMap = new Map(quizCounts.map((r) => [r.sessionId, r.count]));

    return sessionRows.map((s) => ({
      id: s.id,
      hostId: s.hostId,
      title: s.title,
      description: s.description,
      sessionCode: s.sessionCode,
      status: s.status as SessionStatus,
      qaModeration: s.qaModeration,
      showResultsToParticipants: s.showResultsToParticipants,
      showLeaderboard: s.showLeaderboard,
      allowVoteChange: s.allowVoteChange,
      aiModerationEnabled: s.aiModerationEnabled,
      isArchived: s.isArchived,
      isCoHost: s.hostId !== hostId,
      createdAt: s.createdAt.toISOString(),
      endedAt: s.endedAt ? s.endedAt.toISOString() : null,
      participantCount: pMap.get(s.id) ?? 0,
      pollCount: pollMap.get(s.id) ?? 0,
      questionCount: qMap.get(s.id) ?? 0,
      quizCount: quizMap.get(s.id) ?? 0,
    }));
  } catch (error) {
    console.error('Failed to list host sessions:', error);
    throw new Error('Failed to load sessions.', { cause: error });
  }
}

export async function createSessionRecord(input: {
  hostId: number;
  title: string;
  description: string;
  qaModeration: boolean;
  showResultsToParticipants: boolean;
  showLeaderboard: boolean;
  allowVoteChange?: boolean;
  aiModerationEnabled?: boolean;
}) {
  try {
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = generateSessionCode(6);
      const existing = await db
        .select({ id: sessions.id })
        .from(sessions)
        .where(eq(sessions.sessionCode, code))
        .limit(1);

      if (existing.length > 0) continue;

      try {
        const inserted = await db
          .insert(sessions)
          .values({
            hostId: input.hostId,
            title: input.title.trim(),
            description: input.description.trim(),
            sessionCode: code,
            status: 'upcoming',
            qaModeration: input.qaModeration,
            showResultsToParticipants: input.showResultsToParticipants,
            showLeaderboard: input.showLeaderboard,
            allowVoteChange: Boolean(input.allowVoteChange),
            aiModerationEnabled: Boolean(input.aiModerationEnabled),
          })
          .returning();
        return inserted[0];
      } catch (err: unknown) {
        const pgErr = err as { code?: string };
        if (pgErr?.code === '23505') continue;
        throw err;
      }
    }
    throw new Error('Unable to generate unique session code.');
  } catch (error) {
    console.error('Failed to create session:', error);
    throw new Error('Failed to create session.', { cause: error });
  }
}

export async function duplicateSessionRecord(sourceSessionId: number, ownerId: number) {
  const srcRows = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.id, sourceSessionId), eq(sessions.hostId, ownerId)))
    .limit(1);
  if (srcRows.length === 0) return null;
  const src = srcRows[0];

  const created = await createSessionRecord({
    hostId: ownerId,
    title: `${src.title} (Copy)`.slice(0, 120),
    description: src.description,
    qaModeration: src.qaModeration,
    showResultsToParticipants: src.showResultsToParticipants,
    showLeaderboard: src.showLeaderboard,
    allowVoteChange: src.allowVoteChange,
    aiModerationEnabled: src.aiModerationEnabled,
  });

  // Clone polls & options as drafts
  const srcPolls = await db.select().from(polls).where(eq(polls.sessionId, src.id));
  for (const p of srcPolls) {
    const [newPoll] = await db
      .insert(polls)
      .values({
        sessionId: created.id,
        question: p.question,
        pollType: p.pollType,
        status: 'draft',
      })
      .returning();
    if (p.pollType !== 'wordcloud') {
      const opts = await db
        .select()
        .from(pollOptions)
        .where(eq(pollOptions.pollId, p.id))
        .orderBy(pollOptions.sortOrder, pollOptions.id);
      if (opts.length > 0) {
        await db.insert(pollOptions).values(
          opts.map((o) => ({
            pollId: newPoll.id,
            optionText: o.optionText,
            sortOrder: o.sortOrder,
          })),
        );
      }
    }
  }

  // Clone quizzes & questions as drafts
  const srcQuizzes = await db.select().from(quizzes).where(eq(quizzes.sessionId, src.id));
  for (const qz of srcQuizzes) {
    const [newQz] = await db
      .insert(quizzes)
      .values({
        sessionId: created.id,
        title: qz.title,
        status: 'draft',
        isHostPaced: qz.isHostPaced,
        timeLimitSeconds: qz.timeLimitSeconds,
        currentQuestionIndex: 0,
      })
      .returning();
    const qqs = await db
      .select()
      .from(quizQuestions)
      .where(eq(quizQuestions.quizId, qz.id))
      .orderBy(quizQuestions.sortOrder, quizQuestions.id);
    if (qqs.length > 0) {
      await db.insert(quizQuestions).values(
        qqs.map((qq) => ({
          quizId: newQz.id,
          questionText: qq.questionText,
          optionsJson: qq.optionsJson,
          correctAnswer: qq.correctAnswer,
          points: qq.points,
          timeLimitSeconds: qq.timeLimitSeconds,
          sortOrder: qq.sortOrder,
        })),
      );
    }
  }

  return created;
}

async function buildPollsForSession(
  sessionId: number,
  includeDrafts: boolean,
  participantId?: number,
  revealResults = true,
): Promise<PollView[]> {
  const pollRows = await db
    .select()
    .from(polls)
    .where(eq(polls.sessionId, sessionId))
    .orderBy(desc(polls.createdAt));

  const visiblePolls = includeDrafts ? pollRows : pollRows.filter((p) => p.status !== 'draft');
  if (visiblePolls.length === 0) return [];

  const pollIds = visiblePolls.map((p) => p.id);
  const [optionRows, responseRows, wordRows] = await Promise.all([
    db
      .select()
      .from(pollOptions)
      .where(inArray(pollOptions.pollId, pollIds))
      .orderBy(pollOptions.sortOrder, pollOptions.id),
    db.select().from(pollResponses).where(inArray(pollResponses.pollId, pollIds)),
    db.select().from(pollWordResponses).where(inArray(pollWordResponses.pollId, pollIds)),
  ]);

  return visiblePolls.map((poll) => {
    const showCounts = revealResults || poll.status === 'closed';

    if (poll.pollType === 'wordcloud') {
      const wordsForPoll = wordRows.filter((w) => w.pollId === poll.id);
      const uniqueRespondents = new Set(wordsForPoll.map((w) => w.participantId)).size;
      const myWords = participantId
        ? wordsForPoll.filter((w) => w.participantId === participantId).map((w) => w.wordText)
        : undefined;

      const freq = new Map<string, number>();
      for (const w of wordsForPoll) {
        const key = w.wordText.trim().toLowerCase();
        if (!key) continue;
        freq.set(key, (freq.get(key) ?? 0) + 1);
      }
      const wordCloud: WordCloudEntry[] = showCounts
        ? Array.from(freq.entries())
            .map(([word, count]) => ({ word, count }))
            .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
            .slice(0, 60)
        : [];

      return {
        id: poll.id,
        sessionId: poll.sessionId,
        question: poll.question,
        pollType: 'wordcloud',
        status: poll.status as 'draft' | 'active' | 'closed',
        createdAt: poll.createdAt.toISOString(),
        totalVotes: showCounts ? wordsForPoll.length : 0,
        totalRespondents: showCounts ? uniqueRespondents : 0,
        options: [],
        wordCloud,
        myWords,
      };
    }

    const opts = optionRows.filter((o) => o.pollId === poll.id);
    const resps = responseRows.filter((r) => r.pollId === poll.id);
    const uniqueRespondents = new Set(resps.map((r) => r.participantId)).size;
    const totalVotes = resps.length;
    const mySelectedOptionIds = participantId
      ? resps.filter((r) => r.participantId === participantId).map((r) => r.selectedOptionId)
      : undefined;

    return {
      id: poll.id,
      sessionId: poll.sessionId,
      question: poll.question,
      pollType: poll.pollType as 'single' | 'multiple',
      status: poll.status as 'draft' | 'active' | 'closed',
      createdAt: poll.createdAt.toISOString(),
      totalVotes: showCounts ? totalVotes : 0,
      totalRespondents: showCounts ? uniqueRespondents : 0,
      mySelectedOptionIds,
      options: opts.map((opt) => {
        const count = resps.filter((r) => r.selectedOptionId === opt.id).length;
        const denom = poll.pollType === 'multiple' ? uniqueRespondents : totalVotes;
        const pct = denom > 0 ? Math.round((count / denom) * 100) : 0;
        return {
          id: opt.id,
          pollId: opt.pollId,
          optionText: opt.optionText,
          sortOrder: opt.sortOrder,
          votes: showCounts ? count : 0,
          percentage: showCounts ? pct : 0,
        };
      }),
    };
  });
}

async function buildQuestionsForSession(
  sessionId: number,
  includeModerationItems: boolean,
  participantId?: number,
): Promise<QuestionView[]> {
  const questionRows = await db
    .select({
      id: questions.id,
      sessionId: questions.sessionId,
      participantId: questions.participantId,
      questionText: questions.questionText,
      questionType: questions.questionType,
      mcqOptionsJson: questions.mcqOptionsJson,
      status: questions.status,
      isPinned: questions.isPinned,
      upvotes: questions.upvotes,
      reportCount: questions.reportCount,
      isAutoFlagged: questions.isAutoFlagged,
      flaggedReason: questions.flaggedReason,
      hostReply: questions.hostReply,
      hostReplyBy: questions.hostReplyBy,
      hostRepliedAt: questions.hostRepliedAt,
      createdAt: questions.createdAt,
      displayName: participants.displayName,
      anonymousId: participants.anonymousId,
      authorStrikes: participants.strikes,
      authorIsBlocked: participants.isBlocked,
    })
    .from(questions)
    .innerJoin(participants, eq(questions.participantId, participants.id))
    .where(eq(questions.sessionId, sessionId))
    .orderBy(desc(questions.isPinned), desc(questions.upvotes), desc(questions.createdAt));

  const visible = includeModerationItems
    ? questionRows
    : questionRows.filter(
        (q) =>
          q.status === 'approved' ||
          q.status === 'answered' ||
          (participantId !== undefined && q.participantId === participantId && q.status === 'pending'),
      );

  const qIds = visible.map((q) => q.id);

  let myUpvotedSet = new Set<number>();
  let myReportedSet = new Set<number>();
  let mcqVotesRows: Array<{ questionId: number; participantId: number; selectedOption: string }> =
    [];

  if (qIds.length > 0) {
    const tasks: Array<Promise<void>> = [];

    tasks.push(
      db
        .select({
          questionId: questionMcqVotes.questionId,
          participantId: questionMcqVotes.participantId,
          selectedOption: questionMcqVotes.selectedOption,
        })
        .from(questionMcqVotes)
        .where(inArray(questionMcqVotes.questionId, qIds))
        .then((rows) => {
          mcqVotesRows = rows;
        }),
    );

    if (participantId !== undefined) {
      tasks.push(
        db
          .select({ questionId: questionUpvotes.questionId })
          .from(questionUpvotes)
          .where(
            and(
              eq(questionUpvotes.participantId, participantId),
              inArray(questionUpvotes.questionId, qIds),
            ),
          )
          .then((rows) => {
            myUpvotedSet = new Set(rows.map((u) => u.questionId));
          }),
      );

      tasks.push(
        db
          .select({ questionId: questionReports.questionId })
          .from(questionReports)
          .where(
            and(
              eq(questionReports.reporterKey, `participant:${participantId}`),
              inArray(questionReports.questionId, qIds),
            ),
          )
          .then((rows) => {
            myReportedSet = new Set(rows.map((r) => r.questionId));
          }),
      );
    }

    await Promise.all(tasks);
  }

  return visible.map((q) => {
    let rawOptions: string[] = [];
    if (q.questionType === 'mcq' && q.mcqOptionsJson) {
      try {
        rawOptions = JSON.parse(q.mcqOptionsJson) as string[];
      } catch {
        rawOptions = [];
      }
    }

    const votesForQ = mcqVotesRows.filter((v) => v.questionId === q.id);
    const totalMcqVotes = votesForQ.length;
    const mcqOptions: QuestionMcqOptionStat[] = rawOptions.map((opt) => {
      const count = votesForQ.filter((v) => v.selectedOption === opt).length;
      const pct = totalMcqVotes > 0 ? Math.round((count / totalMcqVotes) * 100) : 0;
      return { option: opt, votes: count, percentage: pct };
    });

    const myMcqVote =
      participantId !== undefined
        ? votesForQ.find((v) => v.participantId === participantId)?.selectedOption ?? null
        : undefined;

    return {
      id: q.id,
      sessionId: q.sessionId,
      participantId: q.participantId,
      authorLabel: q.displayName?.trim()
        ? q.displayName.trim()
        : includeModerationItems
          ? `Anonymous (${q.anonymousId.slice(-4).toUpperCase()})`
          : 'Anonymous',
      authorStrikes: includeModerationItems ? q.authorStrikes : undefined,
      authorIsBlocked: includeModerationItems ? q.authorIsBlocked : undefined,
      questionText: q.questionText,
      questionType: (q.questionType === 'mcq' ? 'mcq' : 'text') as QuestionType,
      mcqOptions,
      mcqTotalVotes: totalMcqVotes,
      myMcqChoice: myMcqVote,
      status: q.status as QuestionView['status'],
      isPinned: q.isPinned,
      upvotes: q.upvotes,
      reportCount: q.reportCount,
      isAutoFlagged: q.isAutoFlagged,
      flaggedReason: includeModerationItems ? q.flaggedReason : null,
      hostReply: q.hostReply ?? null,
      hostReplyBy: q.hostReplyBy ?? null,
      hostRepliedAt: q.hostRepliedAt ? q.hostRepliedAt.toISOString() : null,
      createdAt: q.createdAt.toISOString(),
      hasUpvoted: participantId !== undefined ? myUpvotedSet.has(q.id) : undefined,
      hasReported: participantId !== undefined ? myReportedSet.has(q.id) : undefined,
      isMine: participantId !== undefined ? q.participantId === participantId : undefined,
    };
  });
}

async function buildQuizzesForSession(
  sessionId: number,
  isHost: boolean,
  participantId?: number,
  showLeaderboard = true,
): Promise<QuizView[]> {
  const quizRows = await db
    .select()
    .from(quizzes)
    .where(eq(quizzes.sessionId, sessionId))
    .orderBy(desc(quizzes.createdAt));

  const visibleQuizzes = isHost ? quizRows : quizRows.filter((q) => q.status !== 'draft');
  if (visibleQuizzes.length === 0) return [];

  const quizIds = visibleQuizzes.map((q) => q.id);
  const qqRows = await db
    .select()
    .from(quizQuestions)
    .where(inArray(quizQuestions.quizId, quizIds))
    .orderBy(quizQuestions.sortOrder, quizQuestions.id);

  const qqIds = qqRows.map((qq) => qq.id);
  const [respRows, participantRows] = await Promise.all([
    qqIds.length > 0
      ? db.select().from(quizResponses).where(inArray(quizResponses.quizQuestionId, qqIds))
      : Promise.resolve([]),
    db.select().from(participants).where(eq(participants.sessionId, sessionId)),
  ]);

  const participantMap = new Map(participantRows.map((p) => [p.id, p]));

  return visibleQuizzes.map((quiz) => {
    const questionsForQuiz = qqRows.filter((qq) => qq.quizId === quiz.id);
    const quizQIds = new Set(questionsForQuiz.map((qq) => qq.id));
    const quizResps = respRows.filter((r) => quizQIds.has(r.quizQuestionId));

    const scoreMap = new Map<
      number,
      { totalPoints: number; correctCount: number; answeredCount: number }
    >();

    for (const r of quizResps) {
      const prev = scoreMap.get(r.participantId) ?? {
        totalPoints: 0,
        correctCount: 0,
        answeredCount: 0,
      };
      scoreMap.set(r.participantId, {
        totalPoints: prev.totalPoints + r.score,
        correctCount: prev.correctCount + (r.score > 0 ? 1 : 0),
        answeredCount: prev.answeredCount + 1,
      });
    }

    const leaderboard: LeaderboardEntry[] =
      isHost || showLeaderboard
        ? Array.from(scoreMap.entries())
            .map(([pId, stats]) => {
              const p = participantMap.get(pId);
              return {
                participantId: pId,
                displayName: p?.displayName?.trim()
                  ? p.displayName.trim()
                  : `Guest ${p?.anonymousId.slice(-4).toUpperCase() ?? pId}`,
                totalPoints: stats.totalPoints,
                correctCount: stats.correctCount,
                answeredCount: stats.answeredCount,
              };
            })
            .sort((a, b) => b.totalPoints - a.totalPoints || b.correctCount - a.correctCount)
            .slice(0, 20)
        : [];

    return {
      id: quiz.id,
      sessionId: quiz.sessionId,
      title: quiz.title,
      status: quiz.status as QuizView['status'],
      isHostPaced: quiz.isHostPaced,
      currentQuestionIndex: quiz.currentQuestionIndex,
      questionStartedAt: quiz.questionStartedAt ? quiz.questionStartedAt.toISOString() : null,
      timeLimitSeconds: quiz.timeLimitSeconds,
      createdAt: quiz.createdAt.toISOString(),
      leaderboard,
      questions: questionsForQuiz.map((qq) => {
        let parsedOptions: string[] = [];
        try {
          parsedOptions = JSON.parse(qq.optionsJson);
        } catch {
          parsedOptions = [];
        }
        const myResp =
          participantId !== undefined
            ? quizResps.find(
                (r) => r.quizQuestionId === qq.id && r.participantId === participantId,
              )
            : undefined;
        const qResps = quizResps.filter((r) => r.quizQuestionId === qq.id);
        const revealCorrect = isHost || quiz.status === 'closed' || Boolean(myResp);

        return {
          id: qq.id,
          quizId: qq.quizId,
          questionText: qq.questionText,
          options: parsedOptions,
          correctAnswer: revealCorrect ? qq.correctAnswer : undefined,
          points: qq.points,
          timeLimitSeconds: qq.timeLimitSeconds,
          sortOrder: qq.sortOrder,
          mySelectedAnswer: myResp ? myResp.selectedAnswer : null,
          myScore: myResp ? myResp.score : null,
          responseCount: isHost ? qResps.length : undefined,
          correctCount: isHost ? qResps.filter((r) => r.score > 0).length : undefined,
        };
      }),
    };
  });
}

async function buildReactionsForSession(sessionId: number): Promise<ReactionCounts> {
  const rows = await db
    .select({
      emoji: reactionEvents.emoji,
      count: sql<number>`count(*)::int`,
    })
    .from(reactionEvents)
    .where(eq(reactionEvents.sessionId, sessionId))
    .groupBy(reactionEvents.emoji);

  const counts: ReactionCounts = { clap: 0, thumbsup: 0, heart: 0, fire: 0, confused: 0, total: 0 };
  for (const r of rows) {
    if (
      r.emoji === 'clap' ||
      r.emoji === 'thumbsup' ||
      r.emoji === 'heart' ||
      r.emoji === 'fire' ||
      r.emoji === 'confused'
    ) {
      counts[r.emoji] = r.count;
      counts.total += r.count;
    }
  }
  return counts;
}

export async function getHostSessionDetail(
  sessionId: number,
  userId: number,
  userEmail = '',
): Promise<HostSessionDetail | null> {
  try {
    const access = await canManageSession(sessionId, userId, userEmail);
    if (!access) return null;
    const { session: s, isOwner } = access;

    const [participantRows, pollViews, questionViews, quizViews, feedbackRows, reactions, modRows] =
      await Promise.all([
        db
          .select()
          .from(participants)
          .where(eq(participants.sessionId, s.id))
          .orderBy(desc(participants.isBlocked), desc(participants.strikes), desc(participants.joinedAt)),
        buildPollsForSession(s.id, true, undefined, true),
        buildQuestionsForSession(s.id, true),
        buildQuizzesForSession(s.id, true, undefined, true),
        db
          .select({
            id: sessionFeedback.id,
            rating: sessionFeedback.rating,
            comment: sessionFeedback.comment,
            createdAt: sessionFeedback.createdAt,
            displayName: participants.displayName,
          })
          .from(sessionFeedback)
          .innerJoin(participants, eq(sessionFeedback.participantId, participants.id))
          .where(eq(sessionFeedback.sessionId, s.id))
          .orderBy(desc(sessionFeedback.createdAt)),
        buildReactionsForSession(s.id),
        db
          .select()
          .from(sessionModerators)
          .where(eq(sessionModerators.sessionId, s.id))
          .orderBy(sessionModerators.createdAt),
      ]);

    const questionCountByParticipant = new Map<number, number>();
    for (const q of questionViews) {
      questionCountByParticipant.set(
        q.participantId,
        (questionCountByParticipant.get(q.participantId) ?? 0) + 1,
      );
    }

    const participantViews: ParticipantRecordView[] = participantRows.map((p) => ({
      id: p.id,
      displayName: p.displayName,
      authorLabel: p.displayName?.trim()
        ? p.displayName.trim()
        : `Anonymous (${p.anonymousId.slice(-4).toUpperCase()})`,
      anonymousIdSuffix: p.anonymousId.slice(-4).toUpperCase(),
      paceSignal: (p.paceSignal as PaceSignal | null) ?? null,
      strikes: p.strikes,
      isBlocked: p.isBlocked,
      blockedReason: p.blockedReason,
      blockedAt: p.blockedAt ? p.blockedAt.toISOString() : null,
      joinedAt: p.joinedAt.toISOString(),
      questionCount: questionCountByParticipant.get(p.id) ?? 0,
    }));

    const pace: PaceSummary = { clear: 0, fast: 0, example: 0, great: 0, total: 0 };
    for (const p of participantRows) {
      if (
        p.paceSignal === 'clear' ||
        p.paceSignal === 'fast' ||
        p.paceSignal === 'example' ||
        p.paceSignal === 'great'
      ) {
        pace[p.paceSignal] += 1;
        pace.total += 1;
      }
    }

    const feedback: FeedbackEntryView[] = feedbackRows.map((f) => ({
      id: f.id,
      rating: f.rating,
      comment: f.comment,
      authorLabel: f.displayName?.trim() ? f.displayName.trim() : 'Anonymous',
      createdAt: f.createdAt.toISOString(),
    }));

    const averageRating =
      feedback.length > 0
        ? Math.round((feedback.reduce((sum, f) => sum + f.rating, 0) / feedback.length) * 10) / 10
        : null;

    let aiInsights: AiInsights | null = null;
    if (s.aiInsightsJson) {
      try {
        aiInsights = JSON.parse(s.aiInsightsJson) as AiInsights;
      } catch {
        aiInsights = null;
      }
    }

    let questionClusters: QuestionClustersData | null = null;
    if (s.questionClustersJson) {
      try {
        questionClusters = JSON.parse(s.questionClustersJson) as QuestionClustersData;
      } catch {
        questionClusters = null;
      }
    }

    const moderators: SessionModeratorView[] = modRows.map((m) => ({
      id: m.id,
      email: m.email,
      userId: m.userId,
      createdAt: m.createdAt.toISOString(),
    }));

    return {
      session: {
        id: s.id,
        hostId: s.hostId,
        title: s.title,
        description: s.description,
        sessionCode: s.sessionCode,
        status: s.status as SessionStatus,
        qaModeration: s.qaModeration,
        showResultsToParticipants: s.showResultsToParticipants,
        showLeaderboard: s.showLeaderboard,
        allowVoteChange: s.allowVoteChange,
        aiModerationEnabled: s.aiModerationEnabled,
        isArchived: s.isArchived,
        isCoHost: !isOwner,
        createdAt: s.createdAt.toISOString(),
        endedAt: s.endedAt ? s.endedAt.toISOString() : null,
        participantCount: participantRows.length,
        pollCount: pollViews.length,
        questionCount: questionViews.length,
        quizCount: quizViews.length,
      },
      isOwner,
      moderators,
      participants: participantViews,
      polls: pollViews,
      questions: questionViews,
      quizzes: quizViews,
      pace,
      reactions,
      feedback,
      averageRating,
      aiInsights,
      questionClusters,
    };
  } catch (error) {
    console.error('Failed to load host session detail:', error);
    throw new Error('Failed to load session details.', { cause: error });
  }
}

export async function getParticipantSnapshot(
  sessionCode: string,
  anonymousId: string,
): Promise<ParticipantSessionSnapshot | null> {
  try {
    const code = sessionCode.trim().toUpperCase();
    const sessionRows = await db
      .select()
      .from(sessions)
      .where(eq(sessions.sessionCode, code))
      .limit(1);

    if (sessionRows.length === 0) return null;
    const s = sessionRows[0];

    const pRows = await db
      .select()
      .from(participants)
      .where(and(eq(participants.sessionId, s.id), eq(participants.anonymousId, anonymousId)))
      .limit(1);

    if (pRows.length === 0) return null;
    const participant = pRows[0];

    const [countRows, pollViews, questionViews, quizViews, reactions, myFb] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(participants)
        .where(eq(participants.sessionId, s.id)),
      buildPollsForSession(s.id, false, participant.id, s.showResultsToParticipants),
      buildQuestionsForSession(s.id, false, participant.id),
      buildQuizzesForSession(s.id, false, participant.id, s.showLeaderboard),
      buildReactionsForSession(s.id),
      db
        .select()
        .from(sessionFeedback)
        .where(
          and(
            eq(sessionFeedback.sessionId, s.id),
            eq(sessionFeedback.participantId, participant.id),
          ),
        )
        .limit(1),
    ]);

    return {
      session: {
        id: s.id,
        title: s.title,
        description: s.description,
        sessionCode: s.sessionCode,
        status: s.status as SessionStatus,
        qaModeration: s.qaModeration,
        showResultsToParticipants: s.showResultsToParticipants,
        showLeaderboard: s.showLeaderboard,
        allowVoteChange: s.allowVoteChange,
        createdAt: s.createdAt.toISOString(),
        endedAt: s.endedAt ? s.endedAt.toISOString() : null,
        participantCount: countRows[0]?.count ?? 0,
      },
      participant: {
        id: participant.id,
        displayName: participant.displayName,
        anonymousId: participant.anonymousId,
        paceSignal: (participant.paceSignal as PaceSignal | null) ?? null,
        strikes: participant.strikes,
        isBlocked: participant.isBlocked,
        blockedReason: participant.blockedReason,
        blockedAt: participant.blockedAt ? participant.blockedAt.toISOString() : null,
      },
      polls: pollViews,
      questions: questionViews,
      quizzes: quizViews,
      reactions,
      myFeedback:
        myFb.length > 0 ? { rating: myFb[0].rating, comment: myFb[0].comment } : null,
    };
  } catch (error) {
    console.error('Failed to load participant snapshot:', error);
    throw new Error('Failed to load session.', { cause: error });
  }
}
