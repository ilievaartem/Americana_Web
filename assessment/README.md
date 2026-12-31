# Americana adaptive English assessment

A separate, local application that estimates a learner's English level from A1 to C2. A teacher sends an invitation, the
student takes an adaptive test of about 45 minutes, and both receive a detailed report. The result is an estimate for
choosing a course. It is not a CEFR certificate.

The interface is in Ukrainian. The application is not part of the public Americana website and must not be deployed.
How it works, what was measured and what is still weak: [docs/ASSESSMENT.md](docs/ASSESSMENT.md).

## Start it locally

You need Docker and about 8 GB of free disk space. Run these commands in `assessment`:

```powershell
npm run setup -- --teacher=teacher@example.com
```

```powershell
docker compose up --build -d
```

`setup` creates the teacher sign-in key and the encryption key in `.review.env`, which Git ignores. It keeps values that
already exist and prints no secrets. The first start downloads Whisper `base.en` and Qwen3 4B (about 2.5 GB). With an
NVIDIA card scoring is much faster:

```powershell
docker compose -f compose.yml -f compose.gpu.yml up --build -d
```

| Address | What it is |
|---|---|
| http://localhost:3100/english-assessment/review/ | Teacher dashboard. Sign in with `ASSESSMENT_REVIEW_KEY` from `.review.env`. |
| http://localhost:3100/english-assessment/ | Student page. It needs an invitation link. |
| http://localhost:8025 | Mailpit. It catches every email on this computer, nothing is sent outside. |

`docker compose down` stops the services and keeps the data. Adding `-v` also deletes the stored results.

## Settings

Defaults without secrets are in [compose.env](compose.env). Put your own values in `.review.env`, one `NAME=value` per line.

| Name | Meaning |
|---|---|
| `ASSESSMENT_REVIEW_KEY` | Teacher sign-in key, at least 24 characters. |
| `ASSESSMENT_DATA_KEY` | Encrypts answers, recordings, snapshots and queued emails. If you lose it, stored data is unreadable. |
| `ASSESSMENT_TEACHER_EMAIL` | Receives completion reports. Empty means only students get a report. |
| `ASSESSMENT_PUBLIC_URL` | Address used in email links. |
| `ASSESSMENT_COOKIE_SECURE` | `1` when the site is served over HTTPS. |
| `ASSESSMENT_SMTP_HOST`, `_PORT`, `_SECURE`, `_USER`, `_PASS`, `_FROM` | Mail server. Set these to send real email. |
| `ASSESSMENT_OLLAMA_MODEL` | Another local model. It is read from the shell. Recalibrate the scorer after changing it. |

## Develop and test

```powershell
npm ci
```

```powershell
npm run typecheck; npm run lint; npm run test:unit; npm run test:grader
```

Browser tests use a stand-in grader and mail server. Next.js fixes the API address at build time, so build for the test port first:

```powershell
$env:ASSESSMENT_API_URL = 'http://127.0.0.1:3111'; npm run build; npm run test:e2e
```

The checks with real models (speech, scoring, question generation, a complete live attempt) are described in
[docs/ASSESSMENT.md](docs/ASSESSMENT.md#tests-and-measurements).

Sources and licences of photos and recordings are on the credits page and in
[public/media/listening-sources.md](public/media/listening-sources.md).
