/**
 * Rule-based heuristic checks for common markers of unreliable / misleading text.
 * This is NOT a ground-truth fact-checker — it flags stylistic and structural
 * patterns that correlate with low-quality or manipulative content. It's meant
 * to complement (not replace) the AI-based analysis.
 *
 * Every check returns a { id, label, triggered, weight, detail } object.
 * Weights are subtracted from a 100-point starting score when triggered.
 */

const CLICKBAIT_PHRASES = [
  "you won't believe", "shocking truth", "what happens next", "doctors hate",
  "this one trick", "number will shock you", "goes viral", "breaks the internet",
  "mainstream media won't tell you", "they don't want you to know",
  "secret they're hiding", "banned", "before it's deleted", "share before",
  "wake up", "sheeple", "the truth about"
];

const EMOTIONAL_WORDS = [
  "outrageous", "devastating", "terrifying", "explosive", "bombshell",
  "catastrophic", "horrifying", "unbelievable", "insane", "chaos",
  "destroyed", "annihilated", "slammed", "blasted", "meltdown", "shocking"
];

const HEDGE_OR_SOURCE_PHRASES = [
  "according to", "study published", "researchers found", "data shows",
  "reported by", "confirmed by", "cited", "source:", "study by",
  "peer-reviewed", "official statement", "spokesperson said"
];

const CONSPIRACY_MARKERS = [
  "deep state", "false flag", "crisis actor", "new world order",
  "they are hiding", "cover-up", "wake up sheeple", "mind control",
  "population control agenda", "microchip", "controlled by elites"
];

function countOccurrences(text, phrases) {
  const lower = text.toLowerCase();
  let hits = [];
  for (const p of phrases) {
    if (lower.includes(p.toLowerCase())) hits.push(p);
  }
  return hits;
}

function capsRatio(text) {
  const words = text.split(/\s+/).filter(w => /[A-Za-z]/.test(w));
  if (words.length === 0) return 0;
  const shouty = words.filter(w => w.length > 2 && w === w.toUpperCase());
  return shouty.length / words.length;
}

function exclamationDensity(text) {
  const exclaims = (text.match(/!/g) || []).length;
  const sentences = Math.max(1, (text.match(/[.!?]+/g) || []).length);
  return exclaims / sentences;
}

function hasUrls(text) {
  return /(https?:\/\/[^\s]+)/i.test(text);
}

function hasDates(text) {
  return /\b(19|20)\d{2}\b/.test(text) || /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/i.test(text);
}

function runHeuristics(text) {
  const findings = [];
  let score = 100;

  const clickbaitHits = countOccurrences(text, CLICKBAIT_PHRASES);
  if (clickbaitHits.length > 0) {
    const weight = Math.min(25, clickbaitHits.length * 8);
    score -= weight;
    findings.push({
      id: "clickbait",
      label: "Clickbait / sensational phrasing",
      triggered: true,
      weight,
      detail: `Found phrasing commonly used in clickbait: "${clickbaitHits.slice(0, 3).join('", "')}"`
    });
  } else {
    findings.push({ id: "clickbait", label: "Clickbait / sensational phrasing", triggered: false, weight: 0, detail: "None detected." });
  }

  const emoHits = countOccurrences(text, EMOTIONAL_WORDS);
  if (emoHits.length >= 2) {
    const weight = Math.min(15, emoHits.length * 4);
    score -= weight;
    findings.push({
      id: "emotional_language",
      label: "High emotional-language density",
      triggered: true,
      weight,
      detail: `Multiple emotionally charged words detected: "${emoHits.slice(0, 4).join('", "')}"`
    });
  } else {
    findings.push({ id: "emotional_language", label: "High emotional-language density", triggered: false, weight: 0, detail: "Emotional language within normal range." });
  }

  const conspiracyHits = countOccurrences(text, CONSPIRACY_MARKERS);
  if (conspiracyHits.length > 0) {
    const weight = Math.min(20, conspiracyHits.length * 10);
    score -= weight;
    findings.push({
      id: "conspiracy_markers",
      label: "Conspiracy-style language",
      triggered: true,
      weight,
      detail: `Found phrases associated with conspiratorial framing: "${conspiracyHits.slice(0, 3).join('", "')}"`
    });
  } else {
    findings.push({ id: "conspiracy_markers", label: "Conspiracy-style language", triggered: false, weight: 0, detail: "None detected." });
  }

  const sourceHits = countOccurrences(text, HEDGE_OR_SOURCE_PHRASES);
  const urlPresent = hasUrls(text);
  const datePresent = hasDates(text);
  if (sourceHits.length === 0 && !urlPresent) {
    const weight = 15;
    score -= weight;
    findings.push({
      id: "missing_sources",
      label: "No attributable sources or citations",
      triggered: true,
      weight,
      detail: "No references to studies, officials, dates, or links were found to support the claims made."
    });
  } else {
    findings.push({
      id: "missing_sources",
      label: "No attributable sources or citations",
      triggered: false,
      weight: 0,
      detail: `Found ${sourceHits.length} sourcing phrase(s)${urlPresent ? " and at least one URL" : ""}${datePresent ? ", plus date references" : ""}.`
    });
  }

  const caps = capsRatio(text);
  if (caps > 0.08) {
    const weight = 10;
    score -= weight;
    findings.push({
      id: "excessive_caps",
      label: "Excessive capitalization",
      triggered: true,
      weight,
      detail: `${Math.round(caps * 100)}% of words are in ALL CAPS, well above normal usage.`
    });
  } else {
    findings.push({ id: "excessive_caps", label: "Excessive capitalization", triggered: false, weight: 0, detail: "Capitalization within normal range." });
  }

  const exclaimDensity = exclamationDensity(text);
  if (exclaimDensity > 0.4) {
    const weight = 10;
    score -= weight;
    findings.push({
      id: "excessive_punctuation",
      label: "Excessive exclamation marks",
      triggered: true,
      weight,
      detail: "Exclamation marks appear far more often than in typical reporting, suggesting sensationalism."
    });
  } else {
    findings.push({ id: "excessive_punctuation", label: "Excessive exclamation marks", triggered: false, weight: 0, detail: "Punctuation within normal range." });
  }

  const wordCount = text.trim().split(/\s+/).filter(Boolean).length;
  if (wordCount < 15) {
    const weight = 10;
    score -= weight;
    findings.push({
      id: "too_short",
      label: "Very short / low-context input",
      triggered: true,
      weight,
      detail: `Only ${wordCount} words were available for analysis, limiting confidence in any verdict.`
    });
  } else {
    findings.push({ id: "too_short", label: "Very short / low-context input", triggered: false, weight: 0, detail: `${wordCount} words analyzed.` });
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  return {
    score,
    findings,
    wordCount
  };
}

module.exports = { runHeuristics };
