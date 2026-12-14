const test = require('node:test');
const assert = require('node:assert/strict');
const {
    csrfProtection,
    ensureCsrfToken,
    loginRateLimit,
    orderRateLimit
} = require('../src/middleware/securityMiddleware');

function responseRecorder() {
    return {
        statusCode: 200,
        headers: {},
        status(code) {
            this.statusCode = code;
            return this;
        },
        set(name, value) {
            this.headers[name] = value;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
}

test('CSRF guard requires a session token and accepts a matching token', () => {
    const req = { method: 'POST', session: {}, get: () => undefined };
    const rejected = responseRecorder();
    csrfProtection(req, rejected, () => assert.fail('Missing token must be rejected'));
    assert.equal(rejected.statusCode, 403);

    req.session.csrfToken = ensureCsrfToken(req);
    req.get = () => req.session.csrfToken;
    let passed = false;
    csrfProtection(req, responseRecorder(), () => { passed = true; });
    assert.equal(passed, true);
});

test('login limiter rejects repeated attempts during its time window', () => {
    const ip = `test-${Date.now()}-${Math.random()}`;
    const req = { ip };
    const firstResponse = responseRecorder();
    loginRateLimit(req, firstResponse, () => {});

    const limit = Number(process.env.LOGIN_ATTEMPT_LIMIT) || 10;
    for (let attempt = 1; attempt < limit; attempt += 1) {
        loginRateLimit(req, responseRecorder(), () => {});
    }

    const blockedResponse = responseRecorder();
    loginRateLimit(req, blockedResponse, () => assert.fail('Rate limit should block'));
    assert.equal(blockedResponse.statusCode, 429);
    assert.ok(blockedResponse.headers['Retry-After']);
});

test('checkout limiter rejects repeated order submissions from one address', () => {
    const req = { ip: `checkout-test-${Date.now()}-${Math.random()}` };
    const responseRecorderForAttempt = () => responseRecorder();
    for (let attempt = 0; attempt < 5; attempt += 1) {
        orderRateLimit(req, responseRecorderForAttempt(), () => {});
    }

    const blockedResponse = responseRecorder();
    orderRateLimit(req, blockedResponse, () => assert.fail('Checkout limit should block'));
    assert.equal(blockedResponse.statusCode, 429);
    assert.ok(blockedResponse.headers['Retry-After']);
});
