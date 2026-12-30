require('dotenv').config();

const express = require('express');
const path = require('path');
const http = require('http');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mysql = require('mysql2/promise');
const redis = require('redis');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const dbConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'role_login_db',
  waitForConnections: true,
  connectionLimit: 10
};

let pool;
let redisPublisher = null;
let redisSubscriber = null;

async function initializeDatabase() {
  const connection = await mysql.createConnection({
    host: dbConfig.host,
    user: dbConfig.user,
    password: dbConfig.password
  });
  await connection.query(
    'CREATE DATABASE IF NOT EXISTS `role_login_db` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci'
  );
  await connection.end();

  pool = mysql.createPool(dbConfig);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      email VARCHAR(100) UNIQUE NOT NULL,
      password VARCHAR(255) NOT NULL,
      role VARCHAR(20) DEFAULT 'user',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS login_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT,
      login_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS announcements (
      id INT AUTO_INCREMENT PRIMARY KEY,
      message TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  console.log('Connected to MySQL and database schema is ready');
}

async function initializeRedis() {
  const url = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
  redisPublisher = redis.createClient({ url });
  redisSubscriber = redis.createClient({ url });

  redisPublisher.on('error', error => console.log('Redis publisher unavailable:', error.code || error.message));
  redisSubscriber.on('error', error => console.log('Redis subscriber unavailable:', error.code || error.message));

  try {
    await redisPublisher.connect();
    await redisSubscriber.connect();

    await redisSubscriber.subscribe('user_login_events', message => {
      io.emit('user_logged_in', JSON.parse(message));
    });
    await redisSubscriber.subscribe('admin_broadcast', message => {
      io.emit('new_announcement', JSON.parse(message));
    });
    console.log('Connected to Redis Message Broker');
  } catch (error) {
    console.log('Redis unavailable - real-time events are still broadcast directly through Socket.IO');
  }
}

async function publish(channel, payload) {
  if (redisPublisher?.isReady) {
    await redisPublisher.publish(channel, JSON.stringify(payload));
  }
  if (channel === 'user_login_events') io.emit('user_logged_in', payload);
  if (channel === 'admin_broadcast') io.emit('new_announcement', payload);
}

function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Access Denied: No Token Provided' });

  jwt.verify(token, process.env.JWT_SECRET || 'lab4-development-secret', (error, user) => {
    if (error) return res.status(403).json({ error: 'Invalid Token' });
    req.user = user;
    next();
  });
}

function isAdmin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin privileges required' });
  next();
}

function isStaff(req, res, next) {
  if (req.user.role !== 'staff') return res.status(403).json({ error: 'Staff privileges required' });
  next();
}

app.post('/api/register', async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'All fields are required' });
  }

  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    await pool.execute(
      'INSERT INTO users (name, email, password, role) VALUES (?, ?, ?, ?)',
      [name, email, hashedPassword, 'user']
    );
    res.status(201).json({ message: 'Registration successful' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Email already exists' });
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    const [rows] = await pool.execute('SELECT * FROM users WHERE email = ?', [email]);
    const user = rows[0];
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = jwt.sign(
      { id: user.id, role: user.role, name: user.name },
      process.env.JWT_SECRET || 'lab4-development-secret',
      { expiresIn: '1h' }
    );
    await pool.execute('INSERT INTO login_logs (user_id) VALUES (?)', [user.id]);
    await publish('user_login_events', {
      name: user.name,
      role: user.role,
      time: new Date().toLocaleTimeString()
    });

    res.json({
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      redirectTo: `/${user.role}.html`
    });
  } catch (error) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.put('/api/profile', authenticateToken, async (req, res) => {
  const { name, email, currentPassword, newPassword } = req.body;
  try {
    const [rows] = await pool.execute('SELECT * FROM users WHERE id = ?', [req.user.id]);
    const user = rows[0];
    let query = 'UPDATE users SET name = ?, email = ? WHERE id = ?';
    let params = [name, email, req.user.id];

    if (newPassword) {
      if (!currentPassword) return res.status(400).json({ error: 'Current password required' });
      if (!(await bcrypt.compare(currentPassword, user.password))) {
        return res.status(401).json({ error: 'Current password is incorrect' });
      }
      const hashedPassword = await bcrypt.hash(newPassword, 10);
      query = 'UPDATE users SET name = ?, email = ?, password = ? WHERE id = ?';
      params = [name, email, hashedPassword, req.user.id];
    }

    await pool.execute(query, params);
    res.json({ message: 'Profile updated', name, email });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Email already in use' });
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.get('/api/users', authenticateToken, isAdmin, async (req, res) => {
  const [rows] = await pool.execute('SELECT id, name, email, role FROM users');
  res.json(rows);
});

app.put('/api/users/:id', authenticateToken, isAdmin, async (req, res) => {
  const { name, email, role } = req.body;
  try {
    await pool.execute(
      'UPDATE users SET name = ?, email = ?, role = ? WHERE id = ?',
      [name, email, role, req.params.id]
    );
    res.json({ message: 'User updated' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Email might already exist' });
    res.status(500).json({ error: 'Update failed' });
  }
});

app.delete('/api/users/:id', authenticateToken, isAdmin, async (req, res) => {
  if (parseInt(req.params.id, 10) === req.user.id) {
    return res.status(403).json({ error: 'You cannot delete your own admin account' });
  }
  await pool.execute('DELETE FROM users WHERE id = ?', [req.params.id]);
  res.status(204).send();
});

app.post('/api/broadcast', authenticateToken, isAdmin, async (req, res) => {
  const { message } = req.body;
  if (!message) return res.status(400).json({ error: 'Message is required' });
  const [result] = await pool.execute('INSERT INTO announcements (message) VALUES (?)', [message]);
  const [rows] = await pool.execute('SELECT * FROM announcements WHERE id = ?', [result.insertId]);
  await publish('admin_broadcast', rows[0]);
  res.status(201).json(rows[0]);
});

app.get('/api/announcements', authenticateToken, async (req, res) => {
  const [rows] = await pool.execute('SELECT * FROM announcements ORDER BY created_at DESC');
  res.json(rows);
});

app.delete('/api/announcements/:id', authenticateToken, isAdmin, async (req, res) => {
  await pool.execute('DELETE FROM announcements WHERE id = ?', [req.params.id]);
  io.emit('announcement_deleted', { id: Number(req.params.id) });
  res.status(204).send();
});

app.get('/api/staff/data', authenticateToken, isStaff, (req, res) => {
  res.json({ message: 'Staff-only data access granted', role: req.user.role });
});

app.get('/', (req, res) => {
  res.redirect('/login.html');
});

io.on('connection', socket => {
  socket.emit('connected', { message: 'Socket.IO connected' });
});

(async () => {
  try {
    await initializeDatabase();
  } catch (error) {
    console.error('MySQL startup error:', error.message);
  }
  await initializeRedis();

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, () => {
    console.log(`Server running on port ${port}`);
  });
})();
