require('./config/env');
const app = require('./app');
const pool = require('./config/database');
const { getCloudinaryEnvironmentStatus } = require('./modules/media/storage');

const port = Number(process.env.PORT || 4000);
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 10_000;
const FORCE_EXIT_GRACE_MS = 1_000;

function getShutdownTimeoutMs(env = process.env) {
  const configuredTimeout = Number(env.SHUTDOWN_TIMEOUT_MS);
  return Number.isFinite(configuredTimeout) && configuredTimeout > 0
    ? configuredTimeout
    : DEFAULT_SHUTDOWN_TIMEOUT_MS;
}

function createServerLifecycle({
  appInstance = app,
  databasePool = pool,
  processInstance = process,
  listenPort = port,
  shutdownTimeoutMs = getShutdownTimeoutMs(),
  forceExitGraceMs = FORCE_EXIT_GRACE_MS,
  logger = console
} = {}) {
  let server;
  let shuttingDown = false;
  let shutdownPromise;
  let resourcesClosePromise;

  function closeResourcesOnce() {
    if (!resourcesClosePromise) {
      resourcesClosePromise = Promise.allSettled([
        Promise.resolve().then(() => appInstance.closeSessionStore()),
        Promise.resolve().then(() => databasePool.end())
      ]).then(results => {
        for (const result of results) {
          if (result.status === 'rejected') {
            logger.error(`Failed to close database resources: ${result.reason.message}`);
            processInstance.exitCode = 1;
          }
        }
      });
    }
    return resourcesClosePromise;
  }

  function removeSignalHandlers() {
    processInstance.off('SIGTERM', onSigterm);
    processInstance.off('SIGINT', onSigint);
  }

  function onSigterm() {
    void shutdown('SIGTERM');
  }

  function onSigint() {
    void shutdown('SIGINT');
  }

  function waitForServerClose() {
    return new Promise(resolve => {
      server.close(error => {
        if (error) {
          logger.error(`Failed to close HTTP server: ${error.message}`);
          processInstance.exitCode = 1;
        }
        resolve();
      });
    });
  }

  async function waitForOrTimeout(promise, timeoutMs) {
    let timer;
    try {
      return await Promise.race([
        promise,
        new Promise(resolve => {
          timer = setTimeout(() => resolve(false), timeoutMs);
        })
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  function shutdown(signal) {
    if (shutdownPromise) return shutdownPromise;
    shuttingDown = true;
    logger.log(`Received ${signal}; shutting down gracefully`);

    shutdownPromise = (async () => {
      let deadlineTimer;
      const deadlinePromise = new Promise(resolve => {
        deadlineTimer = setTimeout(() => resolve(false), shutdownTimeoutMs);
      });
      const gracefulShutdown = (async () => {
        if (server) await waitForServerClose();
        await closeResourcesOnce();
        return true;
      })();

      const completedGracefully = await Promise.race([
        gracefulShutdown,
        deadlinePromise
      ]);
      clearTimeout(deadlineTimer);

      if (completedGracefully) {
        removeSignalHandlers();
        return;
      }

      logger.error(`Shutdown deadline of ${shutdownTimeoutMs}ms expired; forcing shutdown`);
      processInstance.exitCode = 1;
      if (server && typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
      await waitForOrTimeout(closeResourcesOnce(), forceExitGraceMs);
      removeSignalHandlers();
      processInstance.exit(1);
    })();

    return shutdownPromise;
  }

  async function start() {
    processInstance.on('SIGTERM', onSigterm);
    processInstance.on('SIGINT', onSigint);
    logger.log(JSON.stringify({
      level: 'info',
      event: 'cloudinary_environment_status',
      ...getCloudinaryEnvironmentStatus()
    }));

    try {
      await Promise.all([
        databasePool.query('SELECT 1'),
        appInstance.sessionStoreReady()
      ]);
    } catch (error) {
      logger.error(`Database unavailable: ${error.message}`);
      processInstance.exitCode = 1;
      await shutdown('startup-failure');
      throw error;
    }

    if (shuttingDown) return null;
    server = appInstance.listen(listenPort, () => {
      logger.log(`CivicTrace API listening on port ${listenPort}`);
    });
    return server;
  }

  return { start, shutdown };
}

if (require.main === module) {
  const lifecycle = createServerLifecycle();
  lifecycle.start().catch(() => {
    process.exitCode = 1;
  });
}

module.exports = { createServerLifecycle, getShutdownTimeoutMs };
