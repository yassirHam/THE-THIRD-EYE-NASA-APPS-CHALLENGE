# Blind Pilot: automatic collection

When a participant finishes the 8 cases, the site posts their answers to `/api/pilot-submit`
(`frontend/api/pilot-submit.mjs`, a Vercel Function). The function validates every field, builds the rows
itself, and forwards them to one or both targets below. The participant sees "Submitted automatically", or a
download-the-CSV fallback if sending fails. The IP address and browser details are never read or forwarded.

Until at least one target is configured, the function answers `503` and participants see the CSV fallback.

## Target 1 (recommended): Google Sheet, the master table

1. Create a Google Sheet (private, owned by the team account).
2. **Extensions → Apps Script**, replace the code with `docs/pilot-collector/Code.gs`, save.
3. **Project Settings → Script properties → Add**: `PILOT_SHEET_SECRET` = a long random string
   (for example the output of `node -e "console.log(crypto.randomUUID()+crypto.randomUUID())"`).
4. **Deploy → New deployment → Web app**: Execute as **Me**, Who has access **Anyone**. Copy the `/exec` URL. https://script.google.com/macros/s/AKfycbz63Galj3kbllxlUi09xj4Lw65n5pK5bUJkfxX5XDLcD6xZVzm8-q75ueQyC2-gFHvVWA/exec
   "Anyone" only means the URL accepts requests; the script rejects anything without the secret, and the secret
   lives only in Apps Script and in Vercel, never in the browser.
5. In Vercel → Project → Settings → Environment Variables (Production and Preview):
   - `PILOT_SHEET_WEBHOOK_URL` = the `/exec` URL
   - `PILOT_SHEET_SECRET` = the same secret
6. Redeploy. The sheet gets two tabs: **Trials** (one row per decision, same columns as the CSV) and
   **Sessions** (one row per participant, with the optional briefing text). Repeated sends of the same
   session are ignored.

If you edit `Code.gs` later, use **Deploy → Manage deployments → Edit → New version** so the URL stays the same.

## Target 2 (optional): email with the CSV attached (Resend)

1. Create a Resend account and an API key.
2. In Vercel add `RESEND_API_KEY` and `PILOT_TO_EMAIL` (comma-separated for several people).
3. Optional `PILOT_FROM_EMAIL`. Without a verified domain, Resend's test sender `onboarding@resend.dev` can
   only deliver to the email address that owns the Resend account.

## Check it

- `npm run test:pilot` (in `frontend/`) runs the unit tests and a full browser run against a fake sheet.
- After deploying, finish one session yourself with the role "Other" and delete that row afterwards.

## Limits

- Anyone can post to `/api/pilot-submit`. Submissions are strictly validated, but a determined person could add
  fake sessions. Watch for odd rows (very fast answers are flagged in `fast_response_under_5s`) and keep the
  participant codes you handed out, or give each participant a link with `?group=a` / `?group=b` and check that
  the group matches.
- Vercel keeps its own request logs (including IP addresses) for a short time as the hosting provider; the app
  itself does not store them.
