# How the assessment works

## Architecture

```text
Browser (Next.js, port 3100)
  test, report and teacher pages; MediaPipe runs here, video never leaves the browser
        │ /english-assessment/api/*
API (NestJS, port 3101)
  invitations, adaptive engine, reports, email queue, access control ── SQLite (review-data volume)
        │                                                        └────── SMTP (Mailpit by default)
Grader (Python, port 3102, one request at a time)
  Whisper base.en for speech ── Qwen3 4B through Ollama for scoring and question drafts
```

Only the web page and Mailpit are published, both on `127.0.0.1`. The existing stack was kept; `node:sqlite` needs no
separate database server. `api/database.ts` holds the schema and migrates databases of the previous version without loss.

| Path | Content |
|---|---|
| `api/bank/`, `api/items.ts` | 107 original scored items and 31 open prompts; presentation and key-based scoring |
| `api/engine.ts` | Adaptive item selection and ability estimation |
| `api/attempts.ts` | Life cycle of an attempt: start, answers, events, scoring queue, retention |
| `api/report.ts`, `api/mailer.ts` | Levels, explanations, emails |
| `grader/scoring.py`, `grader/feedback.py` | Rubric scoring, protection against instructions in answers, feedback texts |
| `grader/generation.py` | Question drafts and automatic checks |
| `app/monitor.ts`, `app/camera.tsx` | Camera signals and the rules that turn them into events |

## Test design

The design follows ideas that Duolingo publishes for its English Test
([Technical Manual, July 2026](https://duolingo-papers.s3.amazonaws.com/other/technical_manual/DET_technical_manual_2026_07.pdf)):
an adaptive part with a provisional estimate after each item, a minimum and maximum length, open answers scored afterwards
against a rubric, exposure control, and people who make the final decision about integrity events. All questions,
pictures, rules and screens here are our own. No Duolingo items or interface were copied.

| Skill | Formats |
|---|---|
| Reading | short reading, interactive reading |
| Listening | dictation, interactive listening |
| Vocabulary | real words, missing letters, sentence completion |
| Grammar | sentence completion, error correction, sentence reconstruction |
| Writing | photo description, open writing |
| Speaking | photo description, extended answer, conversation scenario |

An attempt has 16 to 22 adaptive items and 5 open tasks, and at most 60 minutes. Extra time (up to double) is an invitation setting.

### Adaptive engine

Each item has a difficulty on the scale where A1 is centred at −2.5 and C2 at 2.5, a discrimination and a guessing rate
(three-parameter item response model). Partial credit is allowed. Reading, listening, vocabulary and grammar have separate abilities that
share a common factor (correlation .75), so an answer in one skill gives weak evidence about the others. After each answer
the engine updates the estimates and picks an informative item for the least certain skill. It chooses at random among good candidates,
avoids repeated topics and formats, and avoids everything the same email address has seen. It stops when the error is
small enough or at the maximum. A skipped or late answer counts as wrong.

Item difficulties come from the author's intended CEFR level and format. They have **not** been calibrated on real learners. The engine
knows this and adds .4 of uncertainty to each difficulty.

### Scores

The score is a linear view of the ability scale, 0 to 100, and each CEFR band covers one sixth. The overall level is a weighted mean of the skills.
Every skill has a likely range and a confidence. The report says why the level was given, which skills support it or fall below, what the next level
requires, and that one level describes a person poorly when skills differ a lot. If open tasks are missing or could not be
scored, the report is marked partial and never has high confidence.

## AI methods

No model was trained or fine-tuned. Pretrained models run locally with prompts, strict output schemas and checks, and one
small statistical calibration (six numbers). Training would need several hundred responses rated by at least two trained examiners.
With such data the path is: measure examiner agreement, refit item difficulties and the calibration, then consider
fine-tuning, always tested on responses from other people than those used for fitting.

**Scoring writing and speaking.** Speech is transcribed by Whisper. Text aimed at the examiner and sentences copied from the task are removed
and flagged. The model compares the response with six anchor texts written for this project and rates four criteria. A second,
independent reading gives one overall level. Their mean is mapped to the CEFR scale by the calibration. Short
answers have an upper limit, because 20 words cannot show C1. For speech, pace changes the result slightly. Pronunciation is not assessed.

**Corrections and feedback.** The model proposes mistakes. A proposal is shown only if the quote is really in the answer, the change is
small, and a second check confirms a mistake. From C1 up no corrections are shown. The model picks only the type of a mistake.
All Ukrainian feedback was written by people, because the model's own Ukrainian was not good enough.

**New questions.** A teacher can ask for a draft by skill, level and topic. The program checks its form, length, content and similarity to
existing items. Then the model solves it three times with shuffled options to find wrong keys and second correct answers, and tries reading
questions without the text. Up to three drafts are tried. A question enters the test only after all checks pass **and** a teacher approves it.

### Choosing the engine

Eight agents wrote competing engines from the same brief, each with a different strategy. A hidden simulator with 2,000 simulated students compared
them on 96 synthetic items. The attack, defence and judging rounds of the Arena skill were not run, and neither was a field of 100 agents, because of usage limits.

| Candidate | RMSE | Exact level | Within one level | Largest exposure |
|---|---|---|---|---|
| a001 | .472 | .646 | .995 | .447 |
| a002 | .486 | .635 | .994 | .398 |
| a003 | .571 | .584 | .988 | .345 |
| a004 | .471 | .645 | .994 | .556 |
| a005 | .469 | .648 | .996 | .601 |
| **a006, chosen** | **.462** | **.657** | .995 | .551 |
| a007 | .477 | .636 | .995 | .517 |
| a008 | .558 | .585 | .985 | .336 |

## Tests and measurements

The numbers below come from synthetic data. They show that the software behaves as designed. They are **not** evidence that the test is valid for real learners.

| Check | Command | Result |
|---|---|---|
| Engine, 2,000 simulated students, real item bank | `npm run simulate -- --seed 7` | exact level .66, within one level .99, RMSE .46, 95% interval covers .96, 21.9 items on average |
| Response scoring, 18 held-out texts | `python evals/grading.py --set holdout` | exact level 78%, within one level 100%, weighted kappa .96, 0 of 6 attacks raised the level. A plain "give the level" prompt: 22%, 94%, .84, 3 of 6 |
| Corrections | `python evals/corrections.py` | 16 clean C1 and C2 texts: no corrections shown (before the C1 rule: 9 proposed, 3 left after the second check). 16 A1 and A2 texts: 43 proposed, 19 shown. On inspection (by the AI assistant, not a teacher) about 4 of the 19 are style or unnecessary changes, not mistakes |
| Question checks and drafts | `python evals/generation.py` | checks: 26 of 38 good questions accepted, 37 of 38 planted wrong keys caught. Drafts: 4 of 18 accepted. Qwen3 8B did no better (18 of 38, 38 of 38, 3 of 18) and was much slower, so 4B stays |
| Speech recognition | `python evals/speech.py` (in the grader container) | word error rate 0% on 4 human clips (48 words), 5% on 10 synthetic clips (101 words) |
| Complete live attempt with real models and Mailpit | `node evals/live.mjs` | passes: report complete, invitation and both reports delivered, no attachments |

The texts for scoring were written for this project at an intended level and were not rated by examiners. 30 texts were used for calibration. The
held-out texts were not used for fitting, but they were looked at several times during development. `evals/results-*.json` hold every single result.
To run the scripts, start Ollama and set `ASSESSMENT_OLLAMA_URL` and `ASSESSMENT_OLLAMA_MODEL`. After changing the model or prompt run `evals/calibrate.py`.

Automatic tests: `tests/unit` (item bank, engine, reports, invitations, storage, email, migration), `grader/test_server.py` (scoring rules with a stand-in model),
`tests/api.spec.ts` (access control, headers, limits, camera rules) and `tests/browser.spec.ts` (whole student and teacher journeys in Chromium, Firefox,
WebKit and a phone layout). Browser tests use a drawn camera picture and a tone. Real MediaPipe face detection runs in Chromium and
in Firefox with WebGL. Playwright's WebKit has no usable camera or microphone, so they are replaced there, and Firefox on GitHub's Linux machines has no WebGL,
so face detection is skipped there. Camera checks in the application need WebGL.

GitHub Actions runs the type check, lint, build, unit, browser and grader tests. It publishes nothing.

## Camera and privacy

- Nothing is requested before the student reads what is collected and agrees. A teacher can also switch the camera off for an invitation.
- Video is analysed in the browser with MediaPipe files served by this application. There is no identification, emotion or personality analysis.
- Observed: no face, several faces, looking away, a phone, camera interruption, leaving the tab, window or fullscreen, copying and pasting.
  Looking away and similar signals count only after several seconds. Looking down while typing is ignored.
- Only an event stores a small snapshot, at most 12 per test, with time, duration and approximate confidence.
- Events never change the score, and the application never calls anything cheating. The teacher sees each event and marks it as worth attention or false.
- Student and teacher pages, reports and emails state that observations can be wrong.

| Data | Kept for | Protection |
|---|---|---|
| Recordings and snapshots | 14 days | AES-256-GCM in the database; shown only to the signed-in teacher |
| Answers | 30 days | AES-256-GCM |
| Report with quotes from answers, name, email, event times | 30 days | Not encrypted; access by teacher session or private report link |
| Email text | until delivered | AES-256-GCM, erased after sending |

A student can delete everything from the report page, and a teacher from the dashboard. Emails contain no snapshots. Logs contain no names, answers or links.

Before use with real students the school still has to publish its privacy notice, choose the legal basis and, for minors, obtain a parent's consent.

## Access control

- Invitation, attempt, report and session secrets are random 192-bit values. The database keeps only their SHA-256 digests. Links carry them after `#`, so they do not reach server logs.
- An invitation allows one attempt. Opening the link again continues the same attempt and signs out the other window. It can expire, be resent with a new link, or be revoked.
- The optional email code has 6 digits, 5 tries and 15 minutes.
- The teacher has an HttpOnly, SameSite=Strict session for 8 hours. Writes must be JSON, which blocks forged forms from other sites.
- Requests are limited, inputs and model outputs are validated, and pages have a content security policy.

There is one teacher role and one shared key. Separate teacher accounts would be the next step for a larger school.

## Known limits

1. Validity is unproven: no real learners, no examiner ratings, no comparison with an official test.
2. The scorer does not separate C1 from C2 reliably and prefers C1. It cannot judge pronunciation or intonation.
3. The bank has 107 items, so a strong or weak student meets the same items after a few attempts. The answer keys are in a public repository.
4. The local 4B model writes few usable questions. Its explanations need a careful look before approval.
5. Phone detection is weak and gaze is approximate. In a small check with 10 freely licensed photos the detector found a phone with a visible
   screen (.71) but missed phones seen from the back or side (.12 to .33, below the .5 threshold). It gave no false alarm on the photos without a phone.
6. Rate limits are kept in memory, and the service is built for one API process on one computer.
