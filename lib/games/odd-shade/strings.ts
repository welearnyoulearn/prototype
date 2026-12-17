import type { GameStringBundle, Locale } from '@/lib/games/core';
import { levelStrings } from './strings.levels';

/**
 * Every user-visible Odd Shade string, in all 13 locales. `tagline`, `howTo` and `scoreLabel` are required;
 * `ach.<id>.name/desc` name the achievements in achievements.ts; `os.*` keys are used by OddShade.tsx and the
 * Results/share helpers in logic.ts via `t()`. The game name "Odd Shade" and the rank emoji are never translated.
 * test/strings.test.ts fails if any locale misses a key or drops a {placeholder}.
 */
const base: GameStringBundle = {
  en: {
    tagline: 'One tile is off. Can you spot it?',
    howTo: ['One tile is a different shade.', 'Tap it before the bar runs out.', 'Finds in a row multiply points.', 'Three misses and the run ends.'],
    scoreLabel: 'Score',
    'os.level': 'Lv {n}',
    'os.hint': 'Tap the different one',
    'os.lighter': 'Lighter ▲',
    'os.darker': 'Darker ▼',
    'os.clutch': 'CLUTCH!',
    'os.fast': 'FAST',
    'os.newBest': 'NEW BEST!',
    'os.shieldSaved': 'Shield saved you!',
    'os.shieldReady': 'Slip shield ready',
    'os.rankUp': '{emoji} {rank}!',
    'os.rank.rookie': 'Rookie Eye',
    'os.rank.sharp': 'Sharp Eye',
    'os.rank.keen': 'Keen Eye',
    'os.rank.hawk': 'Hawk Eye',
    'os.rank.laser': 'Laser Eye',
    'os.rank.pixel': 'Pixel Eye',
    'os.results.rankLine': '{emoji} {rank} · spotted a {pct}% difference',
    'os.results.furthest': "Furthest you've ever got!",
    'os.results.shortOfBest': { one: '1 level short of your best (Lv {best})', other: '{count} levels short of your best (Lv {best})' },
    'os.results.toRank': { one: '1 level from {rank}', other: '{count} levels from {rank}' },
    'os.results.tipBrightness': 'Tip: turn brightness up for tiny shades',
    'os.share.stats': 'Lv {level} · spotted a {pct}% shade · {score} pts',
    'os.share.statsNoFind': 'Lv {level} · {score} pts',
    'os.board.aria': 'Find the tile with a different shade',
    'os.tooSmall': 'Make the window taller to play',
    'ach.os-full-grid.name': 'Full Grid',
    'ach.os-full-grid.desc': 'Reach the 7×7 grid',
    'ach.os-clutch.name': 'Clutch!',
    'ach.os-clutch.desc': 'Find it with under a second left',
    'ach.os-lightning.name': 'Lightning Glance',
    'ach.os-lightning.desc': 'Find a 7×7 tile in under 1 s',
    'ach.os-second-wind.name': 'Second Wind',
    'ach.os-second-wind.desc': 'Win back a heart',
    'ach.os-rank-keen.name': 'Keen Eye',
    'ach.os-rank-keen.desc': 'Reach level 25',
    'ach.os-hot-streak.name': 'Hot Streak',
    'ach.os-hot-streak.desc': 'Find 30 in a row',
    'ach.os-clutch-master.name': 'Ice Cold',
    'ach.os-clutch-master.desc': '3 clutch finds in one run',
    'ach.os-speedster.name': 'Speedster',
    'ach.os-speedster.desc': '5 FAST finds in one run',
    'ach.os-rank-hawk.name': 'Hawk Eye',
    'ach.os-rank-hawk.desc': 'Reach level 35',
    'ach.os-comeback.name': 'Comeback',
    'ach.os-comeback.desc': 'Win back a heart while on your last one',
    'ach.os-flawless.name': 'Flawless',
    'ach.os-flawless.desc': 'Reach level 35 without a miss',
    'ach.os-rank-laser.name': 'Laser Eye',
    'ach.os-rank-laser.desc': 'Reach level 45',
    'ach.os-rank-pixel.name': 'Pixel Eye',
    'ach.os-rank-pixel.desc': 'Reach level 55',
    'ach.os-marathon.name': 'Marathon',
    'ach.os-marathon.desc': 'Reach level 65',
  },
};

/** Every locale: the game's text plus the Levels text (strings.levels.ts). */
export const strings: GameStringBundle = Object.fromEntries(
  Object.entries(base).map(([locale, dict]) => [locale, { ...dict, ...levelStrings[locale as Locale] }]),
) as GameStringBundle;
