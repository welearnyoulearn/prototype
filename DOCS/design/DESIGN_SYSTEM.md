# WLYL design system

One look for the school admin, teacher, parent and platform admin portals, the public site, and the Parent and Teacher mobile apps.

**The student portal and Student app are deliberately separate.** They keep their own playful look (emoji, stickers, purple). See "Student isolation" before touching shared code.

## Principles

1. **Colour says two things only.** Teal is the action you can take. The role colour says whose workspace this is. Red, amber, green and blue are for data and status.
2. **The sheet.** Content sits on a light sheet with rounded top corners over a band of the role colour. Web portals, sign-in and mobile tabs share it.
3. **Numbers lead somewhere.** A figure shows what it means and opens the screen behind it. Never show a decorative number.
4. **Plain words.** Parents read "2 results waiting for your acknowledgement", not a status code.

## Colour

Web: `app/tokens.css`. Mobile: `src/global.css` (with fallbacks in `PALETTE`, `src/components/ui.tsx`). Change both together.

| Token | Light | Use |
|---|---|---|
| `primary` | `#0d7d76` | Buttons, links, selected state, focus ring |
| `sun` | `#f5a623` | The amber half of the mark; small highlights |
| `foreground` / `muted-foreground` | `#111528` / `#586076` | Text |
| `border` / `input` | `#e3e7ef` / `#ccd3e0` | Card edges / field edges |
| `success` `warning` `destructive` `info` | `#0d7047` `#8a5000` `#be2537` `#1e5aa8` | Status, each with a `-soft` background |

| Role | Colour |
|---|---|
| School admin | `#0b5d52` |
| Teacher | `#1e5aa8` |
| Parent | `#b5365a` |
| Platform admin | `#232a4d` |

Mobile adds a quiet indigo `accent` (`#4a4fa3`) for exams and doubts. Do not use pink or red for anything that is not a problem.

Tailwind's stock palette is re-tuned in `tokens.css`, so `bg-amber-50` or `text-red-700` already resolve to WLYL values.

**Canvas and printed HTML cannot read CSS variables.** Receipts, reports and posters use literal hex. The feedback form and QR poster take theirs from `app/feedback/[code]/palette.ts`.

## Type

- **Bricolage Grotesque** (`font-display`): page titles, section titles, headline figures.
- **Plus Jakarta Sans**: everything else. On mobile, Telugu text uses the phone's own font.

## Shape, depth and spacing

- Corners: 10px controls, 18px cards, 24px sheets.
- Cards have a hairline border. Web cards may add a small shadow; mobile cards never do.
- Spacing follows Tailwind's 4px scale. Cards pad 16px on phones, 20–24px on desktop.

## Web components

Existing shadcn components in `components/ui/` were restyled through tokens. Added:

| Component | File | Use |
|---|---|---|
| `PageHeader`, `Panel` | `components/portal/PageHeader.tsx` | Page title with actions; titled card |
| `StatTile`, `CountUp`, `RingGauge` | `components/portal/StatTile.tsx` | Clickable figure, count to a real value, percentage ring |
| `WlylMark`, `WlylTile`, `LoopLoader` | `components/brand/WlylMark.tsx` | Logo and brand loader |
| `Loading` | `components/ui/loading.tsx` | Every loading state |
| `Glyph` | `components/ui/glyph.tsx` | Icons by meaning; replaces emoji outside student |
| `StudentLauncherButton` | `components/portal/StudentLauncherButton.tsx` | Student only: the original launcher |

## Mobile components (Parent and Teacher, `src/components/ui.tsx`)

Added: `LoopLoader`, `BrandRings`, `SheetEdge`; Teacher also has `SessionName` (morning/afternoon with an icon). `Segmented` in the Teacher app accepts an `icon`.
Restyled: `Panel`, `Section`, `Loading`, `Empty`, `ErrorState`, `Chip`, `Field`, `Segmented`, tab bar, tab headers.

Keep new shared pieces in `ui.tsx`: `tests/school-screens.test.cjs` replaces that module when it renders screens.

## Motion

| Where | What | Time |
|---|---|---|
| Changing section (web) | Fade and 6px rise | under 300ms |
| Figures | Count from the last value to the new one | 700ms, once |
| Rings and meters | Draw to their value | once |
| Loading | A light runs round the WLYL loop | while loading |
| Mobile tab bar | Pill springs open behind the icon | spring |
| Mobile lists | Short staggered entrance | once |

Motion never delays a tap or hides data. With reduced motion on, values and layouts appear at once.

## Responsive rules

- Checked widths: 1440, 768 and 390.
- The page itself never scrolls sideways. A wide table scrolls inside its own box.
- Below 640px, headers wrap, form columns stack and tab bars scroll or wrap.
- Touch targets on mobile are at least 44px.

## Accessibility

- Every control has a visible focus ring and a name. Icons beside text are hidden from screen readers.
- Status is never colour alone: a word or an icon always goes with it.
- Every new interactive element carries a `data-testid`.

## Student isolation

- Student pages render inside `data-look="classic"`. `app/classic.css` holds their original styles.
- Rules in `app/portal.css` start with `:where(html:not(:has([data-look="classic"])))`, so they cannot reach student pages.
- Components shared with student write colours as `var(--look-x, <student colour>)`. The variable is set everywhere except student, which uses the fallback.
- After changing shared code, compare the student portal with the previous build at 1440 and 390.
