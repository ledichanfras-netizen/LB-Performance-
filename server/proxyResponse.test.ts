import test from 'node:test';
import assert from 'node:assert/strict';
import { formatHtmlConnectionError, isHtmlProxyResponse } from '../src/utils/proxyResponse';

test('isHtmlProxyResponse detects uppercase/lowercase HTML documents and ignores JSON', () => {
  assert.equal(isHtmlProxyResponse('<!DOCTYPE html><html><body>Login</body></html>'), true);
  assert.equal(isHtmlProxyResponse('  <!doctype html><head></head>'), true);
  assert.equal(isHtmlProxyResponse('<html><body>Error</body></html>'), true);
  assert.equal(isHtmlProxyResponse('<script>location.href="..."</script>'), true);
  assert.equal(isHtmlProxyResponse('{"error":"Credenciais inválidas"}'), false);
  assert.equal(isHtmlProxyResponse(''), false);
});

test('formatHtmlConnectionError distinguishes iframe cookie blocks from standalone server errors', () => {
  const iframeMsg = formatHtmlConnectionError(200, true);
  assert.match(iframeMsg, /iframe/i);
  assert.match(iframeMsg, /Nova Aba/i);

  const standaloneMsg = formatHtmlConnectionError(503, false);
  assert.doesNotMatch(standaloneMsg, /cookies/i);
  assert.match(standaloneMsg, /503/);
});

test('allowAccountAttempt enforces login rate limits when table is absent and DDL lacks privileges', async () => {
  const { allowAccountAttempt } = await import('./accountRate');
  const pool = {
    query: async (sql: string) => {
      if (sql.includes('INSERT INTO lb_accounts.rate_limits')) {
        const err: any = new Error('relation "lb_accounts.rate_limits" does not exist');
        err.code = '42P01';
        throw err;
      }
      const err: any = new Error('permission denied');
      err.code = '42501';
      throw err;
    }
  };
  for (let i = 0; i < 20; i++) {
    assert.equal(await allowAccountAttempt(pool, 'login', 'leandro.test', 0), true);
  }
  assert.equal(await allowAccountAttempt(pool, 'login', 'leandro.test', 0), false);
});
