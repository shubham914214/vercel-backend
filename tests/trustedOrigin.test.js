const assert = require('node:assert/strict');
const test = require('node:test');

const { isTrustedOrigin, requireTrustedOrigin } = require('../middleware/requireTrustedOrigin');

test('configured website origins are trusted and cross-origin/unset values are rejected', () => {
  const configuredOrigin = (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',')[0].trim();

  assert.equal(isTrustedOrigin(configuredOrigin), true);
  assert.equal(isTrustedOrigin(`${configuredOrigin}.attacker.invalid`), false);
  assert.equal(isTrustedOrigin('null'), false);
  assert.equal(isTrustedOrigin(undefined), false);
});

test('unsafe requests without a trusted Origin are rejected', () => {
  let statusCode;
  let responseBody;
  let nextCalled = false;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };

  requireTrustedOrigin({ headers: { origin: 'https://attacker.invalid' } }, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(statusCode, 403);
  assert.deepEqual(responseBody, { message: 'Untrusted request origin.' });
});
