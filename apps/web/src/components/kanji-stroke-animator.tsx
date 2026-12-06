'use client';

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Hash,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';

export interface KanjiStrokeAnimatorProps {
  character: string;
  strokePaths: string[];
  size?: number;
}

interface StrokeStartPoint {
  x: number;
  y: number;
}

const START_POINT_RE = /^\s*[Mm]\s*(-?\d*\.?\d+)(?:[\s,]+|(?=-))(-?\d*\.?\d+)/;
const FALLBACK_STROKE_LENGTH = 260;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function parseStrokeStart(d: string): StrokeStartPoint | null {
  if (!d) return null;
  const match = START_POINT_RE.exec(d);
  if (!match) return null;
  const x = Number.parseFloat(match[1]);
  const y = Number.parseFloat(match[2]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return {
    x: clamp(x, 7, 102),
    y: clamp(y, 7, 102),
  };
}

/**
 * Compute start coordinates for each stroke with tiny collision nudging
 * so dense Kanji stroke numbers stay readable.
 */
function computeStrokeNumberPositions(strokePaths: string[]): Array<StrokeStartPoint | null> {
  const placed: StrokeStartPoint[] = [];
  return strokePaths.map((d) => {
    const raw = parseStrokeStart(d);
    if (!raw) return null;

    let { x, y } = raw;
    for (let attempt = 0; attempt < 6; attempt++) {
      const collides = placed.some((p) => Math.hypot(p.x - x, p.y - y) < 8.5);
      if (!collides) break;
      // Nudge slightly along a deterministic radial pattern
      const angle = (attempt * Math.PI) / 3 - Math.PI / 4;
      x = clamp(raw.x + Math.cos(angle) * 6.5, 7, 102);
      y = clamp(raw.y + Math.sin(angle) * 6.5, 7, 102);
    }

    const finalPt = { x, y };
    placed.push(finalPt);
    return finalPt;
  });
}

function durationForStrokeLength(length: number): number {
  return clamp(Math.round(length * 6.8), 320, 720);
}

export const KanjiStrokeAnimator = memo(function KanjiStrokeAnimator({
  character,
  strokePaths,
  size = 188,
}: KanjiStrokeAnimatorProps) {
  const animScopeId = useId().replace(/:/g, '');
  const keyframeName = `kfStrokeDraw_${animScopeId}`;

  const cleanPaths = useMemo(
    () => (Array.isArray(strokePaths) ? strokePaths.filter((p) => typeof p === 'string' && p.trim().length > 0) : []),
    [strokePaths],
  );
  const totalStrokes = cleanPaths.length;

  const [visibleCount, setVisibleCount] = useState<number>(totalStrokes);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [highlightLatest, setHighlightLatest] = useState<boolean>(false);
  const [showNumbers, setShowNumbers] = useState<boolean>(false);
  const [animNonce, setAnimNonce] = useState<number>(0);
  const [reducedMotion, setReducedMotion] = useState<boolean>(false);
  const [strokeLengths, setStrokeLengths] = useState<number[]>([]);

  const ghostPathRefs = useRef<Array<SVGPathElement | null>>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Respect prefers-reduced-motion: reduce
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(mq.matches);
    sync();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, []);

  // Reset animator cleanly when the Kanji character or its paths change
  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setVisibleCount(totalStrokes);
    setIsPlaying(false);
    setHighlightLatest(false);
    setAnimNonce((n) => n + 1);
  }, [character, totalStrokes]);

  // Measure real SVG stroke path lengths for smooth dasharray/dashoffset animation
  useLayoutEffect(() => {
    ghostPathRefs.current.length = totalStrokes;
    if (totalStrokes === 0) {
      setStrokeLengths((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    const measured = cleanPaths.map((_, idx) => {
      const el = ghostPathRefs.current[idx];
      if (!el || typeof el.getTotalLength !== 'function') {
        return FALLBACK_STROKE_LENGTH;
      }
      try {
        const len = el.getTotalLength();
        return Number.isFinite(len) && len > 0 ? Math.ceil(len) + 2 : FALLBACK_STROKE_LENGTH;
      } catch {
        return FALLBACK_STROKE_LENGTH;
      }
    });
    setStrokeLengths((prev) => {
      if (prev.length === measured.length && prev.every((v, i) => v === measured[i])) {
        return prev;
      }
      return measured;
    });
  }, [cleanPaths, totalStrokes]);

  // Sequential playback loop
  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!isPlaying || totalStrokes === 0) return;

    const currentIdx = Math.max(0, visibleCount - 1);
    const currentLen = strokeLengths[currentIdx] ?? FALLBACK_STROKE_LENGTH;
    const stepDelayMs = reducedMotion ? 520 : durationForStrokeLength(currentLen) + 150;

    if (visibleCount >= totalStrokes) {
      // Allow the final stroke to complete drawing, then pause cleanly
      timerRef.current = setTimeout(() => {
        setIsPlaying(false);
      }, stepDelayMs);
      return () => {
        if (timerRef.current) clearTimeout(timerRef.current);
      };
    }

    timerRef.current = setTimeout(() => {
      setVisibleCount((prev) => Math.min(totalStrokes, prev + 1));
      setHighlightLatest(true);
      setAnimNonce((n) => n + 1);
    }, stepDelayMs);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [isPlaying, visibleCount, totalStrokes, strokeLengths, reducedMotion]);

  const numberPositions = useMemo(
    () => computeStrokeNumberPositions(cleanPaths),
    [cleanPaths],
  );

  const scopedKeyframesCss = useMemo(
    () => `
      @keyframes ${keyframeName} {
        from { stroke-dashoffset: var(--kf-stroke-len, ${FALLBACK_STROKE_LENGTH}); }
        to { stroke-dashoffset: 0; }
      }
      @media (prefers-reduced-motion: reduce) {
        .${keyframeName}-active {
          animation: none !important;
          stroke-dashoffset: 0 !important;
        }
      }
    `,
    [keyframeName],
  );

  const handleTogglePlay = useCallback(() => {
    if (totalStrokes === 0) return;
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    // Start from stroke 1 if currently finished or empty; otherwise advance to next stroke
    if (visibleCount >= totalStrokes || visibleCount <= 0) {
      setVisibleCount(1);
    } else {
      setVisibleCount((prev) => Math.min(totalStrokes, prev + 1));
    }
    setHighlightLatest(true);
    setAnimNonce((n) => n + 1);
    setIsPlaying(true);
  }, [isPlaying, totalStrokes, visibleCount]);

  const handlePrevStroke = useCallback(() => {
    if (totalStrokes === 0) return;
    setIsPlaying(false);
    setVisibleCount((prev) => {
      const next = Math.max(0, prev - 1);
      setHighlightLatest(next > 0);
      return next;
    });
    setAnimNonce((n) => n + 1);
  }, [totalStrokes]);

  const handleNextStroke = useCallback(() => {
    if (totalStrokes === 0) return;
    setIsPlaying(false);
    setVisibleCount((prev) => {
      if (prev >= totalStrokes) return totalStrokes;
      return prev + 1;
    });
    setHighlightLatest(true);
    setAnimNonce((n) => n + 1);
  }, [totalStrokes]);

  const handleReset = useCallback(() => {
    if (totalStrokes === 0) return;
    setIsPlaying(false);
    setVisibleCount(0);
    setHighlightLatest(false);
    setAnimNonce((n) => n + 1);
  }, [totalStrokes]);

  const activeStrokeIndex = highlightLatest && visibleCount > 0 ? visibleCount - 1 : -1;

  // Graceful fallback when strokePaths is empty
  if (totalStrokes === 0) {
    return (
      <div className="flex w-full min-w-0 flex-col items-center gap-2">
        <div
          style={{ maxWidth: `min(100%, ${size}px)` }}
          className="relative flex aspect-square w-full max-w-[220px] items-center justify-center overflow-hidden rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] shadow-[3px_3px_0_#1E293B] dark:border-[#5C5349] dark:bg-[#26221E] dark:shadow-[3px_3px_0_#070605]"
          aria-label={`Chữ Hán ${character}`}
        >
          {/* Faint calligraphy centerlines */}
          <svg
            viewBox="0 0 109 109"
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <line
              x1="54.5"
              y1="0"
              x2="54.5"
              y2="109"
              className="stroke-[#D6CEB8] dark:stroke-[#4A423A]"
              strokeWidth="0.9"
              strokeDasharray="3 3"
            />
            <line
              x1="0"
              y1="54.5"
              x2="109"
              y2="54.5"
              className="stroke-[#D6CEB8] dark:stroke-[#4A423A]"
              strokeWidth="0.9"
              strokeDasharray="3 3"
            />
            <rect
              x="6"
              y="6"
              width="97"
              height="97"
              fill="none"
              className="stroke-[#E7E0CC] dark:stroke-[#36302A]"
              strokeWidth="0.6"
              strokeDasharray="2 3"
            />
          </svg>
          <span
            className="relative z-10 select-none font-extrabold leading-none text-[#1E293B] dark:text-[#F3EFE6]"
            style={{
              fontFamily: 'var(--font-noto-jp), "Noto Sans JP", sans-serif',
              fontSize: `clamp(3.25rem, 22vw, ${Math.round(size * 0.56)}px)`,
            }}
          >
            {character}
          </span>
        </div>
        <span className="text-center text-[11px] font-semibold text-[#57534E] dark:text-[#B5AEA4]">
          Chưa có thứ tự nét KanjiVG
        </span>
      </div>
    );
  }

  return (
    <div className="flex w-full min-w-0 flex-col items-center gap-3">
      {/* Calligraphy Grid Box */}
      <div
        style={{ maxWidth: `min(100%, ${size}px)` }}
        className="relative aspect-square w-full max-w-[220px] overflow-hidden rounded-2xl border-[1.5px] border-[#1E293B] bg-[#FCF9F0] shadow-[3px_3px_0_#1E293B] dark:border-[#5C5349] dark:bg-[#26221E] dark:shadow-[3px_3px_0_#070605]"
      >
        <svg
          viewBox="0 0 109 109"
          role="img"
          aria-label={`Thứ tự nét chữ ${character} — Nét ${visibleCount} trên ${totalStrokes}`}
          className="block h-full w-full"
        >
          <style>{scopedKeyframesCss}</style>

          {/* Subtle calligraphy frame & centerlines */}
          <rect
            x="5.5"
            y="5.5"
            width="98"
            height="98"
            fill="none"
            className="stroke-[#ECE5D2] dark:stroke-[#36302A]"
            strokeWidth="0.7"
            strokeDasharray="2 3"
          />
          <line
            x1="54.5"
            y1="0"
            x2="54.5"
            y2="109"
            className="stroke-[#D6CEB8] dark:stroke-[#4A423A]"
            strokeWidth="0.9"
            strokeDasharray="3 3"
          />
          <line
            x1="0"
            y1="54.5"
            x2="109"
            y2="54.5"
            className="stroke-[#D6CEB8] dark:stroke-[#4A423A]"
            strokeWidth="0.9"
            strokeDasharray="3 3"
          />

          {/* Ghost strokes layer (warm stone #E7E0CC / dark #403932) */}
          <g
            fill="none"
            className="stroke-[#E7E0CC] dark:stroke-[#403932]"
            strokeWidth="4.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {cleanPaths.map((d, idx) => (
              <path
                key={`ghost-${idx}`}
                ref={(el) => {
                  ghostPathRefs.current[idx] = el;
                }}
                d={d}
              />
            ))}
          </g>

          {/* Drawn ink strokes layer */}
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            {cleanPaths.slice(0, visibleCount).map((d, idx) => {
              const isCurrent = idx === activeStrokeIndex;
              const len = strokeLengths[idx] ?? FALLBACK_STROKE_LENGTH;
              const durMs = durationForStrokeLength(len);

              if (isCurrent) {
                return (
                  <path
                    key={`active-${character}-${idx}-${animNonce}`}
                    d={d}
                    strokeWidth="4.5"
                    className={`${keyframeName}-active stroke-[#DC2626] dark:stroke-[#F87171]`}
                    style={
                      reducedMotion
                        ? undefined
                        : ({
                            '--kf-stroke-len': String(len),
                            strokeDasharray: `${len}`,
                            strokeDashoffset: `${len}`,
                            willChange: 'stroke-dashoffset',
                            animation: `${keyframeName} ${durMs}ms cubic-bezier(0.32, 0.08, 0.24, 1) forwards`,
                          } as React.CSSProperties)
                    }
                  />
                );
              }

              return (
                <path
                  key={`ink-${idx}`}
                  d={d}
                  strokeWidth="4.2"
                  className="stroke-[#1E293B] dark:stroke-[#F3EFE6]"
                />
              );
            })}
          </g>

          {/* Optional stroke order numbers overlay */}
          {showNumbers && (
            <g className="pointer-events-none select-none">
              {numberPositions.map((pt, idx) => {
                if (!pt) return null;
                const isCurrent = idx === activeStrokeIndex;
                const isDrawn = idx < visibleCount;
                const circleClass = isCurrent
                  ? 'fill-[#DC2626] stroke-[#FCF9F0] dark:fill-[#EF4444] dark:stroke-[#26221E]'
                  : isDrawn
                    ? 'fill-[#1E293B] stroke-[#FCF9F0] dark:fill-[#FACC15] dark:stroke-[#26221E]'
                    : 'fill-[#FBF2D5] stroke-[#A8A29E] dark:fill-[#2D2516] dark:stroke-[#8E867B]';
                const textClass = isCurrent
                  ? 'fill-[#FFFFFF]'
                  : isDrawn
                    ? 'fill-[#FACC15] dark:fill-[#141210]'
                    : 'fill-[#57534E] dark:fill-[#F3EFE6]';
                const numLabel = String(idx + 1);
                const fontSize = numLabel.length > 1 ? 5.2 : 6.1;

                return (
                  <g key={`num-${idx}`} transform={`translate(${pt.x}, ${pt.y})`}>
                    <circle r="5.3" className={circleClass} strokeWidth="0.9" />
                    <text
                      x="0"
                      y="0.3"
                      textAnchor="middle"
                      dominantBaseline="central"
                      className={textClass}
                      fontSize={fontSize}
                      fontWeight="800"
                    >
                      {numLabel}
                    </text>
                  </g>
                );
              })}
            </g>
          )}
        </svg>

        {/* Live Stroke Counter Pill */}
        <span className="pointer-events-none absolute right-2 bottom-2 rounded-full border border-[#1E293B] bg-[#FBF2D5]/95 px-2 py-0.5 text-[10px] font-extrabold tabular-nums text-[#1E293B] dark:border-[#5C5349] dark:bg-[#1D1A17]/95 dark:text-[#F3EFE6]">
          Nét {visibleCount} / {totalStrokes}
        </span>
      </div>

      {/* Compact Tactile Controls */}
      <div className="flex w-full max-w-full flex-wrap items-center justify-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={handleTogglePlay}
          aria-pressed={isPlaying}
          className={`inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border-[1.25px] border-[#1E293B] px-3 py-1.5 text-[11px] font-extrabold transition-[background-color,color,box-shadow] duration-150 sm:min-h-[30px] sm:px-2.5 sm:py-1 dark:border-[#5C5349] ${
            isPlaying
              ? 'bg-[#1E293B] text-[#FACC15] dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
              : 'bg-[#FACC15] text-[#1E293B] shadow-[1.5px_1.5px_0_#1E293B] hover:bg-[#FDE047] dark:shadow-[1.5px_1.5px_0_#070605]'
          }`}
        >
          {isPlaying ? <Pause className="h-3 w-3 shrink-0" /> : <Play className="h-3 w-3 shrink-0" />}
          <span>{isPlaying ? 'Dừng' : 'Phát'}</span>
        </button>

        <div className="inline-flex shrink-0 overflow-hidden rounded-lg border-[1.25px] border-[#1E293B] bg-white dark:border-[#5C5349] dark:bg-[#26221E]">
          <button
            type="button"
            onClick={handlePrevStroke}
            disabled={visibleCount <= 0}
            title="Lùi 1 nét"
            aria-label="Lùi 1 nét"
            className="inline-flex h-9 w-9 items-center justify-center text-[#1E293B] transition-[background-color,opacity] duration-150 hover:bg-[#FEF9E7] disabled:cursor-not-allowed disabled:opacity-35 sm:h-7 sm:w-7 dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="w-[1px] bg-[#1E293B]/20 dark:bg-[#5C5349]/60" aria-hidden="true" />
          <button
            type="button"
            onClick={handleNextStroke}
            disabled={visibleCount >= totalStrokes}
            title="Tiến 1 nét"
            aria-label="Tiến 1 nét"
            className="inline-flex h-9 w-9 items-center justify-center text-[#1E293B] transition-[background-color,opacity] duration-150 hover:bg-[#FEF9E7] disabled:cursor-not-allowed disabled:opacity-35 sm:h-7 sm:w-7 dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowNumbers((s) => !s)}
          aria-pressed={showNumbers}
          title="Hiện/ẩn số thứ tự nét"
          className={`inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border-[1.25px] border-[#1E293B] px-2.5 py-1.5 text-[11px] font-extrabold transition-[background-color,color] duration-150 sm:min-h-[30px] sm:px-2 sm:py-1 dark:border-[#5C5349] ${
            showNumbers
              ? 'bg-[#1E293B] text-white dark:border-[#F3EFE6] dark:bg-[#F3EFE6] dark:text-[#141210]'
              : 'bg-white text-[#1E293B] hover:bg-[#FEF9E7] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]'
          }`}
        >
          <Hash className="h-3 w-3 shrink-0" />
          <span>Số nét</span>
        </button>

        <button
          type="button"
          onClick={handleReset}
          title="Đặt lại nét vẽ"
          aria-label="Đặt lại nét vẽ"
          className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border-[1.25px] border-[#1E293B] bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-[#1E293B] transition-[background-color] duration-150 hover:bg-[#FEF9E7] sm:min-h-[30px] sm:px-2 sm:py-1 dark:border-[#5C5349] dark:bg-[#26221E] dark:text-[#F3EFE6] dark:hover:bg-[#2F2A24]"
        >
          <RotateCcw className="h-3 w-3 shrink-0" />
          <span>Đặt lại</span>
        </button>
      </div>
    </div>
  );
});
