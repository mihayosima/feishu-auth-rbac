export class AuthError extends Error {
  constructor(status, code, message, detail = null) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export class FeishuError extends Error {
  constructor(message, { code = null, status = null, detail = null } = {}) {
    super(message);
    this.name = 'FeishuError';
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

export function unauthorized(message = 'Authentication is required.') {
  return new AuthError(401, 'AUTH_REQUIRED', message);
}

export function forbidden(message = 'You do not have permission to do this.') {
  return new AuthError(403, 'FORBIDDEN', message);
}

export function badRequest(message, code = 'BAD_REQUEST') {
  return new AuthError(400, code, message);
}

export function toHttpError(error) {
  if (error instanceof AuthError) {
    return { status: error.status, body: { error: { code: error.code, message: error.message } } };
  }
  if (error instanceof FeishuError) {
    return {
      status: 502,
      body: {
        error: {
          code: 'FEISHU_API_ERROR',
          message: error.message,
          detail: error.code || null
        }
      }
    };
  }
  return {
    status: 500,
    body: { error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' } }
  };
}
