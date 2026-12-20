const path = require('path');
const cloudinary = require('cloudinary').v2;

const uploadDir = path.resolve(__dirname, '../../../uploads');

function logReconciliationWarning(event) {
  console.warn(JSON.stringify({
    level: 'warn',
    event
  }));
}

function getCloudinaryEnvironmentStatus(env = process.env) {
  return {
    cloudName: env.CLOUDINARY_CLOUD_NAME || null,
    CLOUDINARY_CLOUD_NAME: Boolean(env.CLOUDINARY_CLOUD_NAME),
    CLOUDINARY_API_KEY: Boolean(env.CLOUDINARY_API_KEY),
    CLOUDINARY_API_SECRET: Boolean(env.CLOUDINARY_API_SECRET)
  };
}

function sanitizeCloudinaryMessage(message) {
  if (typeof message !== 'string') return undefined;
  let sanitized = message
    .replace(/https?:\/\/\S+/gi, '[redacted-url]')
    .replace(/\b(api[_ -]?key|api[_ -]?secret|signature|token|password)\s*[=:]\s*[^,\s;]+/gi, '$1=[redacted]');
  for (const secret of [process.env.CLOUDINARY_API_KEY, process.env.CLOUDINARY_API_SECRET]) {
    if (secret) sanitized = sanitized.split(secret).join('[redacted]');
  }
  return sanitized.slice(0, 500);
}

function getUploadFailureDetails(value) {
  const providerError = value?.error && typeof value.error === 'object'
    ? value.error
    : value;
  const httpStatus = Number.isInteger(providerError?.http_code)
    ? providerError.http_code
    : Number.isInteger(providerError?.statusCode)
      ? providerError.statusCode
      : undefined;
  const providerCode = typeof providerError?.code === 'string' &&
    /^[A-Za-z0-9_]{1,64}$/.test(providerError.code)
    ? providerError.code
    : undefined;
  const providerErrorName = typeof providerError?.name === 'string' &&
    /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(providerError.name)
    ? providerError.name
    : undefined;

  let category = 'provider_error';
  if (httpStatus === 401) category = 'authentication_rejected';
  else if (httpStatus === 403) category = 'authorization_rejected';
  else if (httpStatus === 400) category = 'request_rejected';
  else if (httpStatus === 420 || httpStatus === 429) category = 'rate_limited';
  else if (httpStatus >= 500) category = 'provider_server_error';
  else if (providerCode && /^(ECONN|ETIMEDOUT|ENOTFOUND|EAI_)/.test(providerCode)) {
    category = 'transport_error';
  } else if (providerErrorName === 'UnexpectedResponse') {
    category = 'unexpected_response';
  } else if (!value?.error && value?.secure_url && value?.public_id) {
    category = 'success_result_in_error_position';
  }

  return {
    cloudinaryErrorMessage: sanitizeCloudinaryMessage(providerError?.message),
    cloudinaryHttpCode: httpStatus,
    cloudinaryErrorCode: providerCode,
    cloudinaryErrorName: providerErrorName,
    cloudinaryFailureCategory: category
  };
}

function createUploadError(message, details = {}, cause) {
  const err = new Error(message, { cause });
  err.code = 'CLOUDINARY_UPLOAD_FAILED';
  Object.assign(err, details);
  return err;
}

function getCloudinaryConfig() {
  const config = {
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true
  };
  if (!config.cloud_name || !config.api_key || !config.api_secret) {
    const err = new Error('Cloudinary storage is not configured');
    err.code = 'CLOUDINARY_CONFIG_MISSING';
    throw err;
  }
  return config;
}

async function save(buffer, filename) {
  cloudinary.config(getCloudinaryConfig());
  const publicId = path.parse(filename).name;
  const result = await new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: 'civictrace', public_id: publicId, resource_type: 'image' },
      (error, uploaded) => {
        if (error) {
          const cause = error?.error && typeof error.error === 'object'
            ? error.error
            : error;
          reject(createUploadError(
            'Cloudinary image upload failed',
            getUploadFailureDetails(error),
            cause
          ));
          return;
        }
        resolve(uploaded);
      }
    );
    stream.end(buffer);
  });

  if (!result?.secure_url || !result?.public_id) {
    if (result?.public_id) {
      try {
        await remove(result.public_id);
      } catch {
        logReconciliationWarning('cloudinary_incomplete_upload_cleanup_failed');
      }
    } else {
      logReconciliationWarning('cloudinary_incomplete_upload_requires_reconciliation');
    }
    throw createUploadError('Cloudinary returned an incomplete upload result', {
      cloudinaryFailureCategory: 'incomplete_response'
    });
  }
  return { url: result.secure_url, publicId: result.public_id };
}

async function remove(publicId) {
  cloudinary.config(getCloudinaryConfig());
  let result;
  try {
    result = await cloudinary.uploader.destroy(publicId, {
      resource_type: 'image',
      invalidate: true
    });
  } catch {
    const err = new Error('Cloudinary image deletion failed');
    err.code = 'CLOUDINARY_DELETE_FAILED';
    throw err;
  }
  if (!['ok', 'not found'].includes(result?.result)) {
    const err = new Error('Cloudinary image deletion failed');
    err.code = 'CLOUDINARY_DELETE_FAILED';
    throw err;
  }
}

async function removeMany(assets) {
  const results = await Promise.allSettled(
    assets.map(asset => remove(asset.publicId))
  );
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error(JSON.stringify({
        level: 'error',
        event: 'cloudinary_asset_cleanup_failed',
        code: result.reason?.code === 'CLOUDINARY_DELETE_FAILED'
          ? result.reason.code
          : undefined
      }));
    }
  }
}

module.exports = {
  save,
  remove,
  removeMany,
  uploadDir,
  getCloudinaryEnvironmentStatus
};
