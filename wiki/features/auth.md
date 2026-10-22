# Authentication & Access

**Status:** 5 Built · **Last verified against the code:** 2026-09-21
Full model: [`docs/product/features/00-platform-architecture.md`](../../docs/product/features/00-platform-architecture.md) §5.

---

## Overview

Each portal has its own login and its own cookie. Schools are never selected by the browser: the login decides the school and every school route compares the requested `school_id` with the session.

| Portal | Cookie | Login identifier | Session |
|---|---|---|---|
| Platform Admin | `wlyl-platform` | email + password | JWT 7 days; admin subdomain only |
| School Admin / Principal / VP | `wlyl-auth` | **own email** + password (School ID is not a login) | JWT (12 h cap) + revocable `user_sessions` row: **20 min idle / 12 h max**, browser-session cookie |
| Teacher | `wlyl-teacher` | employee id + password | JWT 7 days |
| Student | `wlyl-student` | system student id (`wlyl-stu-…`) + password | JWT 7 days |
| Parent | `wlyl-parent` | email **or** phone + password | JWT 7 days |

All five have login, logout, change-password, forgot/reset-password (email link) and a date-of-birth step for teacher, student and parent. Parents, students, teachers and school staff can also reset with a **6-digit WhatsApp code** (below). It needs WhatsApp to be connected (Meta setup); until then the code is printed in the server log in development only.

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

## Known gaps

- Every protected API checks the session on the server and plan features are enforced in `proxy.ts` (#253) — see the architecture dossier §12.1 and `docs/KNOWN_ISSUES.md` for what remains.
- No 2FA or SSO. Two parallel teacher-auth route sets exist (`/api/teacher-auth/*`, `/api/teacher/auth/*`).

## Related

- [settings.md](settings.md), [staff.md](staff.md)

## Student, teacher and school-staff password reset by WhatsApp code

On the student, teacher and school-admin **Forgot password** pages:
1. Choose **Email link** (as before) or **WhatsApp code**.
2. Enter your login: a student's roll number or email; a teacher's email; a staff member's login email.
3. A 6-digit code goes to the WhatsApp number on the account:
   - a **student** without a number of their own gets it on a parent's number;
   - **school staff** get it on the mobile on their profile.
4. Enter the code, and you go straight to your portal's normal **set a new password** page. The same password rules apply, and every session is signed out.

Rules:
- **Privacy:** the answer is the same whether or not the login exists or has a number.
- **Code limits:**
  - valid 5 minutes, single use, 5 wrong tries;
  - 30 s between codes, 3 an hour per account;
  - per-IP and per-login limits, and a daily cap shared with the parent flow.
- **No WhatsApp:** a school whose WhatsApp is off or closed sends nothing; the person uses the email link.
- **Platform admins:** not included; email only.

Code: `lib/accountOtp.ts`, `/api/auth/otp/send`, `/api/auth/otp/verify`, `components/auth/WhatsAppCodeReset.tsx`.

## Parent password reset by WhatsApp code (#152)

Parent Auth: phone/email + password; forgot-password sends a 6-digit code to the parent's WhatsApp number (Meta Cloud API, Authentication template, one WLYL-owned sender). Code → single-use 10-minute ticket → new password. Tables: `otp_challenges` (HMAC-hashed codes), `password_reset_tokens` (`role = 'parent_otp'`), `whatsapp_messages` (delivery log, never the code). Sender and webhook: `lib/whatsapp.ts` `sendWhatsappOtp()`, `/api/whatsapp/webhook`. See `DOCS/WHATSAPP-SETUP.md`.
