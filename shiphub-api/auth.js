import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError } from './HttpError.js';

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function signaturesEqual(left, right) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length
    && timingSafeEqual(leftBuffer, rightBuffer);
}

export function compareSecret(value, secret) {
  if (typeof value !== 'string' || typeof secret !== 'string' || !secret) {
    return false;
  }
  const valueBuffer = Buffer.from(value);
  const secretBuffer = Buffer.from(secret);
  if (valueBuffer.length !== secretBuffer.length) {
    return false;
  }
  return timingSafeEqual(valueBuffer, secretBuffer);
}

export function signJwt(payload, secret, expiresInSeconds = 3600) {
  if (!secret) {
    throw new Error('JWT_SECRET is required');
  }

  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'HS256', typ: 'JWT' };
  const body = {
    ...payload,
    iat: now,
    exp: now + expiresInSeconds
  };
  const unsigned = `${encode(header)}.${encode(body)}`;
  const signature = createHmac('sha256', secret)
    .update(unsigned)
    .digest('base64url');

  return `${unsigned}.${signature}`;
}

export function verifyJwt(token, secret) {
  if (!secret) {
    throw new Error('JWT_SECRET is required');
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new HttpError(401, 'Invalid or expired token');
  }

  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw new HttpError(401, 'Invalid or expired token');
  }

  if (header?.alg !== 'HS256') {
    throw new HttpError(401, 'Invalid or expired token');
  }

  const unsigned = `${parts[0]}.${parts[1]}`;
  const expected = createHmac('sha256', secret)
    .update(unsigned)
    .digest('base64url');

  if (!signaturesEqual(parts[2], expected)) {
    throw new HttpError(401, 'Invalid or expired token');
  }

  const now = Math.floor(Date.now() / 1000);
  if (
    !Number.isSafeInteger(payload.exp)
    || payload.exp <= now
  ) {
    throw new HttpError(401, 'Invalid or expired token');
  }
  if (
    typeof payload.sellerId !== 'string'
    || !payload.sellerId
    || !['seller', 'carrier', 'admin'].includes(payload.role)
  ) {
    throw new HttpError(401, 'Invalid or expired token');
  }

  return payload;
}

export function authenticateJwt({ secret } = {}) {
  return (req, _res, next) => {
    const authorization = req.get('Authorization');
    const match = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(authorization ?? '');
    if (!match) {
      throw new HttpError(401, 'Authentication required');
    }

    try {
      req.auth = verifyJwt(match[1], secret);
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.auth) {
      return next(new HttpError(401, 'Authentication required'));
    }
    if (!roles.includes(req.auth.role)) {
      return next(new HttpError(403, 'Insufficient role'));
    }
    return next();
  };
}

export function ownedOrder(order, auth) {
  if (!order) {
    throw new HttpError(404, 'Order not found');
  }
  if (auth.role === 'admin') {
    return order;
  }
  if (order.sellerId !== auth.sellerId) {
    throw new HttpError(404, 'Order not found');
  }
  return order;
}
