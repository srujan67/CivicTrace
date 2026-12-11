require('./config/env');
const { randomUUID } = require('crypto');
const express = require('express');
const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const mysql = require('mysql2/promise');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const apiRoutes = require('./routes');
const { getBaseMysqlConfig } = require('./config/mysql');
const originGuard = require('./middleware/origin');
const { notFound, errorHandler } = require('./middleware/error');
const storage = require('./modules/media/storage');

const app = express();
app.set('trust proxy', false);
app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use((req, res, next) => {
  req.requestId = randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
});
app.use(originGuard);

if (!process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET is required');
}

function buildSessionStoreConfig(env = process.env) {
  return {
    ...getBaseMysqlConfig(env),
    createDatabaseTable: true,
    clearExpired: true,
    checkExpirationInterval: 15 * 60 * 1000,
    expiration: 24 * 60 * 60 * 1000
  };
}

function createSessionStore(env = process.env) {
  const storeOptions = buildSessionStoreConfig(env);
  const sessionPool = mysql.createPool(getBaseMysqlConfig(env));
  return new MySQLStore(storeOptions, sessionPool);
}

const sessionStore = createSessionStore();

app.use(session({
  name: 'civictrace.sid',
  secret: process.env.SESSION_SECRET,
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 24 * 60 * 60 * 1000
  }
}));

app.use('/api/media', express.static(storage.uploadDir, { fallthrough: false }));
app.use('/api', apiRoutes);
app.use(notFound);
app.use(errorHandler);

app.buildSessionStoreConfig = buildSessionStoreConfig;
app.createSessionStore = createSessionStore;

module.exports = app;
