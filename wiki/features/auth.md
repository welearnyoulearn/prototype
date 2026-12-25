# Authentication & Access

**Status:** 5 Built · **Last verified against the code:** 2026-09-21
Full model: [`docs/product/features/00-platform-architecture.md`](../../docs/product/features/00-platform-architecture.md) §5.

---

## Overview

Each portal has its own login and its own cookie. Schools are never selected by the browser: the login decides the school and every school route compares the requested `school_id` with the session.

| Portal | Cookie | Login identifier | Session |
|---|---|---|---|
| Platform Admin | `wlyl-platform` | email + password | JWT 7 days; only on `PLATFORM_ADMIN_HOST` when set (#605) |
| School Admin / Principal / VP | `wlyl-auth` | **own email** + password (School ID is not a login) | JWT (12 h cap) + revocable `user_sessions` row: **20 min idle / 12 h max**, browser-session cookie |
| Teacher | `wlyl-teacher` | email + password | Web: 20 min idle, 12 h cap. Teacher mobile app (`x-wlyl-client: mobile` at login): until logout, password change or reset, deactivation, removal or a login-email change; 50-year safety net |
| Student | `wlyl-student` | system student id (`wlyl-stu-…`) + password | Web: 20 min idle, 12 h cap. Student mobile app (`x-wlyl-client: mobile` at login): until logout, password change or reset, a credentials reset by the school, deactivation, or Student Portal Access switched off; 50-year safety net (#552) |
| Parent | `wlyl-parent` | email **or** phone + password | Web: 20 min idle, 12 h cap. Mobile app (`x-wlyl-client: mobile` at login): until logout or password change, 50-year safety net (#424) |

All five have login, logout, change-password, forgot/reset-password (email link) and a date-of-birth step for teacher, student and parent. **WhatsApp OTP is not live** (draft PR #155).

### Forgot password (#451)

All portals use one screen (`app/components/ForgotPasswordForm.tsx`) and one response contract (`lib/forgotPassword.ts`). The API answers with a `status`: `sent` (with the **masked** email, e.g. `k****@gmail.com`), `not_found`, `no_contact` (account has no email, ask the school office), `ambiguous` (student only: the mobile/ID matches several accounts) or `rate_limited` (HTTP 429). Invalid input is 400.

- Student takes Student ID, email **or mobile** in one field; parent takes email or mobile; teacher takes email; school admin and platform admin (`/forgot-password`, `?role=platform`) take School ID or email. Mobile numbers match on the last 10 digits.
- The link always goes by email. WhatsApp is still queued as an extra channel when the account also has an email, but an account with only a phone gets `no_contact` because WhatsApp is not live.
- **Trade-off:** saying "not registered" lets someone test which emails/IDs exist. Mitigations: 5 attempts per 15 minutes per IP and per identifier, then a 30 minute block; only a masked address is shown; nothing but registered / not registered is revealed; deactivated and removed accounts look like "not found" and never get a link.

## Flow

```
credentials → POST /api/<portal>/auth/login → verify hash → sign JWT → HTTP-only cookie
first login → forced password change; school admin first login → /profile-setup
proxy.ts (Edge, jose only) redirects page requests without a valid cookie
each API route re-checks the session in Node (lib/auth.ts)
```

- `lib/auth-constants.ts` holds the cookie names and JWT secret so the Edge (`proxy.ts`) and Node runtimes cannot drift. In production the app **refuses to start without `JWT_SECRET`**.
- `proxy.ts` (not `middleware.ts`) is the Edge gate; it also blocks Platform Admin on the main domain and feeds Watchline.

## School staff sessions (#145)

- `getSession()` validates the JWT **and** the `user_sessions` row (not revoked, within 20 min idle and 12 h max, user active). Normal API calls count as activity; pollers pass `{ passive: true }`.
- `IdleSessionGuard` (mounted by `app/school-admin/layout.tsx`) heart-beats (`POST /api/auth/session`) and checks validity every 60 s, redirecting to `/login?role=school&reason=timeout`.
- A session ends on: logout, login as another user in the same browser, deactivation, password change (others) or reset (all).
- Adding staff: Settings → Staff Accounts → name, email, role. A one-time set-password link (48 h) is emailed; "Resend Invite Link" voids earlier links.
- **Setting a password** (first login or voluntary change, all five portals): `validateNewPassword()` (`lib/auth.ts`) is the one rule — 8–128 characters, upper + lower case, a number, a symbol, not a common password, not the login identifier itself; its character-class checks live in `lib/passwordPolicy.ts` so the New Password screen's live checklist can never drift from what the server actually enforces. First-login screens never ask for the current/temp password — the signed-in session (JWT `firstLogin`/`passwordChanged`, tamper-proof) is what decides that, not anything the client sends. (#277)
- The login page keeps `wlyl_last_staff_account` (name, email, role) in `localStorage` — never a password or session.
- Platform "Reset Password" for a school resets only the owner (the account with a `school_code`).

## Mobile sessions and login limits (#610)

- Parent, teacher and student apps (`x-wlyl-client: mobile`) stay signed in while used; a phone not opened for 90 days (`MOBILE_IDLE_DAYS`) is signed out. Logout, password change/reset, deactivation and credential resets still end it at once.
- Login limiter (`lib/authRateLimit.ts`, `LOGIN_LIMIT`): 8 tries per device and account, 100 per internet address (schools share one), 30 per account from anywhere, in 15 minutes. Password reset (`RECOVERY_LIMIT`): 4 / 40 / 10 an hour. A successful login clears the device and account counters, never the address counter.

## Known gaps

- Every protected API checks the session on the server and plan features are enforced in `proxy.ts` (#253) — see the architecture dossier §12.1 and `docs/KNOWN_ISSUES.md` for what remains.
- No 2FA or SSO. Two parallel teacher-auth route sets exist (`/api/teacher-auth/*`, `/api/teacher/auth/*`).

## Related

- [settings.md](settings.md), [staff.md](staff.md)
