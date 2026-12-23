# Fake News Detector

A full-stack app that takes **text, images, audio, or video**, converts everything to text,
and runs it through a combined **heuristic + AI credibility analysis** pipeline.

⚠️ **Read this first:** No tool — this one included — can definitively prove a claim is "true"
or "false." This app estimates *credibility signals* (sensational language, missing sources,
AI-based reasoning about consistency/verifiability, etc.) to help you think critically. Always
verify important claims against trusted primary sources.

---

## How it works

| Input | Conversion step | Where it runs |
|---|---|---|
| Text | none needed | — |
| Image | OCR (Tesseract.js) | In your browser |
| Audio | Speech-to-text (Whisper-tiny via transformers.js) | In your browser |
| Video | Audio track extracted, then same speech-to-text | In your browser |

All extracted/typed text is then sent to the backend, which runs:
1. **Heuristic checks** — clickbait phrasing, emotional-language density, conspiracy markers,
   missing sources/citations, excessive caps/punctuation, input length.
2. **AI analysis** — Claude reasons about sourcing, internal consistency, and verifiability,
   and returns a verdict, confidence, red flags, and supporting signals.

The two scores are combined into a final verdict: **Likely Real / Likely Fake / Uncertain**.

### Added features

- Optional email/password accounts (passwords are stored as salted scrypt hashes).
- Account dashboard with analysis counts, recent history, and history clearing.
- A per-account trusted-source library. Analysis uses lexical overlap retrieval to select up to three matching source documents and supplies those excerpts to the AI prompt (RAG). The result lists the retrieved source titles. Source text is user-provided and is not independently verified.
- English, Hindi, and Spanish controls for the primary navigation and text analysis action.
- Dark/light appearance and history/disclaimer preferences.
- Guests can still analyze without signing in; account history and RAG source library require sign-in.

Account and source data are kept in `backend/user-data.json`, created on first account or source save. Keep this file private and back it up if needed. The current account implementation is intended for a single-process local or prototype deployment; use a database, secure cookie sessions, HTTPS, and production-grade session management before exposing it publicly.

### Important limitation: audio/video transcription

In-browser transcription uses a small, free Whisper model (`whisper-tiny.en`) run entirely
client-side via [transformers.js](https://github.com/xenova/transformers.js) — no audio ever
leaves the user's browser, and no paid API key is needed for this part. Tradeoffs:

- Works best on clear, single-speaker, English audio under ~2 minutes.
- The first transcription in a session downloads the model (~40MB) to the browser cache.
- Accuracy is noticeably lower than paid APIs (e.g. OpenAI Whisper API, Deepgram, AssemblyAI).
- You can always **edit the transcript by hand** before analyzing — the app supports this
  directly, so this is a completely usable fallback path.

If you want higher accuracy, swap `getTranscriber()` in `frontend/app.js` for a call to a
paid transcription API instead.

---

## Project structure

```
fake-news-detector/
├── backend/
│   ├── server.js              # Express API server
│   ├── analysis/
│   │   ├── heuristics.js      # Rule-based credibility checks
│   │   └── aiAnalysis.js      # Claude-powered credibility analysis
│   ├── package.json
│   └── .env.example
└── frontend/
    ├── index.html
    ├── style.css
    └── app.js                 # Tabs, OCR, in-browser transcription, API calls
```

---

## Setup

### 1. Backend

```bash
cd backend
npm install
cp .env.example .env
```

Edit `.env` and add your Anthropic API key (get one at https://console.anthropic.com/):

```
ANTHROPIC_API_KEY=sk-ant-...
CLAUDE_MODEL=claude-sonnet-5
PORT=5050
ALLOWED_ORIGINS=http://localhost:5500,http://127.0.0.1:5500
```

Then run it:

```bash
npm start
```

You should see: `Fake News Detector backend running on http://localhost:5050`

Verify it's alive:

```bash
curl http://localhost:5050/api/health
```

Demo mode
---

If you don't have an Anthropic API key but want the frontend to show realistic AI
analysis fields for demos, enable the built-in demo mode by setting `DEMO_AI=true`
in your `.env` file (this is already the default in the provided `.env.example`).

Example `.env` snippet for local demo usage:

```
ANTHROPIC_API_KEY=
DEMO_AI=true
PORT=5050
ALLOWED_ORIGINS=http://localhost:3000
```

When `DEMO_AI=true` and `ANTHROPIC_API_KEY` is empty, the backend returns a
deterministic mocked AI response so you can test the full UI without external
API keys. To use real AI analysis, add a valid `ANTHROPIC_API_KEY` and set
`DEMO_AI=false`.

### 2. Frontend

The frontend is plain HTML/CSS/JS — no build step needed. Serve it with any static server
(opening `index.html` directly via `file://` will *not* work because of browser module/CORS
restrictions). The simplest options:

```bash
cd frontend
npx serve -l 5500
# or: python3 -m http.server 5500
```

Then open **http://localhost:5500** in your browser.

Sign in or choose **Create account** to enable the account dashboard and source library. Add trusted text excerpts under Dashboard; when an analysis overlaps with a saved source, the backend retrieves it and sends it as context to Claude. Retrieval is keyword based and will not discover live web sources.

If your backend runs somewhere other than `http://localhost:5050`, set it before `app.js` loads
by adding this to `index.html`'s `<head>`:

```html
<script>window.BACKEND_URL = "https://your-backend-domain.com";</script>
```

---

## Deploying

- **Backend**: any Node host (Render, Railway, Fly.io, a VPS, etc.). Set `ANTHROPIC_API_KEY`
  and `ALLOWED_ORIGINS` as environment variables in your hosting platform.
- **Frontend**: any static host (Vercel, Netlify, GitHub Pages, S3+CloudFront). Just make sure
  `window.BACKEND_URL` points at your deployed backend, and that backend's `ALLOWED_ORIGINS`
  includes your frontend's domain.

---

## Extending this project

- **Better transcription**: swap the client-side Whisper-tiny call for a server-side call to
  a paid transcription API (send the audio file to your backend, which forwards it).
- **OCR on video frames**: sample frames from the `<video>` element onto a `<canvas>` and run
  them through Tesseract.js, then merge with the speech transcript — useful for on-screen
  captions/headlines in video misinformation.
- **Source cross-referencing**: add a web-search step (e.g. via a search API) so the AI step
  can check specific claims against live news results instead of reasoning from memory alone.
- **User accounts / history**: add a database to save past analyses.

---

## Disclaimer

This project is a media-literacy aid, not a fact-checking authority. It can be wrong in both
directions — flagging real news as suspicious, or missing well-written misinformation. Use it
as one input among several (established fact-checkers, primary sources, multiple outlets) when
evaluating a claim.
