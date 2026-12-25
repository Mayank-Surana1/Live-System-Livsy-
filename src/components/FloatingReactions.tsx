import { useEffect, useState } from 'react';
import type { ReactionCounts, ReactionEmoji } from '../types';

export const REACTION_META: Array<{
  key: ReactionEmoji;
  emoji: string;
  label: string;
}> = [
  { key: 'clap', emoji: '👏', label: 'Applause' },
  { key: 'thumbsup', emoji: '👍', label: 'Agree' },
  { key: 'heart', emoji: '❤️', label: 'Love' },
  { key: 'fire', emoji: '🔥', label: 'Insightful' },
  { key: 'confused', emoji: '🤔', label: 'Confused' },
];

export const REACTION_CHAR_MAP: Record<ReactionEmoji, string> = {
  clap: '👏',
  thumbsup: '👍',
  heart: '❤️',
  fire: '🔥',
  confused: '🤔',
};

interface FloatingItem {
  id: number;
  emoji: string;
  leftPct: number;
  durationMs: number;
}

interface FloatingReactionsOverlayProps {
  latestBurst: { id: number; emoji: ReactionEmoji } | null;
}

export function FloatingReactionsOverlay({ latestBurst }: FloatingReactionsOverlayProps) {
  const [items, setItems] = useState<FloatingItem[]>([]);

  useEffect(() => {
    if (!latestBurst) return;
    const item: FloatingItem = {
      id: latestBurst.id,
      emoji: REACTION_CHAR_MAP[latestBurst.emoji],
      leftPct: 12 + Math.random() * 76,
      durationMs: 2400 + Math.round(Math.random() * 900),
    };
    setItems((prev) => [...prev.slice(-24), item]);
    const timer = window.setTimeout(() => {
      setItems((prev) => prev.filter((x) => x.id !== item.id));
    }, item.durationMs + 200);
    return () => window.clearTimeout(timer);
  }, [latestBurst]);

  if (items.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed inset-0 overflow-hidden z-20"
      aria-hidden="true"
    >
      {items.map((item) => (
        <span
          key={item.id}
          style={{
            left: `${item.leftPct}%`,
            animationDuration: `${item.durationMs}ms`,
          }}
          className="absolute bottom-8 text-4xl sm:text-5xl animate-emoji-float select-none"
        >
          {item.emoji}
        </span>
      ))}
    </div>
  );
}

interface ReactionBarProps {
  onSend: (emoji: ReactionEmoji) => void;
  disabled?: boolean;
  counts?: ReactionCounts;
}

export function ReactionBar({ onSend, disabled, counts }: ReactionBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {REACTION_META.map((item) => (
        <button
          key={item.key}
          type="button"
          disabled={disabled}
          onClick={() => onSend(item.key)}
          title={item.label}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#E2DDD3] bg-[#FFFEFB] hover:bg-teal-50 hover:border-teal-300 active:scale-95 transition-all text-sm cursor-pointer disabled:opacity-50"
        >
          <span className="text-base leading-none">{item.emoji}</span>
          {counts && counts[item.key] > 0 && (
            <span className="text-xs font-mono-tabular font-semibold text-stone-600">
              {counts[item.key]}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

interface ReactionTallyRowProps {
  reactions: ReactionCounts;
}

export function ReactionTallyRow({ reactions }: ReactionTallyRowProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      {REACTION_META.map((item) => (
        <div
          key={item.key}
          className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[#E2DDD3] bg-[#F8F6F1] text-sm"
        >
          <span className="text-base leading-none">{item.emoji}</span>
          <span className="text-xs text-stone-500 hidden sm:inline">{item.label}</span>
          <span className="font-mono-tabular font-bold text-stone-900">
            {reactions[item.key]}
          </span>
        </div>
      ))}
    </div>
  );
}
