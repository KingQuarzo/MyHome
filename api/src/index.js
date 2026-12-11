import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { pool } from './db.js';
import { authenticate, authorize, createToken } from './auth.js';

const app = express();
const port = Number(process.env.API_PORT || 3001);
const allowedOrigin = process.env.WEB_ORIGIN;

app.use(helmet());
app.use(cors({
  origin: allowedOrigin || (process.env.NODE_ENV === 'production' ? false : 'http://localhost:5173')
}));
app.use(express.json({ limit: '100kb' }));
app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true }));

const asyncRoute = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

const residentWrite = authorize('admin', 'accountant');
const management = authorize('admin');
const parse = (schema, input) => schema.safeParse(input);
const nullableId = z.union([z.coerce.number().int().positive(), z.null()]);

app.get('/api/health', asyncRoute(async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok' });
}));

app.post('/api/auth/login', asyncRoute(async (req, res) => {
  const schema = z.object({
    email: z.string().email().max(254),
    password: z.string().min(1).max(200)
  });
  const result = parse(schema, req.body);
  if (!result.success) return res.status(400).json({ error: 'Ingresa un correo y contraseña válidos.' });

  const { rows } = await pool.query(
    `SELECT u.id, u.name, u.email, u.password_hash, u.role, u.resident_id, u.active, r.status AS resident_status
     FROM users u LEFT JOIN residents r ON r.id = u.resident_id
     WHERE u.email = LOWER($1)`,
    [result.data.email]
  );
  const user = rows[0];
  if (!user || !user.active || user.resident_status === 'blocked' ||
      !(await bcrypt.compare(result.data.password, user.password_hash))) {
    return res.status(401).json({ error: 'Correo o contraseña incorrectos, o cuenta inactiva.' });
  }

  res.json({
    token: createToken(user),
    user: { id: user.id, name: user.name, email: user.email, role: user.role, residentId: user.resident_id }
  });
}));

app.use('/api', authenticate);

app.get('/api/auth/me', (req, res) => {
  res.json({ user: req.user });
});

app.get('/api/dashboard', asyncRoute(async (req, res) => {
  if (req.user.role === 'guard') {
    const { rows } = await pool.query(
      `SELECT COUNT(*) FILTER (WHERE status = 'available')::int AS available,
              COUNT(*)::int AS total FROM amenities`
    );
    const parking = await pool.query(
      `SELECT COUNT(*) FILTER (WHERE status = 'available')::int AS available,
              COUNT(*)::int AS total FROM parking_spaces`
    );
    return res.json({
      residents: { active: 0, blocked: 0 },
      units: { total: 0, occupied: 0 },
      finances: { balance: 0, income: 0, expenses: 0 },
      pqrs: { open: 0 },
      amenities: rows[0],
      parking: parking.rows[0],
      fines: { pending: 0, amount: 0 }
    });
  }
  const isResident = req.user.role === 'resident';
  const residentClause = isResident ? 'WHERE r.id = $1' : '';
  const transactionClause = '';
  const params = isResident ? [req.user.residentId] : [];
  const txParams = [];

  const [residents, units, finances, pqrs, amenities, parking, fines] = await Promise.all([
    pool.query(`SELECT COUNT(*) FILTER (WHERE r.status = 'active')::int AS active,
                       COUNT(*) FILTER (WHERE r.status = 'blocked')::int AS blocked
                FROM residents r ${residentClause}`, params),
    pool.query(`SELECT COUNT(*)::int AS total,
                       COUNT(*) FILTER (WHERE EXISTS (
                         SELECT 1 FROM residents r WHERE r.unit_id = u.id AND r.status = 'active'
                       ))::int AS occupied
                FROM units u`),
    pool.query(`SELECT COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE -t.amount END), 0)::numeric AS balance,
                       COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'income'), 0)::numeric AS income,
                       COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'expense'), 0)::numeric AS expenses
                FROM transactions t ${transactionClause}`, txParams),
    pool.query(`SELECT COUNT(*)::int AS open FROM pqrs p
                ${isResident ? 'JOIN residents r ON r.id = p.resident_id WHERE r.id = $1 AND' : 'WHERE'}
                p.status IN ('open', 'in_progress')`, params),
    pool.query(`SELECT COUNT(*) FILTER (WHERE status = 'available')::int AS available,
                       COUNT(*) AS total FROM amenities`),
    pool.query(`SELECT COUNT(*) FILTER (WHERE status = 'available')::int AS available,
                       COUNT(*) AS total FROM parking_spaces`),
    pool.query(isResident
      ? `SELECT COUNT(*) FILTER (WHERE status = 'pending')::int AS pending, COALESCE(SUM(amount) FILTER (WHERE status = 'pending'), 0)::numeric AS amount FROM fines WHERE resident_id = $1`
      : `SELECT COUNT(*) FILTER (WHERE status = 'pending')::int AS pending, COALESCE(SUM(amount) FILTER (WHERE status = 'pending'), 0)::numeric AS amount FROM fines`, params)
  ]);
  res.json({
    residents: residents.rows[0],
    units: units.rows[0],
    finances: finances.rows[0],
    pqrs: pqrs.rows[0],
    amenities: amenities.rows[0],
    parking: parking.rows[0],
    fines: fines.rows[0]
  });
}));

app.get('/api/buildings', authorize('admin', 'accountant', 'resident'), asyncRoute(async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT b.id, b.name, COUNT(u.id)::int AS units
     FROM buildings b LEFT JOIN units u ON u.building_id = b.id
     GROUP BY b.id ORDER BY b.name`
  );
  res.json({ buildings: rows });
}));

app.post('/api/buildings', management, asyncRoute(async (req, res) => {
  const result = parse(z.object({ name: z.string().trim().min(2).max(100) }), req.body);
  if (!result.success) return res.status(400).json({ error: 'Ingresa un nombre válido para el edificio.' });
  const { rows } = await pool.query('INSERT INTO buildings (name) VALUES ($1) RETURNING id', [result.data.name]);
  res.status(201).json({ id: rows[0].id });
}));

app.get('/api/units', authorize('admin', 'accountant', 'resident'), asyncRoute(async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT u.id, u.number, u.bedrooms, u.area_m2, u.monthly_fee, b.name AS building,
            b.id AS building_id,
            (SELECT COUNT(*)::int FROM residents r WHERE r.unit_id = u.id AND r.status = 'active') AS occupants
     FROM units u JOIN buildings b ON b.id = u.building_id
     ORDER BY b.name, u.number`
  );
  res.json({ units: rows });
}));

app.post('/api/units', management, asyncRoute(async (req, res) => {
  const result = parse(z.object({
    building_id: z.coerce.number().int().positive(),
    number: z.string().trim().min(1).max(20),
    bedrooms: z.coerce.number().int().min(1).max(3),
    area_m2: z.union([z.coerce.number().positive().max(99999), z.null()]).optional(),
    monthly_fee: z.coerce.number().min(0).max(999999999)
  }), req.body);
  if (!result.success) return res.status(400).json({ error: 'Revisa los datos de la unidad.' });
  const data = result.data;
  const { rows } = await pool.query(
    `INSERT INTO units (building_id, number, bedrooms, area_m2, monthly_fee)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [data.building_id, data.number, data.bedrooms, data.area_m2 || null, data.monthly_fee]
  );
  res.status(201).json({ id: rows[0].id });
}));

app.get('/api/residents', authorize('admin', 'accountant', 'resident'), asyncRoute(async (req, res) => {
  const isResident = req.user.role === 'resident';
  const { rows } = await pool.query(
    `SELECT r.id, r.first_name, r.last_name, r.email, r.phone, r.status, r.created_at,
            u.id AS unit_id, u.number AS unit, b.name AS building
     FROM residents r LEFT JOIN units u ON u.id = r.unit_id LEFT JOIN buildings b ON b.id = u.building_id
     ${isResident ? 'WHERE r.id = $1' : ''}
     ORDER BY r.last_name, r.first_name`,
    isResident ? [req.user.residentId] : []
  );
  res.json({ residents: rows });
}));

app.get('/api/staff', management, asyncRoute(async (_req, res) => {
  const { rows } = await pool.query(
    `SELECT id, name, email, role, active, created_at FROM users
     WHERE role IN ('accountant', 'guard') ORDER BY role, name`
  );
  res.json({ staff: rows });
}));

app.post('/api/staff', management, asyncRoute(async (req, res) => {
  const result = parse(z.object({
    name: z.string().trim().min(2).max(160),
    email: z.string().email().max(254),
    role: z.enum(['accountant', 'guard']),
    password: z.string().min(12).max(200)
  }), req.body);
  if (!result.success) return res.status(400).json({ error: 'Revisa los datos y la contraseña (mínimo 12 caracteres).' });
  const data = result.data;
  const passwordHash = await bcrypt.hash(data.password, 12);
  const { rows } = await pool.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, LOWER($2), $3, $4) RETURNING id`,
    [data.name, data.email, passwordHash, data.role]
  );
  res.status(201).json({ id: rows[0].id });
}));

app.patch('/api/staff/:id', management, asyncRoute(async (req, res) => {
  const result = parse(z.object({ active: z.boolean() }), req.body);
  if (!result.success) return res.status(400).json({ error: 'Indica si la cuenta debe estar activa.' });
  const { rowCount } = await pool.query(
    `UPDATE users SET active = $1 WHERE id = $2 AND role IN ('accountant', 'guard')`,
    [result.data.active, Number(req.params.id)]
  );
  if (!rowCount) return res.status(404).json({ error: 'No se encontró la cuenta de personal.' });
  res.json({ success: true });
}));

app.post('/api/residents', management, asyncRoute(async (req, res) => {
  const schema = z.object({
    first_name: z.string().trim().min(1).max(80),
    last_name: z.string().trim().min(1).max(80),
    email: z.string().email().max(254),
    phone: z.string().trim().max(30).optional().or(z.literal('')),
    unit_id: z.coerce.number().int().positive(),
    password: z.string().min(12).max(200),
    status: z.enum(['active', 'blocked']).default('active')
  });
  const result = parse(schema, req.body);
  if (!result.success) return res.status(400).json({ error: result.error.issues[0].message });
  const data = result.data;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const resident = await client.query(
      `INSERT INTO residents (first_name, last_name, email, phone, unit_id, status)
       VALUES ($1, $2, LOWER($3), NULLIF($4, ''), $5, $6) RETURNING id`,
      [data.first_name, data.last_name, data.email, data.phone || '', data.unit_id, data.status]
    );
    const hash = await bcrypt.hash(data.password, 12);
    await client.query(
      `INSERT INTO users (name, email, password_hash, role, resident_id, active)
       VALUES ($1, LOWER($2), $3, 'resident', $4, $5)`,
      [`${data.first_name} ${data.last_name}`, data.email, hash, resident.rows[0].id, data.status === 'active']
    );
    await client.query('COMMIT');
    res.status(201).json({ id: resident.rows[0].id });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}));

app.patch('/api/residents/:id', management, asyncRoute(async (req, res) => {
  const schema = z.object({
    first_name: z.string().trim().min(1).max(80).optional(),
    last_name: z.string().trim().min(1).max(80).optional(),
    email: z.string().email().max(254).optional(),
    phone: z.string().trim().max(30).nullable().optional(),
    unit_id: nullableId.optional(),
    status: z.enum(['active', 'blocked', 'archived']).optional()
  }).refine((value) => Object.keys(value).length > 0);
  const result = parse(schema, req.body);
  if (!result.success) return res.status(400).json({ error: 'Datos del residente inválidos.' });
  const fields = result.data;
  const columns = { first_name: 'first_name', last_name: 'last_name', email: 'email', phone: 'phone', unit_id: 'unit_id', status: 'status' };
  const assignments = [];
  const values = [];
  for (const [key, value] of Object.entries(fields)) {
    values.push(key === 'email' ? value.toLowerCase() : value);
    assignments.push(`${columns[key]} = $${values.length}`);
  }
  values.push(Number(req.params.id));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query(
      `UPDATE residents SET ${assignments.join(', ')} WHERE id = $${values.length}`,
      values
    );
    if (!rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'No se encontró el residente.' });
    }
    await client.query(
      `UPDATE users SET active = COALESCE($1, active),
         email = COALESCE($2, email),
         name = COALESCE((SELECT first_name || ' ' || last_name FROM residents WHERE id = $3), name)
       WHERE resident_id = $3`,
      [fields.status ? fields.status === 'active' : null, fields.email?.toLowerCase() || null, Number(req.params.id)]
    );
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}));

app.delete('/api/residents/:id', management, asyncRoute(async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query(
      `UPDATE residents SET status = 'archived' WHERE id = $1 AND status <> 'archived'`,
      [Number(req.params.id)]
    );
    if (!rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'No se encontró el residente activo.' });
    }
    await client.query('UPDATE users SET active = FALSE WHERE resident_id = $1', [Number(req.params.id)]);
    await client.query('COMMIT');
    res.status(204).end();
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}));

app.get('/api/transactions', authorize('admin', 'accountant', 'resident'), asyncRoute(async (req, res) => {
  const isResident = req.user.role === 'resident';
  const { rows } = await pool.query(
    `SELECT t.id, t.type, t.category, t.description, t.amount, t.transaction_date,
            u.number AS unit, b.name AS building
     FROM transactions t LEFT JOIN units u ON u.id = t.unit_id LEFT JOIN buildings b ON b.id = u.building_id
     ${isResident ? 'WHERE t.type = $1' : ''}
     ORDER BY t.transaction_date DESC, t.id DESC LIMIT 200`,
    isResident ? ['expense'] : []
  );
  res.json({ transactions: rows });
}));

app.post('/api/transactions', residentWrite, asyncRoute(async (req, res) => {
  const schema = z.object({
    type: z.enum(['income', 'expense']),
    category: z.string().trim().min(1).max(60),
    description: z.string().trim().min(1).max(500),
    amount: z.coerce.number().positive().max(999999999),
    transaction_date: z.string().date(),
    unit_id: nullableId.optional()
  });
  const result = parse(schema, req.body);
  if (!result.success) return res.status(400).json({ error: 'Revisa los datos del movimiento.' });
  const data = result.data;
  const { rows } = await pool.query(
    `INSERT INTO transactions (type, category, description, amount, transaction_date, unit_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [data.type, data.category, data.description, data.amount, data.transaction_date, data.unit_id || null, req.user.sub]
  );
  res.status(201).json({ id: rows[0].id });
}));

app.get('/api/pqrs', authorize('admin', 'accountant', 'resident'), asyncRoute(async (req, res) => {
  const isResident = req.user.role === 'resident';
  const { rows } = await pool.query(
    `SELECT p.id, p.subject, p.description, p.status, p.response, p.created_at,
            r.first_name || ' ' || r.last_name AS resident, r.id AS resident_id,
            u.number AS unit, b.name AS building
     FROM pqrs p JOIN residents r ON r.id = p.resident_id
     LEFT JOIN units u ON u.id = r.unit_id LEFT JOIN buildings b ON b.id = u.building_id
     ${isResident ? 'WHERE p.resident_id = $1' : ''}
     ORDER BY p.created_at DESC LIMIT 200`,
    isResident ? [req.user.residentId] : []
  );
  res.json({ pqrs: rows });
}));

app.post('/api/pqrs', authorize('admin', 'accountant', 'resident'), asyncRoute(async (req, res) => {
  const schema = z.object({
    subject: z.string().trim().min(3).max(160),
    description: z.string().trim().min(5).max(3000),
    resident_id: z.coerce.number().int().positive().optional()
  });
  const result = parse(schema, req.body);
  if (!result.success) return res.status(400).json({ error: 'Completa el asunto y la descripción de tu solicitud.' });
  const residentId = req.user.role === 'resident' ? req.user.residentId : result.data.resident_id;
  if (!residentId) return res.status(400).json({ error: 'Selecciona el residente asociado a la solicitud.' });
  const { rows } = await pool.query(
    'INSERT INTO pqrs (resident_id, subject, description) VALUES ($1, $2, $3) RETURNING id',
    [residentId, result.data.subject, result.data.description]
  );
  res.status(201).json({ id: rows[0].id });
}));

app.patch('/api/pqrs/:id', management, asyncRoute(async (req, res) => {
  const schema = z.object({
    status: z.enum(['open', 'in_progress', 'resolved', 'closed']),
    response: z.string().trim().max(3000).optional().nullable()
  });
  const result = parse(schema, req.body);
  if (!result.success) return res.status(400).json({ error: 'Estado o respuesta inválidos.' });
  const { rowCount } = await pool.query(
    `UPDATE pqrs SET status = $1, response = $2, updated_at = NOW() WHERE id = $3`,
    [result.data.status, result.data.response || null, Number(req.params.id)]
  );
  if (!rowCount) return res.status(404).json({ error: 'No se encontró la solicitud.' });
  res.json({ success: true });
}));

app.get('/api/fines', authorize('admin', 'accountant', 'resident'), asyncRoute(async (req, res) => {
  const isResident = req.user.role === 'resident';
  const { rows } = await pool.query(
    `SELECT f.id, f.reason, f.amount, f.status, f.issued_on,
            r.first_name || ' ' || r.last_name AS resident, r.id AS resident_id,
            u.number AS unit, b.name AS building
     FROM fines f JOIN residents r ON r.id = f.resident_id
     LEFT JOIN units u ON u.id = r.unit_id LEFT JOIN buildings b ON b.id = u.building_id
     ${isResident ? 'WHERE f.resident_id = $1' : ''}
     ORDER BY f.issued_on DESC LIMIT 200`,
    isResident ? [req.user.residentId] : []
  );
  res.json({ fines: rows });
}));

app.post('/api/fines', management, asyncRoute(async (req, res) => {
  const schema = z.object({
    resident_id: z.coerce.number().int().positive(),
    reason: z.string().trim().min(3).max(200),
    amount: z.coerce.number().positive().max(999999999),
    issued_on: z.string().date()
  });
  const result = parse(schema, req.body);
  if (!result.success) return res.status(400).json({ error: 'Revisa los datos de la multa.' });
  const { rows } = await pool.query(
    `INSERT INTO fines (resident_id, reason, amount, issued_on, created_by)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [result.data.resident_id, result.data.reason, result.data.amount, result.data.issued_on, req.user.sub]
  );
  res.status(201).json({ id: rows[0].id });
}));

app.patch('/api/fines/:id', management, asyncRoute(async (req, res) => {
  const result = parse(z.object({ status: z.enum(['pending', 'paid', 'cancelled']) }), req.body);
  if (!result.success) return res.status(400).json({ error: 'Estado de multa inválido.' });
  const { rowCount } = await pool.query('UPDATE fines SET status = $1 WHERE id = $2', [result.data.status, Number(req.params.id)]);
  if (!rowCount) return res.status(404).json({ error: 'No se encontró la multa.' });
  res.json({ success: true });
}));

app.get('/api/amenities', asyncRoute(async (_req, res) => {
  const { rows } = await pool.query('SELECT id, name, kind, description, status FROM amenities ORDER BY name');
  res.json({ amenities: rows });
}));

app.post('/api/amenities', management, asyncRoute(async (req, res) => {
  const result = parse(z.object({
    name: z.string().trim().min(2).max(100),
    kind: z.string().trim().min(2).max(40),
    description: z.string().trim().max(500).optional().default('')
  }), req.body);
  if (!result.success) return res.status(400).json({ error: 'Revisa los datos de la zona común.' });
  const { rows } = await pool.query(
    'INSERT INTO amenities (name, kind, description) VALUES ($1, $2, NULLIF($3, \'\')) RETURNING id',
    [result.data.name, result.data.kind, result.data.description]
  );
  res.status(201).json({ id: rows[0].id });
}));

app.patch('/api/amenities/:id', management, asyncRoute(async (req, res) => {
  const result = parse(z.object({
    status: z.enum(['available', 'maintenance', 'closed']),
    description: z.string().trim().max(500).optional()
  }), req.body);
  if (!result.success) return res.status(400).json({ error: 'Estado de la zona común inválido.' });
  const { rowCount } = await pool.query(
    'UPDATE amenities SET status = $1, description = COALESCE($2, description) WHERE id = $3',
    [result.data.status, result.data.description || null, Number(req.params.id)]
  );
  if (!rowCount) return res.status(404).json({ error: 'No se encontró la zona común.' });
  res.json({ success: true });
}));

app.get('/api/parking', asyncRoute(async (req, res) => {
  const canViewAssignment = req.user.role === 'admin' || req.user.role === 'accountant';
  const { rows } = await pool.query(
    `SELECT p.id, p.code, p.type, p.status,
            ${canViewAssignment ? "u.number AS unit, b.name AS building" : 'NULL::text AS unit, NULL::text AS building'}
     FROM parking_spaces p
     ${canViewAssignment ? 'LEFT JOIN units u ON u.id = p.unit_id LEFT JOIN buildings b ON b.id = u.building_id' : ''}
     ORDER BY p.type, p.code`
  );
  res.json({ parking: rows });
}));

app.post('/api/parking', management, asyncRoute(async (req, res) => {
  const result = parse(z.object({
    code: z.string().trim().min(1).max(30),
    type: z.enum(['public', 'private']),
    status: z.enum(['available', 'assigned', 'occupied', 'maintenance']).default('available'),
    unit_id: nullableId.optional()
  }), req.body);
  if (!result.success) return res.status(400).json({ error: 'Revisa los datos del parqueadero.' });
  if (result.data.type === 'public' && result.data.unit_id) {
    return res.status(400).json({ error: 'Los parqueaderos públicos no se asignan a una unidad.' });
  }
  const { rows } = await pool.query(
    `INSERT INTO parking_spaces (code, type, status, unit_id)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [result.data.code, result.data.type, result.data.status, result.data.unit_id || null]
  );
  res.status(201).json({ id: rows[0].id });
}));

app.patch('/api/parking/:id', management, asyncRoute(async (req, res) => {
  const result = parse(z.object({
    status: z.enum(['available', 'assigned', 'occupied', 'maintenance']).optional(),
    unit_id: nullableId.optional()
  }).refine((value) => Object.keys(value).length > 0), req.body);
  if (!result.success) return res.status(400).json({ error: 'Estado o asignación inválidos.' });
  const current = await pool.query('SELECT type FROM parking_spaces WHERE id = $1', [Number(req.params.id)]);
  if (!current.rowCount) return res.status(404).json({ error: 'No se encontró el parqueadero.' });
  if (current.rows[0].type === 'public' && result.data.unit_id) {
    return res.status(400).json({ error: 'Los parqueaderos públicos no se asignan a una unidad.' });
  }
  const { rowCount } = await pool.query(
    `UPDATE parking_spaces SET status = COALESCE($1, status),
       unit_id = CASE WHEN $2 THEN $3 ELSE unit_id END
     WHERE id = $4`,
    [result.data.status || null, Object.hasOwn(result.data, 'unit_id'),
      result.data.unit_id ?? null, Number(req.params.id)]
  );
  res.json({ success: rowCount === 1 });
}));

app.use((req, res) => res.status(404).json({ error: 'Recurso no encontrado.' }));
app.use((error, _req, res, _next) => {
  console.error(error);
  if (error.code === '23505') return res.status(409).json({ error: 'Ya existe un registro con ese correo o identificador.' });
  if (error.code === '23503') return res.status(400).json({ error: 'La referencia seleccionada no existe o está en uso.' });
  return res.status(500).json({ error: 'Ocurrió un error interno. Inténtalo de nuevo más tarde.' });
});

app.listen(port, () => console.log(`MyHome API disponible en el puerto ${port}.`));
