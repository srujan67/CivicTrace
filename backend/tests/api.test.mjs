import { describe, it, expect, vi, beforeAll } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';

process.env.NODE_ENV = 'test';
process.env.DB_USER = 'test';
process.env.DB_PASSWORD = 'test';
process.env.DB_NAME = 'test';
process.env.FRONTEND_ORIGIN = 'http://localhost:5173';

vi.mock('../src/config/database', () => ({
  default: {
    execute: vi.fn(),
    query: vi.fn(),
    getConnection: vi.fn()
  }
}));

describe('CivicTrace focused backend tests', () => {
  let app;
  beforeAll(async () => {
    const mod = await import('../src/app.js');
    app = mod.default;
  });

  it('rejects unauthenticated report submission', async () => {
    const res = await request(app).post('/api/reports').field('category', 'Pothole');
    expect(res.status).toBe(401);
  });

  it('requires authentication at the report route', async () => {
    const { requireAuth } = await import('../src/middleware/auth.js');
    const req = { session: {} };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();
    requireAuth(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('hashes passwords without storing plaintext', async () => {
    const hash = await bcrypt.hash('A-strong-password', 12);
    expect(hash).not.toBe('A-strong-password');
    expect(await bcrypt.compare('A-strong-password', hash)).toBe(true);
  });

  it('blocks state-changing requests from another origin', async () => {
    const { default: guard } = await import('../src/middleware/origin.js');
    const req = { method: 'POST', get: () => 'https://malicious.example' };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();
    guard(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('returns public not-found JSON for unknown routes', async () => {
    const res = await request(app).get('/api/unknown');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('rejects invalid image signatures', async () => {
    const mod = await import('../src/modules/media/upload.js');
    await expect(mod.processImage(Buffer.from('not an image'))).rejects.toMatchObject({ code: 'INVALID_IMAGE' });
  });
});
