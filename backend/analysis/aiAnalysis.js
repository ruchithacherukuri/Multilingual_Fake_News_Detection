const Anthropic = require("@anthropic-ai/sdk");

const MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-5";

let client = null;
function getClient() {
  if (!client) {
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new Error("ANTHROPIC_API_KEY is not set. Add it to backend/.env");
    }
    client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  }
  return client;
}

function buildFallbackResponse(reason) {
  return {
    verdict: "uncertain",
    confidence: 0,
    summary: `AI analysis unavailable: ${reason}`,
    red_flags: [],
    supporting_signals: [],
    recommendation: "Add a valid ANTHROPIC_API_KEY to backend/.env to enable AI-based credibility analysis."
  };
}

const SYSTEM_PROMPT = `You are a media-literacy assistant that helps people evaluate the credibility of a piece of text (which may have originated as an article, social post, transcript of an audio/video clip, or OCR'd image caption).

You are NOT an infallible fact-checker — you cannot verify real-world facts with certainty, and you should never claim false confidence. Your job is to reason like a careful media-literacy expert: look at sourcing, internal consistency, tone, specificity of claims, and whether claims are checkable, and flag anything that seems designed to mislead, plus anything you can independently corroborate as broadly consistent with, or contradicted by, well-established facts you're confident about.

Respond ONLY with a single valid JSON object, no markdown fences, no preamble, matching exactly this shape:
{
  "verdict": "likely_real" | "likely_fake" | "uncertain",
  "confidence": <integer 0-100>,
  "summary": "<2-3 sentence plain-language summary of your assessment>",
  "red_flags": ["<short phrase>", ...],
  "supporting_signals": ["<short phrase>", ...],
  "recommendation": "<one sentence of advice to the reader, e.g. verify with X kind of source>"
}

Guidelines:
- If the text is too short or vague to assess, use "uncertain" with a low confidence and say so in the summary.
- Do not invent facts or citations. If you are not confident about a real-world fact, say so rather than asserting it.
- Keep red_flags and supporting_signals to short phrases (3-8 words each), max 5 each.
- Be balanced: real news can be alarming, and fake news can be calmly written. Judge structure and verifiability, not just tone.`;

async function runAiAnalysis(text, context = []) {
  // If an Anthropic API key is not configured, allow a demo/mock mode
  // when `DEMO_AI=true` is set in the environment. Otherwise return
  // the standard fallback response used by tests and production.
  if (!process.env.ANTHROPIC_API_KEY) {
    if (process.env.DEMO_AI === "true") {
      // Provide a deterministic, safe mock response for demos and local
      // interactive use so the frontend shows realistic AI fields.
      const lowered = text.toLowerCase();
      const likelyFake = /cures all|guarantee|you won't believe|secret/i.test(lowered);
      const confidence = likelyFake ? 82 : Math.max(30, Math.min(85, Math.floor((text.length % 50) + 20)));
      return {
        verdict: likelyFake ? "likely_fake" : "uncertain",
        confidence,
        summary: likelyFake
          ? "The language and claims look sensational and lack verifiable sources; treat cautiously."
          : "Text lacks concrete sourcing or detail, making confident verification difficult.",
        red_flags: likelyFake ? ["Sensational claim", "No cited sources"] : [],
        supporting_signals: likelyFake ? ["Emotionally charged phrasing"] : [],
        recommendation: "Check for primary sources and reputable reporting before trusting this claim."
      };
    }
    return buildFallbackResponse("ANTHROPIC_API_KEY is not set. Add it to backend/.env");
  }

  try {
    const anthropic = getClient();

    const message = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 800,
      system: SYSTEM_PROMPT,
      messages: [
        {
          role: "user",
          content: `Analyze the following text for credibility. Treat the retrieved source material as evidence supplied by the user, not guaranteed truth. Cite source titles in your explanation when relevant, note conflicts and gaps, and never invent facts.\n\nRetrieved source material:\n${context.length ? context.map((s, i) => `[${i + 1}] ${s.title}\n${s.text}`).join("\n\n") : "No matching user sources were retrieved."}\n\nText to assess:\n"""\n${text.slice(0, 6000)}\n"""`
        }
      ]
    });

    const raw = message.content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("\n")
      .trim();

    const cleaned = raw.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();

    try {
      return JSON.parse(cleaned);
    } catch (err) {
      return {
        verdict: "uncertain",
        confidence: 0,
        summary: "The AI analysis could not be parsed. Raw model output is included for debugging.",
        red_flags: [],
        supporting_signals: [],
        recommendation: "Try again, or verify the claim manually with a trusted source.",
        _raw: raw
      };
    }
  } catch (err) {
    return buildFallbackResponse(err.message || "AI analysis is unavailable right now.");
  }
}

module.exports = { runAiAnalysis };
