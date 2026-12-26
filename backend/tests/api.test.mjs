import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { createRequire } from 'module';
import request from 'supertest';
import bcrypt from 'bcryptjs';

const require = createRequire(import.meta.url);
const cloudinary = require('cloudinary').v2;
const express = require('express');
const sharp = require('sharp');

process.env.NODE_ENV = 'test';
process.env.DB_USER = 'test';
process.env.DB_PASSWORD = 'test';
process.env.DB_NAME = 'test';
process.env.FRONTEND_ORIGIN = 'http://localhost:5173';
process.env.SESSION_SECRET = 'vitest-only-session-secret';

async function createValidImageBuffer() {
  return sharp({
    create: { width: 1, height: 1, channels: 3, background: '#123456' }
  }).png().toBuffer();
}

function mockCloudinaryUploadResults(results) {
  let index = 0;
  return vi.spyOn(cloudinary.uploader, 'upload_stream')
    .mockImplementation((options, callback) => {
      const current = results[index++];
      queueMicrotask(() => {
        if (current instanceof Error) {
          callback(current);
        } else {
          callback(null, current || {
            secure_url: `https://res.cloudinary.com/test/image/upload/${options.folder}/${options.public_id}.webp`,
            public_id: `${options.folder}/${options.public_id}`
          });
        }
      });
      return { end: vi.fn() };
    });
}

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
    vi.unstubAllEnvs();
  });

  function mockObservationLifecycle({
    status = 'reported',
    confirmedFixedAt = null,
    observations = [],
    events = []
  } = {}) {
    vi.stubEnv('RESOLUTION_MIN_CONFIRMATIONS', '2');
    vi.stubEnv('RESOLUTION_MIN_PERCENT', '60');
    const state = {
      status,
      confirmedFixedAt,
      votes: new Map(observations),
      events: [...events]
    };
    const getCounts = () => {
      const counts = new Map();
      for (const type of state.votes.values()) {
        counts.set(type, (counts.get(type) || 0) + 1);
      }
      return [...counts].map(([observation_type, count]) => ({ observation_type, count }));
    };
    const connection = {
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
      execute: vi.fn(async (sql, params = []) => {
        if (sql.includes('SELECT id, status, confirmed_fixed_at FROM reports')) {
          return [[{ id: 1, status: state.status, confirmed_fixed_at: state.confirmedFixedAt }]];
        }
        if (sql.includes('SELECT id, observation_type FROM report_observations')) {
          const type = state.votes.get(Number(params[1]));
          return [type ? [{ id: Number(params[1]), observation_type: type }] : []];
        }
        if (sql.includes('INSERT INTO report_observations')) {
          state.votes.set(Number(params[1]), params[2]);
          return [{ insertId: 1 }];
        }
        if (sql.includes('DELETE FROM report_observations')) {
          state.votes.delete(Number(params[1]));
          return [{ affectedRows: 1 }];
        }
        if (sql.includes('GROUP BY observation_type')) return [getCounts()];
        if (sql.includes('UPDATE reports SET status = ?')) {
          [state.status, state.confirmedFixedAt] = params;
          return [{ affectedRows: 1 }];
        }
        if (sql.includes('INSERT INTO report_events')) {
          state.events.push({
            id: state.events.length + 1,
            event_type: params[2],
            note: params[3],
            created_at: new Date(),
            actor_name: `Citizen ${params[1]}`
          });
          return [{ insertId: state.events.length }];
        }
        return [{ affectedRows: 1 }];
      })
    };

    vi.spyOn(pool, 'getConnection').mockResolvedValue(connection);
    vi.spyOn(pool, 'execute').mockImplementation(async (sql, params = []) => {
      if (sql.includes('FROM reports r JOIN users u')) {
        return [[{
          id: 1,
          domain: 'civic',
          user_id: 1,
          category: 'Pothole',
          title: 'Test issue',
          description: 'A test issue description',
          latitude: 12.95,
          longitude: 77.59,
          status: state.status,
          confirmed_fixed_at: state.confirmedFixedAt,
          archived_at: null,
          is_demo: 0,
          created_at: new Date(),
          updated_at: new Date(),
          reporter_name: 'Reporter'
        }]];
      }
      if (sql.includes('FROM report_media WHERE report_id')) return [[]];
      if (sql.includes('FROM report_events re')) return [state.events];
      if (sql.includes('FROM report_observations') && sql.includes('GROUP BY observation_type')) {
        return [getCounts()];
      }
      if (sql.includes('FROM report_observations') && sql.includes('user_id = ?')) {
        const userId = Number(params[1]);
        const type = state.votes.get(userId);
        return [type ? [{
          observation_type: type,
          created_at: new Date(),
          updated_at: new Date()
        }] : []];
      }
      if (sql.includes('FROM report_links rl')) return [[]];
      throw new Error(`Unexpected report query: ${sql}`);
    });

    const { recordObservation } = require('../src/modules/events/observationService.js');
    return {
      state,
      connection,
      record: (userId, action, note) =>
        recordObservation({ reportId: 1, userId, action, note })
    };
  }

  it('rejects unauthenticated report submission', async () => {
    const res = await request(app)
      .post('/api/reports')
      .set('Origin', 'http://localhost:5173')
      .field('category', 'Pothole');
    expect(res.status).toBe(401);
  });

  it('rejects invalid registration input before database access', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .set('Origin', 'http://localhost:5173')
      .send({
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

  it('allows credentialed CORS only from configured frontend origins', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FRONTEND_ORIGIN', 'https://civic-trace-3ct5.vercel.app');

    const allowed = await request(app)
      .options('/api/auth/register')
      .set('Origin', 'https://civic-trace-3ct5.vercel.app')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');

    expect(allowed.status).toBe(204);
    expect(allowed.headers['access-control-allow-origin']).toBe('https://civic-trace-3ct5.vercel.app');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const denied = await request(app)
      .options('/api/auth/register')
      .set('Origin', 'https://malicious.example')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');

    expect(denied.status).toBe(200);
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    expect(denied.headers['access-control-allow-credentials']).toBeUndefined();
  });

  it('trims comma-separated configured origins and matches exact origins', async () => {
    const { getAllowedOrigins } = await import('../src/middleware/origin.js');
    const allowed = getAllowedOrigins({
      NODE_ENV: 'production',
      FRONTEND_ORIGIN: ' https://civic-trace.example , https://admin.example '
    });

    expect(allowed.has('https://civic-trace.example')).toBe(true);
    expect(allowed.has('https://admin.example')).toBe(true);
    expect(allowed.has('https://civic-trace.example/')).toBe(false);
    expect(allowed.has('http://localhost:5174')).toBe(false);
  });

  it.each([5173, 5174, 5175])('allows development CORS from localhost:%i', async port => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('FRONTEND_ORIGIN', 'https://civic-trace-3ct5.vercel.app');
    const origin = `http://localhost:${port}`;

    const res = await request(app)
      .options('/api/auth/register')
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(origin);
    expect(res.headers['access-control-allow-credentials']).toBe('true');

    const mutation = await request(app)
      .post('/api/auth/register')
      .set('Origin', origin)
      .send({ name: 'A', email: 'not-an-email', password: 'short' });

    expect(mutation.status).toBe(400);
    expect(mutation.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects an unauthorized origin in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FRONTEND_ORIGIN', 'https://civic-trace-3ct5.vercel.app');

    const preflight = await request(app)
      .options('/api/auth/register')
      .set('Origin', 'http://localhost:5175')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');
    const mutation = await request(app)
      .post('/api/auth/register')
      .set('Origin', 'http://localhost:5175')
      .send({ name: 'Test User', email: 'test@example.com', password: 'password123' });

    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
    expect(mutation.status).toBe(403);
    expect(mutation.body.error.code).toBe('INVALID_ORIGIN');
  });

  it('requires an Origin header for state-changing requests', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Test User', email: 'test@example.com', password: 'password123' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('INVALID_ORIGIN');
  });

  it('returns public not-found JSON for unknown routes', async () => {
    const res = await request(app).get('/api/unknown');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });

  it('logs server errors with a request ID but never logs the error message', async () => {
    const { errorHandler } = await import('../src/middleware/error.js');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const req = {
      requestId: 'test-request-id',
      method: 'POST',
      originalUrl: '/api/auth/register?next=%2Fprofile',
      path: '/api/auth/register',
      route: { path: '/register' }
    };
    const res = {
      headersSent: false,
      status: vi.fn().mockReturnThis(),
      json: vi.fn()
    };
    errorHandler(Object.assign(new Error('do not log password=secret-value'), { code: 'ER_ACCESS_DENIED_ERROR' }), req, res, vi.fn());
    const logged = log.mock.calls[0][0];
    expect(logged).toContain('test-request-id');
    expect(logged).toContain('/api/auth/register');
    expect(logged).not.toContain('next=%2Fprofile');
    expect(logged).toContain('ER_ACCESS_DENIED_ERROR');
    expect(logged).not.toContain('secret-value');
    expect(res.status).toHaveBeenCalledWith(500);
    log.mockRestore();
  });

  it('rejects invalid image signatures', async () => {
    const mod = await import('../src/modules/media/upload.js');
    await expect(mod.processImage(Buffer.from('not an image'))).rejects.toMatchObject({ code: 'INVALID_IMAGE' });
  });

  it('limits uploaded image files to 5 MB', async () => {
    const { upload } = require('../src/modules/media/upload.js');
    const { errorHandler } = require('../src/middleware/error.js');
    const uploadApp = express();
    uploadApp.post('/upload', upload.array('photos', 5), (req, res) => res.sendStatus(204));
    uploadApp.use(errorHandler);

    const res = await request(uploadApp)
      .post('/upload')
      .attach('photos', Buffer.alloc(5 * 1024 * 1024 + 1), 'large.jpg');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('LIMIT_FILE_SIZE');
  });

  it('saves processed images to Cloudinary and returns its secure URL and public ID', async () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'test-cloud');
    vi.stubEnv('CLOUDINARY_API_KEY', 'test-key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'test-secret');

    const uploaded = {
      secure_url: 'https://res.cloudinary.com/test-cloud/image/upload/civictrace/image.webp',
      public_id: 'civictrace/image'
    };
    const stream = { end: vi.fn() };
    const uploadStream = vi.spyOn(cloudinary.uploader, 'upload_stream')
      .mockImplementation((options, callback) => {
        queueMicrotask(() => callback(null, uploaded));
        return stream;
      });

    const storage = require('../src/modules/media/storage.js');
    const result = await storage.save(Buffer.from('processed image'), 'image.webp');

    expect(uploadStream).toHaveBeenCalledWith(
      { folder: 'civictrace', public_id: 'image', resource_type: 'image' },
      expect.any(Function)
    );
    expect(stream.end).toHaveBeenCalledWith(Buffer.from('processed image'));
    expect(result).toEqual({ url: uploaded.secure_url, publicId: uploaded.public_id });
  });

  it('logs only sanitized Cloudinary failure diagnostics', async () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'test-cloud');
    vi.stubEnv('CLOUDINARY_API_KEY', 'test-key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'test-secret');

    const providerError = {
      name: 'Error',
      http_code: 401,
      message: 'Invalid signature api_secret=do-not-log https://example.test/signed'
    };
    vi.spyOn(cloudinary.uploader, 'upload_stream').mockImplementation((options, callback) => {
      queueMicrotask(() => callback({ error: providerError }));
      return { end: vi.fn() };
    });

    const storage = require('../src/modules/media/storage.js');
    const failure = await storage.save(Buffer.from('image'), 'image.webp').catch(error => error);
    expect(failure).toMatchObject({
      code: 'CLOUDINARY_UPLOAD_FAILED',
      cause: providerError,
      cloudinaryHttpCode: 401,
      cloudinaryErrorName: 'Error',
      cloudinaryFailureCategory: 'authentication_rejected'
    });

    const { errorHandler } = require('../src/middleware/error.js');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const req = {
      requestId: 'cloudinary-request',
      method: 'POST',
      originalUrl: '/api/reports?domain=civic',
      path: '/api/reports',
      route: { path: '/' }
    };
    const res = {
      headersSent: false,
      status: vi.fn().mockReturnThis(),
      json: vi.fn()
    };
    errorHandler(failure, req, res, vi.fn());

    const logged = JSON.parse(log.mock.calls[0][0]);
    expect(logged).toMatchObject({
      event: 'http_request_failed',
      route: '/api/reports',
      cloudinaryHttpCode: 401,
      cloudinaryErrorMessage: 'Invalid signature api_secret=[redacted] [redacted-url]',
      cloudinaryErrorName: 'Error',
      cloudinaryFailureCategory: 'authentication_rejected'
    });
    expect(logged.databaseCode).toBeUndefined();
    expect(logged.code).toBe('CLOUDINARY_UPLOAD_FAILED');
    expect(JSON.stringify(logged)).not.toContain('do-not-log');
    expect(JSON.stringify(logged)).not.toContain('signed');
    expect(JSON.stringify(logged)).not.toContain('domain=civic');
  });

  it('logs Cloudinary environment presence and cloud name at startup without credentials', async () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'test-cloud-name');
    vi.stubEnv('CLOUDINARY_API_KEY', 'test-api-key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'test-api-secret');

    const { EventEmitter } = require('events');
    const { createServerLifecycle } = require('../src/server.js');
    const processInstance = new EventEmitter();
    processInstance.exit = vi.fn();
    const server = { close: vi.fn(callback => callback()) };
    const logger = { log: vi.fn(), error: vi.fn() };
    const appInstance = {
      sessionStoreReady: vi.fn(async () => {}),
      listen: vi.fn(() => server),
      closeSessionStore: vi.fn(async () => {})
    };
    const databasePool = {
      query: vi.fn(async () => [[]]),
      end: vi.fn(async () => {})
    };
    const lifecycle = createServerLifecycle({
      appInstance,
      databasePool,
      processInstance,
      logger
    });

    await lifecycle.start();
    const startupLog = logger.log.mock.calls
      .map(([message]) => message)
      .find(message => message.includes('cloudinary_environment_status'));

    expect(JSON.parse(startupLog)).toMatchObject({
      event: 'cloudinary_environment_status',
      cloudName: 'test-cloud-name',
      CLOUDINARY_CLOUD_NAME: true,
      CLOUDINARY_API_KEY: true,
      CLOUDINARY_API_SECRET: true
    });
    expect(startupLog).not.toContain('test-api-key');
    expect(startupLog).not.toContain('test-api-secret');

    await lifecycle.shutdown('test');
  });

  it('does not persist a report when Cloudinary upload fails', async () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'test-cloud');
    vi.stubEnv('CLOUDINARY_API_KEY', 'test-key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'test-secret');

    const uploaded = {
      secure_url: 'https://res.cloudinary.com/test-cloud/image/upload/civictrace/image.webp',
      public_id: 'civictrace/image'
    };
    let uploadCount = 0;
    vi.spyOn(cloudinary.uploader, 'upload_stream').mockImplementation((options, callback) => {
      const currentUpload = ++uploadCount;
      queueMicrotask(() => {
        if (currentUpload === 1) callback(null, uploaded);
        else callback(new Error('private Cloudinary error'));
      });
      return { end: vi.fn() };
    });
    const destroy = vi.spyOn(cloudinary.uploader, 'destroy')
      .mockResolvedValue({ result: 'ok' });
    const persist = vi.fn();
    const image = await createValidImageBuffer();
    const { uploadAndPersist } = require('../src/modules/media/uploadWorkflow.js');

    await expect(uploadAndPersist([{ buffer: image }, { buffer: image }], persist)).rejects.toMatchObject({
      code: 'CLOUDINARY_UPLOAD_FAILED'
    });
    expect(persist).not.toHaveBeenCalled();
    expect(destroy).toHaveBeenCalledWith('civictrace/image', {
      resource_type: 'image',
      invalidate: true
    });
  });

  it('deletes Cloudinary assets when the database persistence callback fails', async () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'test-cloud');
    vi.stubEnv('CLOUDINARY_API_KEY', 'test-key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'test-secret');

    const uploaded = {
      secure_url: 'https://res.cloudinary.com/test-cloud/image/upload/civictrace/image.webp',
      public_id: 'civictrace/image'
    };
    vi.spyOn(cloudinary.uploader, 'upload_stream').mockImplementation((options, callback) => {
      queueMicrotask(() => callback(null, uploaded));
      return { end: vi.fn() };
    });
    const destroy = vi.spyOn(cloudinary.uploader, 'destroy')
      .mockResolvedValue({ result: 'ok' });
    const image = await createValidImageBuffer();
    const { uploadAndPersist } = require('../src/modules/media/uploadWorkflow.js');

    await expect(
      uploadAndPersist([{ buffer: image }], async () => {
        throw new Error('database insert failed');
      })
    ).rejects.toThrow('database insert failed');

    expect(destroy).toHaveBeenCalledWith('civictrace/image', {
      resource_type: 'image',
      invalidate: true
    });
  });

  it('preserves the persistence error when Cloudinary cleanup fails', async () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'test-cloud');
    vi.stubEnv('CLOUDINARY_API_KEY', 'test-key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'test-secret');

    mockCloudinaryUploadResults([undefined]);
    vi.spyOn(cloudinary.uploader, 'destroy')
      .mockRejectedValue(new Error('private cleanup failure'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const image = await createValidImageBuffer();
    const persistenceError = new Error('database insert failed');
    const { uploadAndPersist } = require('../src/modules/media/uploadWorkflow.js');

    await expect(uploadAndPersist([{ buffer: image }], async () => {
      throw persistenceError;
    })).rejects.toBe(persistenceError);

    expect(log).toHaveBeenCalledWith(JSON.stringify({
      level: 'error',
      event: 'cloudinary_asset_cleanup_failed',
      code: 'CLOUDINARY_DELETE_FAILED'
    }));
    expect(log.mock.calls[0][0]).not.toContain('private cleanup failure');
  });

  it('cleans up both successful uploads if a later observation photo upload fails', async () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'test-cloud');
    vi.stubEnv('CLOUDINARY_API_KEY', 'test-key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'test-secret');

    mockCloudinaryUploadResults([
      undefined,
      undefined,
      new Error('private Cloudinary error')
    ]);
    const destroy = vi.spyOn(cloudinary.uploader, 'destroy')
      .mockResolvedValue({ result: 'ok' });
    const image = await createValidImageBuffer();
    const persistObservation = vi.fn();
    const { uploadAndPersist } = require('../src/modules/media/uploadWorkflow.js');

    await expect(uploadAndPersist(
      [{ buffer: image }, { buffer: image }, { buffer: image }],
      persistObservation
    )).rejects.toMatchObject({ code: 'CLOUDINARY_UPLOAD_FAILED' });

    expect(persistObservation).not.toHaveBeenCalled();
    expect(destroy).toHaveBeenCalledTimes(2);
    expect(destroy).toHaveBeenCalledWith(expect.stringMatching(/^civictrace\//), {
      resource_type: 'image',
      invalidate: true
    });
  });

  it('cleans up an incomplete Cloudinary success response when it includes a public ID', async () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'test-cloud');
    vi.stubEnv('CLOUDINARY_API_KEY', 'test-key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'test-secret');

    mockCloudinaryUploadResults([{ public_id: 'civictrace/orphan' }]);
    const destroy = vi.spyOn(cloudinary.uploader, 'destroy')
      .mockResolvedValue({ result: 'ok' });
    const storage = require('../src/modules/media/storage.js');

    await expect(storage.save(Buffer.from('image'), 'orphan.webp')).rejects.toMatchObject({
      code: 'CLOUDINARY_UPLOAD_FAILED',
      cloudinaryFailureCategory: 'incomplete_response'
    });
    expect(destroy).toHaveBeenCalledWith('civictrace/orphan', {
      resource_type: 'image',
      invalidate: true
    });
  });

  it('logs a sanitized reconciliation warning for an incomplete Cloudinary response without an ID', async () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'test-cloud');
    vi.stubEnv('CLOUDINARY_API_KEY', 'test-key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'test-secret');

    mockCloudinaryUploadResults([{ secure_url: 'https://private-url.example/private' }]);
    const destroy = vi.spyOn(cloudinary.uploader, 'destroy');
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const storage = require('../src/modules/media/storage.js');

    await expect(storage.save(Buffer.from('image'), 'unknown.webp')).rejects.toMatchObject({
      code: 'CLOUDINARY_UPLOAD_FAILED'
    });
    expect(destroy).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledWith(JSON.stringify({
      level: 'warn',
      event: 'cloudinary_incomplete_upload_requires_reconciliation'
    }));
    expect(warning.mock.calls[0][0]).not.toContain('private-url');
  });

  it('does not delete report assets when the post-commit response query fails', async () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'test-cloud');
    vi.stubEnv('CLOUDINARY_API_KEY', 'test-key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'test-secret');
    mockCloudinaryUploadResults([undefined]);

    const destroy = vi.spyOn(cloudinary.uploader, 'destroy')
      .mockResolvedValue({ result: 'ok' });
    const connection = {
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
      execute: vi.fn(async sql => {
        if (sql.includes('INSERT INTO reports')) return [{ insertId: 31 }];
        if (sql.includes('INSERT INTO report_events')) return [{ insertId: 32 }];
        if (sql.includes('SELECT r.id, r.category, r.title')) return [[]];
        return [[]];
      })
    };
    vi.spyOn(pool, 'getConnection').mockResolvedValueOnce(connection);
    vi.spyOn(pool, 'execute').mockRejectedValue(new Error('response query failed'));
    const image = await createValidImageBuffer();
    const { createReport } = require('../src/modules/reports/reportService.js');
    const { uploadAndPersist } = require('../src/modules/media/uploadWorkflow.js');

    await expect(uploadAndPersist([{ buffer: image }], assets => createReport({
      userId: 7,
      category: 'Pothole',
      title: 'Broken road surface',
      description: 'A deep pothole on the road',
      latitude: 12.95,
      longitude: 77.59
    }, assets))).rejects.toThrow('response query failed');

    expect(connection.commit).toHaveBeenCalledOnce();
    expect(connection.rollback).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
  });

  it('does not delete observation assets when the post-commit response query fails', async () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'test-cloud');
    vi.stubEnv('CLOUDINARY_API_KEY', 'test-key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'test-secret');
    mockCloudinaryUploadResults([undefined]);

    const destroy = vi.spyOn(cloudinary.uploader, 'destroy')
      .mockResolvedValue({ result: 'ok' });
    const connection = {
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
      execute: vi.fn(async sql => {
        if (sql.includes('FROM reports WHERE id = ?')) {
          return [[{ id: 8, status: 'reported', confirmed_fixed_at: null }]];
        }
        if (sql.includes('INSERT INTO report_events')) return [{ insertId: 61 }];
        return [[]];
      })
    };
    vi.spyOn(pool, 'getConnection').mockResolvedValueOnce(connection);
    vi.spyOn(pool, 'execute').mockRejectedValue(new Error('observation response query failed'));
    const image = await createValidImageBuffer();
    const { recordObservation } = require('../src/modules/events/observationService.js');
    const { uploadAndPersist } = require('../src/modules/media/uploadWorkflow.js');

    await expect(uploadAndPersist([{ buffer: image }], assets => recordObservation({
      reportId: 8,
      userId: 7,
      action: 'photo_update'
    }, assets))).rejects.toThrow('observation response query failed');

    expect(connection.commit).toHaveBeenCalledOnce();
    expect(connection.rollback).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
  });

  it('does not delete report assets if connection release fails after commit', async () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'test-cloud');
    vi.stubEnv('CLOUDINARY_API_KEY', 'test-key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'test-secret');
    mockCloudinaryUploadResults([undefined]);

    const connection = {
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(() => { throw new Error('release failed'); }),
      execute: vi.fn(async sql => {
        if (sql.includes('INSERT INTO reports')) return [{ insertId: 51 }];
        if (sql.includes('INSERT INTO report_events')) return [{ insertId: 52 }];
        return [[]];
      })
    };
    vi.spyOn(pool, 'getConnection').mockResolvedValueOnce(connection);
    const destroy = vi.spyOn(cloudinary.uploader, 'destroy')
      .mockResolvedValue({ result: 'ok' });
    const image = await createValidImageBuffer();
    const { createReport } = require('../src/modules/reports/reportService.js');
    const { uploadAndPersist } = require('../src/modules/media/uploadWorkflow.js');

    await expect(uploadAndPersist([{ buffer: image }], assets => createReport({
      userId: 7,
      category: 'Pothole',
      title: 'Broken road surface',
      description: 'A deep pothole on the road',
      latitude: 12.95,
      longitude: 77.59
    }, assets))).rejects.toMatchObject({ mediaPersisted: true });

    expect(connection.commit).toHaveBeenCalledOnce();
    expect(destroy).not.toHaveBeenCalled();
  });

  it('preserves a report database error when rollback fails and cleans up its asset', async () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'test-cloud');
    vi.stubEnv('CLOUDINARY_API_KEY', 'test-key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'test-secret');
    mockCloudinaryUploadResults([undefined]);

    const originalError = Object.assign(new Error('report media insert failed'), {
      code: 'ER_REPORT_INSERT'
    });
    const rollbackError = Object.assign(new Error('rollback failed'), {
      code: 'ER_ROLLBACK'
    });
    const connection = {
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn().mockRejectedValue(rollbackError),
      release: vi.fn(),
      destroy: vi.fn(),
      execute: vi.fn(async sql => {
        if (sql.includes('INSERT INTO reports')) return [{ insertId: 41 }];
        if (sql.includes('INSERT INTO report_events')) return [{ insertId: 42 }];
        if (sql.includes('INSERT INTO report_media')) throw originalError;
        return [[]];
      })
    };
    vi.spyOn(pool, 'getConnection').mockResolvedValueOnce(connection);
    const destroy = vi.spyOn(cloudinary.uploader, 'destroy')
      .mockResolvedValue({ result: 'ok' });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const image = await createValidImageBuffer();
    const { createReport } = require('../src/modules/reports/reportService.js');
    const { uploadAndPersist } = require('../src/modules/media/uploadWorkflow.js');

    await expect(uploadAndPersist([{ buffer: image }], assets => createReport({
      userId: 7,
      category: 'Pothole',
      title: 'Broken road surface',
      description: 'A deep pothole on the road',
      latitude: 12.95,
      longitude: 77.59
    }, assets))).rejects.toBe(originalError);

    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.release).not.toHaveBeenCalled();
    expect(connection.destroy).toHaveBeenCalledOnce();
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(JSON.stringify({
      level: 'error',
      event: 'report_transaction_rollback_failed',
      code: 'ER_ROLLBACK'
    }));
    expect(log.mock.calls[0][0]).not.toContain('rollback failed');
  });

  it('preserves an observation database error when rollback fails and cleans up its asset', async () => {
    vi.stubEnv('CLOUDINARY_CLOUD_NAME', 'test-cloud');
    vi.stubEnv('CLOUDINARY_API_KEY', 'test-key');
    vi.stubEnv('CLOUDINARY_API_SECRET', 'test-secret');
    mockCloudinaryUploadResults([undefined]);

    const originalError = Object.assign(new Error('observation media insert failed'), {
      code: 'ER_OBSERVATION_INSERT'
    });
    const connection = {
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn().mockRejectedValue(new Error('rollback failed')),
      release: vi.fn(),
      destroy: vi.fn(),
      execute: vi.fn(async sql => {
        if (sql.includes('FROM reports WHERE id = ?')) {
          return [[{ id: 8, status: 'reported', confirmed_fixed_at: null }]];
        }
        if (sql.includes('INSERT INTO report_events')) return [{ insertId: 43 }];
        if (sql.includes('INSERT INTO report_media')) throw originalError;
        return [[]];
      })
    };
    vi.spyOn(pool, 'getConnection').mockResolvedValueOnce(connection);
    const destroy = vi.spyOn(cloudinary.uploader, 'destroy')
      .mockResolvedValue({ result: 'ok' });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const image = await createValidImageBuffer();
    const { recordObservation } = require('../src/modules/events/observationService.js');
    const { uploadAndPersist } = require('../src/modules/media/uploadWorkflow.js');

    await expect(uploadAndPersist([{ buffer: image }], assets => recordObservation({
      reportId: 8,
      userId: 7,
      action: 'photo_update'
    }, assets))).rejects.toBe(originalError);

    expect(connection.rollback).toHaveBeenCalledOnce();
    expect(connection.release).not.toHaveBeenCalled();
    expect(connection.destroy).toHaveBeenCalledOnce();
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(JSON.stringify({
      level: 'error',
      event: 'observation_transaction_rollback_failed',
      code: undefined
    }));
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
    const res = await request(app)
      .post('/api/reports/1/observations')
      .set('Origin', 'http://localhost:5173')
      .send({ action: 'seen_too' });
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

  it('keeps a first fixed vote awaiting confirmation and records the transition once', async () => {
    const { record, state } = mockObservationLifecycle();

    const report = await record(2, 'appears_fixed');

    expect(report.status).toBe('repair_claimed');
    expect(report.confirmed_fixed_at).toBeNull();
    expect(state.events).toHaveLength(1);
    expect(state.events[0]).toMatchObject({ event_type: 'repair_claimed' });

    await record(2, 'appears_fixed');
    expect(state.events).toHaveLength(1);
  });

  it('confirms fixed only at threshold and preserves the confirmation timestamp without duplicate events', async () => {
    const { record, state } = mockObservationLifecycle({
      status: 'repair_claimed',
      observations: [[2, 'appears_fixed']]
    });

    const report = await record(3, 'appears_fixed');
    const confirmedAt = report.confirmed_fixed_at;

    expect(report.status).toBe('community_confirmed_fixed');
    expect(confirmedAt).toBeInstanceOf(Date);
    expect(state.events).toHaveLength(1);
    expect(state.events[0]).toMatchObject({ event_type: 'confirmed_fixed' });

    const repeatedReport = await record(3, 'appears_fixed');
    expect(repeatedReport.confirmed_fixed_at).toEqual(confirmedAt);
    expect(state.events).toHaveLength(1);
  });

  it('recalculates status when a fixed voter changes to still_there', async () => {
    const { record, state } = mockObservationLifecycle({
      status: 'community_confirmed_fixed',
      confirmedFixedAt: new Date('2026-01-01T00:00:00Z'),
      observations: [[2, 'appears_fixed'], [3, 'appears_fixed']]
    });

    const report = await record(2, 'still_there');

    expect(report.status).toBe('still_broken');
    expect(report.confirmed_fixed_at).toBeNull();
    expect(report.observations).toMatchObject({
      appears_fixed: 1,
      still_there: 1
    });
    expect(state.events).toHaveLength(1);
    expect(state.events[0]).toMatchObject({ event_type: 'still_broken' });
  });

  it('reopens a report when its only fixed voter clears their observation', async () => {
    const { record, state } = mockObservationLifecycle({
      status: 'repair_claimed',
      observations: [[2, 'appears_fixed']]
    });

    const report = await record(2, 'clear');

    expect(report.status).toBe('reported');
    expect(report.confirmed_fixed_at).toBeNull();
    expect(report.observations.total).toBe(0);
    expect(report.my_observation).toBeNull();
    expect(state.events).toHaveLength(1);
    expect(state.events[0]).toMatchObject({ event_type: 'note' });

    await record(2, 'clear');
    expect(state.events).toHaveLength(1);
  });

  it.each([
    ['I see this issue too', 'seen_too', 'reported'],
    ['still there', 'still_there', 'still_broken'],
    ['appears fixed', 'appears_fixed', 'repair_claimed']
  ])('allows a citizen to clear their %s observation without affecting others or history', async (
    _label,
    observationType,
    initialStatus
  ) => {
    const historicalEvent = {
      id: 1,
      event_type: 'reported',
      note: 'Original report',
      created_at: new Date('2026-01-01T00:00:00Z'),
      actor_name: 'Reporter'
    };
    const { record, state, connection } = mockObservationLifecycle({
      status: initialStatus,
      observations: [[2, observationType], [3, 'seen_too']],
      events: [historicalEvent]
    });

    const clearedReport = await record(2, 'clear');

    expect(connection.execute).toHaveBeenCalledWith(
      'DELETE FROM report_observations WHERE report_id = ? AND user_id = ?',
      [1, 2]
    );
    expect(state.votes.has(2)).toBe(false);
    expect(state.votes.get(3)).toBe('seen_too');
    expect(clearedReport.observations).toMatchObject({
      seen_too: 1,
      still_there: 0,
      appears_fixed: 0,
      total: 1
    });
    expect(clearedReport.status).toBe('reported');
    expect(clearedReport.my_observation).toBeNull();
    expect(clearedReport.events[0]).toMatchObject(historicalEvent);

    const resubmittedReport = await record(2, 'appears_fixed');

    expect(resubmittedReport.my_observation.type).toBe('appears_fixed');
    expect(resubmittedReport.observations).toMatchObject({
      seen_too: 1,
      appears_fixed: 1,
      total: 2
    });
    expect(resubmittedReport.status).toBe('repair_claimed');
    expect(resubmittedReport.events[0]).toMatchObject(historicalEvent);
    expect(state.events.length).toBeGreaterThan(1);
  });

  it('removes confirmed status and its timestamp when fixed votes fall below threshold', async () => {
    const { record, state } = mockObservationLifecycle({
      status: 'community_confirmed_fixed',
      confirmedFixedAt: new Date('2026-01-01T00:00:00Z'),
      observations: [[2, 'appears_fixed'], [3, 'appears_fixed']]
    });

    const report = await record(2, 'seen_too');

    expect(report.status).toBe('repair_claimed');
    expect(report.confirmed_fixed_at).toBeNull();
    expect(report.observations).toMatchObject({
      appears_fixed: 1,
      seen_too: 1
    });
    expect(state.events).toHaveLength(1);
    expect(state.events[0]).toMatchObject({ event_type: 'repair_claimed' });
  });

  it('recalculates repeated observation changes and records only actual status transitions', async () => {
    const { record, state } = mockObservationLifecycle({
      observations: [[3, 'still_there']]
    });

    const stillBroken = await record(2, 'appears_fixed');
    expect(stillBroken.status).toBe('still_broken');
    expect(state.events.map(event => event.event_type)).toEqual(['still_broken']);

    const claimed = await record(3, 'seen_too');
    expect(claimed.status).toBe('repair_claimed');
    expect(state.events.map(event => event.event_type)).toEqual(['still_broken', 'repair_claimed']);

    const reopened = await record(2, 'clear');
    expect(reopened.status).toBe('reported');
    expect(state.events.map(event => event.event_type)).toEqual([
      'still_broken',
      'repair_claimed',
      'note'
    ]);

    await record(2, 'clear');
    expect(state.events).toHaveLength(3);
  });

  it('stores Cloudinary URLs and public IDs when creating a report', async () => {
    const mediaInsert = vi.fn();
    const mockConn = {
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
      execute: vi.fn(async sql => {
        if (sql.includes('INSERT INTO reports')) return [{ insertId: 17 }];
        if (sql.includes('INSERT INTO report_events')) return [{ insertId: 18 }];
        if (sql.includes('INSERT INTO report_media')) {
          mediaInsert(sql);
          return [{ insertId: 19 }];
        }
        return [[]];
      })
    };
    vi.spyOn(pool, 'getConnection').mockResolvedValueOnce(mockConn);
    vi.spyOn(pool, 'execute').mockImplementation(async sql => {
      if (sql.includes('FROM reports r JOIN users u')) {
        return [[{
          id: 17,
          domain: 'civic',
          user_id: 7,
          category: 'Pothole',
          title: 'Broken road surface',
          description: 'A deep pothole on the road',
          latitude: 12.95,
          longitude: 77.59,
          status: 'reported',
          confirmed_fixed_at: null,
          archived_at: null,
          is_demo: 0,
          created_at: new Date(),
          updated_at: new Date(),
          reporter_name: 'Alice'
        }]];
      }
      if (sql.includes('FROM report_media WHERE report_id')) {
        return [[{
          id: 19,
          event_id: 18,
          image_url: 'https://res.cloudinary.com/test/image/upload/photo.webp',
          created_at: new Date()
        }]];
      }
      return [[]];
    });

    const { createReport } = require('../src/modules/reports/reportService.js');
    await createReport({
      userId: 7,
      category: 'Pothole',
      title: 'Broken road surface',
      description: 'A deep pothole on the road',
      latitude: 12.95,
      longitude: 77.59
    }, [{
      url: 'https://res.cloudinary.com/test/image/upload/photo.webp',
      publicId: 'civictrace/photo'
    }]);

    expect(mediaInsert).toHaveBeenCalledWith(
      expect.stringContaining('(report_id, event_id, image_url, public_id)')
    );
    expect(mockConn.execute).toHaveBeenCalledWith(
      expect.stringContaining('(report_id, event_id, image_url, public_id)'),
      [17, 18, 'https://res.cloudinary.com/test/image/upload/photo.webp', 'civictrace/photo']
    );
  });

  it('stores Cloudinary URLs and public IDs for observation photo updates', async () => {
    const mediaInsert = vi.fn();
    const mockConn = {
      beginTransaction: vi.fn(),
      commit: vi.fn(),
      rollback: vi.fn(),
      release: vi.fn(),
      execute: vi.fn(async sql => {
        if (sql.includes('FROM reports WHERE id = ?')) {
          return [[{ id: 1, status: 'reported', confirmed_fixed_at: null }]];
        }
        if (sql.includes('INSERT INTO report_events')) return [{ insertId: 20 }];
        if (sql.includes('INSERT INTO report_media')) {
          mediaInsert(sql);
          return [{ insertId: 21 }];
        }
        return [[]];
      })
    };
    vi.spyOn(pool, 'getConnection').mockResolvedValueOnce(mockConn);
    vi.spyOn(pool, 'execute').mockImplementation(async sql => {
      if (sql.includes('FROM reports r JOIN users u')) {
        return [[{
          id: 1,
          domain: 'civic',
          user_id: 7,
          category: 'Pothole',
          title: 'Road damage',
          description: 'A pothole on the road',
          latitude: 12.95,
          longitude: 77.59,
          status: 'reported',
          confirmed_fixed_at: null,
          archived_at: null,
          is_demo: 0,
          created_at: new Date(),
          updated_at: new Date(),
          reporter_name: 'Alice'
        }]];
      }
      return [[]];
    });

    const { recordObservation } = require('../src/modules/events/observationService.js');
    await recordObservation({
      reportId: 1,
      userId: 7,
      action: 'photo_update'
    }, [{
      url: 'https://res.cloudinary.com/test/image/upload/update.webp',
      publicId: 'civictrace/update'
    }]);

    expect(mediaInsert).toHaveBeenCalledWith(
      expect.stringContaining('(report_id, event_id, image_url, public_id)')
    );
    expect(mockConn.execute).toHaveBeenCalledWith(
      expect.stringContaining('(report_id, event_id, image_url, public_id)'),
      [1, 20, 'https://res.cloudinary.com/test/image/upload/update.webp', 'civictrace/update']
    );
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

  it('searches report lists and map markers by text, ID, and coordinates', async () => {
    const listQuery = vi.spyOn(pool, 'query')
      .mockResolvedValueOnce([[{ total: 0 }]])
      .mockResolvedValueOnce([[]]);
    const mapQuery = vi.spyOn(pool, 'execute').mockResolvedValueOnce([[]]);

    const listResponse = await request(app)
      .get('/api/reports')
      .query({ search: 'broken street', category: 'Water' });
    const mapResponse = await request(app)
      .get('/api/reports/map')
      .query({ search: '12.9520', category: 'Water' });

    expect(listResponse.status).toBe(200);
    expect(listQuery.mock.calls[0][0]).toContain('r.description LIKE ?');
    expect(listQuery.mock.calls[0][0]).toContain('CAST(r.id AS CHAR) LIKE ?');
    expect(listQuery.mock.calls[0][0]).toContain('CAST(r.latitude AS CHAR) LIKE ?');
    expect(listQuery.mock.calls[0][0]).toContain('CAST(r.longitude AS CHAR) LIKE ?');
    expect(listQuery.mock.calls[0][1]).toContain('%broken street%');
    expect(listResponse.body.data.reports).toEqual([]);

    expect(mapResponse.status).toBe(200);
    expect(mapQuery.mock.calls[0][0]).toContain('r.description LIKE ?');
    expect(mapQuery.mock.calls[0][0]).toContain('CAST(r.latitude AS CHAR) LIKE ?');
    expect(mapQuery.mock.calls[0][1]).toContain('Water');
    expect(mapQuery.mock.calls[0][1]).toContain('%12.9520%');
    expect(mapResponse.body.data.reports).toEqual([]);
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

  it('defines migration 003 with TiDB-safe ordered DDL and verified rerun checks', async () => {
    const fs = require('fs/promises');
    const path = require('path');
    const migration = await fs.readFile(
      path.resolve(process.cwd(), 'backend/migrations/003_lifecycle_and_links.sql'),
      'utf8'
    );

    const expectedColumns = [
      ['status', "ENUM('reported','repair_claimed','still_broken','community_confirmed_fixed') NOT NULL DEFAULT 'reported' AFTER longitude"],
      ['confirmed_fixed_at', 'TIMESTAMP NULL AFTER status'],
      ['withdrawn_at', 'TIMESTAMP NULL AFTER archived_at'],
      ['withdrawn_by', 'BIGINT UNSIGNED NULL AFTER withdrawn_at'],
      ['withdrawal_reason', 'VARCHAR(255) NULL AFTER withdrawn_by'],
      ['hidden_reason', 'VARCHAR(255) NULL AFTER hidden_at'],
      ['created_by', 'BIGINT UNSIGNED NULL AFTER review_status'],
      ['reviewed_by', 'BIGINT UNSIGNED NULL AFTER created_by'],
      ['reviewed_at', 'TIMESTAMP NULL AFTER reviewed_by']
    ];

    for (const [column, definition] of expectedColumns) {
      expect(migration).toContain(
        `ADD COLUMN IF NOT EXISTS ${column} ${definition}`
      );
      expect(migration).toContain(
        `WHEN @${column}_exists = 0 THEN`
      );
      expect(migration).toContain(
        `WHEN @${column}_matches = 1 THEN 'SELECT 1'`
      );
      expect(migration).toContain(
        `ALTER TABLE ${column === 'created_by' || column === 'reviewed_by' || column === 'reviewed_at' ? 'report_links' : 'reports'} ADD COLUMN ${column} ${definition}`
      );
    }

    expect(migration).toContain(
      'ADD INDEX IF NOT EXISTS idx_reports_status_visible (domain, status, is_hidden, withdrawn_at)'
    );
    expect(migration).toContain(
      "GROUP_CONCAT(column_name ORDER BY seq_in_index SEPARATOR ',') =\n      'domain,status,is_hidden,withdrawn_at'"
    );

    const foreignKeys = [
      ['reports_withdrawn_by_fk', 'reports', 'fk_reports_withdrawn_by', 'withdrawn_by'],
      ['links_created_by_fk', 'report_links', 'fk_links_created_by', 'created_by'],
      ['links_reviewed_by_fk', 'report_links', 'fk_links_reviewed_by', 'reviewed_by']
    ];

    for (const [variable, table, constraint, column] of foreignKeys) {
      expect(migration).toContain(
        `AND constraint_name = '${constraint}'`
      );
      expect(migration).toContain(
        `WHEN @${variable}_exists = 0 THEN`
      );
      expect(migration).toContain(
        `ALTER TABLE ${table} ADD CONSTRAINT ${constraint} FOREIGN KEY (${column}) REFERENCES users(id)`
      );
      expect(migration).not.toContain(
        `ADD CONSTRAINT ${constraint} FOREIGN KEY IF NOT EXISTS`
      );
    }

    expect(migration).not.toMatch(/ADD (?:CONSTRAINT|FOREIGN KEY) IF NOT EXISTS/i);
    expect(migration).toContain(
      "WHEN 'confirmed_fixed' THEN 'community_confirmed_fixed'"
    );
    expect(migration).toContain(
      "WHERE r.status = 'community_confirmed_fixed'"
    );

    const orderedMarkers = [
      'ADD COLUMN IF NOT EXISTS status',
      'ADD COLUMN IF NOT EXISTS confirmed_fixed_at',
      'ADD COLUMN IF NOT EXISTS withdrawn_at',
      'ADD COLUMN IF NOT EXISTS withdrawn_by',
      'ADD COLUMN IF NOT EXISTS withdrawal_reason',
      'ADD COLUMN IF NOT EXISTS hidden_reason',
      'ADD INDEX IF NOT EXISTS idx_reports_status_visible',
      'ADD CONSTRAINT fk_reports_withdrawn_by',
      'ADD COLUMN IF NOT EXISTS created_by',
      'ADD COLUMN IF NOT EXISTS reviewed_by',
      'ADD COLUMN IF NOT EXISTS reviewed_at',
      'ADD CONSTRAINT fk_links_created_by',
      'ADD CONSTRAINT fk_links_reviewed_by',
      'UPDATE reports r'
    ];
    let previousPosition = -1;
    for (const marker of orderedMarkers) {
      const position = migration.indexOf(marker);
      expect(position).toBeGreaterThan(previousPosition);
      previousPosition = position;
    }
  });

  it('adds a nullable, definition-checked Cloudinary public ID column', async () => {
    const fs = require('fs/promises');
    const path = require('path');
    const migration = await fs.readFile(
      path.resolve(process.cwd(), 'backend/migrations/004_cloudinary_media_public_id.sql'),
      'utf8'
    );

    expect(migration).toContain(
      'ADD COLUMN IF NOT EXISTS public_id VARCHAR(255) NULL AFTER image_url'
    );
    expect(migration).toContain("AND column_name = 'public_id'");
    expect(migration).toContain("WHEN @public_id_matches = 1 THEN 'SELECT 1'");
    expect(migration).toContain(
      'SELECT * FROM civictrace_schema_mismatch_report_media_public_id_expected_varchar_255_null'
    );
    expect(migration).not.toContain(
      'ALTER TABLE report_media ADD COLUMN public_id VARCHAR(255) NULL AFTER image_url'
    );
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
    expect(sslStoreConfig.clearExpired).toBe(false);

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
        ssl: { minVersion: 'TLSv1.2' },
        waitForConnections: true,
        connectionLimit: 5,
        maxIdle: 2,
        idleTimeout: 60_000
      })
    );
    await tlsStore.close();

    const localStore = appInstance.createSessionStore({ ...baseEnv, DB_SSL: 'false' });
    const lastCallArg = createPoolSpy.mock.calls.at(-1)[0];
    expect(lastCallArg.ssl).toBeUndefined();
    await localStore.close();
  });

  it('catches expired-session cleanup failures and continues retrying', async () => {
    const appInstance = require('../src/app.js');
    const cleanup = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('connection lost'), { code: 'PROTOCOL_CONNECTION_LOST' }))
      .mockResolvedValueOnce();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.useFakeTimers();

    const timer = appInstance.scheduleSessionCleanup({ clearExpiredSessions: cleanup }, 1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('session_expiration_cleanup_failed'));

    await vi.advanceTimersByTimeAsync(1000);
    expect(cleanup).toHaveBeenCalledTimes(2);

    clearInterval(timer);
    vi.useRealTimers();
  });

  it('reuses the session pool after a transient store query failure', async () => {
    const mysql = require('mysql2/promise');
    const appInstance = require('../src/app.js');
    const disconnect = Object.assign(new Error('connection lost'), {
      code: 'PROTOCOL_CONNECTION_LOST',
      fatal: true
    });
    let failSessionRead = true;
    const sessionPool = {
      query: vi.fn((sql, params, callback) => {
        if (typeof params === 'function') callback = params;
        if (sql.includes('CREATE TABLE')) {
          callback(null, { affectedRows: 0 }, []);
        } else if (failSessionRead) {
          failSessionRead = false;
          callback(disconnect);
        } else {
          callback(null, [{
            data: JSON.stringify({ user: { id: 7 } }),
            expires: Math.round(Date.now() / 1000) + 3600
          }], []);
        }
      }),
      end: vi.fn(async () => {})
    };
    vi.spyOn(mysql, 'createPool').mockReturnValueOnce(sessionPool);

    const store = appInstance.createSessionStore({
      DB_HOST: '127.0.0.1',
      DB_PORT: '4000',
      DB_USER: 'test',
      DB_PASSWORD: 'test',
      DB_NAME: 'test'
    });

    await store.onReady();
    await expect(store.get('session-id')).rejects.toMatchObject({
      code: 'PROTOCOL_CONNECTION_LOST'
    });
    await expect(store.get('session-id')).resolves.toMatchObject({
      user: { id: 7 }
    });

    expect(mysql.createPool).toHaveBeenCalledTimes(1);
    await store.close();
    expect(sessionPool.end).toHaveBeenCalledTimes(1);
  });

  it('waits for in-flight session cleanup before closing its pool', async () => {
    const mysql = require('mysql2/promise');
    const appInstance = require('../src/app.js');
    let finishCleanup;
    const cleanupPending = new Promise((resolve, reject) => {
      finishCleanup = { resolve, reject };
    });
    const sessionPool = {
      query: vi.fn((sql, params, callback) => callback(null, [], [])),
      end: vi.fn(async () => {})
    };
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(mysql, 'createPool').mockReturnValueOnce(sessionPool);
    vi.useFakeTimers();

    try {
      const store = appInstance.createSessionStore({
        DB_HOST: '127.0.0.1',
        DB_PORT: '4000',
        DB_USER: 'test',
        DB_PASSWORD: 'test',
        DB_NAME: 'test'
      });
      await store.onReady();
      const cleanup = vi.spyOn(store, 'clearExpiredSessions').mockReturnValue(cleanupPending);

      await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
      expect(cleanup).toHaveBeenCalledTimes(1);

      const closing = store.close();
      await Promise.resolve();
      expect(sessionPool.end).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(15 * 60 * 1000);
      expect(cleanup).toHaveBeenCalledTimes(1);

      finishCleanup.reject(Object.assign(new Error('temporary cleanup failure'), {
        code: 'PROTOCOL_CONNECTION_LOST'
      }));
      await closing;

      expect(sessionPool.end).toHaveBeenCalledTimes(1);
      expect(log).toHaveBeenCalledWith(
        expect.stringContaining('session_expiration_cleanup_failed')
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('makes repeated shutdown signals share one graceful shutdown', async () => {
    const { EventEmitter } = require('events');
    const { createServerLifecycle } = require('../src/server.js');
    const processInstance = new EventEmitter();
    processInstance.exit = vi.fn();
    let finishServerClose;
    const server = {
      close: vi.fn(callback => { finishServerClose = callback; }),
      closeAllConnections: vi.fn()
    };
    const appInstance = {
      sessionStoreReady: vi.fn(async () => {}),
      listen: vi.fn(() => server),
      closeSessionStore: vi.fn(async () => {})
    };
    const databasePool = {
      query: vi.fn(async () => [[]]),
      end: vi.fn(async () => {})
    };
    const lifecycle = createServerLifecycle({
      appInstance,
      databasePool,
      processInstance,
      shutdownTimeoutMs: 1000,
      logger: { log: vi.fn(), error: vi.fn() }
    });

    await lifecycle.start();
    processInstance.emit('SIGTERM');
    processInstance.emit('SIGTERM');
    processInstance.emit('SIGINT');
    expect(server.close).toHaveBeenCalledTimes(1);

    finishServerClose();
    await lifecycle.shutdown('SIGINT');

    expect(appInstance.closeSessionStore).toHaveBeenCalledTimes(1);
    expect(databasePool.end).toHaveBeenCalledTimes(1);
    expect(processInstance.exit).not.toHaveBeenCalled();
    expect(processInstance.listenerCount('SIGTERM')).toBe(0);
    expect(processInstance.listenerCount('SIGINT')).toBe(0);
  });

  it('closes resources once and never listens when shutdown races startup failure', async () => {
    const { EventEmitter } = require('events');
    const { createServerLifecycle } = require('../src/server.js');
    const processInstance = new EventEmitter();
    processInstance.exit = vi.fn();
    let rejectDatabaseReady;
    let resolveSessionReady;
    const databaseReady = new Promise((resolve, reject) => {
      rejectDatabaseReady = reject;
    });
    const sessionReady = new Promise(resolve => {
      resolveSessionReady = resolve;
    });
    const appInstance = {
      sessionStoreReady: vi.fn(() => sessionReady),
      listen: vi.fn(),
      closeSessionStore: vi.fn(async () => {})
    };
    const databasePool = {
      query: vi.fn(() => databaseReady),
      end: vi.fn(async () => {})
    };
    const lifecycle = createServerLifecycle({
      appInstance,
      databasePool,
      processInstance,
      logger: { log: vi.fn(), error: vi.fn() }
    });

    const startup = lifecycle.start();
    const shuttingDown = lifecycle.shutdown('SIGTERM');
    await shuttingDown;
    rejectDatabaseReady(new Error('startup connection failed'));
    resolveSessionReady();
    await expect(startup).rejects.toThrow('startup connection failed');

    expect(appInstance.listen).not.toHaveBeenCalled();
    expect(appInstance.closeSessionStore).toHaveBeenCalledTimes(1);
    expect(databasePool.end).toHaveBeenCalledTimes(1);
  });

  it('forces shutdown after the configured deadline', async () => {
    const { EventEmitter } = require('events');
    const { createServerLifecycle } = require('../src/server.js');
    const processInstance = new EventEmitter();
    processInstance.exit = vi.fn();
    const server = {
      close: vi.fn(),
      closeAllConnections: vi.fn()
    };
    const appInstance = {
      sessionStoreReady: vi.fn(async () => {}),
      listen: vi.fn(() => server),
      closeSessionStore: vi.fn(async () => {})
    };
    const databasePool = {
      query: vi.fn(async () => [[]]),
      end: vi.fn(async () => {})
    };
    const logger = { log: vi.fn(), error: vi.fn() };
    const lifecycle = createServerLifecycle({
      appInstance,
      databasePool,
      processInstance,
      shutdownTimeoutMs: 50,
      forceExitGraceMs: 10,
      logger
    });
    vi.useFakeTimers();

    try {
      await lifecycle.start();
      const shutdown = lifecycle.shutdown('SIGTERM');
      await vi.advanceTimersByTimeAsync(50);
      await vi.advanceTimersByTimeAsync(10);
      await shutdown;

      expect(server.closeAllConnections).toHaveBeenCalledTimes(1);
      expect(appInstance.closeSessionStore).toHaveBeenCalledTimes(1);
      expect(databasePool.end).toHaveBeenCalledTimes(1);
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining('Shutdown deadline of 50ms expired')
      );
      expect(processInstance.exit).toHaveBeenCalledWith(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
