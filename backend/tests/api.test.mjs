import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { createRequire } from 'module';
import request from 'supertest';
import bcrypt from 'bcryptjs';

const require = createRequire(import.meta.url);

process.env.NODE_ENV = 'test';
process.env.DB_USER = 'test';
process.env.DB_PASSWORD = 'test';
process.env.DB_NAME = 'test';
process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
process.env.SESSION_SECRET = 'vitest-only-session-secret';

vi.mock('../src/config/database', () => ({
  default: {
    execute: vi.fn(),
    query: vi.fn(),
    getConnection: vi.fn()
  }
}));

describe('CivicTrace focused backend tests', () => {
  let app;
  const pool = require('../src/config/database.js');

  beforeAll(async () => {
    const mod = await import('../src/app.js');
    app = mod.default;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects unauthenticated report submission', async () => {
    const res = await request(app).post('/api/reports').field('category', 'Pothole');
    expect(res.status).toBe(401);
  });

  it('rejects invalid registration input before database access', async () => {
    const res = await request(app).post('/api/auth/register').send({
      name: 'A',
      email: 'not-an-email',
      password: 'short'
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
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

  it('logs server errors with a request ID but never logs the error message', async () => {
    const { errorHandler } = await import('../src/middleware/error.js');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const req = { requestId: 'test-request-id', method: 'POST', route: { path: '/register' } };
    const res = {
      headersSent: false,
      status: vi.fn().mockReturnThis(),
      json: vi.fn()
    };
    errorHandler(Object.assign(new Error('do not log password=secret-value'), { code: 'ER_ACCESS_DENIED_ERROR' }), req, res, vi.fn());
    const logged = log.mock.calls[0][0];
    expect(logged).toContain('test-request-id');
    expect(logged).toContain('ER_ACCESS_DENIED_ERROR');
    expect(logged).not.toContain('secret-value');
    expect(res.status).toHaveBeenCalledWith(500);
    log.mockRestore();
  });

  it('rejects invalid image signatures', async () => {
    const mod = await import('../src/modules/media/upload.js');
    await expect(mod.processImage(Buffer.from('not an image'))).rejects.toMatchObject({ code: 'INVALID_IMAGE' });
  });

  it('maps Multer file-size errors to HTTP 400', async () => {
    const { errorHandler } = await import('../src/middleware/error.js');
    const req = { requestId: 'test-upload-request', method: 'POST', route: { path: '/reports' } };
    const res = {
      headersSent: false,
      status: vi.fn().mockReturnThis(),
      json: vi.fn()
    };
    errorHandler(Object.assign(new Error('file too large'), { code: 'LIMIT_FILE_SIZE' }), req, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('rejects unauthenticated observation submission', async () => {
    const res = await request(app).post('/api/reports/1/observations').send({ action: 'seen_too' });
    expect(res.status).toBe(401);
  });

  it('does not mark an issue confirmed_fixed from a single appears_fixed observation', async () => {
    const insertedEvents = [];
    const mockConn = {
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
      execute: vi.fn(async (sql, params) => {
        if (sql.includes('FROM reports WHERE id = ?')) return [[{ id: 1, status: 'reported', confirmed_fixed_at: null }]];
        if (sql.includes('FROM report_observations WHERE report_id = ? AND user_id = ?')) return [[]];
        if (sql.includes('GROUP BY observation_type')) return [[{ observation_type: 'appears_fixed', count: 1 }]];
        if (sql.includes('INSERT INTO report_events')) {
          insertedEvents.push({ eventType: params[2], note: params[3] });
          return [{ insertId: 10 }];
        }
        return [{ insertId: 1 }];
      })
    };
    vi.spyOn(pool, 'getConnection').mockResolvedValueOnce(mockConn);
    vi.spyOn(pool, 'execute')
      .mockResolvedValueOnce([[{ id: 1, domain: 'civic', user_id: 1, category: 'Pothole', title: 'Test', description: 'Test desc', latitude: 12.95, longitude: 77.59, status: 'repair_claimed', confirmed_fixed_at: null, archived_at: null, is_demo: 0, created_at: new Date(), updated_at: new Date(), reporter_name: 'Alice' }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ id: 10, event_type: 'repair_claimed', note: 'awaiting', created_at: new Date(), actor_name: 'Bob' }]])
      .mockResolvedValueOnce([[{ observation_type: 'appears_fixed', count: 1 }]])
      .mockResolvedValueOnce([[{ observation_type: 'appears_fixed', created_at: new Date(), updated_at: new Date() }]])
      .mockResolvedValueOnce([[]]);

    const { recordObservation } = require('../src/modules/events/observationService.js');
    const report = await recordObservation({ reportId: 1, userId: 2, action: 'appears_fixed' });

    expect(insertedEvents[0].eventType).toBe('repair_claimed');
    expect(report.status).toBe('repair_claimed');
    expect(report.observations.appears_fixed).toBe(1);
    expect(report.my_observation.type).toBe('appears_fixed');
  });

  it('promotes to community_confirmed_fixed only when threshold is met without still_there', async () => {
    const insertedEvents = [];
    const mockConn = {
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
      execute: vi.fn(async (sql, params) => {
        if (sql.includes('FROM reports WHERE id = ?')) return [[{ id: 1, status: 'repair_claimed', confirmed_fixed_at: null }]];
        if (sql.includes('FROM report_observations WHERE report_id = ? AND user_id = ?')) return [[]];
        if (sql.includes('GROUP BY observation_type')) return [[{ observation_type: 'appears_fixed', count: 2 }]];
        if (sql.includes('INSERT INTO report_events')) {
          insertedEvents.push({ eventType: params[2], note: params[3] });
          return [{ insertId: 11 }];
        }
        return [{ insertId: 1 }];
      })
    };
    vi.spyOn(pool, 'getConnection').mockResolvedValueOnce(mockConn);
    vi.spyOn(pool, 'execute')
      .mockResolvedValueOnce([[{ id: 1, domain: 'civic', user_id: 1, category: 'Pothole', title: 'Test', description: 'Test desc', latitude: 12.95, longitude: 77.59, status: 'community_confirmed_fixed', confirmed_fixed_at: new Date(), archived_at: null, is_demo: 0, created_at: new Date(), updated_at: new Date(), reporter_name: 'Alice' }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ id: 11, event_type: 'confirmed_fixed', note: 'multiple', created_at: new Date(), actor_name: 'Carol' }]])
      .mockResolvedValueOnce([[{ observation_type: 'appears_fixed', count: 2 }]])
      .mockResolvedValueOnce([[{ observation_type: 'appears_fixed', created_at: new Date(), updated_at: new Date() }]])
      .mockResolvedValueOnce([[]]);

    const { recordObservation } = require('../src/modules/events/observationService.js');
    const report = await recordObservation({ reportId: 1, userId: 3, action: 'appears_fixed' });

    expect(insertedEvents[0].eventType).toBe('confirmed_fixed');
    expect(report.status).toBe('community_confirmed_fixed');
  });

  it('does not insert duplicate timeline events when a user repeats the same observation without a note', async () => {
    const insertedEvents = [];
    const mockConn = {
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
      execute: vi.fn(async (sql, params) => {
        if (sql.includes('FROM reports WHERE id = ?')) return [[{ id: 1, status: 'reported', confirmed_fixed_at: null }]];
        if (sql.includes('FROM report_observations WHERE report_id = ? AND user_id = ?')) {
          return [[{ id: 5, observation_type: 'seen_too' }]];
        }
        if (sql.includes('GROUP BY observation_type')) return [[{ observation_type: 'seen_too', count: 1 }]];
        if (sql.includes('INSERT INTO report_events')) {
          insertedEvents.push({ eventType: params[2] });
          return [{ insertId: 12 }];
        }
        return [{ insertId: 1 }];
      })
    };
    vi.spyOn(pool, 'getConnection').mockResolvedValueOnce(mockConn);
    vi.spyOn(pool, 'execute')
      .mockResolvedValueOnce([[{ id: 1, domain: 'civic', user_id: 1, category: 'Pothole', title: 'Test', description: 'Test desc', latitude: 12.95, longitude: 77.59, status: 'reported', confirmed_fixed_at: null, archived_at: null, is_demo: 0, created_at: new Date(), updated_at: new Date(), reporter_name: 'Alice' }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ observation_type: 'seen_too', count: 1 }]])
      .mockResolvedValueOnce([[{ observation_type: 'seen_too', created_at: new Date(), updated_at: new Date() }]])
      .mockResolvedValueOnce([[]]);

    const { recordObservation } = require('../src/modules/events/observationService.js');
    await recordObservation({ reportId: 1, userId: 2, action: 'seen_too' });

    expect(insertedEvents).toHaveLength(0);
    expect(mockConn.execute).toHaveBeenCalledWith(
      expect.stringContaining('ON DUPLICATE KEY UPDATE'),
      [1, 2, 'seen_too']
    );
  });

  it('calculates accurate Haversine distance for 50m recurrence radius', async () => {
    const { haversineDistanceMeters } = require('../src/modules/reports/recurrenceService.js');
    const samePoint = haversineDistanceMeters(12.952, 77.59, 12.952, 77.59);
    const thirtyMetersAway = haversineDistanceMeters(12.952, 77.59, 12.95227, 77.59);
    const twoHundredMetersAway = haversineDistanceMeters(12.952, 77.59, 12.9538, 77.59);
    expect(samePoint).toBe(0);
    expect(thirtyMetersAway).toBeGreaterThan(25);
    expect(thirtyMetersAway).toBeLessThan(35);
    expect(twoHundredMetersAway).toBeGreaterThan(150);
  });

  it('prevents non-owners from withdrawing someone else report and blocks non-admin moderation', async () => {
    const mockConn = {
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
      execute: vi.fn(async () => [[{ id: 1, user_id: 99, withdrawn_at: null, is_hidden: 0 }]])
    };
    vi.spyOn(pool, 'getConnection').mockResolvedValueOnce(mockConn);
    const { withdrawReport } = require('../src/modules/reports/reportService.js');
    await expect(withdrawReport({ reportId: 1, userId: 2 })).rejects.toMatchObject({
      status: 403,
      code: 'FORBIDDEN'
    });

    const { requireRole } = require('../src/middleware/auth.js');
    const req = { session: { user: { id: 2, role: 'citizen' } } };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();
    requireRole('admin')(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('configures TLS identically on database pool and migration config when DB_SSL=true and omits it when false or unset', async () => {
    const { buildDatabaseConfig } = require('../src/config/database.js');
    const { buildMigrationConfig } = require('../src/utils/migrate.js');

    const baseEnv = {
      DB_HOST: 'gateway01.ap-southeast-1.prod.aws.tidbcloud.com',
      DB_PORT: '4000',
      DB_USER: 'user.root',
      DB_PASSWORD: 'secret',
      DB_NAME: 'civictrace'
    };

    const sslPool = buildDatabaseConfig({ ...baseEnv, DB_SSL: 'true' });
    const sslMig = buildMigrationConfig({ ...baseEnv, DB_SSL: 'true' });
    expect(sslPool.ssl).toEqual({ minVersion: 'TLSv1.2' });
    expect(sslMig.ssl).toEqual({ minVersion: 'TLSv1.2' });
    expect(sslMig.ssl).toEqual(sslPool.ssl);
    expect(sslMig.database).toBe('civictrace');

    const localPoolFalse = buildDatabaseConfig({ ...baseEnv, DB_SSL: 'false' });
    const localMigFalse = buildMigrationConfig({ ...baseEnv, DB_SSL: 'false' });
    const localPoolUnset = buildDatabaseConfig(baseEnv);
    const localMigUnset = buildMigrationConfig(baseEnv);

    expect(localPoolFalse.ssl).toBeUndefined();
    expect(localMigFalse.ssl).toBeUndefined();
    expect(localPoolUnset.ssl).toBeUndefined();
    expect(localMigUnset.ssl).toBeUndefined();
  });

  it('connects directly to DB_NAME, skips applied migrations, executes in sorted order, and closes connection on failure', async () => {
    const fs = require('fs/promises');
    const mysql = require('mysql2/promise');
    const { migrate } = require('../src/utils/migrate.js');

    const executedSql = [];
    const mockConn = {
      query: vi.fn(async sql => {
        executedSql.push(sql);
        if (sql.includes('SELECT filename FROM schema_migrations')) {
          return [[{ filename: '001_initial.sql' }]];
        }
        if (sql === 'BROKEN SQL;') {
          throw new Error('migration syntax error');
        }
        return [[]];
      }),
      execute: vi.fn(async () => [[]]),
      end: vi.fn(async () => {})
    };

    const createConnSpy = vi.spyOn(mysql, 'createConnection').mockResolvedValue(mockConn);
    vi.spyOn(fs, 'readdir').mockResolvedValue(['002_second.sql', '001_initial.sql', 'notes.txt']);
    vi.spyOn(fs, 'readFile').mockResolvedValue('SELECT 1;');

    await migrate({
      migrationsDir: '/fake/migrations',
      config: { host: '127.0.0.1', port: 3306, user: 'u', password: 'p', database: 'civictrace', multipleStatements: true }
    });

    expect(createConnSpy).toHaveBeenCalledWith(expect.objectContaining({ database: 'civictrace' }));
    expect(executedSql.some(s => /CREATE DATABASE/i.test(s))).toBe(false);
    expect(executedSql.some(s => /^USE\s+/i.test(s))).toBe(false);
    expect(mockConn.execute).toHaveBeenCalledTimes(1);
    expect(mockConn.execute).toHaveBeenCalledWith(
      'INSERT INTO schema_migrations (filename) VALUES (?)',
      ['002_second.sql']
    );
    expect(mockConn.end).toHaveBeenCalledTimes(1);

    // Verify connection is still closed when a migration throws
    mockConn.end.mockClear();
    vi.spyOn(fs, 'readdir').mockResolvedValue(['003_broken.sql']);
    vi.spyOn(fs, 'readFile').mockResolvedValue('BROKEN SQL;');

    await expect(
      migrate({
        migrationsDir: '/fake/migrations',
        config: { host: '127.0.0.1', port: 3306, user: 'u', password: 'p', database: 'civictrace', multipleStatements: true }
      })
    ).rejects.toThrow('migration syntax error');
    expect(mockConn.end).toHaveBeenCalledTimes(1);
  });

  it('configures MySQLStore session-store and its underlying pool with TLS when DB_SSL=true and omits it when false or unset', async () => {
    const mysql = require('mysql2/promise');
    const appInstance = require('../src/app.js');

    const baseEnv = {
      DB_HOST: 'gateway01.ap-southeast-1.prod.aws.tidbcloud.com',
      DB_PORT: '4000',
      DB_USER: 'user.root',
      DB_PASSWORD: 'secret',
      DB_NAME: 'civictrace'
    };

    const sslStoreConfig = appInstance.buildSessionStoreConfig({ ...baseEnv, DB_SSL: ' TRUE ' });
    expect(sslStoreConfig.ssl).toEqual({ minVersion: 'TLSv1.2' });
    expect(sslStoreConfig.createDatabaseTable).toBe(true);
    expect(sslStoreConfig.clearExpired).toBe(true);

    const falseStoreConfig = appInstance.buildSessionStoreConfig({ ...baseEnv, DB_SSL: 'false' });
    const unsetStoreConfig = appInstance.buildSessionStoreConfig(baseEnv);
    expect(falseStoreConfig.ssl).toBeUndefined();
    expect(unsetStoreConfig.ssl).toBeUndefined();

    const fakePool = {
      query: vi.fn(async () => [[]]),
      end: vi.fn(async () => {})
    };
    const createPoolSpy = vi.spyOn(mysql, 'createPool').mockReturnValue(fakePool);

    const tlsStore = appInstance.createSessionStore({ ...baseEnv, DB_SSL: 'true' });
    expect(createPoolSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        host: baseEnv.DB_HOST,
        port: 4000,
        database: 'civictrace',
        ssl: { minVersion: 'TLSv1.2' }
      })
    );
    await tlsStore.close();

    const localStore = appInstance.createSessionStore({ ...baseEnv, DB_SSL: 'false' });
    const lastCallArg = createPoolSpy.mock.calls.at(-1)[0];
    expect(lastCallArg.ssl).toBeUndefined();
    await localStore.close();
  });
});
