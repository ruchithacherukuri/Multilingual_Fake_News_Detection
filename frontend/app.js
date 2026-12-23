import { waitForBackend } from "./backend.mjs";

// ---- Config ----
const BACKEND_URL = window.BACKEND_URL || "http://localhost:5050";
let authToken = localStorage.getItem("fnd-token") || "";
document.getElementById("backend-url-label").textContent = BACKEND_URL;

async function ensureBackendReady() {
  try {
    await waitForBackend(BACKEND_URL, { maxAttempts: 8, retryIntervalMs: 1000, timeoutMs: 2500 });
  } catch (err) {
    console.warn("Backend not ready yet:", err);
  }
}

await ensureBackendReady();

// ---- Tabs ----
const tabs = document.querySelectorAll(".tab");
const panels = document.querySelectorAll(".panel");
tabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    tabs.forEach((t) => t.classList.remove("active"));
    panels.forEach((p) => p.classList.remove("active"));
    tab.classList.add("active");
    document.getElementById(`panel-${tab.dataset.tab}`).classList.add("active");
  });
});

// ---- Error banner ----
const errorBanner = document.getElementById("error-banner");
function showError(msg) {
  errorBanner.textContent = msg;
  errorBanner.hidden = false;
}
function clearError() {
  errorBanner.hidden = true;
  errorBanner.textContent = "";
}

// =====================================================================
// TEXT TAB
// =====================================================================
document.getElementById("analyze-text-btn").addEventListener("click", () => {
  const text = document.getElementById("text-input").value.trim();
  if (!text) return showError("Please paste some text first.");
  analyze(text, "text");
});

// =====================================================================
// IMAGE TAB — OCR via Tesseract.js
// =====================================================================
const imageInput = document.getElementById("image-input");
const imagePreview = document.getElementById("image-preview");
const imageProgress = document.getElementById("image-progress");
const imageProgressLabel = document.getElementById("image-progress-label");
const imageExtracted = document.getElementById("image-extracted");
const analyzeImageBtn = document.getElementById("analyze-image-btn");

imageInput.addEventListener("change", async () => {
  clearError();
  const file = imageInput.files[0];
  if (!file) return;

  imagePreview.innerHTML = `<img src="${URL.createObjectURL(file)}" alt="preview" />`;
  imageExtracted.value = "";
  analyzeImageBtn.disabled = true;
  imageProgress.hidden = false;
  imageProgressLabel.textContent = "Running OCR…";

  try {
    const result = await Tesseract.recognize(file, "eng", {
      logger: (m) => {
        if (m.status === "recognizing text") {
          imageProgressLabel.textContent = `Running OCR… ${Math.round(m.progress * 100)}%`;
        } else if (m.status) {
          imageProgressLabel.textContent = m.status;
        }
      }
    });
    imageExtracted.value = result.data.text.trim();
    analyzeImageBtn.disabled = !imageExtracted.value;
  } catch (err) {
    console.error(err);
    showError("OCR failed: " + err.message);
  } finally {
    imageProgress.hidden = true;
  }
});

analyzeImageBtn.addEventListener("click", () => {
  const text = imageExtracted.value.trim();
  if (!text) return showError("No extracted text to analyze.");
  analyze(text, "image");
});

// =====================================================================
// AUDIO / VIDEO TABS — in-browser Whisper-tiny transcription via transformers.js
// =====================================================================
let transcriberPromise = null;
async function getTranscriber(onProgress) {
  if (!transcriberPromise) {
    transcriberPromise = (async () => {
      const { pipeline } = await import(
        "https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2"
      );
      return pipeline("automatic-speech-recognition", "Xenova/whisper-tiny.en", {
        progress_callback: onProgress
      });
    })();
  }
  return transcriberPromise;
}

// Decode any audio/video file's audio track into a 16kHz mono Float32Array,
// which is what Whisper expects.
async function fileToWhisperAudio(file) {
  const arrayBuffer = await file.arrayBuffer();
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const decoded = await audioCtx.decodeAudioData(arrayBuffer.slice(0));

  const targetRate = 16000;
  const offlineCtx = new OfflineAudioContext(
    1,
    Math.ceil(decoded.duration * targetRate),
    targetRate
  );
  const source = offlineCtx.createBufferSource();

  // Downmix to mono if needed
  let monoBuffer = decoded;
  if (decoded.numberOfChannels > 1) {
    monoBuffer = audioCtx.createBuffer(1, decoded.length, decoded.sampleRate);
    const channelData = monoBuffer.getChannelData(0);
    for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
      const data = decoded.getChannelData(ch);
      for (let i = 0; i < data.length; i++) {
        channelData[i] = (channelData[i] || 0) + data[i] / decoded.numberOfChannels;
      }
    }
  }

  source.buffer = monoBuffer;
  source.connect(offlineCtx.destination);
  source.start(0);
  const rendered = await offlineCtx.startRendering();
  return rendered.getChannelData(0);
}

function setupMediaFlow({ inputId, progressId, progressLabelId, extractedId, btnId, sourceType, extractLabel }) {
  const input = document.getElementById(inputId);
  const progress = document.getElementById(progressId);
  const progressLabel = document.getElementById(progressLabelId);
  const extracted = document.getElementById(extractedId);
  const btn = document.getElementById(btnId);

  input.addEventListener("change", async () => {
    clearError();
    const file = input.files[0];
    if (!file) return;

    extracted.value = "";
    btn.disabled = true;
    progress.hidden = false;
    progressLabel.textContent = extractLabel + "…";

    try {
      progressLabel.textContent = "Decoding audio track…";
      const audioData = await fileToWhisperAudio(file);

      progressLabel.textContent = "Loading speech model (first run downloads ~40MB, cached after)…";
      const transcriber = await getTranscriber((p) => {
        if (p.status === "progress") {
          progressLabel.textContent = `Downloading model… ${Math.round(p.progress || 0)}%`;
        }
      });

      progressLabel.textContent = "Transcribing…";
      const output = await transcriber(audioData, { chunk_length_s: 30, stride_length_s: 5 });
      extracted.value = (output.text || "").trim();
      btn.disabled = !extracted.value;
    } catch (err) {
      console.error(err);
      showError(
        `Transcription failed (${err.message}). You can type/paste a transcript manually instead.`
      );
      btn.disabled = false; // allow manual entry + analyze
    } finally {
      progress.hidden = true;
    }
  });

  // Allow analyzing manually-typed/edited transcripts even if auto-transcription failed
  extracted.addEventListener("input", () => {
    btn.disabled = !extracted.value.trim();
  });

  btn.addEventListener("click", () => {
    const text = extracted.value.trim();
    if (!text) return showError("No transcript to analyze.");
    analyze(text, sourceType);
  });
}

setupMediaFlow({
  inputId: "audio-input",
  progressId: "audio-progress",
  progressLabelId: "audio-progress-label",
  extractedId: "audio-extracted",
  btnId: "analyze-audio-btn",
  sourceType: "audio",
  extractLabel: "Preparing audio"
});

setupMediaFlow({
  inputId: "video-input",
  progressId: "video-progress",
  progressLabelId: "video-progress-label",
  extractedId: "video-extracted",
  btnId: "analyze-video-btn",
  sourceType: "video",
  extractLabel: "Preparing video"
});

// =====================================================================
// ANALYSIS CALL + RESULTS RENDERING
// =====================================================================
const resultsSection = document.getElementById("results");
const verdictBadge = document.getElementById("verdict-badge");
const scoreBarFill = document.getElementById("score-bar-fill");
const scoreLabel = document.getElementById("score-label");
const aiSummary = document.getElementById("ai-summary");
const aiRedFlags = document.getElementById("ai-red-flags");
const aiSupportFlags = document.getElementById("ai-support-flags");
const aiRecommendation = document.getElementById("ai-recommendation");
const heuristicList = document.getElementById("heuristic-list");
const disclaimerEl = document.getElementById("disclaimer");

const VERDICT_LABELS = {
  likely_real: "✅ Likely Real",
  likely_fake: "🚫 Likely Fake / Misleading",
  uncertain: "❓ Uncertain"
};

async function analyze(text, sourceType) {
  clearError();
  resultsSection.hidden = false;
  resultsSection.scrollIntoView({ behavior: "smooth", block: "start" });
  verdictBadge.textContent = "Analyzing…";
  verdictBadge.className = "verdict-badge";
  scoreBarFill.style.width = "0%";
  scoreLabel.textContent = "Credibility score: —";
  aiSummary.textContent = "Analyzing…";
  aiRedFlags.innerHTML = "";
  aiSupportFlags.innerHTML = "";
  aiRecommendation.textContent = "";
  heuristicList.innerHTML = "";

  try {
    await ensureBackendReady();
    const res = await fetch(`${BACKEND_URL}/api/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}) },
      body: JSON.stringify({ text, sourceType, saveHistory: document.getElementById("setting-save").checked })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Analysis failed.");

    renderResults(data);
  } catch (err) {
    console.error(err);
    showError("Could not reach the analysis backend: " + err.message + " (Is the backend server running?)");
    verdictBadge.textContent = "Error";
  }
}

function renderResults(data) {
  const verdict = data.finalVerdict || "uncertain";
  verdictBadge.textContent = VERDICT_LABELS[verdict] || verdict;
  verdictBadge.className = "verdict-badge " + verdict;

  scoreBarFill.style.width = `${data.combinedScore}%`;
  scoreLabel.textContent = `Credibility score: ${data.combinedScore} / 100`;

  if (data.ai) {
    aiSummary.textContent = data.ai.summary || "No summary provided.";
    (data.ai.red_flags || []).forEach((f) => {
      const li = document.createElement("li");
      li.textContent = f;
      aiRedFlags.appendChild(li);
    });
    if ((data.ai.red_flags || []).length === 0) {
      aiRedFlags.innerHTML = "<li>None noted.</li>";
    }
    (data.ai.supporting_signals || []).forEach((f) => {
      const li = document.createElement("li");
      li.textContent = f;
      aiSupportFlags.appendChild(li);
    });
    if ((data.ai.supporting_signals || []).length === 0) {
      aiSupportFlags.innerHTML = "<li>None noted.</li>";
    }
    aiRecommendation.textContent = data.ai.recommendation ? "💡 " + data.ai.recommendation : "";
  } else {
    aiSummary.textContent = data.aiError
      ? `AI analysis unavailable: ${data.aiError}`
      : "AI analysis unavailable.";
  }

  (data.heuristics?.findings || []).forEach((f) => {
    const li = document.createElement("li");
    li.textContent = `${f.triggered ? "⚠️" : "✓"} ${f.label}: ${f.detail}`;
    li.className = f.triggered ? "triggered" : "ok";
    heuristicList.appendChild(li);
  });

  disclaimerEl.textContent = data.disclaimer || "";
  let sourceNote = document.getElementById("retrieval-note");
  if (!sourceNote) { sourceNote = document.createElement("p"); sourceNote.id = "retrieval-note"; sourceNote.className = "hint"; resultsSection.appendChild(sourceNote); }
  sourceNote.textContent = data.retrievedSources?.length ? `RAG retrieved: ${data.retrievedSources.map(s => `${s.title} (${s.relevance})`).join(", ")}` : "RAG: no matching saved sources were retrieved.";
}

const apiHeaders = () => ({ "Content-Type": "application/json", ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}) });
const accountDialog = document.getElementById("auth-dialog"); let registerMode = false; let signedInUser = null;
const accountBtn = document.getElementById("account-btn");
function setAccount(user = signedInUser) { signedInUser = user; const display = user?.name || (user?.email ? user.email.split("@")[0] : "Guest mode"); document.getElementById("account-label").textContent = display; document.getElementById("account-email").textContent = user?.email || "Sign in for saved work"; document.getElementById("account-avatar").textContent = display.slice(0, 1).toUpperCase(); accountBtn.textContent = authToken ? "↗" : "＋"; accountBtn.setAttribute("aria-label", authToken ? "Sign out" : "Sign in"); if (authToken) refreshDashboard(); }
accountBtn.addEventListener("click", async () => { if (authToken) { try { await fetch(`${BACKEND_URL}/api/auth/logout`, { method: "POST", headers: apiHeaders() }); } catch {} authToken = ""; localStorage.removeItem("fnd-token"); setAccount(null); } else accountDialog.showModal(); });
function setAuthMode(isRegister) { registerMode = isRegister; document.getElementById("auth-heading").textContent = isRegister ? "Create your account" : "Welcome back"; document.getElementById("auth-subtitle").textContent = isRegister ? "Set up an account to save your research." : "Sign in to view your saved work."; document.getElementById("auth-submit").textContent = isRegister ? "Create account" : "Sign in"; document.getElementById("auth-mode").textContent = isRegister ? "Sign in" : "Create an account"; document.getElementById("auth-switch-copy").textContent = isRegister ? "Already have an account?" : "New to SignalCheck?"; document.getElementById("auth-name-label").hidden = !isRegister; document.getElementById("auth-name").hidden = !isRegister; document.getElementById("auth-confirm-label").hidden = !isRegister; document.getElementById("auth-confirm").hidden = !isRegister; document.getElementById("auth-password").autocomplete = isRegister ? "new-password" : "current-password"; }
document.getElementById("auth-mode").addEventListener("click", () => setAuthMode(!registerMode));
document.getElementById("auth-submit").addEventListener("click", async () => { const error = document.getElementById("auth-error"); error.textContent = ""; const email = document.getElementById("auth-email").value.trim(); const password = document.getElementById("auth-password").value; if (!email || !document.getElementById("auth-email").checkValidity()) { error.textContent = "Enter a valid email address."; return; } if (password.length < 8) { error.textContent = "Password must be at least 8 characters."; return; } if (registerMode && password !== document.getElementById("auth-confirm").value) { error.textContent = "The passwords do not match."; return; } try { const res = await fetch(`${BACKEND_URL}/api/auth/${registerMode ? "register" : "login"}`, { method: "POST", headers: apiHeaders(), body: JSON.stringify({ name: document.getElementById("auth-name").value.trim(), email, password }) }); const data = await res.json(); if (!res.ok) throw new Error(data.error); authToken = data.token; localStorage.setItem("fnd-token", authToken); accountDialog.close(); setAccount(data.user); } catch (e) { error.textContent = e.message; } });
async function restoreSession() { if (!authToken) return; try { const res = await fetch(`${BACKEND_URL}/api/me`, { headers: apiHeaders() }); if (!res.ok) throw new Error("expired"); setAccount((await res.json()).user); } catch { authToken = ""; localStorage.removeItem("fnd-token"); setAccount(null); } }
async function refreshDashboard() { try { const [hr, sr] = await Promise.all([fetch(`${BACKEND_URL}/api/history`, { headers: apiHeaders() }), fetch(`${BACKEND_URL}/api/sources`, { headers: apiHeaders() })]); if (!hr.ok || !sr.ok) { if (hr.status === 401 || sr.status === 401) { authToken = ""; localStorage.removeItem("fnd-token"); setAccount(null); } throw new Error("Your session expired. Please sign in again."); } const history = (await hr.json()).history; const sources = (await sr.json()).sources; document.getElementById("stat-total").textContent = history.length; document.getElementById("stat-real").textContent = history.filter(x => x.finalVerdict === "likely_real").length; document.getElementById("stat-review").textContent = history.filter(x => x.finalVerdict !== "likely_real").length; const list = document.getElementById("history-list"); list.replaceChildren(); if (!history.length) list.textContent = "No analyses saved yet."; history.slice(0, 15).forEach(x => { const row = document.createElement("div"); row.className = "history-row"; row.textContent = `${new Date(x.createdAt).toLocaleString()} · ${x.finalVerdict.replaceAll("_", " ")} · ${x.combinedScore}/100 · ${x.text.slice(0, 100)}`; list.appendChild(row); }); const sl = document.getElementById("source-list"); sl.replaceChildren(); sources.forEach(x => { const li = document.createElement("li"); li.textContent = x.title + " "; const b = document.createElement("button"); b.textContent = "Remove"; b.className = "secondary-btn"; b.onclick = async () => { await fetch(`${BACKEND_URL}/api/sources/${x.id}`, { method: "DELETE", headers: apiHeaders() }); refreshDashboard(); }; li.appendChild(b); sl.appendChild(li); }); } catch (e) { document.getElementById("history-list").textContent = e.message; } }
document.querySelectorAll("[data-view]").forEach(b => b.addEventListener("click", () => { document.querySelectorAll("[data-view]").forEach(x => x.classList.toggle("active", x === b)); document.querySelectorAll(".view").forEach(v => v.hidden = v.id !== `view-${b.dataset.view}`); if (b.dataset.view === "dashboard") refreshDashboard(); }));
document.getElementById("add-source").addEventListener("click", async () => { if (!authToken) { accountDialog.showModal(); return; } try { const res = await fetch(`${BACKEND_URL}/api/sources`, { method: "POST", headers: apiHeaders(), body: JSON.stringify({ title: document.getElementById("source-title").value, content: document.getElementById("source-content").value }) }); const data = await res.json(); if (!res.ok) throw new Error(data.error); document.getElementById("source-title").value = ""; document.getElementById("source-content").value = ""; refreshDashboard(); } catch (e) { showError(e.message); } });
document.getElementById("clear-history").addEventListener("click", async () => { if (authToken) { await fetch(`${BACKEND_URL}/api/history`, { method: "DELETE", headers: apiHeaders() }); refreshDashboard(); } });
const languageSelect = document.getElementById("language-select"); const strings = { en: ["Analyze", "Dashboard", "Settings", "Sign in", "Analyze Text"], hi: ["विश्लेषण", "डैशबोर्ड", "सेटिंग्स", "साइन इन", "पाठ का विश्लेषण"], es: ["Analizar", "Panel", "Ajustes", "Iniciar sesión", "Analizar texto"] };
function applyLanguage(lang) { const t = strings[lang] || strings.en; ["analyze", "dashboard", "settings"].forEach((v, i) => document.querySelector(`[data-view="${v}"]`).textContent = t[i]); document.getElementById("analyze-text-btn").textContent = t[4]; if (!authToken) accountBtn.textContent = t[3]; document.documentElement.lang = lang; }
languageSelect.value = localStorage.getItem("fnd-language") || "en"; languageSelect.addEventListener("change", () => { localStorage.setItem("fnd-language", languageSelect.value); applyLanguage(languageSelect.value); }); applyLanguage(languageSelect.value);
document.getElementById("theme-select").addEventListener("change", e => { document.body.classList.toggle("light-theme", e.target.value === "light"); localStorage.setItem("fnd-theme", e.target.value); }); const theme = localStorage.getItem("fnd-theme") || "dark"; document.getElementById("theme-select").value = theme; document.body.classList.toggle("light-theme", theme === "light");
document.getElementById("setting-save").checked = localStorage.getItem("fnd-save") !== "false"; document.getElementById("setting-save").addEventListener("change", e => localStorage.setItem("fnd-save", String(e.target.checked)));
document.getElementById("setting-confirm").checked = localStorage.getItem("fnd-disclaimer") !== "false"; document.getElementById("setting-confirm").addEventListener("change", e => { document.getElementById("disclaimer").hidden = !e.target.checked; localStorage.setItem("fnd-disclaimer", String(e.target.checked)); });
document.getElementById("change-password").addEventListener("click", async () => { const feedback = document.getElementById("password-feedback"); feedback.textContent = ""; if (!authToken) { feedback.textContent = "Sign in to change your password."; return; } try { const res = await fetch(`${BACKEND_URL}/api/me/password`, { method: "PATCH", headers: apiHeaders(), body: JSON.stringify({ currentPassword: document.getElementById("current-password").value, newPassword: document.getElementById("new-password").value }) }); const data = await res.json(); if (!res.ok) throw new Error(data.error); feedback.textContent = "Password updated."; document.getElementById("current-password").value = ""; document.getElementById("new-password").value = ""; } catch (e) { feedback.textContent = e.message; } });
restoreSession();
