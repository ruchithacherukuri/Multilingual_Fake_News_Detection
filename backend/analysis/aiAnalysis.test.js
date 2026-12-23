const test = require('node:test');
const assert = require('node:assert/strict');
const { runAiAnalysis } = require('./aiAnalysis');

test('returns a fallback analysis when no Anthropic API key is configured', async () => {
  delete process.env.ANTHROPIC_API_KEY;

  const result = await runAiAnalysis('This shocking headline will change everything you know. Share it now!');

  assert.equal(result.verdict, 'uncertain');
  assert.equal(typeof result.confidence, 'number');
  assert.match(result.summary, /AI analysis/i);
  assert.ok(Array.isArray(result.red_flags));
  assert.ok(Array.isArray(result.supporting_signals));
});
