import { useEffect, useRef, useState } from 'react';
import { auth } from '../lib/firebase';
import type { ReactionEmoji } from '../types';

export interface SessionSocketEvent {
  type: string;
  eventType?: string;
  sessionCode?: string;
  timestamp?: number;
  newQuestionId?: number;
  questionText?: string;
  questionType?: string;
  authorLabel?: string;
  pinnedQuestionId?: number;
  pollQuestion?: string;
  blockedParticipantId?: number;
  sessionTitle?: string;
  emoji?: ReactionEmoji;
  skipSnapshot?: boolean;
}

interface UseSessionSocketOptions {
  sessionCode?: string;
  role: 'host' | 'participant';
  participantToken?: string | null;
  enabled?: boolean;
  onSync: (event?: SessionSocketEvent) => void;
  onReaction?: (emoji: ReactionEmoji) => void;
}

const IMMEDIATE_EVENTS = new Set([
  'session:ended',
  'session:deleted',
  'question:submitted',
  'poll:created',
  'question:pinned',
  'participant:blocked',
]);

export function useSessionSocket({
  sessionCode,
  role,
  participantToken,
  enabled = true,
  onSync,
  onReaction,
}: UseSessionSocketOptions) {
  const [connected, setConnected] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const onSyncRef = useRef(onSync);
  onSyncRef.current = onSync;
  const onReactionRef = useRef(onReaction);
  onReactionRef.current = onReaction;

  useEffect(() => {
    if (!enabled || !sessionCode) return;
    if (role === 'participant' && !participantToken) return;

    let disposed = false;
    let ws: WebSocket | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;

    const connect = async () => {
      if (disposed) return;

      let authPayload: Record<string, string> = {
        type: 'auth',
        sessionCode: sessionCode.toUpperCase(),
        role,
      };

      if (role === 'host') {
        try {
          const user = auth.currentUser;
          if (!user) return;
          const idToken = await user.getIdToken();
          authPayload = { ...authPayload, authToken: idToken };
        } catch {
          return;
        }
      } else if (participantToken) {
        authPayload = { ...authPayload, participantToken };
      }

      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      // Connect cleanly with no auth tokens in the URL query string
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

      ws.onopen = () => {
        if (disposed || !ws) return;
        ws.send(JSON.stringify(authPayload));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as SessionSocketEvent;
          if (msg.type === 'ws:connected') {
            if (disposed) return;
            const wasReconnect = attempts > 0;
            attempts = 0;
            setConnected(true);
            setReconnecting(false);
            if (wasReconnect) {
              onSyncRef.current();
            }
            return;
          }

          if (msg.type === 'session:invalidate') {
            if (msg.eventType === 'reaction:sent' && msg.emoji) {
              onReactionRef.current?.(msg.emoji);
              if (msg.skipSnapshot) return;
            }
            if (msg.eventType && IMMEDIATE_EVENTS.has(msg.eventType)) {
              if (debounceTimer) {
                clearTimeout(debounceTimer);
                debounceTimer = null;
              }
              onSyncRef.current(msg);
              return;
            }
            // Debounce rapid burst broadcasts (~180ms) to avoid HTTP snapshot storms
            if (debounceTimer) clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
              debounceTimer = null;
              onSyncRef.current(msg);
            }, 180);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setConnected(false);
        setReconnecting(true);
        attempts += 1;
        const delay = Math.min(1000 * Math.pow(1.6, attempts - 1), 10000);
        retryTimer = setTimeout(() => {
          void connect();
        }, delay);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    void connect();

    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (debounceTimer) clearTimeout(debounceTimer);
      ws?.close();
    };
  }, [sessionCode, role, participantToken, enabled]);

  return { connected, reconnecting };
}
