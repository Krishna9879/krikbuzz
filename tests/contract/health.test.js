import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApiApp } from '../../server/app.js';

describe('GET /api/health', () => {
  const app = createApiApp();

  it('returns exactly { status: "ok" }', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('returns JSON 404 for unknown /api routes', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toHaveProperty('error');
  });

  it('returns JSON 400 on malformed JSON body without leaking stack', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{bad json');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid JSON body' });
    expect(res.text).not.toContain('SyntaxError');
  });
});

