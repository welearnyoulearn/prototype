// Infi's wardrobe: one outfit for each daily quiz badge, so nothing new is scored and nothing earned is ever lost.
// The website and the Student app keep the same copy of this file, so Infi looks the same in both.

/** One painted path. Every outline is ink unless it says otherwise; `line: 0` means no outline. */
export type Shape = { d: string; fill?: string; stroke?: string; line?: number; opacity?: number }

const ROUND = (cx: number, cy: number, rx: number, ry = rx) => `M${cx - rx} ${cy} a${rx} ${ry} 0 1 0 ${rx * 2} 0 a${rx} ${ry} 0 1 0 ${-rx * 2} 0 Z`
export const dot = (cx: number, cy: number, r: number, fill: string, line = 3): Shape => ({ d: ROUND(cx, cy, r), fill, line })

export type OutfitKey = 'cap' | 'cape' | 'space' | 'crown' | 'archer' | 'scholar'
/** Drawn on Infi's 200 by 200 box: `back` is behind the wings, `head` is under the eyebrows, `front` is over everything. */
export type Outfit = { key: OutfitKey; label: string; badge: string; back?: Shape[]; head?: Shape[]; front?: Shape[] }

export const OUTFITS: Outfit[] = [
  { key: 'cap', label: 'Cool cap', badge: 'quiz_starter', head: [
    { d: 'M118 42 Q160 30 178 50 Q150 60 118 55 Z', fill: '#c93f5a', line: 4 },
    { d: 'M52 56 C50 20 74 8 100 8 C126 8 150 20 148 56 Q100 40 52 56 Z', fill: '#ff6b81', line: 4.5 },
    { d: 'M100 9 Q88 26 88 45 M100 9 Q112 26 112 45', line: 2.5, opacity: 0.4 },
    dot(100, 8, 5, '#ffd23f'),
  ] },
  { key: 'cape', label: 'Hero cape', badge: 'quiz_streak_5', back: [
    { d: 'M60 92 C32 116 16 156 8 188 Q32 180 54 192 Q78 182 100 192 Q122 182 146 192 Q168 180 192 188 C184 156 168 116 140 92 Z', fill: '#ff5d5d', line: 4.5 },
    { d: 'M44 128 Q34 156 30 180 M156 128 Q166 156 170 180', line: 3, opacity: 0.35 },
  ], head: [
    { d: 'M45 124 Q100 158 155 124', stroke: '#1a1430', line: 13 }, { d: 'M45 124 Q100 158 155 124', stroke: '#ffd23f', line: 6 },
    { d: 'M100 128 L105 138 L116 139.5 L108 147 L110 158 L100 152.5 L90 158 L92 147 L84 139.5 L95 138 Z', fill: '#ffd23f', line: 3.5 },
  ] },
  { key: 'space', label: 'Space helmet', badge: 'quiz_streak_20', front: [
    { d: 'M100 20 V4', line: 5 }, dot(100, 1, 6, '#ff8a7a'),
    { d: ROUND(100, 92, 76, 73), fill: '#bfe3ff', opacity: 0.22, line: 0 }, { d: ROUND(100, 92, 76, 73), line: 5 },
    { d: 'M42 72 Q52 44 76 34', stroke: '#ffffff', line: 7, opacity: 0.85 }, { d: 'M36 90 V93', stroke: '#ffffff', line: 7, opacity: 0.85 },
    { d: 'M46 148 Q100 176 154 148 L156 162 Q100 192 44 162 Z', fill: '#f1effa', line: 4.5 },
    dot(80, 166, 4, '#ff8a7a', 2.5), dot(100, 169, 4, '#ffd23f', 2.5), dot(120, 166, 4, '#7ddfaa', 2.5),
  ] },
  { key: 'crown', label: 'Gold crown', badge: 'quiz_streak_60', head: [
    { d: 'M60 54 L52 14 L78 30 L100 2 L122 30 L148 14 L140 54 Q100 38 60 54 Z', fill: '#ffd23f', line: 4.5 },
    dot(52, 13, 5, '#ff8a7a'), dot(100, 2, 5.5, '#ff8a7a'), dot(148, 13, 5, '#ff8a7a'),
    dot(100, 33, 6, '#82b6ff'), dot(76, 38, 4, '#7ddfaa', 2.5), dot(124, 38, 4, '#7ddfaa', 2.5),
  ] },
  { key: 'archer', label: 'Archer hat', badge: 'sharp_shooter', head: [
    { d: 'M122 28 Q140 -14 178 -10 Q172 24 134 36 Z', fill: '#ff8a7a', line: 4 }, { d: 'M130 32 Q148 6 168 -2', line: 2.5, opacity: 0.6 },
    { d: 'M50 52 Q66 2 120 12 Q146 20 156 50 Q100 30 50 52 Z', fill: '#3fae78', line: 4.5 },
    { d: 'M30 56 Q96 24 172 52 Q100 44 30 56 Z', fill: '#2c8a5c', line: 4.5 },
  ] },
  { key: 'scholar', label: 'Scholar cap', badge: 'doubt_comeback', head: [
    { d: 'M62 28 V52 Q100 38 138 52 V28 Z', fill: '#2f6fe0', line: 4.5 },
    { d: 'M100 0 L170 22 L100 44 L30 22 Z', fill: '#5b93f5', line: 4.5 },
    { d: 'M100 22 L156 28 V54', stroke: '#1a1430', line: 7 }, { d: 'M100 22 L156 28 V54', stroke: '#ffd23f', line: 3.5 },
    { d: 'M150 52 H162 L164 68 H148 Z', fill: '#ffd23f', line: 3.5 },
  ] },
]
