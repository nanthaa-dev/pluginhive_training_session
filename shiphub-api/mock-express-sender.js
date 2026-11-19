function wait(delayMs) {
  return new Promise(resolve => setTimeout(resolve, delayMs));
}

function isTimeout(error, signal) {
  return signal.aborted ||
    error?.name === 'AbortError' ||
    error?.name === 'TimeoutError';
}

function validateOptions({ timeoutMs, maxAttempts, baseDelayMs, maxDelayMs }) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) {
    throw new TypeError('timeoutMs must be a positive safe integer');
  }
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) {
    throw new TypeError('maxAttempts must be a positive safe integer');
  }
  if (!Number.isSafeInteger(baseDelayMs) || baseDelayMs < 0) {
    throw new TypeError('baseDelayMs must be a non-negative safe integer');
  }
  if (!Number.isSafeInteger(maxDelayMs) || maxDelayMs < 0) {
    throw new TypeError('maxDelayMs must be a non-negative safe integer');
  }
}

export async function deliver(url, event, options = {}) {
  const {
    secret = '',
    timeoutMs = 3000,
    maxAttempts = 3,
    baseDelayMs = 100,
    maxDelayMs = 2000,
    random = Math.random,
    sleep = wait,
    fetchImpl = fetch,
    log = message => console.log(message)
  } = options;
  validateOptions({ timeoutMs, maxAttempts, baseDelayMs, maxDelayMs });
  if (typeof random !== 'function' || typeof sleep !== 'function' ||
      typeof fetchImpl !== 'function' || typeof log !== 'function') {
    throw new TypeError('random, sleep, fetchImpl, and log must be functions');
  }

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    let responseBody;
    let attemptError;

    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-carrier-secret': secret
        },
        body: JSON.stringify(event),
        signal: controller.signal
      });
      responseBody = await response.text();
    } catch (error) {
      attemptError = error;
    } finally {
      clearTimeout(timer);
    }

    const timeout = attemptError ? isTimeout(attemptError, controller.signal) : false;
    const retryableStatus = response &&
      (response.status >= 500 || response.status === 408 || response.status === 429);
    const retryable = timeout || retryableStatus;
    const outcome = attemptError
      ? (timeout ? 'timeout' : 'error')
      : `http_${response.status}`;
    log(`Mock Express deliver attempt ${attempt}/${maxAttempts}: ${outcome}`);

    if (attemptError && !timeout) {
      throw attemptError;
    }
    if (!retryable || attempt === maxAttempts) {
      if (attemptError) {
        const error = new Error(`Mock Express request timed out after ${maxAttempts} attempts`);
        error.cause = attemptError;
        error.attempts = attempt;
        throw error;
      }
      return {
        status: response.status,
        body: responseBody,
        attempts: attempt
      };
    }

    const exponentialCap = Math.min(maxDelayMs, baseDelayMs * (2 ** (attempt - 1)));
    const randomValue = random();
    if (!Number.isFinite(randomValue) || randomValue < 0 || randomValue >= 1) {
      throw new RangeError('random must return a number in [0, 1)');
    }
    await sleep(Math.floor(randomValue * exponentialCap));
  }
}
