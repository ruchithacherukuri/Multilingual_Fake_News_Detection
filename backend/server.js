require("dotenv").config();
const express = require("express");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const { runHeuristics } = require("./analysis/heuristics");
const { runAiAnalysis } = require("./analysis/aiAnalysis");

const app = express();
const dataPath = path.join(__dirname, "user-data.json");
const db = fs.existsSync(dataPath) ? JSON.parse(fs.readFileSync(dataPath, "utf8")) : { users: [], docs: [], history: [] };
const sessions = new Map();
function saveDb() { fs.writeFileSync(dataPath, JSON.stringify(db, null, 2)); }
function auth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const userId = sessions.get(token);
  if (!userId) return res.status(401).json({ error: "Please sign in to continue." });
  req.userId = userId; next();
}
function optionalAuth(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  req.userId = sessions.get(token) || null; next();
}
function tokenFor(userId) { const token = crypto.randomBytes(32).toString("hex"); sessions.set(token, userId); return token; }
const PORT = process.env.PORT || 5050;

const allowedOrigins = (process.env.ALLOWED_ORIGINS || "*")
  .split(",")
  .map((s) => s.trim());

app.use(
  cors({
    origin: allowedOrigins.includes("*") ? true : allowedOrigins
  })
);
app.use(express.json({ limit: "2mb" }));

// Basic abuse protection since this endpoint calls a paid external API.
const analyzeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many requests, please slow down." }
});
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { error: "Too many account attempts. Try again later." } });

app.get("/api/health", (req, res) => {
  res.json({ ok: true, model: process.env.CLAUDE_MODEL || "claude-sonnet-5" });
});

app.post("/api/auth/register", authLimiter, (req, res) => {
  const { email, password, name } = req.body || {};
  if (!/^\S+@\S+\.\S+$/.test(email || "") || typeof password !== "string" || password.length < 8)
    return res.status(400).json({ error: "Enter a valid email and a password with at least 8 characters." });
  if (db.users.some(u => u.email === email.toLowerCase())) return res.status(409).json({ error: "An account with that email already exists." });
  const salt = crypto.randomBytes(16).toString("hex");
  const user = { id: crypto.randomUUID(), email: email.toLowerCase(), name: String(name || email.split("@")[0]).slice(0, 80), salt, hash: crypto.scryptSync(password, salt, 64).toString("hex"), createdAt: new Date().toISOString() };
  db.users.push(user); saveDb(); res.json({ token: tokenFor(user.id), user: { id: user.id, email: user.email, name: user.name } });
});
app.post("/api/auth/login", authLimiter, (req, res) => {
  const user = db.users.find(u => u.email === String(req.body?.email || "").toLowerCase());
  const hash = user && crypto.scryptSync(String(req.body?.password || ""), user.salt, 64).toString("hex");
  if (!user || !crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(user.hash))) return res.status(401).json({ error: "Email or password is incorrect." });
  res.json({ token: tokenFor(user.id), user: { id: user.id, email: user.email, name: user.name } });
});
app.get("/api/me", auth, (req, res) => { const u = db.users.find(x => x.id === req.userId); res.json({ user: { id: u.id, email: u.email, name: u.name } }); });
app.post("/api/auth/logout", auth, (req, res) => { const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, ""); sessions.delete(token); res.json({ ok: true }); });
app.patch("/api/me/password", auth, authLimiter, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const user = db.users.find(x => x.id === req.userId);
  if (typeof currentPassword !== "string" || typeof newPassword !== "string" || newPassword.length < 8) return res.status(400).json({ error: "Enter your current password and a new password of at least 8 characters." });
  const oldHash = crypto.scryptSync(currentPassword, user.salt, 64);
  if (!crypto.timingSafeEqual(oldHash, Buffer.from(user.hash, "hex"))) return res.status(401).json({ error: "Current password is incorrect." });
  user.salt = crypto.randomBytes(16).toString("hex");
  user.hash = crypto.scryptSync(newPassword, user.salt, 64).toString("hex");
  saveDb(); res.json({ ok: true });
});
app.get("/api/history", auth, (req, res) => res.json({ history: db.history.filter(x => x.userId === req.userId).slice(-100).reverse() }));
app.delete("/api/history", auth, (req, res) => { db.history = db.history.filter(x => x.userId !== req.userId); saveDb(); res.json({ ok: true }); });
app.get("/api/sources", auth, (req, res) => res.json({ sources: db.docs.filter(x => x.userId === req.userId).map(({ id, title, createdAt }) => ({ id, title, createdAt })) }));
app.post("/api/sources", auth, (req, res) => {
  const { title, content } = req.body || {};
  if (!String(title || "").trim() || !String(content || "").trim()) return res.status(400).json({ error: "A title and source text are required." });
  if (content.length > 100000) return res.status(400).json({ error: "Source text is limited to 100,000 characters." });
  const doc = { id: crypto.randomUUID(), userId: req.userId, title: String(title).slice(0, 160), content: String(content), createdAt: new Date().toISOString() };
  db.docs.push(doc); saveDb(); res.status(201).json({ source: { id: doc.id, title: doc.title, createdAt: doc.createdAt } });
});
app.delete("/api/sources/:id", auth, (req, res) => { db.docs = db.docs.filter(x => !(x.id === req.params.id && x.userId === req.userId)); saveDb(); res.json({ ok: true }); });

app.post("/api/analyze", analyzeLimiter, optionalAuth, async (req, res) => {
  try {
    const { text, sourceType, saveHistory = true } = req.body || {};

    if (!text || typeof text !== "string" || !text.trim()) {
      return res.status(400).json({ error: "Field 'text' is required and must be a non-empty string." });
    }
    if (text.length > 20000) {
      return res.status(400).json({ error: "Text is too long (max 20000 characters)." });
    }

    const words = value => new Set((value.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter(w => !["the","and","for","that","this","with","from","are","was","were","has","have","will","into","their","about"].includes(w)));
    const queryTerms = words(text);
    const retrieved = req.userId ? db.docs.filter(d => d.userId === req.userId).map(d => {
      const terms = words(d.content); const overlap = [...queryTerms].filter(t => terms.has(t));
      return { title: d.title, text: d.content.slice(0, 3500), score: overlap.length / Math.sqrt(Math.max(1, queryTerms.size * terms.size)), matches: overlap.length };
    }).filter(d => d.matches > 0).sort((a,b) => b.score - a.score).slice(0, 3) : [];
    const context = retrieved.map(d => ({ title: d.title, text: d.text, relevance: Number(d.score.toFixed(3)) }));
    const heuristics = runHeuristics(text);

    let ai;
    let aiError = null;
    try {
      ai = await runAiAnalysis(text, context);
    } catch (err) {
      aiError = err.message;
      ai = null;
    }

    // Combine: heuristic score (0-100, higher = more credible) with AI verdict.
    let combinedScore = heuristics.score;
    if (ai && typeof ai.confidence === "number") {
      const aiCredibilityScore =
        ai.verdict === "likely_real"
          ? ai.confidence
          : ai.verdict === "likely_fake"
          ? 100 - ai.confidence
          : 50;
      // Weight AI judgment slightly higher than raw heuristics, since it
      // reasons about content/context, not just surface style.
      combinedScore = Math.round(heuristics.score * 0.4 + aiCredibilityScore * 0.6);
    }

    let finalVerdict;
    if (combinedScore >= 65) finalVerdict = "likely_real";
    else if (combinedScore <= 35) finalVerdict = "likely_fake";
    else finalVerdict = "uncertain";

    const result = {
      sourceType: sourceType || "text",
      inputWordCount: heuristics.wordCount,
      combinedScore,
      finalVerdict,
      heuristics,
      ai,
      retrievedSources: context.map(({ title, relevance }) => ({ title, relevance })),
      aiError,
      disclaimer:
        "This tool estimates credibility based on writing patterns and AI reasoning. It cannot independently verify real-world facts and should not be treated as a definitive fact-check. Always cross-check important claims with trusted, primary sources."
    };
    if (req.userId && saveHistory) { db.history.push({ id: crypto.randomUUID(), userId: req.userId, createdAt: new Date().toISOString(), sourceType: result.sourceType, text: text.slice(0, 1000), finalVerdict, combinedScore, summary: ai?.summary || "" }); saveDb(); }
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Internal server error", detail: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Fake News Detector backend running on http://localhost:${PORT}`);
});
