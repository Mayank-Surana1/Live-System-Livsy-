import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { and, eq, sql } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { db } from './src/db/index.ts';
import {
  canManageSession,
  createSessionRecord,
  duplicateSessionRecord,
  getHostSessionDetail,
  getOrCreateUser,
  getParticipantSnapshot,
  listSessionsForHost,
  listSessionsForStudent,
  updateUserProfile,
} from './src/db/queries.ts';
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
} from './src/db/schema.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  generateSessionAiInsights,
  groupSessionQuestionsWithAi,
  verifyMessageWithAiModeration,
} from './src/services/aiInsights.ts';
import { checkAbusiveLanguage } from './src/services/moderation.ts';
import type {
  PaceSignal,
  PollStatus,
  PollType,
  QuestionStatus,
  QuestionType,
  QuizStatus,
  ReactionEmoji,
  SessionStatus,
  UserRole,
} from './src/types.ts';

const MAX_STRIKES = 3;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Signed HttpOnly cookie secret for remembering blocked anonymous participants per session
const COOKIE_SECRET =
  process.env.SESSION_COOKIE_SECRET || crypto.randomBytes(32).toString('hex');

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function getBlockCookieName(sessionCode: string): string {
  return `lv_blk_${sessionCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')}`;
}

function signBlockCookieValue(participantId: number): string {
  const payload = String(participantId);
  const sig = crypto.createHmac('sha256', COOKIE_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifyBlockCookieValue(raw: string | undefined): number | null {
  if (!raw) return null;
  const dot = raw.indexOf('.');
  if (dot <= 0) return null;
  const payload = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const id = Number(payload);
  if (!Number.isInteger(id) || id <= 0) return null;
  const expected = crypto.createHmac('sha256', COOKIE_SECRET).update(payload).digest('hex');
  try {
    const a = Buffer.from(sig, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    return id;
  } catch {
    return null;
  }
}

function setBlockedCookie(res: express.Response, sessionCode: string, participantId: number) {
  const name = getBlockCookieName(sessionCode);
  const value = encodeURIComponent(signBlockCookieValue(participantId));
  const isProd = process.env.NODE_ENV === 'production';
  const attrs = [
    `${name}=${value}`,
    'Path=/',
    'Max-Age=86400',
    'HttpOnly',
    isProd ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isProd) attrs.push('Secure', 'Partitioned');
  res.append('Set-Cookie', attrs.join('; '));
}

function clearBlockedCookie(res: express.Response, sessionCode: string) {
  const name = getBlockCookieName(sessionCode);
  const isProd = process.env.NODE_ENV === 'production';
  const attrs = [
    `${name}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    isProd ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isProd) attrs.push('Secure', 'Partitioned');
  res.append('Set-Cookie', attrs.join('; '));
}

function getBlockedParticipantIdFromCookie(
  req: express.Request,
  sessionCode: string,
): number | null {
  const cookies = parseCookies(req.headers.cookie);
  return verifyBlockCookieValue(cookies[getBlockCookieName(sessionCode)]);
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

interface RoomClient {
  ws: WebSocket;
  role: 'host' | 'participant';
  isAlive: boolean;
}

const sessionRooms = new Map<string, Set<RoomClient>>();

function broadcastSessionUpdate(
  sessionCode: string,
  eventType: string,
  extra?: Record<string, unknown>,
) {
  const room = sessionRooms.get(sessionCode.toUpperCase());
  if (!room) return;
  const payload = JSON.stringify({
    type: 'session:invalidate',
    eventType,
    sessionCode: sessionCode.toUpperCase(),
    timestamp: Date.now(),
    ...extra,
  });
  for (const client of room) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

// 25-second ping/pong heartbeat to prune stale WebSocket connections
const wsHeartbeat =
  process.env.VERCEL !== '1'
    ? setInterval(() => {
        for (const [code, room] of sessionRooms.entries()) {
          for (const client of room) {
            if (!client.isAlive) {
              room.delete(client);
              client.ws.terminate();
              continue;
            }
            client.isAlive = false;
            try {
              client.ws.ping();
            } catch {
              room.delete(client);
            }
          }
          if (room.size === 0) {
            sessionRooms.delete(code);
          }
        }
      }, 25_000)
    : null;

if (wsHeartbeat) {
  wss.on('close', () => {
    clearInterval(wsHeartbeat);
  });
}

wss.on('connection', (ws) => {
  let authed = false;
  let joinedCode = '';
  let client: RoomClient | null = null;

  const authTimer = setTimeout(() => {
    if (!authed) {
      ws.close(1008, 'Authentication timeout');
    }
  }, 5_000);

  ws.on('pong', () => {
    if (client) client.isAlive = true;
  });

  ws.on('message', async (raw) => {
    if (authed) return;
    try {
      const msg = JSON.parse(raw.toString()) as {
        type?: string;
        sessionCode?: string;
        role?: string;
        authToken?: string;
        participantToken?: string;
      };
      if (msg.type !== 'auth') {
        ws.close(1008, 'Expected auth message');
        return;
      }

      const sessionCode = (msg.sessionCode || '').trim().toUpperCase();
      const role = msg.role === 'host' ? 'host' : 'participant';
      const authToken = (msg.authToken || '').trim();
      const participantToken = (msg.participantToken || '').trim();

      if (!sessionCode) {
        ws.close(1008, 'Missing sessionCode');
        return;
      }

      const sRows = await db
        .select({ id: sessions.id, hostId: sessions.hostId })
        .from(sessions)
        .where(eq(sessions.sessionCode, sessionCode))
        .limit(1);
      if (sRows.length === 0) {
        ws.close(1008, 'Session not found');
        return;
      }

      if (role === 'host') {
        if (!authToken) {
          ws.close(1008, 'Missing host authentication');
          return;
        }
        try {
          const decoded = await adminAuth.verifyIdToken(authToken);
          const hostUser = await getOrCreateUser(
            decoded.uid,
            (decoded.name as string | undefined) ?? decoded.email?.split('@')[0] ?? 'User',
            decoded.email ?? '',
          );
          const access = await canManageSession(sRows[0].id, hostUser.id, hostUser.email);
          if (!access) {
            ws.close(1008, 'Forbidden');
            return;
          }
        } catch {
          ws.close(1008, 'Invalid auth token');
          return;
        }
      } else {
        if (!participantToken) {
          ws.close(1008, 'Missing participant token');
          return;
        }
        const pRows = await db
          .select({ id: participants.id })
          .from(participants)
          .where(
            and(
              eq(participants.sessionId, sRows[0].id),
              eq(participants.anonymousId, participantToken),
            ),
          )
          .limit(1);
        if (pRows.length === 0) {
          ws.close(1008, 'Invalid participant token');
          return;
        }
      }

      clearTimeout(authTimer);
      authed = true;
      joinedCode = sessionCode;
      client = { ws, role, isAlive: true };
      if (!sessionRooms.has(sessionCode)) {
        sessionRooms.set(sessionCode, new Set());
      }
      sessionRooms.get(sessionCode)!.add(client);

      ws.send(
        JSON.stringify({
          type: 'ws:connected',
          sessionCode,
          timestamp: Date.now(),
        }),
      );
    } catch {
      ws.close(1008, 'Malformed auth payload');
    }
  });

  ws.on('close', () => {
    clearTimeout(authTimer);
    if (client && joinedCode) {
      const room = sessionRooms.get(joinedCode);
      if (room) {
        room.delete(client);
        if (room.size === 0) {
          sessionRooms.delete(joinedCode);
        }
      }
    }
  });
});

// Sliding-window rate limiter with stale bucket cleanup
const rateBuckets = new Map<string, number[]>();

function checkRateLimit(bucket: string, key: string, limit: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const windowStart = now - windowMs;
  const mapKey = `${bucket}:${key}`;
  const recent = (rateBuckets.get(mapKey) || []).filter((ts) => ts > windowStart);
  if (recent.length >= limit) {
    rateBuckets.set(mapKey, recent);
    return false;
  }
  recent.push(now);
  rateBuckets.set(mapKey, recent);
  if (rateBuckets.size > 5000) {
    for (const [k, list] of rateBuckets.entries()) {
      const filtered = list.filter((ts) => ts > windowStart);
      if (filtered.length === 0) rateBuckets.delete(k);
      else rateBuckets.set(k, filtered);
    }
  }
  return true;
}

function checkQuestionRateLimit(participantId: number): boolean {
  return checkRateLimit('question', String(participantId), 6, 60_000);
}

async function resolveUser(req: AuthRequest, requestedRole?: UserRole) {
  const uid = req.user!.uid;
  const email = req.user!.email ?? '';
  const name = (req.user!.name as string | undefined) ?? email.split('@')[0] ?? 'User';
  return getOrCreateUser(uid, name, email, requestedRole);
}

async function resolveOptionalUser(req: express.Request) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email ?? '';
    const name = (decoded.name as string | undefined) ?? email.split('@')[0] ?? 'Student';
    return getOrCreateUser(decoded.uid, name, email);
  } catch {
    return null;
  }
}

async function verifyHostSession(sessionId: number, userId: number, userEmail = '') {
  const access = await canManageSession(sessionId, userId, userEmail);
  return access ? access.session : null;
}

async function verifyParticipantByToken(sessionCode: string, token: string) {
  const code = sessionCode.trim().toUpperCase();
  const sRows = await db.select().from(sessions).where(eq(sessions.sessionCode, code)).limit(1);
  if (sRows.length === 0) return null;
  const session = sRows[0];

  const pRows = await db
    .select()
    .from(participants)
    .where(and(eq(participants.sessionId, session.id), eq(participants.anonymousId, token)))
    .limit(1);

  if (pRows.length === 0) return null;
  return { session, participant: pRows[0] };
}

async function applyStrikeToParticipant(input: {
  sessionId: number;
  sessionCode: string;
  participantId: number;
  questionId: number;
  reporterKey: string;
  reason: string;
}): Promise<{
  alreadyReported: boolean;
  strikes: number;
  isBlocked: boolean;
  reportCount: number;
}> {
  const result = await db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: questionReports.id })
      .from(questionReports)
      .where(
        and(
          eq(questionReports.questionId, input.questionId),
          eq(questionReports.reporterKey, input.reporterKey),
        ),
      )
      .limit(1);

    const pRows = await tx
      .select()
      .from(participants)
      .where(eq(participants.id, input.participantId))
      .limit(1);
    const qRows = await tx
      .select()
      .from(questions)
      .where(eq(questions.id, input.questionId))
      .limit(1);

    if (pRows.length === 0 || qRows.length === 0) {
      throw new Error('Target record not found.');
    }

    if (existing.length > 0) {
      return {
        alreadyReported: true,
        strikes: pRows[0].strikes,
        isBlocked: pRows[0].isBlocked,
        reportCount: qRows[0].reportCount,
      };
    }

    await tx.insert(questionReports).values({
      sessionId: input.sessionId,
      questionId: input.questionId,
      reportedParticipantId: input.participantId,
      reporterKey: input.reporterKey,
      reason: input.reason.slice(0, 200),
    });

    const updatedQ = await tx
      .update(questions)
      .set({
        reportCount: sql`${questions.reportCount} + 1`,
        flaggedReason: input.reason.slice(0, 200),
        isAutoFlagged: input.reporterKey === 'system' ? true : qRows[0].isAutoFlagged,
        status:
          qRows[0].reportCount + 1 >= 2 || input.reporterKey === 'system'
            ? 'rejected'
            : qRows[0].status,
        isPinned:
          qRows[0].reportCount + 1 >= 2 || input.reporterKey === 'system'
            ? false
            : qRows[0].isPinned,
      })
      .where(eq(questions.id, input.questionId))
      .returning();

    const updatedP = await tx
      .update(participants)
      .set({
        strikes: sql`${participants.strikes} + 1`,
      })
      .where(eq(participants.id, input.participantId))
      .returning();

    const newStrikes = updatedP[0].strikes;
    const shouldBlock = newStrikes >= MAX_STRIKES && !updatedP[0].isBlocked;
    let finalBlocked = updatedP[0].isBlocked;

    if (shouldBlock) {
      await tx
        .update(participants)
        .set({
          isBlocked: true,
          blockedReason: `Automatically removed after ${MAX_STRIKES} reports (${input.reason})`,
          blockedAt: new Date(),
        })
        .where(eq(participants.id, input.participantId));
      await tx
        .update(questions)
        .set({ status: 'rejected', isPinned: false })
        .where(
          and(
            eq(questions.sessionId, input.sessionId),
            eq(questions.participantId, input.participantId),
          ),
        );
      finalBlocked = true;
    }

    return {
      alreadyReported: false,
      strikes: newStrikes,
      isBlocked: finalBlocked,
      reportCount: updatedQ[0].reportCount,
    };
  });

  if (!result.alreadyReported) {
    if (result.isBlocked) {
      broadcastSessionUpdate(input.sessionCode, 'participant:blocked', {
        blockedParticipantId: input.participantId,
      });
    } else {
      broadcastSessionUpdate(input.sessionCode, 'question:reported');
    }
  }

  return result;
}

function escapeCsv(val: string | number | boolean | null | undefined): string {
  let str = val === null || val === undefined ? '' : String(val);
  // Neutralize spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.get('/api/config/public', (_req, res) => {
  const raw = (process.env.PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  res.json({ publicAppUrl: raw });
});

async function requireHostRole(
  req: AuthRequest,
  res: express.Response,
  next: express.NextFunction,
) {
  try {
    const user = await resolveUser(req);
    if (user.role !== 'host') {
      res.status(403).json({ error: 'Host / Teacher account required for this action.' });
      return;
    }
    next();
  } catch (error) {
    console.error('Role verification error:', error);
    res.status(500).json({ error: 'Failed to verify account role.' });
  }
}

// Protect all management routes with auth; individual handlers enforce owner or co-host access
app.use(
  [
    '/api/host/sessions',
    '/api/host/participants',
    '/api/host/polls',
    '/api/host/questions',
    '/api/host/quizzes',
  ],
  requireAuth,
);

// ---------------- AUTH & PROFILE ----------------

app.post('/api/host/sync', requireAuth, async (req: AuthRequest, res) => {
  try {
    const bodyRole = (req.body as { role?: string } | undefined)?.role;
    const requestedRole: UserRole | undefined =
      bodyRole === 'student' || bodyRole === 'host' ? bodyRole : undefined;
    const user = await resolveUser(req, requestedRole);
    res.json({ user });
  } catch (error) {
    console.error('Account sync error:', error);
    res.status(503).json({ error: 'Account sync is temporarily unavailable. Please try again.' });
  }
});

app.patch('/api/host/profile', requireAuth, async (req: AuthRequest, res) => {
  try {
    const { name } = req.body as { name?: string };
    if (name !== undefined && (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80)) {
      res.status(400).json({ error: 'Display name must be between 2 and 80 characters.' });
      return;
    }
    if (name !== undefined) {
      const mod = checkAbusiveLanguage(name);
      if (mod.flagged) {
        res.status(400).json({ error: 'Please choose an appropriate display name.' });
        return;
      }
    }
    await resolveUser(req);
    const updated = await updateUserProfile(req.user!.uid, {
      name: name?.trim(),
    });
    res.json({ user: updated });
  } catch (error) {
    console.error('Update profile error:', error);
    res.status(500).json({ error: 'Failed to update profile.' });
  }
});

// ---------------- STUDENT ACCOUNT ----------------

app.get('/api/student/sessions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const history = await listSessionsForStudent(user.id);
    res.json({ sessions: history });
  } catch (error) {
    console.error('List student sessions error:', error);
    res.status(500).json({ error: 'Failed to load your joined sessions.' });
  }
});

// ---------------- HOST SESSIONS ----------------

app.get('/api/host/sessions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const list = await listSessionsForHost(user.id, user.email);
    res.json({ sessions: list });
  } catch (error) {
    console.error('List sessions error:', error);
    res.status(500).json({ error: 'Failed to load sessions.' });
  }
});

app.post('/api/host/sessions', requireAuth, requireHostRole, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const {
      title,
      description = '',
      qaModeration = false,
      showResultsToParticipants = true,
      showLeaderboard = true,
      allowVoteChange = false,
      aiModerationEnabled = false,
    } = req.body as {
      title?: string;
      description?: string;
      qaModeration?: boolean;
      showResultsToParticipants?: boolean;
      showLeaderboard?: boolean;
      allowVoteChange?: boolean;
      aiModerationEnabled?: boolean;
    };

    if (!title || typeof title !== 'string' || title.trim().length < 2 || title.trim().length > 140) {
      res.status(400).json({ error: 'Session title must be between 2 and 140 characters.' });
      return;
    }

    const created = await createSessionRecord({
      hostId: user.id,
      title,
      description: typeof description === 'string' ? description.slice(0, 600) : '',
      qaModeration: Boolean(qaModeration),
      showResultsToParticipants: Boolean(showResultsToParticipants),
      showLeaderboard: Boolean(showLeaderboard),
      allowVoteChange: Boolean(allowVoteChange),
      aiModerationEnabled: Boolean(aiModerationEnabled),
    });

    res.status(201).json({ session: created });
  } catch (error) {
    console.error('Create session error:', error);
    res.status(500).json({ error: 'Failed to create session.' });
  }
});

app.get('/api/host/sessions/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const sessionId = Number(req.params.id);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      res.status(400).json({ error: 'Invalid session ID.' });
      return;
    }
    const detail = await getHostSessionDetail(sessionId, user.id, user.email);
    if (!detail) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    res.json(detail);
  } catch (error) {
    console.error('Get host session detail error:', error);
    res.status(500).json({ error: 'Failed to load session details.' });
  }
});

app.patch('/api/host/sessions/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const sessionId = Number(req.params.id);
    const access = await canManageSession(sessionId, user.id, user.email);
    if (!access) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    const existing = access.session;

    const body = req.body as {
      status?: SessionStatus;
      title?: string;
      description?: string;
      qaModeration?: boolean;
      showResultsToParticipants?: boolean;
      showLeaderboard?: boolean;
      allowVoteChange?: boolean;
      aiModerationEnabled?: boolean;
      isArchived?: boolean;
    };

    const updates: Record<string, unknown> = {};
    if (body.status !== undefined) {
      if (!['upcoming', 'active', 'paused', 'ended'].includes(body.status)) {
        res.status(400).json({ error: 'Invalid session status.' });
        return;
      }
      if (existing.status === 'ended' && body.status !== 'ended') {
        res.status(409).json({
          error: 'Ended sessions cannot be reopened. Please create a new session instead.',
        });
        return;
      }
      updates.status = body.status;
      if (body.status === 'ended') {
        updates.endedAt = new Date();
      }
    }
    if (typeof body.title === 'string' && body.title.trim().length >= 2) {
      updates.title = body.title.trim().slice(0, 140);
    }
    if (typeof body.description === 'string') {
      updates.description = body.description.trim().slice(0, 600);
    }
    if (typeof body.qaModeration === 'boolean') {
      updates.qaModeration = body.qaModeration;
    }
    if (typeof body.showResultsToParticipants === 'boolean') {
      updates.showResultsToParticipants = body.showResultsToParticipants;
    }
    if (typeof body.showLeaderboard === 'boolean') {
      updates.showLeaderboard = body.showLeaderboard;
    }
    if (typeof body.allowVoteChange === 'boolean') {
      updates.allowVoteChange = body.allowVoteChange;
    }
    if (typeof body.aiModerationEnabled === 'boolean') {
      updates.aiModerationEnabled = body.aiModerationEnabled;
    }
    if (typeof body.isArchived === 'boolean') {
      if (!access.isOwner) {
        res.status(403).json({ error: 'Only the session owner can archive or unarchive this session.' });
        return;
      }
      updates.isArchived = body.isArchived;
    }

    if (Object.keys(updates).length > 0) {
      await db.update(sessions).set(updates).where(eq(sessions.id, sessionId));
      if (body.status === 'ended') {
        broadcastSessionUpdate(existing.sessionCode, 'session:ended', {
          sessionTitle: (updates.title as string | undefined) || existing.title,
        });
      } else {
        broadcastSessionUpdate(existing.sessionCode, 'session:updated');
      }
    }

    const detail = await getHostSessionDetail(sessionId, user.id, user.email);
    res.json(detail);
  } catch (error) {
    console.error('Update session error:', error);
    res.status(500).json({ error: 'Failed to update session.' });
  }
});

app.post('/api/host/sessions/:id/duplicate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const sessionId = Number(req.params.id);
    const created = await duplicateSessionRecord(sessionId, user.id);
    if (!created) {
      res.status(404).json({ error: 'Session not found or owner access required.' });
      return;
    }
    res.status(201).json({ session: created });
  } catch (error) {
    console.error('Duplicate session error:', error);
    res.status(500).json({ error: 'Failed to duplicate session.' });
  }
});

app.post('/api/host/sessions/:id/moderators', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const sessionId = Number(req.params.id);
    const access = await canManageSession(sessionId, user.id, user.email);
    if (!access || !access.isOwner) {
      res.status(403).json({ error: 'Only the session owner can add co-hosts.' });
      return;
    }
    const rawEmail = (req.body as { email?: string })?.email;
    const cleanEmail = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (cleanEmail === user.email.trim().toLowerCase()) {
      res.status(400).json({ error: 'You are already the owner of this session.' });
      return;
    }

    const matchedUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, cleanEmail))
      .limit(1);

    await db
      .insert(sessionModerators)
      .values({
        sessionId,
        email: cleanEmail,
        userId: matchedUsers[0]?.id ?? null,
        addedByUserId: user.id,
      })
      .onConflictDoNothing();

    const detail = await getHostSessionDetail(sessionId, user.id, user.email);
    res.status(201).json(detail);
  } catch (error) {
    console.error('Add moderator error:', error);
    res.status(500).json({ error: 'Failed to add co-host.' });
  }
});

app.delete('/api/host/sessions/:id/moderators/:modId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const sessionId = Number(req.params.id);
    const modId = Number(req.params.modId);
    const access = await canManageSession(sessionId, user.id, user.email);
    if (!access || !access.isOwner) {
      res.status(403).json({ error: 'Only the session owner can remove co-hosts.' });
      return;
    }
    await db
      .delete(sessionModerators)
      .where(and(eq(sessionModerators.id, modId), eq(sessionModerators.sessionId, sessionId)));
    const detail = await getHostSessionDetail(sessionId, user.id, user.email);
    res.json(detail);
  } catch (error) {
    console.error('Remove moderator error:', error);
    res.status(500).json({ error: 'Failed to remove co-host.' });
  }
});

app.delete('/api/host/sessions/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const sessionId = Number(req.params.id);
    const access = await canManageSession(sessionId, user.id, user.email);
    if (!access || !access.isOwner) {
      res.status(404).json({ error: 'Session not found or owner access required.' });
      return;
    }
    await db.delete(sessions).where(eq(sessions.id, sessionId));
    broadcastSessionUpdate(access.session.sessionCode, 'session:deleted');
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete session error:', error);
    res.status(500).json({ error: 'Failed to delete session.' });
  }
});

// ---------------- HOST PARTICIPANT MODERATION ----------------

app.post('/api/host/participants/:participantId/remove', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const participantId = Number(req.params.participantId);
    const { reason = 'Removed by session host' } = req.body as { reason?: string };

    const pRows = await db
      .select()
      .from(participants)
      .where(eq(participants.id, participantId))
      .limit(1);
    if (pRows.length === 0) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    const p = pRows[0];
    const session = await verifyHostSession(p.sessionId, user.id, user.email);
    if (!session) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    await db
      .update(participants)
      .set({
        isBlocked: true,
        blockedReason: String(reason).slice(0, 200),
        blockedAt: new Date(),
      })
      .where(eq(participants.id, participantId));

    // Also hide any pinned/active questions from the removed participant
    await db
      .update(questions)
      .set({ status: 'rejected', isPinned: false })
      .where(
        and(eq(questions.sessionId, session.id), eq(questions.participantId, participantId)),
      );

    broadcastSessionUpdate(session.sessionCode, 'participant:blocked', {
      blockedParticipantId: participantId,
    });
    const detail = await getHostSessionDetail(session.id, user.id, user.email);
    res.json(detail);
  } catch (error) {
    console.error('Remove participant error:', error);
    res.status(500).json({ error: 'Failed to remove participant.' });
  }
});

app.post('/api/host/participants/:participantId/restore', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const participantId = Number(req.params.participantId);

    const pRows = await db
      .select()
      .from(participants)
      .where(eq(participants.id, participantId))
      .limit(1);
    if (pRows.length === 0) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    const p = pRows[0];
    const session = await verifyHostSession(p.sessionId, user.id, user.email);
    if (!session) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    await db
      .update(participants)
      .set({
        isBlocked: false,
        strikes: 0,
        blockedReason: null,
        blockedAt: null,
      })
      .where(eq(participants.id, participantId));

    broadcastSessionUpdate(session.sessionCode, 'participant:restored');
    const detail = await getHostSessionDetail(session.id, user.id, user.email);
    res.json(detail);
  } catch (error) {
    console.error('Restore participant error:', error);
    res.status(500).json({ error: 'Failed to restore participant.' });
  }
});

// ---------------- HOST POLLS ----------------

app.post('/api/host/sessions/:id/polls', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const sessionId = Number(req.params.id);
    const existing = await verifyHostSession(sessionId, user.id, user.email);
    if (!existing) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }

    const { question, pollType = 'single', options, publishNow = true } = req.body as {
      question?: string;
      pollType?: PollType;
      options?: string[];
      publishNow?: boolean;
    };

    if (!question || typeof question !== 'string' || question.trim().length < 2) {
      res.status(400).json({ error: 'Poll question is required.' });
      return;
    }

    const normalizedType: PollType =
      pollType === 'multiple' || pollType === 'wordcloud' ? pollType : 'single';

    const cleanOptions = Array.isArray(options)
      ? options.map((o) => String(o).trim()).filter((o) => o.length > 0)
      : [];

    if (normalizedType !== 'wordcloud' && (cleanOptions.length < 2 || cleanOptions.length > 10)) {
      res.status(400).json({ error: 'Provide between 2 and 10 non-empty options.' });
      return;
    }

    const status: PollStatus = publishNow ? 'active' : 'draft';
    const createdPoll = await db
      .insert(polls)
      .values({
        sessionId,
        question: question.trim().slice(0, 300),
        pollType: normalizedType,
        status,
      })
      .returning();

    const poll = createdPoll[0];
    if (normalizedType !== 'wordcloud' && cleanOptions.length > 0) {
      await db.insert(pollOptions).values(
        cleanOptions.map((optText, idx) => ({
          pollId: poll.id,
          optionText: optText.slice(0, 160),
          sortOrder: idx,
        })),
      );
    }

    broadcastSessionUpdate(existing.sessionCode, 'poll:created', {
      pollQuestion: poll.question,
    });
    const detail = await getHostSessionDetail(sessionId, user.id, user.email);
    res.status(201).json(detail);
  } catch (error) {
    console.error('Create poll error:', error);
    res.status(500).json({ error: 'Failed to create poll.' });
  }
});

app.patch('/api/host/polls/:pollId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const pollId = Number(req.params.pollId);
    const { status, question, pollType, options } = req.body as {
      status?: PollStatus;
      question?: string;
      pollType?: PollType;
      options?: string[];
    };

    const pollRows = await db.select().from(polls).where(eq(polls.id, pollId)).limit(1);
    if (pollRows.length === 0) {
      res.status(404).json({ error: 'Poll not found.' });
      return;
    }
    const poll = pollRows[0];
    const session = await verifyHostSession(poll.sessionId, user.id, user.email);
    if (!session) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const updates: Record<string, unknown> = {};
    if (status !== undefined) {
      if (!['draft', 'active', 'closed'].includes(status)) {
        res.status(400).json({ error: 'Invalid poll status.' });
        return;
      }
      updates.status = status;
    }

    const editingContent =
      question !== undefined || pollType !== undefined || options !== undefined;
    if (editingContent) {
      if (poll.status !== 'draft') {
        res.status(409).json({ error: 'Only draft polls can be edited.' });
        return;
      }
      const nextType: PollType =
        pollType === 'multiple' || pollType === 'wordcloud' || pollType === 'single'
          ? pollType
          : (poll.pollType as PollType);
      if (question !== undefined) {
        if (typeof question !== 'string' || question.trim().length < 2) {
          res.status(400).json({ error: 'Poll question must be at least 2 characters.' });
          return;
        }
        updates.question = question.trim().slice(0, 300);
      }
      updates.pollType = nextType;

      if (nextType !== 'wordcloud' && Array.isArray(options)) {
        const cleanOpts = options.map((o) => String(o).trim()).filter(Boolean);
        if (cleanOpts.length < 2 || cleanOpts.length > 10) {
          res.status(400).json({ error: 'Provide between 2 and 10 non-empty options.' });
          return;
        }
        await db.delete(pollOptions).where(eq(pollOptions.pollId, pollId));
        await db.insert(pollOptions).values(
          cleanOpts.map((optText, idx) => ({
            pollId,
            optionText: optText.slice(0, 160),
            sortOrder: idx,
          })),
        );
      } else if (nextType === 'wordcloud') {
        await db.delete(pollOptions).where(eq(pollOptions.pollId, pollId));
      }
    }

    if (Object.keys(updates).length > 0) {
      await db.update(polls).set(updates).where(eq(polls.id, pollId));
    }

    broadcastSessionUpdate(session.sessionCode, 'poll:updated');
    const detail = await getHostSessionDetail(session.id, user.id, user.email);
    res.json(detail);
  } catch (error) {
    console.error('Update poll error:', error);
    res.status(500).json({ error: 'Failed to update poll.' });
  }
});

app.delete('/api/host/polls/:pollId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const pollId = Number(req.params.pollId);
    const pollRows = await db.select().from(polls).where(eq(polls.id, pollId)).limit(1);
    if (pollRows.length === 0) {
      res.status(404).json({ error: 'Poll not found.' });
      return;
    }
    const session = await verifyHostSession(pollRows[0].sessionId, user.id, user.email);
    if (!session) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    await db.delete(polls).where(eq(polls.id, pollId));
    broadcastSessionUpdate(session.sessionCode, 'poll:deleted');
    const detail = await getHostSessionDetail(session.id, user.id, user.email);
    res.json(detail);
  } catch (error) {
    console.error('Delete poll error:', error);
    res.status(500).json({ error: 'Failed to delete poll.' });
  }
});

// ---------------- HOST Q&A MODERATION ----------------

app.patch('/api/host/questions/:questionId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const questionId = Number(req.params.questionId);
    const qRows = await db.select().from(questions).where(eq(questions.id, questionId)).limit(1);
    if (qRows.length === 0) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    const q = qRows[0];
    const session = await verifyHostSession(q.sessionId, user.id, user.email);
    if (!session) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const { status, isPinned } = req.body as {
      status?: QuestionStatus;
      isPinned?: boolean;
    };
    const updates: Record<string, unknown> = {};
    if (status !== undefined) {
      if (!['pending', 'approved', 'answered', 'rejected'].includes(status)) {
        res.status(400).json({ error: 'Invalid question status.' });
        return;
      }
      updates.status = status;
      if (status === 'rejected') {
        updates.isPinned = false;
      }
    }
    if (typeof isPinned === 'boolean') {
      if (isPinned) {
        await db.update(questions).set({ isPinned: false }).where(eq(questions.sessionId, session.id));
      }
      updates.isPinned = isPinned;
    }

    if (Object.keys(updates).length > 0) {
      await db.update(questions).set(updates).where(eq(questions.id, questionId));
      broadcastSessionUpdate(
        session.sessionCode,
        isPinned ? 'question:pinned' : 'question:moderated',
        isPinned ? { pinnedQuestionId: questionId } : undefined,
      );
    }

    const detail = await getHostSessionDetail(session.id, user.id, user.email);
    res.json(detail);
  } catch (error) {
    console.error('Moderate question error:', error);
    res.status(500).json({ error: 'Failed to update question.' });
  }
});

app.post('/api/host/questions/:questionId/reply', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const questionId = Number(req.params.questionId);
    const qRows = await db.select().from(questions).where(eq(questions.id, questionId)).limit(1);
    if (qRows.length === 0) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    const q = qRows[0];
    const session = await verifyHostSession(q.sessionId, user.id, user.email);
    if (!session) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const rawReply = (req.body as { reply?: string })?.reply;
    const cleanReply = typeof rawReply === 'string' ? rawReply.trim().slice(0, 600) : '';
    if (cleanReply) {
      const mod = checkAbusiveLanguage(cleanReply);
      if (mod.flagged) {
        res.status(400).json({ error: 'Please keep replies respectful and appropriate.' });
        return;
      }
      await db
        .update(questions)
        .set({
          hostReply: cleanReply,
          hostReplyBy: user.name || 'Host',
          hostRepliedAt: new Date(),
        })
        .where(eq(questions.id, questionId));
    } else {
      await db
        .update(questions)
        .set({
          hostReply: null,
          hostReplyBy: null,
          hostRepliedAt: null,
        })
        .where(eq(questions.id, questionId));
    }

    broadcastSessionUpdate(session.sessionCode, 'question:replied');
    const detail = await getHostSessionDetail(session.id, user.id, user.email);
    res.json(detail);
  } catch (error) {
    console.error('Host reply error:', error);
    res.status(500).json({ error: 'Failed to save reply.' });
  }
});

app.post('/api/host/questions/:questionId/report', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const questionId = Number(req.params.questionId);
    const { reason = 'Reported by host for inappropriate language' } = req.body as {
      reason?: string;
    };

    const qRows = await db.select().from(questions).where(eq(questions.id, questionId)).limit(1);
    if (qRows.length === 0) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    const q = qRows[0];
    const session = await verifyHostSession(q.sessionId, user.id, user.email);
    if (!session) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    if (session.status === 'ended') {
      res.status(410).json({ error: 'Cannot report questions after a session has ended.' });
      return;
    }

    const outcome = await applyStrikeToParticipant({
      sessionId: session.id,
      sessionCode: session.sessionCode,
      participantId: q.participantId,
      questionId: q.id,
      reporterKey: `host:${user.id}`,
      reason: reason.trim() || 'Inappropriate or abusive language',
    });

    const detail = await getHostSessionDetail(session.id, user.id, user.email);
    res.json({
      ...detail,
      reportOutcome: outcome,
    });
  } catch (error) {
    console.error('Host report question error:', error);
    res.status(500).json({ error: 'Failed to report question.' });
  }
});

app.delete('/api/host/questions/:questionId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const questionId = Number(req.params.questionId);
    const qRows = await db.select().from(questions).where(eq(questions.id, questionId)).limit(1);
    if (qRows.length === 0) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    const session = await verifyHostSession(qRows[0].sessionId, user.id, user.email);
    if (!session) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    await db.delete(questions).where(eq(questions.id, questionId));
    broadcastSessionUpdate(session.sessionCode, 'question:deleted');
    const detail = await getHostSessionDetail(session.id, user.id, user.email);
    res.json(detail);
  } catch (error) {
    console.error('Delete question error:', error);
    res.status(500).json({ error: 'Failed to delete question.' });
  }
});

// ---------------- HOST QUIZZES ----------------

app.post('/api/host/sessions/:id/quizzes', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const sessionId = Number(req.params.id);
    const session = await verifyHostSession(sessionId, user.id, user.email);
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }

    const {
      title,
      isHostPaced = false,
      timeLimitSeconds = 0,
      questions: initialQuestions,
    } = req.body as {
      title?: string;
      isHostPaced?: boolean;
      timeLimitSeconds?: number;
      questions?: Array<{
        questionText: string;
        options: string[];
        correctAnswer: string;
        points?: number;
        timeLimitSeconds?: number | null;
      }>;
    };

    if (!title || typeof title !== 'string' || title.trim().length < 2) {
      res.status(400).json({ error: 'Quiz title is required.' });
      return;
    }

    const cleanLimit =
      Number.isInteger(Number(timeLimitSeconds)) && Number(timeLimitSeconds) >= 0
        ? Math.min(Number(timeLimitSeconds), 300)
        : 0;

    const inserted = await db
      .insert(quizzes)
      .values({
        sessionId,
        title: title.trim().slice(0, 140),
        status: 'draft',
        isHostPaced: Boolean(isHostPaced),
        timeLimitSeconds: cleanLimit,
        currentQuestionIndex: 0,
      })
      .returning();

    const quiz = inserted[0];

    if (Array.isArray(initialQuestions) && initialQuestions.length > 0) {
      const validQuestions = initialQuestions
        .map((qq, idx) => {
          const opts = Array.isArray(qq.options)
            ? qq.options.map((o) => String(o).trim()).filter(Boolean)
            : [];
          const correct = String(qq.correctAnswer || '').trim();
          if (!qq.questionText?.trim() || opts.length < 2 || !opts.includes(correct)) {
            return null;
          }
          const qLimit =
            qq.timeLimitSeconds !== undefined && qq.timeLimitSeconds !== null && Number(qq.timeLimitSeconds) >= 0
              ? Math.min(Math.round(Number(qq.timeLimitSeconds)), 300)
              : 0;
          return {
            quizId: quiz.id,
            questionText: qq.questionText.trim().slice(0, 300),
            optionsJson: JSON.stringify(opts),
            correctAnswer: correct,
            points: Number.isInteger(qq.points) && (qq.points ?? 0) > 0 ? qq.points! : 10,
            timeLimitSeconds: qLimit,
            sortOrder: idx,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (validQuestions.length > 0) {
        await db.insert(quizQuestions).values(validQuestions);
      }
    }

    broadcastSessionUpdate(session.sessionCode, 'quiz:created');
    const detail = await getHostSessionDetail(sessionId, user.id, user.email);
    res.status(201).json(detail);
  } catch (error) {
    console.error('Create quiz error:', error);
    res.status(500).json({ error: 'Failed to create quiz.' });
  }
});

app.post('/api/host/quizzes/:quizId/questions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const quizId = Number(req.params.quizId);
    const qzRows = await db.select().from(quizzes).where(eq(quizzes.id, quizId)).limit(1);
    if (qzRows.length === 0) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }
    const quiz = qzRows[0];
    const session = await verifyHostSession(quiz.sessionId, user.id, user.email);
    if (!session) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const { questionText, options, correctAnswer, points = 10, timeLimitSeconds } = req.body as {
      questionText?: string;
      options?: string[];
      correctAnswer?: string;
      points?: number;
      timeLimitSeconds?: number | null;
    };

    const cleanOpts = Array.isArray(options)
      ? options.map((o) => String(o).trim()).filter(Boolean)
      : [];
    const cleanCorrect = String(correctAnswer || '').trim();

    if (!questionText?.trim() || cleanOpts.length < 2 || !cleanOpts.includes(cleanCorrect)) {
      res.status(400).json({
        error: 'Question text, at least 2 options, and a matching correct answer are required.',
      });
      return;
    }

    const existingCount = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(quizQuestions)
      .where(eq(quizQuestions.quizId, quizId));

    const qLimit =
      timeLimitSeconds !== undefined && timeLimitSeconds !== null && Number(timeLimitSeconds) >= 0
        ? Math.min(Math.round(Number(timeLimitSeconds)), 300)
        : 0;

    await db.insert(quizQuestions).values({
      quizId,
      questionText: questionText.trim().slice(0, 300),
      optionsJson: JSON.stringify(cleanOpts),
      correctAnswer: cleanCorrect,
      points: Number.isInteger(points) && points > 0 ? Math.min(points, 1000) : 10,
      timeLimitSeconds: qLimit,
      sortOrder: existingCount[0]?.count ?? 0,
    });

    broadcastSessionUpdate(session.sessionCode, 'quiz:updated');
    const detail = await getHostSessionDetail(session.id, user.id, user.email);
    res.status(201).json(detail);
  } catch (error) {
    console.error('Add quiz question error:', error);
    res.status(500).json({ error: 'Failed to add quiz question.' });
  }
});

app.patch('/api/host/quizzes/:quizId/questions/:qqId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const quizId = Number(req.params.quizId);
    const qqId = Number(req.params.qqId);
    const qzRows = await db.select().from(quizzes).where(eq(quizzes.id, quizId)).limit(1);
    if (qzRows.length === 0) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }
    const session = await verifyHostSession(qzRows[0].sessionId, user.id, user.email);
    if (!session) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    const qqRows = await db
      .select()
      .from(quizQuestions)
      .where(and(eq(quizQuestions.id, qqId), eq(quizQuestions.quizId, quizId)))
      .limit(1);
    if (qqRows.length === 0) {
      res.status(404).json({ error: 'Quiz question not found.' });
      return;
    }

    const { questionText, options, correctAnswer, points, timeLimitSeconds } = req.body as {
      questionText?: string;
      options?: string[];
      correctAnswer?: string;
      points?: number;
      timeLimitSeconds?: number | null;
    };

    const existingOpts = JSON.parse(qqRows[0].optionsJson) as string[];
    const cleanOpts = Array.isArray(options)
      ? options.map((o) => String(o).trim()).filter(Boolean)
      : existingOpts;
    const cleanCorrect =
      correctAnswer !== undefined ? String(correctAnswer).trim() : qqRows[0].correctAnswer;
    const cleanText =
      questionText !== undefined ? String(questionText).trim() : qqRows[0].questionText;

    if (!cleanText || cleanOpts.length < 2 || !cleanOpts.includes(cleanCorrect)) {
      res.status(400).json({
        error: 'Question text, at least 2 options, and a matching correct answer are required.',
      });
      return;
    }

    const updates: Record<string, unknown> = {
      questionText: cleanText.slice(0, 300),
      optionsJson: JSON.stringify(cleanOpts),
      correctAnswer: cleanCorrect,
    };
    if (points !== undefined && Number.isInteger(Number(points)) && Number(points) > 0) {
      updates.points = Math.min(Number(points), 1000);
    }
    if (timeLimitSeconds !== undefined) {
      updates.timeLimitSeconds =
        timeLimitSeconds === null || Number(timeLimitSeconds) < 0
          ? null
          : Math.min(Number(timeLimitSeconds), 300);
    }

    await db.update(quizQuestions).set(updates).where(eq(quizQuestions.id, qqId));
    broadcastSessionUpdate(session.sessionCode, 'quiz:updated');
    const detail = await getHostSessionDetail(session.id, user.id, user.email);
    res.json(detail);
  } catch (error) {
    console.error('Edit quiz question error:', error);
    res.status(500).json({ error: 'Failed to update quiz question.' });
  }
});

app.delete('/api/host/quizzes/:quizId/questions/:qqId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const quizId = Number(req.params.quizId);
    const qqId = Number(req.params.qqId);
    const qzRows = await db.select().from(quizzes).where(eq(quizzes.id, quizId)).limit(1);
    if (qzRows.length === 0) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }
    const session = await verifyHostSession(qzRows[0].sessionId, user.id, user.email);
    if (!session) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    await db
      .delete(quizQuestions)
      .where(and(eq(quizQuestions.id, qqId), eq(quizQuestions.quizId, quizId)));
    broadcastSessionUpdate(session.sessionCode, 'quiz:updated');
    const detail = await getHostSessionDetail(session.id, user.id, user.email);
    res.json(detail);
  } catch (error) {
    console.error('Delete quiz question error:', error);
    res.status(500).json({ error: 'Failed to delete quiz question.' });
  }
});

app.patch('/api/host/quizzes/:quizId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const quizId = Number(req.params.quizId);
    const { status, isHostPaced, currentQuestionIndex, timeLimitSeconds } = req.body as {
      status?: QuizStatus;
      isHostPaced?: boolean;
      currentQuestionIndex?: number;
      timeLimitSeconds?: number;
    };

    const qzRows = await db.select().from(quizzes).where(eq(quizzes.id, quizId)).limit(1);
    if (qzRows.length === 0) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }
    const quiz = qzRows[0];
    const session = await verifyHostSession(quiz.sessionId, user.id, user.email);
    if (!session) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }

    const updates: Record<string, unknown> = {};
    if (status !== undefined) {
      if (!['draft', 'active', 'closed'].includes(status)) {
        res.status(400).json({ error: 'Invalid quiz status.' });
        return;
      }
      updates.status = status;
      if (status === 'active' && quiz.status !== 'active') {
        updates.questionStartedAt = new Date();
      }
    }
    if (typeof isHostPaced === 'boolean') {
      updates.isHostPaced = isHostPaced;
    }
    if (timeLimitSeconds !== undefined && Number.isInteger(Number(timeLimitSeconds))) {
      updates.timeLimitSeconds = Math.max(0, Math.min(Number(timeLimitSeconds), 300));
    }
    if (currentQuestionIndex !== undefined && Number.isInteger(Number(currentQuestionIndex))) {
      const qCountRows = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(quizQuestions)
        .where(eq(quizQuestions.quizId, quizId));
      const maxIdx = Math.max(0, (qCountRows[0]?.count ?? 1) - 1);
      updates.currentQuestionIndex = Math.max(0, Math.min(Number(currentQuestionIndex), maxIdx));
      updates.questionStartedAt = new Date();
    }

    if (Object.keys(updates).length > 0) {
      await db.update(quizzes).set(updates).where(eq(quizzes.id, quizId));
    }
    broadcastSessionUpdate(session.sessionCode, 'quiz:updated');
    const detail = await getHostSessionDetail(session.id, user.id, user.email);
    res.json(detail);
  } catch (error) {
    console.error('Update quiz error:', error);
    res.status(500).json({ error: 'Failed to update quiz.' });
  }
});

app.delete('/api/host/quizzes/:quizId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const quizId = Number(req.params.quizId);
    const qzRows = await db.select().from(quizzes).where(eq(quizzes.id, quizId)).limit(1);
    if (qzRows.length === 0) {
      res.status(404).json({ error: 'Quiz not found.' });
      return;
    }
    const session = await verifyHostSession(qzRows[0].sessionId, user.id, user.email);
    if (!session) {
      res.status(403).json({ error: 'Forbidden.' });
      return;
    }
    await db.delete(quizzes).where(eq(quizzes.id, quizId));
    broadcastSessionUpdate(session.sessionCode, 'quiz:deleted');
    const detail = await getHostSessionDetail(session.id, user.id, user.email);
    res.json(detail);
  } catch (error) {
    console.error('Delete quiz error:', error);
    res.status(500).json({ error: 'Failed to delete quiz.' });
  }
});

// ---------------- HOST AI INSIGHTS, GROUPING & CSV EXPORTS ----------------

app.post('/api/host/sessions/:id/group-questions', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const sessionId = Number(req.params.id);
    const detail = await getHostSessionDetail(sessionId, user.id, user.email);
    if (!detail) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    const eligible = detail.questions.filter((q) => q.status !== 'rejected');
    if (eligible.length < 2) {
      res.status(400).json({ error: 'Collect at least 2 approved questions before grouping topics.' });
      return;
    }

    const clustersData = await groupSessionQuestionsWithAi(detail.questions);
    await db
      .update(sessions)
      .set({ questionClustersJson: JSON.stringify(clustersData) })
      .where(eq(sessions.id, sessionId));

    res.json({ questionClusters: clustersData });
  } catch (error: unknown) {
    console.error('Question grouping error:', error);
    const message = error instanceof Error ? error.message : 'Failed to group questions.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/host/sessions/:id/ai-insights', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const sessionId = Number(req.params.id);
    const detail = await getHostSessionDetail(sessionId, user.id, user.email);
    if (!detail) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }

    const totalSignalCount =
      detail.polls.reduce((acc, p) => acc + p.totalVotes, 0) +
      detail.questions.filter((q) => q.status !== 'rejected').length +
      detail.feedback.length +
      detail.pace.total +
      detail.reactions.total;

    if (totalSignalCount === 0) {
      res.status(400).json({
        error:
          'Collect at least one poll vote, question, reaction, pace pulse, or feedback comment before generating AI insights.',
      });
      return;
    }

    const insights = await generateSessionAiInsights(detail);
    await db
      .update(sessions)
      .set({ aiInsightsJson: JSON.stringify(insights) })
      .where(eq(sessions.id, sessionId));

    res.json({ aiInsights: insights });
  } catch (error: unknown) {
    console.error('AI insights error:', error);
    const message =
      error instanceof Error ? error.message : 'Failed to generate AI session insights.';
    res.status(500).json({ error: message });
  }
});

app.get('/api/host/sessions/:id/attendance', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const sessionId = Number(req.params.id);
    const detail = await getHostSessionDetail(sessionId, user.id, user.email);
    if (!detail) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }

    const lines: string[] = [];
    lines.push('Participant,Mode,JoinedAt,QuestionsAsked,Strikes,Status,PaceSignal');
    for (const p of detail.participants) {
      lines.push(
        [
          escapeCsv(p.authorLabel),
          escapeCsv(p.displayName ? 'Named' : 'Anonymous'),
          escapeCsv(p.joinedAt),
          escapeCsv(p.questionCount),
          escapeCsv(`${p.strikes}/${MAX_STRIKES}`),
          escapeCsv(p.isBlocked ? 'Blocked' : 'Active'),
          escapeCsv(p.paceSignal || ''),
        ].join(','),
      );
    }

    const csv = lines.join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="livsy-${detail.session.sessionCode.toLowerCase()}-attendance.csv"`,
    );
    res.send(csv);
  } catch (error) {
    console.error('Export attendance CSV error:', error);
    res.status(500).json({ error: 'Failed to export attendance CSV.' });
  }
});

app.get('/api/host/sessions/:id/export', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const sessionId = Number(req.params.id);
    const detail = await getHostSessionDetail(sessionId, user.id, user.email);
    if (!detail) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }

    const lines: string[] = [];
    lines.push('Section,Item,MetricOrStatus,Value,Extra');
    lines.push(
      [
        'Session',
        escapeCsv(detail.session.title),
        escapeCsv(detail.session.status),
        escapeCsv(detail.session.participantCount),
        escapeCsv(`Code: ${detail.session.sessionCode}`),
      ].join(','),
    );

    lines.push(
      [
        'Reactions',
        'Audience Reactions',
        'Total',
        escapeCsv(detail.reactions.total),
        escapeCsv(
          `Clap:${detail.reactions.clap} ThumbsUp:${detail.reactions.thumbsup} Heart:${detail.reactions.heart} Fire:${detail.reactions.fire} Confused:${detail.reactions.confused}`,
        ),
      ].join(','),
    );

    for (const poll of detail.polls) {
      if (poll.pollType === 'wordcloud') {
        for (const wc of poll.wordCloud || []) {
          lines.push(
            [
              'WordCloud',
              escapeCsv(poll.question),
              escapeCsv(wc.word),
              escapeCsv(wc.count),
              escapeCsv(`${poll.totalRespondents} respondents`),
            ].join(','),
          );
        }
      } else {
        for (const opt of poll.options) {
          lines.push(
            [
              'Poll',
              escapeCsv(poll.question),
              escapeCsv(opt.optionText),
              escapeCsv(opt.votes),
              escapeCsv(`${opt.percentage}%`),
            ].join(','),
          );
        }
      }
    }

    for (const q of detail.questions) {
      lines.push(
        [
          'Question',
          escapeCsv(q.questionText),
          escapeCsv(q.status),
          escapeCsv(q.upvotes),
          escapeCsv(
            `${q.authorLabel}${q.reportCount > 0 ? ` (${q.reportCount} reports)` : ''}${q.hostReply ? ` | Reply: ${q.hostReply}` : ''}`,
          ),
        ].join(','),
      );
    }

    for (const p of detail.participants) {
      if (p.strikes > 0 || p.isBlocked) {
        lines.push(
          [
            'Moderation',
            escapeCsv(p.authorLabel),
            escapeCsv(p.isBlocked ? 'Blocked' : 'Warned'),
            escapeCsv(`${p.strikes}/${MAX_STRIKES}`),
            escapeCsv(p.blockedReason || ''),
          ].join(','),
        );
      }
    }

    for (const qz of detail.quizzes) {
      for (const entry of qz.leaderboard) {
        lines.push(
          [
            'QuizLeaderboard',
            escapeCsv(qz.title),
            escapeCsv(entry.displayName),
            escapeCsv(entry.totalPoints),
            escapeCsv(`${entry.correctCount}/${entry.answeredCount} correct`),
          ].join(','),
        );
      }
    }

    for (const fb of detail.feedback) {
      lines.push(
        [
          'Feedback',
          escapeCsv(fb.authorLabel),
          escapeCsv(`Rating ${fb.rating}/5`),
          escapeCsv(fb.rating),
          escapeCsv(fb.comment),
        ].join(','),
      );
    }

    const csv = lines.join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="livsy-${detail.session.sessionCode.toLowerCase()}-report.csv"`,
    );
    res.send(csv);
  } catch (error) {
    console.error('Export CSV error:', error);
    res.status(500).json({ error: 'Failed to export CSV report.' });
  }
});

// ---------------- PUBLIC / PARTICIPANT ROUTES ----------------

app.get('/api/sessions/:code/info', async (req, res) => {
  try {
    const code = req.params.code.trim().toUpperCase();
    const rows = await db.select().from(sessions).where(eq(sessions.sessionCode, code)).limit(1);
    if (rows.length === 0) {
      res.status(404).json({ error: 'No session found with that code.' });
      return;
    }
    const s = rows[0];
    const countRows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(participants)
      .where(eq(participants.sessionId, s.id));

    res.json({
      session: {
        id: s.id,
        title: s.title,
        description: s.description,
        sessionCode: s.sessionCode,
        status: s.status,
        participantCount: countRows[0]?.count ?? 0,
      },
    });
  } catch (error) {
    console.error('Session lookup error:', error);
    res.status(500).json({ error: 'Failed to look up session.' });
  }
});

app.post('/api/sessions/:code/join', async (req, res) => {
  try {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkRateLimit('join', clientIp, 30, 60_000)) {
      res.status(429).json({ error: 'Too many join attempts. Please wait a minute.' });
      return;
    }
    const code = req.params.code.trim().toUpperCase();
    const { displayName, existingToken } = req.body as {
      displayName?: string;
      existingToken?: string;
    };

    if (typeof displayName === 'string' && displayName.trim().length > 0) {
      const nameCheck = checkAbusiveLanguage(displayName.trim());
      if (nameCheck.flagged) {
        res.status(400).json({
          error: 'Please choose a respectful display name or join anonymously.',
        });
        return;
      }
    }

    const rows = await db.select().from(sessions).where(eq(sessions.sessionCode, code)).limit(1);
    if (rows.length === 0) {
      res.status(404).json({ error: 'Invalid session code. Please double-check and try again.' });
      return;
    }
    const session = rows[0];
    if (session.status === 'ended') {
      res.status(410).json({
        sessionEnded: true,
        sessionTitle: session.title,
        error: 'This session has ended. All participants have been logged out.',
      });
      return;
    }
    const authedUser = await resolveOptionalUser(req);

    // Check if signed-in student was already blocked from this session
    if (authedUser) {
      const userExisting = await db
        .select()
        .from(participants)
        .where(
          and(eq(participants.sessionId, session.id), eq(participants.userId, authedUser.id)),
        )
        .limit(1);

      if (userExisting.length > 0) {
        const rec = userExisting[0];
        if (rec.isBlocked) {
          res.status(403).json({
            blocked: true,
            error:
              rec.blockedReason ||
              'You have been removed and blocked from this session.',
          });
          return;
        }
        if (displayName !== undefined) {
          const cleanName = displayName.trim().slice(0, 60) || null;
          await db
            .update(participants)
            .set({ displayName: cleanName })
            .where(eq(participants.id, rec.id));
        }
        const snapshot = await getParticipantSnapshot(code, rec.anonymousId);
        res.json({ token: rec.anonymousId, snapshot });
        return;
      }
    }

    if (existingToken && typeof existingToken === 'string') {
      const existingP = await db
        .select()
        .from(participants)
        .where(
          and(eq(participants.sessionId, session.id), eq(participants.anonymousId, existingToken)),
        )
        .limit(1);

      if (existingP.length > 0) {
        const rec = existingP[0];
        if (rec.isBlocked) {
          setBlockedCookie(res, code, rec.id);
          res.status(403).json({
            blocked: true,
            error:
              rec.blockedReason ||
              'You have been removed and blocked from this session.',
          });
          return;
        }
        clearBlockedCookie(res, code);
        const updates: { displayName?: string | null; userId?: number } = {};
        if (displayName !== undefined) {
          updates.displayName = displayName.trim().slice(0, 60) || null;
        }
        if (authedUser && !rec.userId) {
          updates.userId = authedUser.id;
        }
        if (Object.keys(updates).length > 0) {
          await db.update(participants).set(updates).where(eq(participants.id, rec.id));
        }
        const snapshot = await getParticipantSnapshot(code, existingToken);
        res.json({ token: existingToken, snapshot });
        return;
      }
    }

    // Check signed block cookie for anonymous users trying to bypass a block in a new tab
    const blockedCookieId = getBlockedParticipantIdFromCookie(req, code);
    if (blockedCookieId !== null) {
      const blockedRows = await db
        .select()
        .from(participants)
        .where(and(eq(participants.id, blockedCookieId), eq(participants.sessionId, session.id)))
        .limit(1);
      if (blockedRows.length > 0 && blockedRows[0].isBlocked) {
        res.status(403).json({
          blocked: true,
          error:
            blockedRows[0].blockedReason ||
            'You have been removed and blocked from this session.',
        });
        return;
      }
      // Host restored this participant — clear stale cookie
      clearBlockedCookie(res, code);
    }

    const token = crypto.randomBytes(16).toString('hex');
    const cleanName =
      typeof displayName === 'string' && displayName.trim().length > 0
        ? displayName.trim().slice(0, 60)
        : null;

    await db.insert(participants).values({
      sessionId: session.id,
      userId: authedUser ? authedUser.id : null,
      displayName: cleanName,
      anonymousId: token,
    });

    broadcastSessionUpdate(code, 'participant:joined');
    const snapshot = await getParticipantSnapshot(code, token);
    res.status(201).json({ token, snapshot });
  } catch (error) {
    console.error('Join session error:', error);
    res.status(500).json({ error: 'Failed to join session.' });
  }
});

app.get('/api/sessions/:code/snapshot', async (req, res) => {
  try {
    const token =
      (req.headers['x-participant-token'] as string | undefined) ||
      (req.query.token as string | undefined);
    if (!token) {
      res.status(401).json({ error: 'Missing participant token.' });
      return;
    }
    const snapshot = await getParticipantSnapshot(req.params.code, token);
    if (!snapshot) {
      res.status(404).json({ error: 'Participant session not found.' });
      return;
    }
    if (snapshot.participant.isBlocked) {
      setBlockedCookie(res, snapshot.session.sessionCode, snapshot.participant.id);
    } else if (getBlockedParticipantIdFromCookie(req, snapshot.session.sessionCode) === snapshot.participant.id) {
      clearBlockedCookie(res, snapshot.session.sessionCode);
    }
    if (snapshot.session.status === 'ended') {
      res.status(410).json({
        sessionEnded: true,
        sessionTitle: snapshot.session.title,
        error: 'The host has ended this session. You have been automatically logged out.',
      });
      return;
    }
    res.json(snapshot);
  } catch (error) {
    console.error('Participant snapshot error:', error);
    res.status(500).json({ error: 'Failed to load session state.' });
  }
});

app.patch('/api/sessions/:code/participant', async (req, res) => {
  try {
    const token = req.headers['x-participant-token'] as string | undefined;
    if (!token) {
      res.status(401).json({ error: 'Missing participant token.' });
      return;
    }
    const auth = await verifyParticipantByToken(req.params.code, token);
    if (!auth) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    if (auth.participant.isBlocked) {
      res.status(403).json({
        error: auth.participant.blockedReason || 'You are blocked from this session.',
      });
      return;
    }

    const { displayName } = req.body as { displayName?: string };
    const cleanName =
      typeof displayName === 'string' && displayName.trim().length > 0
        ? displayName.trim().slice(0, 60)
        : null;

    if (cleanName) {
      const nameCheck = checkAbusiveLanguage(cleanName);
      if (nameCheck.flagged) {
        res.status(400).json({
          error: 'Please choose a respectful display name or stay anonymous.',
        });
        return;
      }
    }

    await db
      .update(participants)
      .set({ displayName: cleanName })
      .where(eq(participants.id, auth.participant.id));

    broadcastSessionUpdate(auth.session.sessionCode, 'participant:updated');
    const snapshot = await getParticipantSnapshot(auth.session.sessionCode, token);
    res.json(snapshot);
  } catch (error) {
    console.error('Update participant error:', error);
    res.status(500).json({ error: 'Failed to update display name.' });
  }
});

app.post('/api/sessions/:code/polls/:pollId/vote', async (req, res) => {
  try {
    const token = req.headers['x-participant-token'] as string | undefined;
    if (!token) {
      res.status(401).json({ error: 'Missing participant token.' });
      return;
    }
    const auth = await verifyParticipantByToken(req.params.code, token);
    if (!auth) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    if (auth.participant.isBlocked) {
      res.status(403).json({
        error: auth.participant.blockedReason || 'You are blocked from this session.',
      });
      return;
    }

    if (auth.session.status === 'paused') {
      res.status(409).json({ error: 'Session is currently paused by the host.' });
      return;
    }
    if (auth.session.status !== 'active') {
      res.status(403).json({ error: 'Voting is only open while the session is active.' });
      return;
    }

    const pollId = Number(req.params.pollId);
    const pollRows = await db
      .select()
      .from(polls)
      .where(and(eq(polls.id, pollId), eq(polls.sessionId, auth.session.id)))
      .limit(1);

    if (pollRows.length === 0) {
      res.status(404).json({ error: 'Poll not found.' });
      return;
    }
    const poll = pollRows[0];
    if (poll.status !== 'active') {
      res.status(409).json({ error: 'This poll is no longer accepting votes.' });
      return;
    }

    if (poll.pollType === 'wordcloud') {
      res.status(400).json({ error: 'Use the word cloud submission endpoint for this poll.' });
      return;
    }

    const existingVotes = await db
      .select()
      .from(pollResponses)
      .where(
        and(
          eq(pollResponses.pollId, pollId),
          eq(pollResponses.participantId, auth.participant.id),
        ),
      );

    if (existingVotes.length > 0 && !auth.session.allowVoteChange) {
      res.status(409).json({ error: 'You have already submitted your vote for this poll.' });
      return;
    }

    const { optionIds } = req.body as { optionIds?: number[] };
    const cleanOptionIds = Array.isArray(optionIds)
      ? Array.from(new Set(optionIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)))
      : [];

    if (cleanOptionIds.length === 0) {
      res.status(400).json({ error: 'Select at least one option.' });
      return;
    }
    if (poll.pollType === 'single' && cleanOptionIds.length > 1) {
      res.status(400).json({ error: 'This is a single-choice poll.' });
      return;
    }

    const validOpts = await db
      .select({ id: pollOptions.id })
      .from(pollOptions)
      .where(eq(pollOptions.pollId, pollId));
    const validOptSet = new Set(validOpts.map((o) => o.id));

    for (const optId of cleanOptionIds) {
      if (!validOptSet.has(optId)) {
        res.status(400).json({ error: 'Invalid poll option selected.' });
        return;
      }
    }

    await db.transaction(async (tx) => {
      if (existingVotes.length > 0) {
        await tx
          .delete(pollResponses)
          .where(
            and(
              eq(pollResponses.pollId, pollId),
              eq(pollResponses.participantId, auth.participant.id),
            ),
          );
      }
      await tx.insert(pollResponses).values(
        cleanOptionIds.map((optId) => ({
          pollId,
          participantId: auth.participant.id,
          selectedOptionId: optId,
        })),
      );
    });

    broadcastSessionUpdate(auth.session.sessionCode, 'poll:voted');
    const snapshot = await getParticipantSnapshot(auth.session.sessionCode, token);
    res.json(snapshot);
  } catch (error) {
    console.error('Poll vote error:', error);
    res.status(500).json({ error: 'Failed to submit vote.' });
  }
});

app.post('/api/sessions/:code/polls/:pollId/words', async (req, res) => {
  try {
    const token = req.headers['x-participant-token'] as string | undefined;
    if (!token) {
      res.status(401).json({ error: 'Missing participant token.' });
      return;
    }
    const auth = await verifyParticipantByToken(req.params.code, token);
    if (!auth) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    if (auth.participant.isBlocked) {
      setBlockedCookie(res, auth.session.sessionCode, auth.participant.id);
      res.status(403).json({
        blocked: true,
        error: auth.participant.blockedReason || 'You are blocked from this session.',
      });
      return;
    }
    if (auth.session.status === 'paused') {
      res.status(409).json({ error: 'Session is currently paused by the host.' });
      return;
    }
    if (auth.session.status !== 'active') {
      res.status(403).json({ error: 'Word clouds are only open during active sessions.' });
      return;
    }

    const pollId = Number(req.params.pollId);
    const pollRows = await db
      .select()
      .from(polls)
      .where(and(eq(polls.id, pollId), eq(polls.sessionId, auth.session.id)))
      .limit(1);
    if (pollRows.length === 0 || pollRows[0].pollType !== 'wordcloud') {
      res.status(404).json({ error: 'Word cloud poll not found.' });
      return;
    }
    if (pollRows[0].status !== 'active') {
      res.status(409).json({ error: 'This word cloud poll is no longer accepting submissions.' });
      return;
    }

    const { words } = req.body as { words?: string[] };
    const cleanWords = Array.isArray(words)
      ? Array.from(
          new Set(
            words
              .map((w) => String(w || '').trim().toLowerCase().slice(0, 40))
              .filter((w) => w.length > 0),
          ),
        ).slice(0, 3)
      : [];

    if (cleanWords.length === 0) {
      res.status(400).json({ error: 'Enter 1 to 3 words or short phrases.' });
      return;
    }

    for (const w of cleanWords) {
      const mod = checkAbusiveLanguage(w);
      if (mod.flagged) {
        res.status(400).json({ error: 'Please keep word cloud entries respectful and appropriate.' });
        return;
      }
    }

    await db.transaction(async (tx) => {
      await tx
        .delete(pollWordResponses)
        .where(
          and(
            eq(pollWordResponses.pollId, pollId),
            eq(pollWordResponses.participantId, auth.participant.id),
          ),
        );
      await tx.insert(pollWordResponses).values(
        cleanWords.map((wordText) => ({
          pollId,
          participantId: auth.participant.id,
          wordText,
        })),
      );
    });

    broadcastSessionUpdate(auth.session.sessionCode, 'poll:voted');
    const snapshot = await getParticipantSnapshot(auth.session.sessionCode, token);
    res.json(snapshot);
  } catch (error) {
    console.error('Word cloud submit error:', error);
    res.status(500).json({ error: 'Failed to submit words.' });
  }
});

app.post('/api/sessions/:code/questions', async (req, res) => {
  try {
    const token = req.headers['x-participant-token'] as string | undefined;
    if (!token) {
      res.status(401).json({ error: 'Missing participant token.' });
      return;
    }
    const auth = await verifyParticipantByToken(req.params.code, token);
    if (!auth) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }

    if (auth.participant.isBlocked) {
      res.status(403).json({
        blocked: true,
        error:
          auth.participant.blockedReason ||
          'You have been removed and blocked from this session.',
      });
      return;
    }

    if (auth.session.status === 'paused') {
      res.status(409).json({ error: 'Session is currently paused by the host.' });
      return;
    }
    if (auth.session.status !== 'active') {
      res
        .status(403)
        .json({ error: 'Questions can only be submitted while the session is active.' });
      return;
    }

    if (!checkQuestionRateLimit(auth.participant.id)) {
      res.status(429).json({ error: 'Too many questions submitted. Please wait a minute.' });
      return;
    }

    const { questionText, questionType = 'text', mcqOptions } = req.body as {
      questionText?: string;
      questionType?: QuestionType;
      mcqOptions?: string[];
    };

    if (!questionText || typeof questionText !== 'string' || questionText.trim().length < 3) {
      res.status(400).json({ error: 'Please enter a question (at least 3 characters).' });
      return;
    }

    const isMcq = questionType === 'mcq';
    let cleanMcqOptions: string[] = [];
    if (isMcq) {
      cleanMcqOptions = Array.isArray(mcqOptions)
        ? Array.from(new Set(mcqOptions.map((o) => String(o).trim()).filter(Boolean)))
        : [];
      if (cleanMcqOptions.length < 2 || cleanMcqOptions.length > 6) {
        res.status(400).json({ error: 'Add between 2 and 6 distinct options for a multiple-choice question.' });
        return;
      }
    }

    const textToScreen = [questionText, ...cleanMcqOptions].join(' ');
    let modResult = checkAbusiveLanguage(textToScreen);
    let modFlagged = modResult.flagged;
    let modReason = modResult.reason || 'Abusive language detected';

    // Optional AI context-aware moderation verification when enabled on session
    if (auth.session.aiModerationEnabled) {
      const aiCheck = await verifyMessageWithAiModeration(textToScreen);
      if (aiCheck) {
        modFlagged = aiCheck.abusive;
        if (aiCheck.abusive) modReason = aiCheck.reason;
      }
    }

    if (modFlagged) {
      const inserted = await db
        .insert(questions)
        .values({
          sessionId: auth.session.id,
          participantId: auth.participant.id,
          questionText: questionText.trim().slice(0, 500),
          questionType: isMcq ? 'mcq' : 'text',
          mcqOptionsJson: isMcq ? JSON.stringify(cleanMcqOptions) : null,
          status: 'rejected',
          isAutoFlagged: true,
          flaggedReason: modReason,
        })
        .returning();

      const strikeOutcome = await applyStrikeToParticipant({
        sessionId: auth.session.id,
        sessionCode: auth.session.sessionCode,
        participantId: auth.participant.id,
        questionId: inserted[0].id,
        reporterKey: 'system',
        reason: modReason,
      });

      if (strikeOutcome.isBlocked) {
        setBlockedCookie(res, auth.session.sessionCode, auth.participant.id);
      }

      const snapshot = await getParticipantSnapshot(auth.session.sessionCode, token);
      const remaining = Math.max(0, MAX_STRIKES - strikeOutcome.strikes);

      res.status(403).json({
        flagged: true,
        blocked: strikeOutcome.isBlocked,
        strikes: strikeOutcome.strikes,
        maxStrikes: MAX_STRIKES,
        error: strikeOutcome.isBlocked
          ? `Report ${strikeOutcome.strikes}/${MAX_STRIKES}: Abusive language detected. You have been automatically removed and blocked from this session.`
          : `Report ${strikeOutcome.strikes}/${MAX_STRIKES}: Abusive language detected and your message was blocked. ${remaining} more ${remaining === 1 ? 'report' : 'reports'} will automatically remove you from this session.`,
        snapshot,
      });
      return;
    }

    const initialStatus: QuestionStatus = auth.session.qaModeration ? 'pending' : 'approved';
    const created = await db
      .insert(questions)
      .values({
        sessionId: auth.session.id,
        participantId: auth.participant.id,
        questionText: questionText.trim().slice(0, 500),
        questionType: isMcq ? 'mcq' : 'text',
        mcqOptionsJson: isMcq ? JSON.stringify(cleanMcqOptions) : null,
        status: initialStatus,
      })
      .returning();

    if (initialStatus === 'approved') {
      broadcastSessionUpdate(auth.session.sessionCode, 'question:submitted', {
        newQuestionId: created[0].id,
        questionText: created[0].questionText,
        questionType: created[0].questionType,
        authorLabel: auth.participant.displayName?.trim() || 'Anonymous',
      });
    } else {
      broadcastSessionUpdate(auth.session.sessionCode, 'question:pending');
    }

    const snapshot = await getParticipantSnapshot(auth.session.sessionCode, token);
    res.status(201).json(snapshot);
  } catch (error) {
    console.error('Submit question error:', error);
    res.status(500).json({ error: 'Failed to submit question.' });
  }
});

app.post('/api/sessions/:code/questions/:questionId/mcq-vote', async (req, res) => {
  try {
    const token = req.headers['x-participant-token'] as string | undefined;
    if (!token) {
      res.status(401).json({ error: 'Missing participant token.' });
      return;
    }
    const auth = await verifyParticipantByToken(req.params.code, token);
    if (!auth) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    if (auth.participant.isBlocked) {
      res.status(403).json({
        error: auth.participant.blockedReason || 'You are blocked from this session.',
      });
      return;
    }
    if (auth.session.status !== 'active') {
      res.status(403).json({ error: 'Voting is only available while the session is active.' });
      return;
    }

    const questionId = Number(req.params.questionId);
    const { option } = req.body as { option?: string };
    const qRows = await db
      .select()
      .from(questions)
      .where(and(eq(questions.id, questionId), eq(questions.sessionId, auth.session.id)))
      .limit(1);

    if (qRows.length === 0 || qRows[0].questionType !== 'mcq' || !qRows[0].mcqOptionsJson) {
      res.status(404).json({ error: 'Multiple-choice question not found.' });
      return;
    }
    const options = JSON.parse(qRows[0].mcqOptionsJson) as string[];
    const cleanOption = String(option || '').trim();
    if (!options.includes(cleanOption)) {
      res.status(400).json({ error: 'Invalid option selected.' });
      return;
    }

    await db
      .insert(questionMcqVotes)
      .values({
        questionId,
        participantId: auth.participant.id,
        selectedOption: cleanOption,
      })
      .onConflictDoUpdate({
        target: [questionMcqVotes.questionId, questionMcqVotes.participantId],
        set: { selectedOption: cleanOption },
      });

    broadcastSessionUpdate(auth.session.sessionCode, 'question:mcq_voted');
    const snapshot = await getParticipantSnapshot(auth.session.sessionCode, token);
    res.json(snapshot);
  } catch (error) {
    console.error('Question MCQ vote error:', error);
    res.status(500).json({ error: 'Failed to record vote.' });
  }
});

app.post('/api/sessions/:code/questions/:questionId/report', async (req, res) => {
  try {
    const token = req.headers['x-participant-token'] as string | undefined;
    if (!token) {
      res.status(401).json({ error: 'Missing participant token.' });
      return;
    }
    const auth = await verifyParticipantByToken(req.params.code, token);
    if (!auth) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    if (auth.participant.isBlocked) {
      res.status(403).json({
        error: auth.participant.blockedReason || 'You are blocked from this session.',
      });
      return;
    }
    if (auth.session.status === 'ended') {
      res.status(410).json({
        sessionEnded: true,
        sessionTitle: auth.session.title,
        error: 'This session has ended. You have been automatically logged out.',
      });
      return;
    }
    if (auth.session.status !== 'active') {
      res.status(409).json({ error: 'Reports can only be submitted while the session is active.' });
      return;
    }
    if (!checkRateLimit('report', String(auth.participant.id), 10, 60_000)) {
      res.status(429).json({ error: 'Too many reports submitted. Please wait a minute.' });
      return;
    }

    const questionId = Number(req.params.questionId);
    const { reason = 'Abusive or inappropriate language' } = req.body as { reason?: string };

    const qRows = await db
      .select()
      .from(questions)
      .where(and(eq(questions.id, questionId), eq(questions.sessionId, auth.session.id)))
      .limit(1);

    if (qRows.length === 0) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    const q = qRows[0];

    if (q.participantId === auth.participant.id) {
      res.status(400).json({ error: 'You cannot report your own question.' });
      return;
    }

    const outcome = await applyStrikeToParticipant({
      sessionId: auth.session.id,
      sessionCode: auth.session.sessionCode,
      participantId: q.participantId,
      questionId: q.id,
      reporterKey: `participant:${auth.participant.id}`,
      reason: String(reason).trim().slice(0, 200) || 'Inappropriate language',
    });

    if (outcome.alreadyReported) {
      res.status(409).json({ error: 'You have already reported this question.' });
      return;
    }

    const snapshot = await getParticipantSnapshot(auth.session.sessionCode, token);
    res.json({
      snapshot,
      reportOutcome: outcome,
    });
  } catch (error) {
    console.error('Participant report question error:', error);
    res.status(500).json({ error: 'Failed to submit report.' });
  }
});

app.patch('/api/sessions/:code/questions/:questionId', async (req, res) => {
  try {
    const token = req.headers['x-participant-token'] as string | undefined;
    if (!token) {
      res.status(401).json({ error: 'Missing participant token.' });
      return;
    }
    const auth = await verifyParticipantByToken(req.params.code, token);
    if (!auth) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    if (auth.participant.isBlocked) {
      res.status(403).json({
        error: auth.participant.blockedReason || 'You are blocked from this session.',
      });
      return;
    }
    if (auth.session.status === 'ended') {
      res.status(410).json({
        sessionEnded: true,
        sessionTitle: auth.session.title,
        error: 'This session has ended. You have been automatically logged out.',
      });
      return;
    }
    if (auth.session.status !== 'active') {
      res.status(409).json({ error: 'Questions can only be edited while the session is active.' });
      return;
    }

    const questionId = Number(req.params.questionId);
    const { questionText } = req.body as { questionText?: string };
    if (!questionText || typeof questionText !== 'string' || questionText.trim().length < 3) {
      res.status(400).json({ error: 'Question must be at least 3 characters.' });
      return;
    }

    const qRows = await db
      .select()
      .from(questions)
      .where(and(eq(questions.id, questionId), eq(questions.sessionId, auth.session.id)))
      .limit(1);
    if (qRows.length === 0) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    const q = qRows[0];
    if (q.participantId !== auth.participant.id) {
      res.status(403).json({ error: 'You can only edit your own questions.' });
      return;
    }
    if (q.status === 'answered' || q.status === 'rejected' || q.reportCount > 0) {
      res.status(409).json({ error: 'This question can no longer be edited.' });
      return;
    }

    const modResult = checkAbusiveLanguage(questionText.trim());
    if (modResult.flagged) {
      res.status(400).json({
        error: 'Edit rejected: abusive or inappropriate language detected.',
      });
      return;
    }

    await db
      .update(questions)
      .set({ questionText: questionText.trim().slice(0, 500) })
      .where(eq(questions.id, questionId));

    broadcastSessionUpdate(auth.session.sessionCode, 'question:edited');
    const snapshot = await getParticipantSnapshot(auth.session.sessionCode, token);
    res.json(snapshot);
  } catch (error) {
    console.error('Participant edit question error:', error);
    res.status(500).json({ error: 'Failed to update question.' });
  }
});

app.delete('/api/sessions/:code/questions/:questionId', async (req, res) => {
  try {
    const token = req.headers['x-participant-token'] as string | undefined;
    if (!token) {
      res.status(401).json({ error: 'Missing participant token.' });
      return;
    }
    const auth = await verifyParticipantByToken(req.params.code, token);
    if (!auth) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    if (auth.participant.isBlocked) {
      res.status(403).json({
        error: auth.participant.blockedReason || 'You are blocked from this session.',
      });
      return;
    }
    if (auth.session.status === 'ended') {
      res.status(410).json({
        sessionEnded: true,
        sessionTitle: auth.session.title,
        error: 'This session has ended. You have been automatically logged out.',
      });
      return;
    }
    if (auth.session.status !== 'active') {
      res.status(409).json({ error: 'Questions can only be deleted while the session is active.' });
      return;
    }

    const questionId = Number(req.params.questionId);
    const qRows = await db
      .select()
      .from(questions)
      .where(and(eq(questions.id, questionId), eq(questions.sessionId, auth.session.id)))
      .limit(1);
    if (qRows.length === 0) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    const q = qRows[0];
    if (q.participantId !== auth.participant.id) {
      res.status(403).json({ error: 'You can only delete your own questions.' });
      return;
    }
    if (q.status === 'answered' || q.isAutoFlagged || q.reportCount > 0) {
      res.status(409).json({ error: 'This question can no longer be deleted.' });
      return;
    }

    await db.delete(questions).where(eq(questions.id, questionId));
    broadcastSessionUpdate(auth.session.sessionCode, 'question:deleted');
    const snapshot = await getParticipantSnapshot(auth.session.sessionCode, token);
    res.json(snapshot);
  } catch (error) {
    console.error('Participant delete question error:', error);
    res.status(500).json({ error: 'Failed to delete question.' });
  }
});

app.post('/api/sessions/:code/questions/:questionId/upvote', async (req, res) => {
  try {
    const token = req.headers['x-participant-token'] as string | undefined;
    if (!token) {
      res.status(401).json({ error: 'Missing participant token.' });
      return;
    }
    const auth = await verifyParticipantByToken(req.params.code, token);
    if (!auth) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    if (auth.participant.isBlocked) {
      res.status(403).json({
        error: auth.participant.blockedReason || 'You are blocked from this session.',
      });
      return;
    }
    if (auth.session.status !== 'active') {
      res.status(403).json({ error: 'Upvoting is only available while the session is active.' });
      return;
    }

    const questionId = Number(req.params.questionId);
    const qRows = await db
      .select()
      .from(questions)
      .where(and(eq(questions.id, questionId), eq(questions.sessionId, auth.session.id)))
      .limit(1);

    if (qRows.length === 0) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }

    const existing = await db
      .select()
      .from(questionUpvotes)
      .where(
        and(
          eq(questionUpvotes.questionId, questionId),
          eq(questionUpvotes.participantId, auth.participant.id),
        ),
      )
      .limit(1);

    if (existing.length > 0) {
      await db.delete(questionUpvotes).where(eq(questionUpvotes.id, existing[0].id));
      await db
        .update(questions)
        .set({ upvotes: sql`GREATEST(${questions.upvotes} - 1, 0)` })
        .where(eq(questions.id, questionId));
    } else {
      await db.insert(questionUpvotes).values({
        questionId,
        participantId: auth.participant.id,
      });
      await db
        .update(questions)
        .set({ upvotes: sql`${questions.upvotes} + 1` })
        .where(eq(questions.id, questionId));
    }

    broadcastSessionUpdate(auth.session.sessionCode, 'question:upvoted');
    const snapshot = await getParticipantSnapshot(auth.session.sessionCode, token);
    res.json(snapshot);
  } catch (error) {
    console.error('Upvote question error:', error);
    res.status(500).json({ error: 'Failed to update upvote.' });
  }
});

app.post('/api/sessions/:code/quizzes/:quizId/answer', async (req, res) => {
  try {
    const token = req.headers['x-participant-token'] as string | undefined;
    if (!token) {
      res.status(401).json({ error: 'Missing participant token.' });
      return;
    }
    const auth = await verifyParticipantByToken(req.params.code, token);
    if (!auth) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    if (auth.participant.isBlocked) {
      res.status(403).json({
        error: auth.participant.blockedReason || 'You are blocked from this session.',
      });
      return;
    }
    if (auth.session.status !== 'active') {
      res.status(403).json({ error: 'Quiz submissions require an active session.' });
      return;
    }

    const quizId = Number(req.params.quizId);
    const { quizQuestionId, selectedAnswer } = req.body as {
      quizQuestionId?: number;
      selectedAnswer?: string;
    };

    const qzRows = await db
      .select()
      .from(quizzes)
      .where(and(eq(quizzes.id, quizId), eq(quizzes.sessionId, auth.session.id)))
      .limit(1);

    if (qzRows.length === 0 || qzRows[0].status !== 'active') {
      res.status(409).json({ error: 'This quiz is not currently active.' });
      return;
    }

    const quiz = qzRows[0];
    const allQuizQuestions = await db
      .select()
      .from(quizQuestions)
      .where(eq(quizQuestions.quizId, quizId))
      .orderBy(quizQuestions.sortOrder, quizQuestions.id);

    const qqIdx = allQuizQuestions.findIndex((item) => item.id === Number(quizQuestionId));
    if (qqIdx === -1) {
      res.status(404).json({ error: 'Quiz question not found.' });
      return;
    }

    const qq = allQuizQuestions[qqIdx];

    if (quiz.isHostPaced && qqIdx !== quiz.currentQuestionIndex) {
      res.status(409).json({ error: 'Only the current host-paced question is open for answers.' });
      return;
    }

    const effectiveLimit =
      qq.timeLimitSeconds && qq.timeLimitSeconds > 0
        ? qq.timeLimitSeconds
        : quiz.timeLimitSeconds > 0
          ? quiz.timeLimitSeconds
          : 0;

    let elapsedSeconds = 0;
    if (quiz.isHostPaced && quiz.questionStartedAt) {
      elapsedSeconds = Math.max(0, (Date.now() - quiz.questionStartedAt.getTime()) / 1000);
      if (effectiveLimit > 0 && elapsedSeconds > effectiveLimit + 1.5) {
        res.status(409).json({ error: 'Time is up for this question!' });
        return;
      }
    }

    const cleanAnswer = String(selectedAnswer || '').trim();
    const existing = await db
      .select()
      .from(quizResponses)
      .where(
        and(
          eq(quizResponses.quizQuestionId, qq.id),
          eq(quizResponses.participantId, auth.participant.id),
        ),
      )
      .limit(1);

    if (existing.length > 0) {
      res.status(409).json({ error: 'You already answered this quiz question.' });
      return;
    }

    let awardedScore = 0;
    if (cleanAnswer === qq.correctAnswer) {
      if (effectiveLimit > 0 && quiz.isHostPaced && quiz.questionStartedAt) {
        const clampedElapsed = Math.min(elapsedSeconds, effectiveLimit);
        const speedBonusRatio = Math.max(0, 1 - clampedElapsed / effectiveLimit);
        awardedScore = Math.round(qq.points * (1 + 0.5 * speedBonusRatio));
      } else {
        awardedScore = qq.points;
      }
    }

    await db.insert(quizResponses).values({
      quizQuestionId: qq.id,
      participantId: auth.participant.id,
      selectedAnswer: cleanAnswer,
      score: awardedScore,
    });

    broadcastSessionUpdate(auth.session.sessionCode, 'quiz:answered');
    const snapshot = await getParticipantSnapshot(auth.session.sessionCode, token);
    res.json(snapshot);
  } catch (error) {
    console.error('Quiz answer error:', error);
    res.status(500).json({ error: 'Failed to submit quiz answer.' });
  }
});

app.post('/api/sessions/:code/reactions', async (req, res) => {
  try {
    const token = req.headers['x-participant-token'] as string | undefined;
    if (!token) {
      res.status(401).json({ error: 'Missing participant token.' });
      return;
    }
    const auth = await verifyParticipantByToken(req.params.code, token);
    if (!auth) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    if (auth.participant.isBlocked) {
      res.status(403).json({
        error: auth.participant.blockedReason || 'You are blocked from this session.',
      });
      return;
    }
    if (auth.session.status !== 'active') {
      res.status(403).json({ error: 'Reactions are only available during active sessions.' });
      return;
    }
    if (!checkRateLimit('reaction', String(auth.participant.id), 20, 60_000)) {
      res.status(429).json({ error: 'Easy! Slow down on reactions for a moment.' });
      return;
    }

    const { emoji } = req.body as { emoji?: ReactionEmoji };
    if (
      emoji !== 'clap' &&
      emoji !== 'thumbsup' &&
      emoji !== 'heart' &&
      emoji !== 'fire' &&
      emoji !== 'confused'
    ) {
      res.status(400).json({ error: 'Invalid reaction.' });
      return;
    }

    await db.insert(reactionEvents).values({
      sessionId: auth.session.id,
      participantId: auth.participant.id,
      emoji,
    });

    broadcastSessionUpdate(auth.session.sessionCode, 'reaction:sent', {
      emoji,
      skipSnapshot: true,
    });
    res.json({ sent: true, emoji });
  } catch (error) {
    console.error('Reaction error:', error);
    res.status(500).json({ error: 'Failed to send reaction.' });
  }
});

app.post('/api/sessions/:code/pace', async (req, res) => {
  try {
    const token = req.headers['x-participant-token'] as string | undefined;
    if (!token) {
      res.status(401).json({ error: 'Missing participant token.' });
      return;
    }
    const auth = await verifyParticipantByToken(req.params.code, token);
    if (!auth) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    if (auth.participant.isBlocked) {
      res.status(403).json({
        error: auth.participant.blockedReason || 'You are blocked from this session.',
      });
      return;
    }
    if (auth.session.status !== 'active') {
      res.status(403).json({ error: 'Pace check is only open during active sessions.' });
      return;
    }

    const { signal } = req.body as { signal?: PaceSignal | null };
    if (
      signal !== null &&
      signal !== undefined &&
      !['clear', 'fast', 'example', 'great'].includes(signal)
    ) {
      res.status(400).json({ error: 'Invalid pace signal.' });
      return;
    }

    await db
      .update(participants)
      .set({ paceSignal: signal ?? null })
      .where(eq(participants.id, auth.participant.id));

    broadcastSessionUpdate(auth.session.sessionCode, 'pace:updated');
    const snapshot = await getParticipantSnapshot(auth.session.sessionCode, token);
    res.json(snapshot);
  } catch (error) {
    console.error('Pace signal error:', error);
    res.status(500).json({ error: 'Failed to update pace signal.' });
  }
});

app.post('/api/sessions/:code/feedback', async (req, res) => {
  try {
    const token = req.headers['x-participant-token'] as string | undefined;
    if (!token) {
      res.status(401).json({ error: 'Missing participant token.' });
      return;
    }
    const auth = await verifyParticipantByToken(req.params.code, token);
    if (!auth) {
      res.status(404).json({ error: 'Participant not found.' });
      return;
    }
    if (auth.participant.isBlocked) {
      res.status(403).json({
        error: auth.participant.blockedReason || 'You are blocked from this session.',
      });
      return;
    }
    if (auth.session.status === 'ended') {
      const endedMs = auth.session.endedAt ? auth.session.endedAt.getTime() : 0;
      const withinGraceWindow = endedMs > 0 && Date.now() - endedMs <= 15 * 60_000;
      if (!withinGraceWindow) {
        res.status(410).json({
          sessionEnded: true,
          sessionTitle: auth.session.title,
          error: 'The post-session feedback window has closed.',
        });
        return;
      }
    }

    const { rating, comment = '' } = req.body as { rating?: number; comment?: string };
    const cleanRating = Number(rating);
    if (!Number.isInteger(cleanRating) || cleanRating < 1 || cleanRating > 5) {
      res.status(400).json({ error: 'Rating must be between 1 and 5.' });
      return;
    }

    const cleanComment = typeof comment === 'string' ? comment.trim().slice(0, 600) : '';
    if (cleanComment) {
      const modCheck = checkAbusiveLanguage(cleanComment);
      if (modCheck.flagged) {
        res.status(400).json({
          error: 'Please keep feedback respectful and free of inappropriate language.',
        });
        return;
      }
    }

    await db
      .insert(sessionFeedback)
      .values({
        sessionId: auth.session.id,
        participantId: auth.participant.id,
        rating: cleanRating,
        comment: cleanComment,
      })
      .onConflictDoUpdate({
        target: [sessionFeedback.sessionId, sessionFeedback.participantId],
        set: { rating: cleanRating, comment: cleanComment },
      });

    broadcastSessionUpdate(auth.session.sessionCode, 'feedback:submitted');
    if (auth.session.status === 'ended') {
      res.json({ saved: true, sessionEnded: true });
      return;
    }
    const snapshot = await getParticipantSnapshot(auth.session.sessionCode, token);
    res.json(snapshot);
  } catch (error) {
    console.error('Feedback error:', error);
    res.status(500).json({ error: 'Failed to submit feedback.' });
  }
});

// Clean JSON 404 for unknown API endpoints
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ---------------- VITE / STATIC SERVING ----------------

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`Livsy server listening on http://0.0.0.0:${port}`);
  });
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === __filename;

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
