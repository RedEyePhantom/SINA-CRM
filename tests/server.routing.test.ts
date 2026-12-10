import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApiApp } from '../src/server/app.ts';
import { mountProductionSpa } from '../src/server/spaFallback.ts';

describe('Express 4 Production SPA Routing & Fallback', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir && fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  function buildTempSpaApp() {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sina-spa-test-'));
    tempDirs.push(tmpRoot);
    fs.mkdirSync(path.join(tmpRoot, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, 'index.html'), '<!doctype html><html><body>SINA_SPA_OK</body></html>');
    fs.writeFileSync(path.join(tmpRoot, 'assets', 'app.js'), 'console.log("ok");');

    const app = createApiApp();
    mountProductionSpa(app, { distDir: tmpRoot });
    return app;
  }

  it('serves index.html for /, /workspace, and nested client routes', async () => {
    const app = buildTempSpaApp();

    for (const route of ['/', '/workspace', '/workspace/matters/123', '/client-portal']) {
      const res = await request(app).get(route);
      expect(res.status, `GET ${route}`).toBe(200);
      expect(res.text).toContain('SINA_SPA_OK');
      expect(res.headers['cache-control']).toBe('no-store');
    }
  });

  it('serves built static assets and returns 404 for missing asset files instead of HTML fallback', async () => {
    const app = buildTempSpaApp();

    const assetOk = await request(app).get('/assets/app.js');
    expect(assetOk.status).toBe(200);
    expect(assetOk.text).toContain('console.log');

    const missingAsset = await request(app).get('/assets/missing-chunk.js');
    expect(missingAsset.status).toBe(404);
    expect(missingAsset.text).not.toContain('SINA_SPA_OK');

    const missingFavicon = await request(app).get('/nonexistent.png');
    expect(missingFavicon.status).toBe(404);
  });

  it('keeps unknown /api routes returning structured JSON 404 instead of SPA index.html', async () => {
    const app = buildTempSpaApp();

    const api404 = await request(app).get('/api/v1/does-not-exist');
    expect(api404.status).toBe(404);
    expect(api404.body.error.code).toBe('ENDPOINT_NOT_FOUND');
  });
});
