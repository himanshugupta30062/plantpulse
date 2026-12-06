import { OAuth2Client } from 'google-auth-library';

const googleClient = new OAuth2Client();

function readEmailAllowlist(value = '') {
  return new Set(
    String(value)
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function getAuthConfig() {
  return {
    enabled: Boolean(process.env.GOOGLE_OAUTH_CLIENT_ID),
    clientId: process.env.GOOGLE_OAUTH_CLIENT_ID || '',
    provider: 'google',
  };
}

export async function verifyGoogleCredential(idToken) {
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  if (!clientId) {
    const error = new Error('Google Sign-In is not configured on the server.');
    error.statusCode = 503;
    throw error;
  }
  if (typeof idToken !== 'string' || idToken.length < 100 || idToken.length > 10000) {
    const error = new Error('A valid Google credential is required.');
    error.statusCode = 400;
    throw error;
  }

  const ticket = await googleClient.verifyIdToken({ idToken, audience: clientId });
  const payload = ticket.getPayload();
  if (!payload?.sub || !payload.email || payload.email_verified !== true) {
    const error = new Error('Google account email is missing or unverified.');
    error.statusCode = 401;
    throw error;
  }

  const email = payload.email.toLowerCase();
  const admins = readEmailAllowlist(process.env.PLANTPULSE_ADMIN_EMAILS);
  const operators = readEmailAllowlist(process.env.PLANTPULSE_OPERATOR_EMAILS);
  const role = admins.has(email) ? 'admin' : operators.has(email) ? 'operator' : 'viewer';

  return {
    id: payload.sub,
    email,
    name: payload.name || email,
    picture: payload.picture || null,
    role,
  };
}

export async function requireAuth(req, res, next) {
  const authorization = req.get('authorization') || '';
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({ error: 'Sign-in required.', code: 'AUTH_REQUIRED' });
  }

  try {
    req.user = await verifyGoogleCredential(match[1]);
    return next();
  } catch (error) {
    const status = error.statusCode || 401;
    return res.status(status).json({
      error: status === 503 ? 'Authentication is not configured.' : 'Invalid or expired sign-in. Please sign in again.',
      code: status === 503 ? 'AUTH_NOT_CONFIGURED' : 'AUTH_INVALID',
    });
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: 'Your account does not have permission to perform this action.',
        code: 'INSUFFICIENT_ROLE',
        requiredRoles: allowedRoles,
      });
    }
    return next();
  };
}
