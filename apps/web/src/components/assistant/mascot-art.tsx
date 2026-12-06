'use client';

import { memo, useEffect, useState } from 'react';
import type { AssistantMascotId } from '@kotoflow/shared-types';
import { isValidCustomAvatarDataUrl } from '@/lib/assistant';

export type MascotMood = 'idle' | 'hover' | 'open' | 'thinking' | 'happy';
export type MascotAvatarSize = 'xs' | 'sm' | 'md' | 'preview';

export interface MascotAvatarProps {
  mascot: AssistantMascotId;
  customAvatarDataUrl?: string | null;
  mood?: MascotMood;
  size?: MascotAvatarSize;
  className?: string;
}

const SIZE_MAP: Record<MascotAvatarSize, { px: number; cls: string }> = {
  xs: { px: 24, cls: 'h-6 w-6' },
  sm: { px: 56, cls: 'h-14 w-14' },
  md: { px: 68, cls: 'h-[68px] w-[68px]' },
  preview: { px: 72, cls: 'h-[72px] w-[72px]' },
};

const INK = '#1E293B';

function Eyes({
  mood,
  leftX,
  rightX,
  y,
  r = 3.6,
}: {
  mood: MascotMood;
  leftX: number;
  rightX: number;
  y: number;
  r?: number;
}) {
  if (mood === 'happy') {
    return (
      <g
        fill="none"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={`M ${leftX - 4} ${y + 1.5} Q ${leftX} ${y - 4.2} ${leftX + 4} ${y + 1.5}`} />
        <path d={`M ${rightX - 4} ${y + 1.5} Q ${rightX} ${y - 4.2} ${rightX + 4} ${y + 1.5}`} />
      </g>
    );
  }

  return (
    <g>
      <g className="kf-mascot-eye">
        <circle cx={leftX} cy={y} r={r} fill={INK} />
        <circle cx={leftX - 1.2} cy={y - 1.2} r={r * 0.36} fill="#FFFFFF" />
      </g>
      <g className="kf-mascot-eye">
        <circle cx={rightX} cy={y} r={r} fill={INK} />
        <circle cx={rightX - 1.2} cy={y - 1.2} r={r * 0.36} fill="#FFFFFF" />
      </g>
    </g>
  );
}

function ThinkingSparkles({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <g className="kf-mascot-sparkle" aria-hidden="true">
      <path
        d="M 80 12 L 82 17 L 87 19 L 82 21 L 80 26 L 78 21 L 73 19 L 78 17 Z"
        fill="#FACC15"
        stroke={INK}
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="15" cy="18" r="3" fill="#38BDF8" stroke={INK} strokeWidth="1.5" />
      <circle cx="86" cy="34" r="2.2" fill="#FACC15" stroke={INK} strokeWidth="1.3" />
    </g>
  );
}

function ShibaSvg({ mood }: { mood: MascotMood }) {
  return (
    <svg
      viewBox="0 0 96 96"
      fill="none"
      className="h-full w-full overflow-visible"
      aria-hidden="true"
    >
      {/* Soft ground shadow */}
      <ellipse cx="48" cy="88" rx="25" ry="5" fill={INK} opacity="0.14" className="dark:fill-black dark:opacity-45" />

      {/* Curled tail peeking on right */}
      <path
        d="M 71 67 C 83 63, 86 51, 78 46 C 72 42, 68 49, 72 54"
        fill="#E89B3C"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Sitting body */}
      <path
        d="M 27 64 C 25 78, 32 85, 48 85 C 64 85, 71 78, 69 64 Z"
        fill="#E89B3C"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      {/* Cream chest */}
      <ellipse cx="48" cy="74" rx="12" ry="9" fill="#FFF8EC" />

      {/* Red collar & golden bell */}
      <path
        d="M 30 62 Q 48 70 66 62 L 65 68 Q 48 76 31 68 Z"
        fill="#DC2626"
        stroke={INK}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <circle cx="48" cy="70" r="4.6" fill="#FACC15" stroke={INK} strokeWidth="2.2" />
      <line x1="45.5" y1="71" x2="50.5" y2="71" stroke={INK} strokeWidth="1.6" strokeLinecap="round" />

      {/* Little paws */}
      <ellipse cx="36" cy="83" rx="6" ry="4" fill="#FFF8EC" stroke={INK} strokeWidth="2.4" />
      <ellipse cx="60" cy="83" rx="6" ry="4" fill="#FFF8EC" stroke={INK} strokeWidth="2.4" />

      {/* Pointed Shiba ears */}
      <path
        d="M 25 38 L 19 16 C 18.5 13.5 21 12 23.2 13.2 L 40 24 Z"
        fill="#E89B3C"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <path d="M 25.5 33 L 22.8 19.5 L 34 26 Z" fill="#FDE7C3" />

      <path
        d="M 71 38 L 77 16 C 77.5 13.5 75 12 72.8 13.2 L 56 24 Z"
        fill="#E89B3C"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <path d="M 70.5 33 L 73.2 19.5 L 62 26 Z" fill="#FDE7C3" />

      {/* Round Shiba head */}
      <path
        d="M 20 45 C 20 27, 32 20, 48 20 C 64 20, 76 27, 76 45 C 76 59, 64 66, 48 66 C 32 66, 20 59, 20 45 Z"
        fill="#E89B3C"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />

      {/* Cream Shiba muzzle & cheek mask */}
      <path
        d="M 22 48 C 22 41, 31 39, 39 43 C 43 45, 45 43, 48 43 C 51 43, 53 45, 57 43 C 65 39, 74 41, 74 48 C 74 59, 63 65, 48 65 C 33 65, 22 59, 22 48 Z"
        fill="#FFF8EC"
      />

      {/* Classic Shiba cream eyebrow dots */}
      <ellipse cx="37" cy="34" rx="4.2" ry="2.6" fill="#FFF8EC" transform="rotate(-10 37 34)" />
      <ellipse cx="59" cy="34" rx="4.2" ry="2.6" fill="#FFF8EC" transform="rotate(10 59 34)" />

      {/* Blush cheeks */}
      <ellipse cx="29" cy="52" rx="4.6" ry="2.8" fill="#FCA5A5" opacity="0.8" />
      <ellipse cx="67" cy="52" rx="4.6" ry="2.8" fill="#FCA5A5" opacity="0.8" />

      {/* Eyes */}
      <Eyes mood={mood} leftX={37} rightX={59} y={44} r={3.4} />

      {/* Scholar round glasses */}
      <g stroke={INK} strokeWidth="2.3" fill="#FFFFFF" fillOpacity="0.16">
        <circle cx="37" cy="44" r="8.6" />
        <circle cx="59" cy="44" r="8.6" />
        <path d="M 45.6 44 Q 48 42.5 50.4 44" fill="none" />
        <line x1="21.5" y1="42" x2="28.4" y2="43.2" />
        <line x1="67.6" y1="43.2" x2="74.5" y2="42" />
      </g>
      {/* Subtle lens glint */}
      <path d="M 32.5 39.5 L 35 38" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />
      <path d="M 54.5 39.5 L 57 38" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />

      {/* Nose & happy smile */}
      <ellipse cx="48" cy="51.5" rx="3.4" ry="2.4" fill={INK} />
      <path
        d={
          mood === 'open' || mood === 'happy'
            ? 'M 43 55.5 Q 48 61.5 53 55.5'
            : 'M 43.5 55.5 Q 45.8 58 48 55.5 Q 50.2 58 52.5 55.5'
        }
        fill={mood === 'open' || mood === 'happy' ? '#FB7185' : 'none'}
        stroke={INK}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <ThinkingSparkles active={mood === 'thinking'} />
    </svg>
  );
}

function PiyoSvg({ mood }: { mood: MascotMood }) {
  const wingsRaised = mood === 'happy' || mood === 'hover' || mood === 'open';
  return (
    <svg
      viewBox="0 0 96 96"
      fill="none"
      className="h-full w-full overflow-visible"
      aria-hidden="true"
    >
      {/* Soft ground shadow */}
      <ellipse cx="48" cy="88" rx="26" ry="5" fill={INK} opacity="0.14" className="dark:fill-black dark:opacity-45" />

      {/* Cute orange webbed duck feet */}
      <path
        d="M 32 82 C 28 84, 29 87, 36 86.5 L 42 86 C 43 84, 41 81.5, 38 81 Z"
        fill="#F97316"
        stroke={INK}
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path
        d="M 64 82 C 68 84, 67 87, 60 86.5 L 54 86 C 53 84, 55 81.5, 58 81 Z"
        fill="#F97316"
        stroke={INK}
        strokeWidth="2.5"
        strokeLinejoin="round"
      />

      {/* Left & right chubby wings */}
      <path
        d={
          wingsRaised
            ? 'M 21 56 C 9 50, 10 38, 22 44 C 24 47, 24 53, 21 56 Z'
            : 'M 21 52 C 11 54, 11 67, 23 66 C 25 62, 24 56, 21 52 Z'
        }
        fill="#FACC15"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <path
        d={
          wingsRaised
            ? 'M 75 56 C 87 50, 86 38, 74 44 C 72 47, 72 53, 75 56 Z'
            : 'M 75 52 C 85 54, 85 67, 73 66 C 71 62, 72 56, 75 52 Z'
        }
        fill="#FACC15"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />

      {/* Bouncy top duck feather tufts */}
      <path
        d="M 45 21 C 41 11, 49 8, 50 18 C 54 11, 61 14, 54 22"
        fill="#FACC15"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Plump golden duck body */}
      <path
        d="M 20 55 C 20 31, 30 20, 48 20 C 66 20, 76 31, 76 55 C 76 74, 65 83, 48 83 C 31 83, 20 74, 20 55 Z"
        fill="#FACC15"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />

      {/* Sunny crown highlight */}
      <ellipse cx="42" cy="30" rx="11" ry="4.5" fill="#FEF9C3" opacity="0.85" transform="rotate(-12 42 30)" />
      {/* Warm lower belly tint */}
      <ellipse cx="48" cy="70" rx="18" ry="9" fill="#FEF08A" opacity="0.65" />

      {/* Cute little vermilion study bow / neckerchief */}
      <path
        d="M 38 69 L 48 73 L 58 69 L 55 76 L 48 74 L 41 76 Z"
        fill="#DC2626"
        stroke={INK}
        strokeWidth="2.1"
        strokeLinejoin="round"
      />
      <circle cx="48" cy="72.5" r="2.8" fill="#FFFDF5" stroke={INK} strokeWidth="1.9" />

      {/* Rosy blush cheeks */}
      <ellipse cx="29" cy="52" rx="5.2" ry="3.2" fill="#FB7185" opacity="0.7" />
      <ellipse cx="67" cy="52" rx="5.2" ry="3.2" fill="#FB7185" opacity="0.7" />

      {/* Eyes */}
      <Eyes mood={mood} leftX={36} rightX={60} y={44} r={3.8} />

      {/* Chubby orange duck bill */}
      <path
        d="M 39 51 C 39 47, 57 47, 57 51 C 57 57, 52 59.5, 48 59.5 C 44 59.5, 39 57, 39 51 Z"
        fill="#FB923C"
        stroke={INK}
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path
        d={
          mood === 'open' || mood === 'happy'
            ? 'M 42.5 53 Q 48 57.5 53.5 53'
            : 'M 42.5 53 Q 48 55.2 53.5 53'
        }
        stroke={INK}
        strokeWidth="2"
        strokeLinecap="round"
      />

      <ThinkingSparkles active={mood === 'thinking'} />
    </svg>
  );
}

function NekoSvg({ mood }: { mood: MascotMood }) {
  return (
    <svg
      viewBox="0 0 96 96"
      fill="none"
      className="h-full w-full overflow-visible"
      aria-hidden="true"
    >
      {/* Ground shadow */}
      <ellipse cx="48" cy="88" rx="25" ry="5" fill={INK} opacity="0.14" className="dark:fill-black dark:opacity-45" />

      {/* Porcelain cream body */}
      <path
        d="M 26 62 C 23 78, 32 85, 48 85 C 64 85, 73 78, 70 62 Z"
        fill="#FFFDF7"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />

      {/* Raised lucky beckoning paw (right side of viewer) */}
      <path
        d="M 70 61 C 79 56, 83 45, 78 39 C 74 35, 68 39, 68 46"
        fill="#FFFDF7"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="75.5" cy="43" r="2.2" fill="#FCA5A5" />

      {/* Left resting paw holding mini gold koban coin */}
      <ellipse cx="35" cy="76" rx="6.5" ry="5" fill="#FFFDF7" stroke={INK} strokeWidth="2.4" />
      <ellipse cx="52" cy="77" rx="5.5" ry="7.2" fill="#FACC15" stroke={INK} strokeWidth="2.2" />
      <line x1="52" y1="73" x2="52" y2="81" stroke={INK} strokeWidth="1.5" strokeLinecap="round" />

      {/* Red silk collar & big gold bell */}
      <path
        d="M 30 60 Q 48 68 66 60 L 65 66 Q 48 74 31 66 Z"
        fill="#DC2626"
        stroke={INK}
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <circle cx="48" cy="68" r="5" fill="#FACC15" stroke={INK} strokeWidth="2.2" />
      <circle cx="48" cy="69" r="1.2" fill={INK} />

      {/* Cat ears */}
      <path
        d="M 24 38 L 21 16 C 20.8 14 23 12.8 25 14 L 40 24 Z"
        fill="#FFFDF7"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <path d="M 25.5 33 L 24 20 L 34 26 Z" fill="#FCA5A5" />

      <path
        d="M 72 38 L 75 16 C 75.2 14 73 12.8 71 14 L 56 24 Z"
        fill="#E89B3C"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <path d="M 70.5 33 L 72 20 L 62 26 Z" fill="#FCA5A5" />

      {/* Round cat head */}
      <path
        d="M 21 44 C 21 27, 32 20, 48 20 C 64 20, 75 27, 75 44 C 75 58, 63 64, 48 64 C 33 64, 21 58, 21 44 Z"
        fill="#FFFDF7"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />

      {/* Calico forehead patches */}
      <path d="M 54 21 C 63 22, 70 27, 72 35 C 65 35, 58 30, 54 21 Z" fill="#E89B3C" />
      <ellipse cx="36" cy="25" rx="6" ry="3.6" fill="#1E293B" opacity="0.85" transform="rotate(-14 36 25)" />

      {/* Whiskers */}
      <g stroke={INK} strokeWidth="2" strokeLinecap="round">
        <line x1="15" y1="45" x2="25" y2="46.5" />
        <line x1="16" y1="51" x2="25" y2="50.5" />
        <line x1="71" y1="46.5" x2="81" y2="45" />
        <line x1="71" y1="50.5" x2="80" y2="51" />
      </g>

      {/* Blush cheeks */}
      <ellipse cx="30" cy="51" rx="4.5" ry="2.7" fill="#FCA5A5" opacity="0.75" />
      <ellipse cx="66" cy="51" rx="4.5" ry="2.7" fill="#FCA5A5" opacity="0.75" />

      {/* Eyes */}
      <Eyes mood={mood} leftX={37} rightX={59} y={43} r={3.6} />

      {/* Cute pink nose & :3 cat mouth */}
      <path d="M 45.5 48.5 L 50.5 48.5 L 48 51.5 Z" fill="#FB7185" />
      <path
        d="M 42.5 53.5 Q 45.2 57 48 53.2 Q 50.8 57 53.5 53.5"
        stroke={INK}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <ThinkingSparkles active={mood === 'thinking'} />
    </svg>
  );
}

function DarumaSvg({ mood }: { mood: MascotMood }) {
  return (
    <svg
      viewBox="0 0 96 96"
      fill="none"
      className="h-full w-full overflow-visible"
      aria-hidden="true"
    >
      {/* Ground shadow */}
      <ellipse cx="48" cy="88" rx="28" ry="5" fill={INK} opacity="0.15" className="dark:fill-black dark:opacity-45" />

      {/* Roly-poly vermilion Daruma silhouette */}
      <path
        d="M 18 53 C 18 26, 30 14, 48 14 C 66 14, 78 26, 78 53 C 78 75, 67 85, 48 85 C 29 85, 18 75, 18 53 Z"
        fill="#DC2626"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />

      {/* Lacquer top highlight */}
      <ellipse cx="36" cy="24" rx="8" ry="3.2" fill="#FCA5A5" opacity="0.5" transform="rotate(-22 36 24)" />

      {/* Gold ornamental stripes on sides & belly */}
      <path d="M 24 66 Q 31 70 29 78" stroke="#FACC15" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M 72 66 Q 65 70 67 78" stroke="#FACC15" strokeWidth="3.2" strokeLinecap="round" />
      <rect
        x="38"
        y="63"
        width="20"
        height="17"
        rx="6"
        fill="#FACC15"
        stroke={INK}
        strokeWidth="2.2"
      />
      {/* Stylized auspicious stroke motif inside gold crest */}
      <path
        d="M 44 68 H 52 M 48 66 V 76 M 44 72 H 52"
        stroke="#B91C1C"
        strokeWidth="2.2"
        strokeLinecap="round"
      />

      {/* Cream face oval */}
      <path
        d="M 27 41 C 27 29, 36 24, 48 24 C 60 24, 69 29, 69 41 C 69 52, 60 58, 48 58 C 36 58, 27 52, 27 41 Z"
        fill="#FFFDF5"
        stroke={INK}
        strokeWidth="2.6"
        strokeLinejoin="round"
      />

      {/* Iconic auspicious crane-wing eyebrows */}
      <path
        d="M 32 34 Q 38 29 44 33"
        stroke={INK}
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M 64 34 Q 58 29 52 33"
        stroke={INK}
        strokeWidth="3.2"
        strokeLinecap="round"
      />

      {/* Blush cheeks */}
      <ellipse cx="33" cy="48" rx="4.2" ry="2.4" fill="#FCA5A5" opacity="0.75" />
      <ellipse cx="63" cy="48" rx="4.2" ry="2.4" fill="#FCA5A5" opacity="0.75" />

      {/* Determined cute Daruma eyes */}
      <Eyes mood={mood} leftX={39} rightX={57} y={42} r={4} />

      {/* Warm Daruma beard-mustache curve & smile */}
      <path
        d="M 38 50 Q 43 47.5 48 50 Q 53 47.5 58 50"
        stroke={INK}
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      <path
        d={mood === 'happy' || mood === 'open' ? 'M 43 52.5 Q 48 56.5 53 52.5' : 'M 44 53 Q 48 55 52 53'}
        stroke="#DC2626"
        strokeWidth="2.2"
        strokeLinecap="round"
      />

      <ThinkingSparkles active={mood === 'thinking'} />
    </svg>
  );
}

function KitsuneSvg({ mood }: { mood: MascotMood }) {
  return (
    <svg
      viewBox="0 0 96 96"
      fill="none"
      className="h-full w-full overflow-visible"
      aria-hidden="true"
    >
      {/* Ground shadow */}
      <ellipse cx="48" cy="88" rx="26" ry="5" fill={INK} opacity="0.14" className="dark:fill-black dark:opacity-45" />

      {/* Fluffy curled white fox tail with vermilion tip */}
      <path
        d="M 66 74 C 84 74, 88 55, 79 44 C 74 49, 71 57, 67 63 Z"
        fill="#FFFFFF"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <path
        d="M 79 44 C 83 48, 84 54, 81 58 C 77 56, 75 51, 79 44 Z"
        fill="#DC2626"
        stroke={INK}
        strokeWidth="2.1"
        strokeLinejoin="round"
      />

      {/* Sitting snow-white body */}
      <path
        d="M 28 63 C 26 78, 33 85, 48 85 C 63 85, 70 78, 68 63 Z"
        fill="#FFFFFF"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />

      {/* Ink scholar scarf & gold clasp */}
      <path
        d="M 30 60 Q 48 69 66 60 L 65 67 Q 48 75 31 67 Z"
        fill={INK}
        stroke={INK}
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path
        d="M 54 67 L 59 79 L 51 77 L 48 69 Z"
        fill={INK}
        stroke={INK}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx="48" cy="68.5" r="4.2" fill="#FACC15" stroke={INK} strokeWidth="2" />

      {/* Tall pointed Kitsune ears with vermilion tips */}
      <path
        d="M 25 38 L 17 12 C 16.8 10 19.2 9 21 10.5 L 40 23 Z"
        fill="#FFFFFF"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <path d="M 18.8 12.2 L 26 17.5 L 22 24 Z" fill="#DC2626" />
      <path d="M 26 34 L 24 22 L 34 26 Z" fill="#FECDD3" />

      <path
        d="M 71 38 L 79 12 C 79.2 10 76.8 9 75 10.5 L 56 23 Z"
        fill="#FFFFFF"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />
      <path d="M 77.2 12.2 L 70 17.5 L 74 24 Z" fill="#DC2626" />
      <path d="M 70 34 L 72 22 L 62 26 Z" fill="#FECDD3" />

      {/* Sleek fluffy fox face */}
      <path
        d="M 18 46 C 19 29, 32 21, 48 21 C 64 21, 77 29, 78 46 L 73 49 L 76 53 C 71 61, 60 65, 48 65 C 36 65, 25 61, 20 53 L 23 49 Z"
        fill="#FFFFFF"
        stroke={INK}
        strokeWidth="2.8"
        strokeLinejoin="round"
      />

      {/* Vermilion Japanese shrine eye markings & forehead diamond */}
      <path d="M 48 26 L 51 30 L 48 34 L 45 30 Z" fill="#DC2626" />
      <path d="M 25 43 L 31 45" stroke="#DC2626" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M 71 43 L 65 45" stroke="#DC2626" strokeWidth="2.5" strokeLinecap="round" />

      {/* Blush cheeks */}
      <ellipse cx="30" cy="52" rx="4.2" ry="2.5" fill="#FCA5A5" opacity="0.7" />
      <ellipse cx="66" cy="52" rx="4.2" ry="2.5" fill="#FCA5A5" opacity="0.7" />

      {/* Clever expressive eyes */}
      <Eyes mood={mood} leftX={37} rightX={59} y={44} r={3.5} />

      {/* Delicate fox nose & smirk */}
      <path d="M 45.8 50 L 50.2 50 L 48 52.8 Z" fill={INK} />
      <path
        d={
          mood === 'happy' || mood === 'open'
            ? 'M 43 56 Q 48 60.5 53 56'
            : 'M 43.5 56 Q 48 58.8 52.5 56'
        }
        stroke={INK}
        strokeWidth="2.1"
        strokeLinecap="round"
      />

      <ThinkingSparkles active={mood === 'thinking'} />
    </svg>
  );
}

function MascotAvatarInner({
  mascot,
  customAvatarDataUrl,
  mood = 'idle',
  size = 'md',
  className = '',
}: MascotAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [customAvatarDataUrl]);

  const { px, cls } = SIZE_MAP[size];
  const isCompact = size === 'xs';

  const motionClass = isCompact
    ? mood === 'thinking'
      ? 'kf-mascot-think'
      : ''
    : mood === 'thinking'
      ? 'kf-mascot-think'
      : mood === 'hover' || mood === 'open'
        ? 'kf-mascot-excited'
        : 'kf-mascot-float';

  const showCustom =
    mascot === 'custom' &&
    !imgFailed &&
    isValidCustomAvatarDataUrl(customAvatarDataUrl);

  if (showCustom && customAvatarDataUrl) {
    return (
      <span
        className={`relative inline-flex shrink-0 select-none items-center justify-center ${cls} ${motionClass} ${className}`}
        style={{ width: px, height: px }}
      >
        <span
          className={`relative block h-full w-full overflow-hidden border-[#1E293B] bg-[#FFFDF5] dark:border-[#5C5349] dark:bg-[#26221E] ${
            isCompact
              ? 'rounded-lg border-[1.5px]'
              : 'rounded-2xl border-[2px] p-0.5 shadow-[3px_3px_0_#1E293B] dark:shadow-[3px_3px_0_#070605]'
          }`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={customAvatarDataUrl}
            alt=""
            width={px}
            height={px}
            draggable={false}
            onError={() => setImgFailed(true)}
            className={`h-full w-full object-cover ${isCompact ? 'rounded-[6px]' : 'rounded-[12px]'}`}
          />
        </span>
        {!isCompact && mood === 'thinking' && (
          <span
            aria-hidden="true"
            className="kf-mascot-sparkle pointer-events-none absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full border-[1.5px] border-[#1E293B] bg-[#FACC15] text-[10px] font-bold text-[#1E293B] dark:border-[#141210]"
          >
            ✦
          </span>
        )}
      </span>
    );
  }

  const effectiveMascot: Exclude<AssistantMascotId, 'custom'> =
    mascot === 'custom' ? 'shiba' : mascot;

  return (
    <span
      className={`relative inline-flex shrink-0 select-none items-center justify-center ${cls} ${motionClass} ${className}`}
      style={{ width: px, height: px }}
    >
      {effectiveMascot === 'piyo' ? (
        <PiyoSvg mood={mood} />
      ) : effectiveMascot === 'neko' ? (
        <NekoSvg mood={mood} />
      ) : effectiveMascot === 'daruma' ? (
        <DarumaSvg mood={mood} />
      ) : effectiveMascot === 'kitsune' ? (
        <KitsuneSvg mood={mood} />
      ) : (
        <ShibaSvg mood={mood} />
      )}
    </span>
  );
}

export const MascotAvatar = memo(MascotAvatarInner);
