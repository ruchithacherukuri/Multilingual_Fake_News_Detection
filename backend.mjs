const DEFAULT_MAX_ATTEMPTS = 8;
const DEFAULT_RETRY_INTERVAL_MS = 1000;
const DEFAULT_TIMEOUT_MS = 2500;

export async function waitForBackend(
  baseUrl = "http://localhost:5050",
  {
    maxAttempts = DEFAULT_MAX_ATTEMPTS,
    retryIntervalMs = DEFAULT_RETRY_INTERVAL_MS,
    timeoutMs = DEFAULT_TIMEOUT_MS
  } = {}
) {
  const normalizedBaseUrl = (baseUrl || "http://localhost:5050").replace(/\/$/, "");
  const healthUrl = `${normalizedBaseUrl}/api/health`;

  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      const response = await fetch(healthUrl, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal
      });

      clearTimeout(timer);

      if (response.ok) {
        return { ok: true, healthUrl };
      }

      lastError = new Error(`Health check returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }

    if (attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, retryIntervalMs));
    }
  }

  throw lastError || new Error(`Backend is not reachable at ${healthUrl}`);
}
