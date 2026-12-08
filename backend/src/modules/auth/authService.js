const bcrypt = require('bcryptjs');
const pool = require('../../config/database');

const publicUser = user => ({ id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.created_at });

async function register({ name, email, password }) {
  const [existing] = await pool.execute('SELECT id FROM users WHERE email = ?', [email.toLowerCase()]);
  if (existing.length) {
    const err = new Error('An account with this email already exists');
    err.status = 409; err.code = 'EMAIL_EXISTS'; throw err;
  }
  const passwordHash = await bcrypt.hash(password, 12);
  const [result] = await pool.execute(
    'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
    [name, email.toLowerCase(), passwordHash, 'citizen']
  );
  const [rows] = await pool.execute('SELECT id, name, email, role, created_at FROM users WHERE id = ?', [result.insertId]);
  return publicUser(rows[0]);
}

async function login({ email, password }) {
  const [rows] = await pool.execute('SELECT * FROM users WHERE email = ?', [email.toLowerCase()]);
  if (!rows[0] || !(await bcrypt.compare(password, rows[0].password_hash))) {
    const err = new Error('Invalid email or password');
    err.status = 401; err.code = 'INVALID_CREDENTIALS'; throw err;
  }
  return publicUser(rows[0]);
}

module.exports = { register, login, publicUser };
