import { CheckCircle2, Crown, UserMinus } from 'lucide-react';
import type { MultiplayerNotice } from '../../hooks/useMultiplayer';

export function classifyNoticeTone(text: string): 'host' | 'finish' | 'leave' {
  const lower = text.toLowerCase();
  if (lower.includes('is now the host')) return 'host';
  if (lower.includes('finished')) return 'finish';
  return 'leave';
}

interface MultiplayerToastStackProps {
  notices: readonly MultiplayerNotice[];
}

export function MultiplayerToastStack({ notices }: MultiplayerToastStackProps) {
  if (notices.length === 0) return null;

  return (
    <div
      className="pointer-events-none absolute left-1/2 top-3 z-50 flex w-max max-w-[calc(100%-24px)] -translate-x-1/2 flex-col items-center gap-1.5"
      aria-live="polite"
      aria-atomic="false"
    >
      {notices.map((item) => {
        const tone = classifyNoticeTone(item.text);
        const toneClasses =
          tone === 'finish'
            ? 'border-[var(--success)]/55 bg-[var(--success-soft)] text-[var(--success)]'
            : tone === 'host'
              ? 'border-[var(--hint)]/55 bg-[var(--hint-soft)] text-[var(--hint)]'
              : 'border-[var(--accent)]/45 bg-[var(--accent-soft)] text-[var(--accent)]';

        return (
          <div
            key={item.id}
            role="status"
            className={`animate-toast-pop inline-flex max-w-full items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold shadow-md sm:text-[13px] ${toneClasses}`}
          >
            {tone === 'finish' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : tone === 'host' ? (
              <Crown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <UserMinus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">{item.text}</span>
          </div>
        );
      })}
    </div>
  );
}
