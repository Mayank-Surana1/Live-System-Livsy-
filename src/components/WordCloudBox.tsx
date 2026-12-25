import type { WordCloudEntry } from '../types';

interface WordCloudBoxProps {
  entries: WordCloudEntry[];
  emptyMessage?: string;
  size?: 'compact' | 'large';
}

const WORD_PALETTE = [
  'text-teal-800',
  'text-stone-900',
  'text-teal-700',
  'text-amber-800',
  'text-cyan-800',
  'text-emerald-800',
];

export function WordCloudBox({
  entries,
  emptyMessage = 'No words submitted yet. Words appear live as participants respond.',
  size = 'compact',
}: WordCloudBoxProps) {
  if (!entries || entries.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#D4CEC3] bg-[#F7F4EE] px-4 py-8 text-center text-sm text-stone-500">
        {emptyMessage}
      </div>
    );
  }

  const maxCount = Math.max(...entries.map((e) => e.count), 1);
  const minCount = Math.min(...entries.map((e) => e.count), 1);
  const span = Math.max(maxCount - minCount, 1);

  return (
    <div
      className={`rounded-xl border border-[#E2DDD3] bg-[#F8F6F1] flex flex-wrap items-center justify-center ${
        size === 'large' ? 'gap-x-6 gap-y-4 p-8 min-h-[260px]' : 'gap-x-3.5 gap-y-2.5 p-5 min-h-[140px]'
      }`}
    >
      {entries.map((entry, idx) => {
        const ratio = maxCount === minCount ? 0.6 : (entry.count - minCount) / span;
        const fontSize =
          size === 'large'
            ? Math.round(20 + ratio * 38)
            : Math.round(14 + ratio * 22);
        const colorClass = WORD_PALETTE[idx % WORD_PALETTE.length];
        const weight = ratio > 0.65 ? 'font-bold' : ratio > 0.3 ? 'font-semibold' : 'font-medium';
        return (
          <span
            key={entry.word}
            style={{ fontSize: `${fontSize}px`, lineHeight: 1.15 }}
            className={`font-display ${colorClass} ${weight} transition-all duration-300 inline-flex items-baseline gap-1`}
            title={`${entry.word}: ${entry.count} ${entry.count === 1 ? 'entry' : 'entries'}`}
          >
            <span>{entry.word}</span>
            {entry.count > 1 && (
              <span className="text-[11px] font-mono-tabular text-stone-400 align-super">
                {entry.count}
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
}
