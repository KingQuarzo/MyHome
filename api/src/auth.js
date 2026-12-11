import jwt from 'jsonwebtoken';
import { pool } from './db.js';

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret || jwtSecret.length < 32) {
  throw new Error('JWT_SECRET es obligatorio y debe tener al menos 32 caracteres.');
}

export function authenticate(req, res, next) {
  const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'Inicia sesión para continuar.' });

  let claims;
  try {
    claims = jwt.verify(token, jwtSecret);
  } catch {
    return res.status(401).json({ error: 'La sesión expiró o no es válida.' });
  }

  pool.query(
    `SELECT u.active, r.status AS resident_status
     FROM users u LEFT JOIN residents r ON r.id = u.resident_id
     WHERE u.id = $1`,
    [claims.sub]
  ).then(({ rows }) => {
    const user = rows[0];
    if (!user?.active || user.resident_status === 'blocked' || user.resident_status === 'archived') {
      return res.status(401).json({ error: 'La sesión fue revocada porque la cuenta está inactiva.' });
    }
    req.user = claims;
    return next();
  }).catch(next);
}

export function authorize(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'No tienes permisos para realizar esta acción.' });
    }
    return next();
  };
}

export function createToken(user) {
  return jwt.sign(
    { sub: user.id, name: user.name, email: user.email, role: user.role, residentId: user.resident_id },
    jwtSecret,
    { expiresIn: '8h' }
  );
}
