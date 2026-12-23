require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const pool = require('./config/database');
const { getDbConfig } = require('./config/dbEnv');
const { autoSaveToGDrive } = require('./utils/gdriveAutoSave');
const memoryCache = require('./utils/cacheManager');


const http = require('http');
const { Server: SocketIOServer } = require('socket.io');
const { initCronScheduler, recordBackupTimestamp } = require('./utils/cronScheduler');
const { uploadMedia, isConfigured: isCloudinaryConfigured } = require('./config/cloudinary');

const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const ExcelJS = require('exceljs');
const nodemailer = require('nodemailer');
const QRCode = require('qrcode');
const path = require('path');
const fs = require('fs');
const { generateStudentIdPdf } = require('./utils/pdfIdGenerator');
const { getPhilippineHolidaysForBatch } = require('./utils/philippineHolidays');
const app = express();
// Enable reverse proxy trust (critical for accurate client IP in rate limiting & logs behind reverse proxy/Cloudflare)
app.set('trust proxy', 1);
const httpServer = http.createServer(app);
const PORT = process.env.PORT || 3001;

// ── Global Process Crash Guards ───────────────────────────────────────────────
process.on('unhandledRejection', (reason, promise) => {
  console.error('[CRASH GUARD] Unhandled Promise Rejection:', reason?.stack || reason);
});

process.on('uncaughtException', (err) => {
  console.error('[CRASH GUARD] Uncaught Exception:', err?.stack || err);
});

const distPath = path.resolve(__dirname, '../dist');

// Root Health Check & Production Frontend Fallback
app.get('/', (req, res) => {
  if (req.accepts('html') && fs.existsSync(path.join(distPath, 'index.html'))) {
    return res.sendFile(path.join(distPath, 'index.html'));
  }
  res.json({ status: 'ok', service: 'NSTP System Backend API', timestamp: new Date().toISOString() });
});

app.get('/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

// ── Socket.io Setup with Auto-Reconnect & Handshake Auth ──────────────────────
const io = new SocketIOServer(httpServer, {
  cors: {
    origin: (origin, callback) => {
      callback(null, origin || true);
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    credentials: true
  },
  transports: ['polling', 'websocket'],
  allowEIO3: true,
  pingTimeout: 60000,
  pingInterval: 25000,
  maxHttpBufferSize: 5e7 // 50MB buffer
});

// Attach io to every express request
app.use((req, res, next) => {
  req.io = io;
  next();
});

// ── Security: JWT Secret configuration ──────────────────────────────────────
let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('[SECURITY CRITICAL] JWT_SECRET environment variable is NOT SET in production. Set it in your environment before deployment.');
  }
  console.warn('[SECURITY NOTICE] JWT_SECRET environment variable not set. Falling back to a development-only key.');
  JWT_SECRET = 'nstp-system-dev-secret-change-before-production';
}
const JWT_EXPIRY = '30d';

// Socket.io JWT Auth Middleware
io.use((socket, next) => {
  const token = socket.handshake.auth?.token || socket.handshake.query?.token;
  if (!token) return next();
  try {
    const cleanToken = token.startsWith('Bearer ') ? token.slice(7) : token;
    const decoded = jwt.verify(cleanToken, JWT_SECRET);
    socket.user = decoded;
  } catch (_) {}
  next();
});

// Socket.io Connection & Room Manager
io.on('connection', (socket) => {
  const user = socket.user;
  if (user && user.id) {
    socket.join(`user_${user.id}`);
    if (user.department) socket.join(`dept_${user.department}`);
    if (user.role === 'admin') socket.join('role_admin');
  }

  socket.on('authenticate', (data) => {
    let verifiedUser = socket.user;
    if (!verifiedUser && data?.token) {
      try {
        const cleanToken = String(data.token).startsWith('Bearer ') ? String(data.token).slice(7) : String(data.token);
        verifiedUser = jwt.verify(cleanToken, JWT_SECRET);
        socket.user = verifiedUser;
      } catch (_) {
        verifiedUser = null;
      }
    }
    if (verifiedUser && verifiedUser.id) {
      socket.join(`user_${verifiedUser.id}`);
      if (verifiedUser.department) socket.join(`dept_${verifiedUser.department}`);
      if (verifiedUser.role === 'admin') socket.join('role_admin');
    }
  });

  socket.on('join_conversation', async (convId) => {
    if (!convId || !socket.user?.id) return;
    try {
      const allowed = await userCanAccessConversation(convId, socket.user.id, socket.user.role);
      if (allowed) socket.join(`conv_${convId}`);
    } catch (_) {}
  });

  socket.on('leave_conversation', (convId) => {
    if (convId) socket.leave(`conv_${convId}`);
  });

  socket.on('typing', ({ convId, userName }) => {
    if (convId) socket.to(`conv_${convId}`).emit('user_typing', { convId, userName });
  });

  socket.on('stop_typing', ({ convId, userName }) => {
    if (convId) socket.to(`conv_${convId}`).emit('user_stop_typing', { convId, userName });
  });
});

// ── Helmet: sets comprehensive defensive HTTP security headers ──────────────
app.use(helmet({
  contentSecurityPolicy: false, // disabled — frontend is a Vite SPA on a separate domain/port
  crossOriginEmbedderPolicy: false,
  xContentTypeOptions: true, // Prevents MIME-type sniffing attacks
  xFrameOptions: { action: 'sameorigin' }, // Prevents clickjacking
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' }, // Protects referrer leakage
  hidePoweredBy: true // Masks Express framework header from attacker fingerprinting
}));

// ── Private Network Access (Chrome loopback request header) ────────────────
app.use(function(req, res, next) {
  if (req.headers['access-control-request-private-network']) {
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  next();
});

// ── CORS: Strict Origin Whitelist for Production & Development ───────────────
var ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173,http://127.0.0.1:3000,https://chardddyyy.github.io,https://chardddddyyyyy.github.io')
  .split(',').map(s => s.trim());

function isAllowedOrigin(origin) {
  if (!origin) return true; // Server-to-server or direct curl/health-check
  var clean = String(origin).trim().toLowerCase().replace(/\/+$/, '');
  if (ALLOWED_ORIGINS.some(a => a.toLowerCase().replace(/\/+$/, '') === clean)) return true;
  if (/^https?:\/\/localhost(:\d+)?$/.test(clean)) return true;
  if (/^https?:\/\/127\.0\.0\.1(:\d+)?$/.test(clean)) return true;
  if (/^https?:\/\/192\.168\.\d+\.\d+(:\d+)?$/.test(clean)) return true;
  if (/^https?:\/\/10\.\d+\.\d+\.\d+(:\d+)?$/.test(clean)) return true;
  if (/^https:\/\/.*\.github\.io$/.test(clean)) return true;
  if (/^https:\/\/.*\.pages\.dev$/.test(clean)) return true;
  if (/^https:\/\/.*\.railway\.app$/.test(clean)) return true;
  return false;
}

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && !isAllowedOrigin(origin)) {
    return res.status(403).json({ message: 'Origin not allowed by CORS policy.' });
  }
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Access-Control-Allow-Private-Network, Accept, X-Requested-With, Origin');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    callback(null, isAllowedOrigin(origin));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Access-Control-Allow-Private-Network', 'Accept', 'X-Requested-With', 'Origin'],
  maxAge: 86400
}));
app.options('/*', (req, res) => {
  const origin = req.headers.origin;
  if (origin && isAllowedOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Access-Control-Allow-Private-Network, Accept, X-Requested-With');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.status(204).end();
});

// ── Body size: 500 MB max for large file uploads ────────────────────────────────
app.use(express.json({ limit: '500mb' }));
app.use(express.urlencoded({ limit: '500mb', extended: true }));
app.use(express.text({ type: ['text/*', 'application/json', 'text/plain'], limit: '50mb' }));

// ── Global rate limiter ───────────────────────────────────────────────────────
// The app polls every 2s (calls) + 8s (live data × 4 API calls) per user.
// Rough max per logged-in user per 15 min:
//   pollCalls:      450 req  (2s × 15min)
//   refreshLiveData: 450 req  (8s × 15min × ~4 calls each)
//   UI interactions: ~100 req
// → set limit at 3 000 / 15 min per IP (leaves room for multiple tabs).
// Sensitive endpoints (login, enrollment) have their own tighter limiters.
var globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 3000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many requests. Please try again later.' },
  skip: (req) => req.method === 'OPTIONS' || process.env.SKIP_RATE_LIMIT === 'true' || process.env.NODE_ENV === 'test',
});
app.use(globalLimiter);

// ── Enrollment rate limiter ───────────────────────────────────────────────────
// Set to 3000/hour per IP so campus-wide NAT (all students sharing one public IP)
// can all enroll without hitting the limit. Still blocks automated brute spam (>3000/hr).
var enrollmentLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many enrollment submissions from this IP network. Please try again later.' },
});

// ── Rate limiters for authentication OTP endpoints ────────────────────────────
var forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many password reset requests from this IP. Please wait 15 minutes before requesting again.' }
});

var verifyOtpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many OTP verification attempts from this IP. Please wait 15 minutes before trying again.' }
});

// ── In-memory login rate limiter ─────────────────────────────────────────────
// Keyed by email. Locks account for 15 mins only after 10 consecutive FAILED attempts.
var loginAttempts = new Map();
function isLoginRateLimited(email) {
  var now = Date.now();
  var key = String(email).toLowerCase().trim();
  var entry = loginAttempts.get(key);
  if (!entry) return false;
  if (now > entry.resetAt) {
    loginAttempts.delete(key);
    return false;
  }
  return entry.count >= 10;
}

function recordFailedLogin(email) {
  var now = Date.now();
  var key = String(email).toLowerCase().trim();
  var entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    entry = { count: 0, resetAt: now + 15 * 60 * 1000 };
  }
  entry.count++;
  loginAttempts.set(key, entry);
}

function resetLoginAttempts(email) {
  loginAttempts.delete(String(email).toLowerCase().trim());
}

// ── Sanitize a string: strip null bytes, trim, limit length ──────────────────
function sanitizeStr(v, maxLen) {
  if (v === null || v === undefined) return null;
  var s = String(v).replace(/\x00/g, '').trim();
  return maxLen ? s.slice(0, maxLen) : s;
}

// ── Defensive HTML escaping for email templates and dynamic HTML ───────────────
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ── Middleware to verify JWT ──────────────────────────────────────────────────
function authenticateToken(req, res, next) {
  var authHeader = req.headers['authorization'];
  var token = null;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7);
  } else if (req.query && req.query.token) {
    token = req.query.token;
  }

  if (!token) {
    return res.status(401).json({ message: 'Access token required' });
  }

  jwt.verify(token, JWT_SECRET, async function(err, user) {
    if (err) {
      if (err.name === 'TokenExpiredError') {
        return res.status(401).json({ message: 'Session expired. Please log in again.' });
      }
      return res.status(403).json({ message: 'Invalid token' });
    }

    req.user = user;
    if (user && user.id) {
      pool.execute('UPDATE users SET last_active_at = NOW() WHERE id = ?', [user.id]).catch(function() {});
    }
    next();
  });
}

// ── Middleware: require admin role ────────────────────────────────────────────
function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ message: 'Admin access required' });
  }
  next();
}

// ── Auto-provision all core database tables if not exists ────────────────────
async function ensureAllCoreTables() {
  const tableDefinitions = [
    `CREATE TABLE IF NOT EXISTS users (
      id INT PRIMARY KEY AUTO_INCREMENT,
      email VARCHAR(255) UNIQUE NOT NULL,
      password VARCHAR(255) NOT NULL,
      role ENUM('admin', 'instructor') NOT NULL,
      name VARCHAR(255) NOT NULL,
      department VARCHAR(100),
      avatar VARCHAR(50) DEFAULT 'default',
      profilePicture TEXT,
      phone VARCHAR(50),
      bio TEXT,
      current_session_id VARCHAR(100) NULL,
      last_active_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS students (
      id INT PRIMARY KEY AUTO_INCREMENT,
      studentId VARCHAR(50) UNIQUE NOT NULL,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255),
      department ENUM('ROTC', 'CWTS', 'LTS') NOT NULL,
      status ENUM('Active', 'Inactive', 'Completed') DEFAULT 'Active',
      enrollment_type VARCHAR(50) DEFAULT 'Regular',
      semester VARCHAR(50),
      schoolYear VARCHAR(50),
      course VARCHAR(100),
      program VARCHAR(100),
      year VARCHAR(50),
      section VARCHAR(50),
      nstp_section VARCHAR(50),
      contactNumber VARCHAR(50),
      address TEXT,
      birthDate DATE,
      birthMonth VARCHAR(2),
      birthDay VARCHAR(2),
      birthYear VARCHAR(4),
      age VARCHAR(10),
      civilStatus VARCHAR(50),
      gender VARCHAR(20),
      height VARCHAR(10),
      weight VARCHAR(10),
      facebookAccount VARCHAR(255),
      emergencyContact VARCHAR(255),
      emergencyNumber VARCHAR(50),
      firstName VARCHAR(100),
      lastName VARCHAR(100),
      middleName VARCHAR(100),
      suffix VARCHAR(50),
      street VARCHAR(255),
      municipality VARCHAR(100),
      province VARCHAR(100),
      registeredVoter VARCHAR(20),
      registrationPhoto LONGTEXT,
      registration_photo LONGTEXT,
      photo LONGTEXT,
      id_photo_2x2 LONGTEXT,
      profilePicture TEXT,
      nstp_serial_id VARCHAR(50),
      qr_token VARCHAR(100),
      id_issued_at DATETIME,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_students_department (department),
      INDEX idx_students_status (status),
      INDEX idx_students_program (program)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS reports (
      id INT PRIMARY KEY AUTO_INCREMENT,
      title VARCHAR(255) NOT NULL,
      description TEXT,
      department VARCHAR(50),
      status ENUM('Draft', 'Submitted', 'Reviewed') DEFAULT 'Draft',
      due_date DATE,
      created_by INT,
      batch_year INT,
      reference_file_data LONGTEXT,
      reference_file_name VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_reports_department (department),
      INDEX idx_reports_batch_year (batch_year),
      INDEX idx_reports_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS report_submissions (
      id INT PRIMARY KEY AUTO_INCREMENT,
      report_id INT NOT NULL,
      instructor_id INT NOT NULL,
      content TEXT,
      file_data LONGTEXT,
      file_name VARCHAR(255),
      submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_report_submissions_report (report_id),
      INDEX idx_report_submissions_instructor (instructor_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS report_comments (
      id INT PRIMARY KEY AUTO_INCREMENT,
      report_id INT NOT NULL,
      user_id INT NOT NULL,
      comment TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_report_comments_report (report_id),
      INDEX idx_report_comments_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS conversations (
      id INT PRIMARY KEY AUTO_INCREMENT,
      type ENUM('direct', 'group') NOT NULL DEFAULT 'direct',
      title VARCHAR(255),
      department VARCHAR(50),
      created_by INT,
      last_message_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      last_sender_id INT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_conversations_type (type),
      INDEX idx_conversations_department (department)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS conversation_participants (
      id INT PRIMARY KEY AUTO_INCREMENT,
      conversation_id INT NOT NULL,
      user_id INT NOT NULL,
      joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      last_read_at TIMESTAMP NULL,
      INDEX idx_cp_conversation (conversation_id),
      INDEX idx_cp_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS messages (
      id INT PRIMARY KEY AUTO_INCREMENT,
      conversation_id INT NOT NULL,
      sender_id INT NOT NULL,
      content TEXT,
      type VARCHAR(20) DEFAULT 'text',
      attachment_url TEXT,
      attachment_name VARCHAR(255),
      attachment_type VARCHAR(100),
      attachment_size INT,
      deleted_snapshot JSON NULL,
      deleted_at TIMESTAMP NULL,
      deleted_for JSON NULL,
      deleted_for_everyone BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_messages_conversation (conversation_id),
      INDEX idx_messages_sender (sender_id),
      INDEX idx_messages_created_at (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS enrollments (
      id INT PRIMARY KEY AUTO_INCREMENT,
      student_id VARCHAR(50) NOT NULL,
      first_name VARCHAR(100) NOT NULL,
      last_name VARCHAR(100) NOT NULL,
      middle_name VARCHAR(100),
      suffix VARCHAR(50),
      email VARCHAR(255) NOT NULL,
      course VARCHAR(100) NOT NULL,
      year_level VARCHAR(50) NOT NULL,
      section VARCHAR(50),
      department ENUM('ROTC', 'CWTS', 'LTS') NOT NULL,
      enrollment_type VARCHAR(50) DEFAULT 'Regular',
      status ENUM('Pending', 'Approved', 'Rejected') DEFAULT 'Pending',
      contact_number VARCHAR(50),
      address TEXT,
      emergency_contact VARCHAR(255),
      emergency_number VARCHAR(50),
      birth_date DATE,
      birth_month VARCHAR(2),
      birth_day VARCHAR(2),
      birth_year VARCHAR(4),
      age VARCHAR(10),
      civil_status VARCHAR(50),
      gender VARCHAR(20),
      height VARCHAR(10),
      weight VARCHAR(10),
      facebook_account VARCHAR(255),
      street VARCHAR(255),
      municipality VARCHAR(100),
      province VARCHAR(100),
      registered_voter VARCHAR(20),
      registration_photo LONGTEXT,
      id_photo_2x2 LONGTEXT,
      photo LONGTEXT,
      reg_form LONGTEXT,
      rejection_reason TEXT,
      reviewed_by INT,
      reviewed_at DATETIME,
      nstp_serial_id VARCHAR(50),
      qr_token VARCHAR(100),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_enrollments_student_id (student_id),
      INDEX idx_enrollments_status (status),
      INDEX idx_enrollments_department (department)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS calls (
      id INT PRIMARY KEY AUTO_INCREMENT,
      conversation_id INT,
      caller_id INT NOT NULL,
      receiver_id INT NULL,
      group_call_id VARCHAR(100) NULL,
      call_type VARCHAR(20) DEFAULT 'voice',
      status VARCHAR(20) DEFAULT 'ringing',
      offer_sdp TEXT NULL,
      answer_sdp TEXT NULL,
      caller_ice TEXT NULL,
      receiver_ice TEXT NULL,
      started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      connected_at TIMESTAMP NULL,
      ended_at TIMESTAMP NULL,
      duration INT DEFAULT 0
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS archived_years (
      id INT PRIMARY KEY AUTO_INCREMENT,
      school_year VARCHAR(50) NOT NULL UNIQUE,
      is_locked BOOLEAN DEFAULT FALSE,
      archived_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      archived_by INT,
      stats JSON
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS current_batch (
      id INT PRIMARY KEY AUTO_INCREMENT,
      school_year VARCHAR(50) NOT NULL,
      semester VARCHAR(50) NOT NULL,
      is_active BOOLEAN DEFAULT TRUE,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS audit_logs (
      id INT AUTO_INCREMENT PRIMARY KEY,
      action VARCHAR(100) NOT NULL,
      user_id INT NULL,
      detail TEXT NULL,
      ip VARCHAR(45) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS active_visitors (
      visitor_id VARCHAR(36) PRIMARY KEY,
      page_url VARCHAR(500) NOT NULL,
      user_agent TEXT,
      first_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_active_visitors_last_seen (last_seen)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS attendance_records (
      id INT AUTO_INCREMENT PRIMARY KEY,
      student_id VARCHAR(50) NOT NULL,
      student_name VARCHAR(255) NULL,
      department VARCHAR(50) NULL,
      section VARCHAR(50) NULL,
      activity_name VARCHAR(255) DEFAULT 'NSTP Session',
      scan_type ENUM('TIME_IN', 'TIME_OUT') DEFAULT 'TIME_IN',
      scanned_by INT NULL,
      scanned_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      status ENUM('Present', 'Late', 'Excused') DEFAULT 'Present',
      notes TEXT NULL,
      INDEX idx_attendance_student (student_id),
      INDEX idx_attendance_dept (department),
      INDEX idx_attendance_date (scanned_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS student_grades (
      id INT PRIMARY KEY AUTO_INCREMENT,
      student_id INT NOT NULL,
      studentId VARCHAR(50) NOT NULL,
      student_name VARCHAR(255) NULL,
      department VARCHAR(50) NOT NULL,
      semester VARCHAR(50) NOT NULL DEFAULT '1st Semester',
      school_year VARCHAR(50) NOT NULL DEFAULT '2025-2026',
      nstp_section VARCHAR(50) NULL,
      midterm_grade VARCHAR(20) NULL,
      final_grade VARCHAR(20) NULL,
      remarks VARCHAR(50) NULL,
      instructor_id INT NULL,
      instructor_name VARCHAR(255) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY unique_student_sem_sy (studentId, semester, school_year),
      INDEX idx_grades_dept (department),
      INDEX idx_grades_sem (semester),
      INDEX idx_grades_sy (school_year),
      INDEX idx_grades_section (nstp_section)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS system_settings (
      setting_key VARCHAR(100) PRIMARY KEY,
      setting_value LONGTEXT,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`,

    `CREATE TABLE IF NOT EXISTS letter_templates (
      id VARCHAR(64) PRIMARY KEY,
      title VARCHAR(255) NOT NULL,
      department VARCHAR(50) NOT NULL DEFAULT 'All',
      description TEXT NULL,
      file_name VARCHAR(255) NULL,
      file_type VARCHAR(100) NULL,
      file_size VARCHAR(50) NULL,
      file_data LONGTEXT NULL,
      created_by VARCHAR(255) NULL,
      created_by_id INT NULL,
      created_by_role VARCHAR(50) DEFAULT 'admin',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_letter_dept (department),
      INDEX idx_letter_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;`
  ];

  for (const sql of tableDefinitions) {
    try {
      await pool.execute(sql);
    } catch (err) {
      console.warn('Table initialization notice:', err.message);
    }
  }

  // Ensure default admin user 1 exists and has correct info
  try {
    const [existingAdmin] = await pool.execute('SELECT id, name, department, avatar FROM users WHERE id = 1 OR email = ?', ['admin@gmail.com']);
    if (existingAdmin.length > 0 && !existingAdmin[0].avatar) {
      // Only set fallback avatar if admin currently has none
      await pool.execute('UPDATE users SET avatar = ? WHERE id = ?', ['avatar-4', existingAdmin[0].id]);
    }
  } catch (err) {
    console.warn('Admin seed notice:', err.message);
  }

  }

// ── Seed Past Batches (Disabled for Clean Production Setup) ─────────────────
async function seedPastBatches() {
  // Production clean: no dummy past batches
}

// ── Audit log (Immutable Activity & Security Trail) ─────────────────────────
async function ensureAuditLogs() {
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id INT AUTO_INCREMENT PRIMARY KEY,
        action VARCHAR(100) NOT NULL,
        user_id INT NULL,
        detail TEXT NULL,
        ip VARCHAR(45) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_audit_action (action),
        INDEX idx_audit_user (user_id),
        INDEX idx_audit_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // Ensure query optimization indexes exist on existing deployments
    try { await pool.execute('ALTER TABLE audit_logs ADD INDEX idx_audit_action (action);'); } catch (_) {}
    try { await pool.execute('ALTER TABLE audit_logs ADD INDEX idx_audit_user (user_id);'); } catch (_) {}
    try { await pool.execute('ALTER TABLE audit_logs ADD INDEX idx_audit_created (created_at);'); } catch (_) {}

    // Enforce database-level immutability: block UPDATE and DELETE via triggers
    try {
      await pool.query(`
        CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
        BEFORE UPDATE ON audit_logs
        FOR EACH ROW
        BEGIN
          SIGNAL SQLSTATE '45000'
          SET MESSAGE_TEXT = 'Audit logs are immutable: UPDATE operations are strictly prohibited.';
        END
      `);
    } catch (_) {}

    try {
      await pool.query(`
        CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
        BEFORE DELETE ON audit_logs
        FOR EACH ROW
        BEGIN
          SIGNAL SQLSTATE '45000'
          SET MESSAGE_TEXT = 'Audit logs are immutable: DELETE operations are strictly prohibited.';
        END
      `);
    } catch (_) {}
  } catch (err) {
    console.warn('ensureAuditLogs notice:', err.message);
  }
}

// ── Accurate Web Telemetry: active_visitors table ────────────────────────────
async function ensureActiveVisitorsTable() {
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS active_visitors (
        visitor_id VARCHAR(128) PRIMARY KEY,
        page_url VARCHAR(500) NOT NULL,
        user_agent TEXT,
        first_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        last_seen TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_active_visitors_last_seen (last_seen)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    await pool.execute(`ALTER TABLE active_visitors MODIFY visitor_id VARCHAR(128);`).catch(function() {});
  } catch (_) {}
}

// Creates the table if missing, then writes a single log row. Non-blocking.
async function auditLog(action, userId, detail, ip) {
  try {
    const serializedDetail = detail
      ? (typeof detail === 'object' ? JSON.stringify(detail) : String(detail)).slice(0, 4000)
      : null;
    await pool.execute(
      'INSERT INTO audit_logs (action, user_id, detail, ip) VALUES (?, ?, ?, ?)',
      [action, userId || null, serializedDetail, ip || null]
    );
  } catch (err) {
    console.warn('[AUDIT_LOG_ERROR]', err.message);
  }
}

async function ensureMessageRestoreColumns() {
  var alters = [
    'ALTER TABLE messages ADD COLUMN deleted_snapshot JSON NULL',
    'ALTER TABLE messages ADD COLUMN deleted_at TIMESTAMP NULL',
    'ALTER TABLE messages ADD COLUMN deleted_for JSON NULL',
    'ALTER TABLE messages ADD COLUMN deleted_for_everyone BOOLEAN DEFAULT FALSE',
    "ALTER TABLE messages ADD COLUMN type VARCHAR(20) DEFAULT 'text'"
  ];
  for (var i = 0; i < alters.length; i++) {
    try { await pool.execute(alters[i]); } catch (e) { /* exists */ }
  }
}

async function ensureNstpIdAndAttendanceTables() {
  try {
    const studentAlters = [
      'ALTER TABLE students ADD COLUMN nstp_serial_id VARCHAR(50) NULL',
      'ALTER TABLE students ADD COLUMN qr_token VARCHAR(100) NULL',
      'ALTER TABLE students ADD COLUMN id_issued_at DATETIME NULL',
      'ALTER TABLE enrollments ADD COLUMN nstp_serial_id VARCHAR(50) NULL',
      'ALTER TABLE enrollments ADD COLUMN qr_token VARCHAR(100) NULL'
    ];
    for (const sql of studentAlters) {
      try { await pool.execute(sql); } catch (_) {}
    }

    await pool.execute(`
      CREATE TABLE IF NOT EXISTS attendance_records (
        id INT AUTO_INCREMENT PRIMARY KEY,
        student_id VARCHAR(50) NOT NULL,
        student_name VARCHAR(255) NULL,
        department VARCHAR(50) NULL,
        section VARCHAR(50) NULL,
        activity_name VARCHAR(255) DEFAULT 'NSTP Session',
        scan_type ENUM('TIME_IN', 'TIME_OUT') DEFAULT 'TIME_IN',
        scanned_by INT NULL,
        scanned_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        status ENUM('Present', 'Late', 'Excused') DEFAULT 'Present',
        notes TEXT NULL,
        INDEX idx_attendance_student (student_id),
        INDEX idx_attendance_dept (department),
        INDEX idx_attendance_date (scanned_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    try {
      await pool.execute("ALTER TABLE students ADD COLUMN nstp_section VARCHAR(50) NULL");
    } catch (_) {}
    try {
      await pool.execute("ALTER TABLE enrollments ADD COLUMN nstp_section VARCHAR(50) NULL");
    } catch (_) {}
    try {
      await pool.execute("ALTER TABLE students ADD COLUMN enrollment_type VARCHAR(50) DEFAULT 'Regular'");
    } catch (_) {}
    try {
      await pool.execute("ALTER TABLE enrollments ADD COLUMN enrollment_type VARCHAR(50) DEFAULT 'Regular'");
    } catch (_) {}
    try {
      await pool.execute("ALTER TABLE students ADD COLUMN id_photo_2x2 LONGTEXT NULL");
      await pool.execute("ALTER TABLE students ADD COLUMN reg_form LONGTEXT NULL");
      await pool.execute("ALTER TABLE enrollments ADD COLUMN id_photo_2x2 LONGTEXT NULL");
      await pool.execute("ALTER TABLE enrollments ADD COLUMN reg_form LONGTEXT NULL");
    } catch (_) {}
    try { await pool.execute("ALTER TABLE archived_years MODIFY COLUMN year VARCHAR(100) NOT NULL"); } catch (_) {}
    try { await pool.execute("ALTER TABLE current_batch MODIFY COLUMN year VARCHAR(100) NOT NULL"); } catch (_) {}
    try { await pool.execute("ALTER TABLE current_batch ADD COLUMN semester VARCHAR(50) NULL"); } catch (_) {}
    try {
      const [cbRows] = await pool.execute('SELECT * FROM current_batch WHERE id = 1');
      if (!cbRows || cbRows.length === 0) {
        await pool.execute("INSERT INTO current_batch (id, year, semester, start_month, end_month, start_date, end_date) VALUES (1, '2026-2027 1st Semester', '1st Semester', '2026-08', '2026-12', '2026-08-15', '2026-12-20')");
      }
    } catch (_) {}
    try { await pool.execute("ALTER TABLE reports MODIFY COLUMN batch_year VARCHAR(100) NULL"); } catch (_) {}
    try { await pool.execute("ALTER TABLE students MODIFY COLUMN status VARCHAR(50) DEFAULT 'Active'"); } catch (_) {}
    try { await pool.execute("ALTER TABLE enrollments MODIFY COLUMN status VARCHAR(50) DEFAULT 'Active'"); } catch (_) {}
    try { await pool.execute("ALTER TABLE students ADD COLUMN drop_type VARCHAR(50) NULL"); } catch (_) {}
    try { await pool.execute("ALTER TABLE students ADD COLUMN drop_reason TEXT NULL"); } catch (_) {}
    try { await pool.execute("ALTER TABLE students ADD COLUMN dropped_at DATETIME NULL"); } catch (_) {}
    try { await pool.execute("ALTER TABLE students ADD COLUMN dropped_by VARCHAR(100) NULL"); } catch (_) {}
    try { await pool.execute("ALTER TABLE enrollments ADD COLUMN drop_type VARCHAR(50) NULL"); } catch (_) {}
    try { await pool.execute("ALTER TABLE enrollments ADD COLUMN drop_reason TEXT NULL"); } catch (_) {}
    try { await pool.execute("ALTER TABLE enrollments ADD COLUMN dropped_at DATETIME NULL"); } catch (_) {}
    try { await pool.execute("ALTER TABLE enrollments ADD COLUMN dropped_by VARCHAR(100) NULL"); } catch (_) {}
  } catch (err) {
    console.warn('ensureNstpIdAndAttendanceTables notice:', err.message);
  }
}

var userColumnsMigrated = false;
async function ensureUserColumns() {
  if (userColumnsMigrated) return;
  var alters = [
    'ALTER TABLE users ADD COLUMN profilePicture TEXT',
    'ALTER TABLE users ADD COLUMN phone VARCHAR(50)',
    'ALTER TABLE users ADD COLUMN bio TEXT',
    'ALTER TABLE users ADD COLUMN last_active_at DATETIME NULL',
    'ALTER TABLE users MODIFY COLUMN last_active_at DATETIME NULL',
    "ALTER TABLE users ADD COLUMN assigned_section VARCHAR(255) DEFAULT 'All'",
    'ALTER TABLE users ADD COLUMN signature LONGTEXT DEFAULT NULL'
  ];
  for (var i = 0; i < alters.length; i++) {
    try { await pool.execute(alters[i]); } catch (e) { /* column already exists */ }
  }
  userColumnsMigrated = true;
  try {
    await pool.execute("UPDATE users SET email = CONCAT('instructor', id, '@cvsu.edu.ph') WHERE email IS NULL OR TRIM(email) = ''");
  } catch (e) {}

  // Auto-seed official coordinator signature into admin user if currently empty
  try {
    const [adminWithSig] = await pool.execute("SELECT id, signature FROM users WHERE role = 'admin' OR id = 1 ORDER BY id ASC LIMIT 1");
    if (adminWithSig.length > 0 && !adminWithSig[0].signature) {
      const sigPath = path.join(__dirname, '..', 'public', 'signature.png');
      const fallbackPath = path.join(__dirname, 'public', 'signature.png');
      const actualPath = fs.existsSync(sigPath) ? sigPath : (fs.existsSync(fallbackPath) ? fallbackPath : null);
      if (actualPath) {
        const sigData = `data:image/png;base64,${fs.readFileSync(actualPath).toString('base64')}`;
        await pool.execute("UPDATE users SET signature = ? WHERE id = ?", [sigData, adminWithSig[0].id]);
        console.log(`[DB Migration] Auto-seeded official coordinator signature for admin #${adminWithSig[0].id}`);
      }
    }
  } catch (seedErr) {
    console.warn('[DB Migration] Notice seeding admin signature:', seedErr.message);
  }

  await ensureNstpIdAndAttendanceTables();
}

async function ensureCallsTableAndColumns() {
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS calls (
        id INT PRIMARY KEY AUTO_INCREMENT,
        conversation_id INT,
        caller_id INT NOT NULL,
        receiver_id INT NULL,
        group_call_id VARCHAR(100) NULL,
        call_type VARCHAR(20) DEFAULT 'voice',
        status VARCHAR(20) DEFAULT 'ringing',
        offer_sdp TEXT NULL,
        answer_sdp TEXT NULL,
        caller_ice TEXT NULL,
        receiver_ice TEXT NULL,
        started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        connected_at TIMESTAMP NULL,
        ended_at TIMESTAMP NULL,
        duration INT DEFAULT 0
      )
    `);
  } catch (_) {}

  var alters = [
    'ALTER TABLE calls ADD COLUMN connected_at TIMESTAMP NULL',
    'ALTER TABLE calls ADD COLUMN ended_at TIMESTAMP NULL',
    'ALTER TABLE calls ADD COLUMN duration INT DEFAULT 0',
    'ALTER TABLE calls ADD COLUMN offer_sdp TEXT NULL',
    'ALTER TABLE calls ADD COLUMN answer_sdp TEXT NULL',
    'ALTER TABLE calls ADD COLUMN caller_ice TEXT NULL',
    'ALTER TABLE calls ADD COLUMN receiver_ice TEXT NULL',
    'ALTER TABLE calls ADD COLUMN group_call_id VARCHAR(100) NULL',
    'ALTER TABLE calls ADD COLUMN conversation_id INT NULL'
  ];
  for (var i = 0; i < alters.length; i++) {
    try { await pool.execute(alters[i]); } catch (_) {}
  }
}

async function ensureStudentColumns() {
  var alters = [
    'ALTER TABLE students ADD COLUMN birthMonth VARCHAR(2)',
    'ALTER TABLE students ADD COLUMN birthDay VARCHAR(2)',
    'ALTER TABLE students ADD COLUMN birthYear VARCHAR(4)',
    'ALTER TABLE students ADD COLUMN age VARCHAR(10)',
    'ALTER TABLE students ADD COLUMN civilStatus VARCHAR(50)',
    'ALTER TABLE students ADD COLUMN height VARCHAR(10)',
    'ALTER TABLE students ADD COLUMN weight VARCHAR(10)',
    'ALTER TABLE students ADD COLUMN facebookAccount VARCHAR(255)',
    'ALTER TABLE students ADD COLUMN bloodType VARCHAR(10)',
    'ALTER TABLE students ADD COLUMN emergencyNumber VARCHAR(50)',
    'ALTER TABLE students ADD COLUMN program VARCHAR(100)',
    'ALTER TABLE students ADD COLUMN section VARCHAR(50)',
    'ALTER TABLE students ADD COLUMN nstp_section VARCHAR(50)',
    'ALTER TABLE students ADD COLUMN profilePicture LONGTEXT',
    'ALTER TABLE students MODIFY COLUMN profilePicture LONGTEXT',
    'ALTER TABLE students ADD COLUMN street VARCHAR(255)',
    'ALTER TABLE students ADD COLUMN municipality VARCHAR(100)',
    'ALTER TABLE students ADD COLUMN province VARCHAR(100)',
    'ALTER TABLE students ADD COLUMN firstName VARCHAR(100)',
    'ALTER TABLE students ADD COLUMN lastName VARCHAR(100)',
    'ALTER TABLE students ADD COLUMN middleName VARCHAR(100)',
    'ALTER TABLE students ADD COLUMN suffix VARCHAR(50)',
    'ALTER TABLE students ADD COLUMN registeredVoter VARCHAR(20)',
    'ALTER TABLE students ADD COLUMN registrationPhoto LONGTEXT NULL',
    'ALTER TABLE students MODIFY COLUMN registrationPhoto LONGTEXT NULL',
    'ALTER TABLE students ADD COLUMN registration_photo LONGTEXT NULL',
    'ALTER TABLE students MODIFY COLUMN registration_photo LONGTEXT NULL',
    'ALTER TABLE students ADD COLUMN photo LONGTEXT NULL',
    'ALTER TABLE students MODIFY COLUMN photo LONGTEXT NULL',
    'ALTER TABLE students ADD COLUMN id_photo_2x2 LONGTEXT NULL',
    'ALTER TABLE students MODIFY COLUMN id_photo_2x2 LONGTEXT NULL',
    'ALTER TABLE students ADD COLUMN reg_form LONGTEXT NULL',
    'ALTER TABLE students MODIFY COLUMN reg_form LONGTEXT NULL',
    'ALTER TABLE students ADD COLUMN nstp_serial_id VARCHAR(50) NULL',
    'ALTER TABLE students ADD COLUMN qr_token VARCHAR(100) NULL',
    'ALTER TABLE students ADD COLUMN id_issued_at DATETIME NULL',
    'ALTER TABLE users ADD COLUMN current_session_id VARCHAR(100) NULL',
    'ALTER TABLE users ADD COLUMN last_active_at DATETIME NULL',
  ];
  for (var i = 0; i < alters.length; i++) {
    try { await pool.execute(alters[i]); } catch (e) { /* column already exists */ }
  }
}

// Auto-sync / restore students' Certificate of Registration (COR) & 2x2 Photos from original enrollment records
async function restoreCorFromEnrollments() {
  try {
    // 1. Sync registration form / COR documents
    await pool.execute(`
      UPDATE students s
      JOIN enrollments e ON (
        s.studentId = e.studentId 
        OR (s.name = e.student_name AND s.department = e.department)
      )
      SET s.registrationPhoto = COALESCE(NULLIF(e.registration_photo, ''), NULLIF(e.reg_form, ''), s.registrationPhoto),
          s.registration_photo = COALESCE(NULLIF(e.registration_photo, ''), NULLIF(e.reg_form, ''), s.registration_photo),
          s.reg_form = COALESCE(NULLIF(e.reg_form, ''), NULLIF(e.registration_photo, ''), s.reg_form)
      WHERE (
        s.registrationPhoto IS NULL 
        OR s.registrationPhoto = '' 
        OR s.registration_photo IS NULL 
        OR s.registration_photo = ''
      )
      AND (e.registration_photo IS NOT NULL OR e.reg_form IS NOT NULL)
    `);

    // 2. Also restore 2x2 photo from enrollments
    await pool.execute(`
      UPDATE students s
      JOIN enrollments e ON (
        s.studentId = e.studentId 
        OR (s.name = e.student_name AND s.department = e.department)
      )
      SET s.id_photo_2x2 = COALESCE(NULLIF(e.id_photo_2x2, ''), NULLIF(e.photo, ''), s.id_photo_2x2),
          s.photo = COALESCE(NULLIF(e.photo, ''), NULLIF(e.id_photo_2x2, ''), s.photo)
      WHERE (
        s.id_photo_2x2 IS NULL 
        OR s.id_photo_2x2 = '' 
        OR s.photo IS NULL 
        OR s.photo = ''
      )
      AND (e.id_photo_2x2 IS NOT NULL OR e.photo IS NOT NULL)
    `);

    // 3. Clean up any invalid duplicate where registrationPhoto was mistakenly copied from 2x2 ID photo (e.g. students added by admin)
    await pool.execute(`
      UPDATE students 
      SET registrationPhoto = NULL, registration_photo = NULL, reg_form = NULL 
      WHERE (
        (registrationPhoto IS NOT NULL AND (registrationPhoto = photo OR registrationPhoto = id_photo_2x2))
        OR (registration_photo IS NOT NULL AND (registration_photo = photo OR registration_photo = id_photo_2x2))
      )
      AND NOT EXISTS (
        SELECT 1 FROM enrollments e 
        WHERE e.studentId = students.studentId 
        AND (e.registration_photo IS NOT NULL OR e.reg_form IS NOT NULL)
      )
    `);

    console.log('[Auto-Heal] Successfully synced & verified students documents with original enrollment records.');
  } catch (err) {
    console.warn('[Auto-Heal Warning] Could not auto-sync COR documents from enrollments:', err.message);
  }
}

// Generate and guarantee a 100% unique NSTP Matriculation / Serial Number
async function getGuaranteedUniqueSerialId(dept, yr, studentDbId = null, preferredNum = null) {
  const cleanDept = (dept || 'CWTS').toUpperCase();
  const cleanYr = yr || new Date().getFullYear();
  const prefix = `NSTP-${cleanDept}-${cleanYr}-`;

  // Fetch all existing serials for this department & year
  const [existing] = await pool.execute(
    'SELECT id, nstp_serial_id FROM students WHERE nstp_serial_id LIKE ?',
    [`${prefix}%`]
  ).catch(() => [[]]);

  let highestNum = 0;
  const takenSerials = new Set();

  for (const row of existing) {
    if (studentDbId && row.id === studentDbId) continue;
    if (row.nstp_serial_id) {
      takenSerials.add(row.nstp_serial_id);
      const match = row.nstp_serial_id.match(/-(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > highestNum) highestNum = num;
      }
    }
  }

  // Also verify enrollments to guarantee cross-table uniqueness
  const [enrollRows] = await pool.execute(
    'SELECT nstp_serial_id FROM enrollments WHERE nstp_serial_id LIKE ?',
    [`${prefix}%`]
  ).catch(() => [[]]);

  for (const row of enrollRows) {
    if (row.nstp_serial_id) {
      takenSerials.add(row.nstp_serial_id);
      const match = row.nstp_serial_id.match(/-(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (!isNaN(num) && num > highestNum) highestNum = num;
      }
    }
  }

  // If a preferred sequential number was provided (e.g. from existing record)
  if (preferredNum && typeof preferredNum === 'number' && preferredNum > 0) {
    const candidate = `${prefix}${String(preferredNum).padStart(5, '0')}`;
    if (!takenSerials.has(candidate)) {
      return candidate;
    }
  }

  let nextNum = Math.max(highestNum + 1, 1);
  let finalSerial = `${prefix}${String(nextNum).padStart(5, '0')}`;
  while (takenSerials.has(finalSerial)) {
    nextNum++;
    finalSerial = `${prefix}${String(nextNum).padStart(5, '0')}`;
  }

  return finalSerial;
}

// Auto-sync students' NSTP matriculation/serial numbers and QR tokens with their current department
// and guarantee no duplicate serial IDs exist across any students
async function autoSyncStudentSerialTrack() {
  try {
    const trackPairs = [
      { from: 'ROTC', to: 'CWTS' },
      { from: 'LTS', to: 'CWTS' },
      { from: 'CWTS', to: 'ROTC' },
      { from: 'LTS', to: 'ROTC' },
      { from: 'CWTS', to: 'LTS' },
      { from: 'ROTC', to: 'LTS' }
    ];
    for (const { from, to } of trackPairs) {
      await pool.execute(
        `UPDATE students 
         SET nstp_serial_id = REPLACE(nstp_serial_id, '-${from}-', '-${to}-'),
             qr_token = REPLACE(qr_token, '-${from}-', '-${to}-')
         WHERE department = ? AND nstp_serial_id LIKE ?`,
        [to, `%-` + from + `-%`]
      ).catch(() => {});
      await pool.execute(
        `UPDATE enrollments 
         SET nstp_serial_id = REPLACE(nstp_serial_id, '-${from}-', '-${to}-'),
             qr_token = REPLACE(qr_token, '-${from}-', '-${to}-')
         WHERE department = ? AND nstp_serial_id LIKE ?`,
        [to, `%-` + from + `-%`]
      ).catch(() => {});
    }

    // Uniqueness healing: if any duplicate serials ever exist, resolve each duplicate with a unique number
    const [studentsWithSerial] = await pool.execute(
      'SELECT id, studentId, department, nstp_serial_id FROM students WHERE nstp_serial_id IS NOT NULL AND nstp_serial_id != "" ORDER BY id ASC'
    ).catch(() => [[]]);

    const seenSerials = new Map();
    for (const st of studentsWithSerial) {
      if (seenSerials.has(st.nstp_serial_id)) {
        const dep = (st.department || 'CWTS').toUpperCase();
        const yr = new Date().getFullYear();
        const uniqueSerial = await getGuaranteedUniqueSerialId(dep, yr, st.id);
        const uniqueToken = `NSTP-${st.studentId || st.id}-${uniqueSerial}`;
        await pool.execute(
          'UPDATE students SET nstp_serial_id = ?, qr_token = ? WHERE id = ?',
          [uniqueSerial, uniqueToken, st.id]
        ).catch(() => {});
        await pool.execute(
          'UPDATE enrollments SET nstp_serial_id = ?, qr_token = ? WHERE studentId = ?',
          [uniqueSerial, uniqueToken, st.studentId]
        ).catch(() => {});
        seenSerials.set(uniqueSerial, st.id);
      } else {
        seenSerials.set(st.nstp_serial_id, st.id);
      }
    }
  } catch (err) {
    console.warn('[autoSyncStudentSerialTrack] Notice:', err.message);
  }
}

var enrollmentColumnsMigrated = false;
async function ensureEnrollmentColumns() {
  if (enrollmentColumnsMigrated) return;
  var alters = [
    'ALTER TABLE enrollments ADD COLUMN firstName VARCHAR(100)',
    'ALTER TABLE enrollments ADD COLUMN lastName VARCHAR(100)',
    'ALTER TABLE enrollments ADD COLUMN middleName VARCHAR(100)',
    'ALTER TABLE enrollments ADD COLUMN suffix VARCHAR(50)',
    'ALTER TABLE enrollments ADD COLUMN homeAddress TEXT',
    'ALTER TABLE enrollments ADD COLUMN address TEXT',
    'ALTER TABLE enrollments ADD COLUMN contactNumber VARCHAR(50)',
    'ALTER TABLE enrollments ADD COLUMN birthDate DATE NULL',
    'ALTER TABLE enrollments ADD COLUMN birthMonth VARCHAR(2)',
    'ALTER TABLE enrollments ADD COLUMN birthDay VARCHAR(2)',
    'ALTER TABLE enrollments ADD COLUMN birthYear VARCHAR(4)',
    'ALTER TABLE enrollments ADD COLUMN age VARCHAR(10)',
    'ALTER TABLE enrollments ADD COLUMN civilStatus VARCHAR(50)',
    'ALTER TABLE enrollments ADD COLUMN gender VARCHAR(20)',
    'ALTER TABLE enrollments ADD COLUMN height VARCHAR(10)',
    'ALTER TABLE enrollments ADD COLUMN weight VARCHAR(10)',
    'ALTER TABLE enrollments ADD COLUMN facebookAccount VARCHAR(255)',
    'ALTER TABLE enrollments ADD COLUMN bloodType VARCHAR(10)',
    'ALTER TABLE enrollments ADD COLUMN course VARCHAR(100)',
    'ALTER TABLE enrollments ADD COLUMN program VARCHAR(100)',
    'ALTER TABLE enrollments ADD COLUMN section VARCHAR(50)',
    'ALTER TABLE enrollments ADD COLUMN yearLevel VARCHAR(50)',
    'ALTER TABLE enrollments ADD COLUMN emergencyContact VARCHAR(255)',
    'ALTER TABLE enrollments ADD COLUMN emergencyNumber VARCHAR(50)',
    'ALTER TABLE enrollments ADD COLUMN studentId VARCHAR(50)',
    'ALTER TABLE enrollments ADD COLUMN reviewed_by INT NULL',
    'ALTER TABLE enrollments ADD COLUMN street VARCHAR(255)',
    'ALTER TABLE enrollments ADD COLUMN municipality VARCHAR(100)',
    'ALTER TABLE enrollments ADD COLUMN registration_photo LONGTEXT NULL',
    'ALTER TABLE enrollments ADD COLUMN id_photo_2x2 LONGTEXT NULL',
    'ALTER TABLE enrollments ADD COLUMN photo LONGTEXT NULL',
    'ALTER TABLE enrollments ADD COLUMN reg_form LONGTEXT NULL',
    'ALTER TABLE enrollments ADD COLUMN registeredVoter VARCHAR(20)',
    'ALTER TABLE enrollments ADD COLUMN ip_address VARCHAR(45) NULL',
    'ALTER TABLE enrollments ADD COLUMN user_agent TEXT NULL',
    'ALTER TABLE enrollments ADD COLUMN enrollment_type VARCHAR(50) DEFAULT \'Regular\'',
    'ALTER TABLE enrollments ADD COLUMN is_flagged_regform BOOLEAN DEFAULT FALSE',
    'ALTER TABLE enrollments ADD COLUMN regform_flag_reason VARCHAR(255) NULL',
    'CREATE INDEX idx_enrollments_studentid ON enrollments (studentId)',
    'CREATE INDEX idx_enrollments_email ON enrollments (email)',
    'CREATE INDEX idx_enrollments_status ON enrollments (status)',
  ];
  for (var i = 0; i < alters.length; i++) {
    try { await pool.execute(alters[i]); } catch (e) { /* column or index already exists */ }
  }
  enrollmentColumnsMigrated = true;
}

async function ensureReportsDeptColumn() {
  // Force department to VARCHAR(50) so 'All' and other non-ENUM values are accepted.
  // CHANGE COLUMN + MODIFY COLUMN cover both MySQL 5.7 and 8.x syntax differences.
  try { await pool.execute("ALTER TABLE reports MODIFY COLUMN department VARCHAR(50) NULL"); } catch (_) {}
  try { await pool.execute("ALTER TABLE reports CHANGE COLUMN department department VARCHAR(50) NULL"); } catch (_) {}
  try { await pool.execute('ALTER TABLE reports ADD COLUMN reference_file_data LONGTEXT NULL'); } catch (_) {}
  try { await pool.execute('ALTER TABLE reports ADD COLUMN reference_file_name VARCHAR(255) NULL'); } catch (_) {}
  try { await pool.execute('ALTER TABLE report_submissions ADD COLUMN file_data LONGTEXT NULL'); } catch (_) {}
  try { await pool.execute('ALTER TABLE report_submissions ADD COLUMN file_name VARCHAR(255) NULL'); } catch (_) {}
}

async function ensureReportComments() {
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS report_comments (
        id INT PRIMARY KEY AUTO_INCREMENT,
        report_id INT NOT NULL,
        user_id INT NOT NULL,
        text TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
  } catch (_) {}
}

async function ensureReportsBatchYear() {
  // Add batch_year column so every report is tied to a specific batch
  try {
    await pool.execute('ALTER TABLE reports ADD COLUMN batch_year INT NULL');
  } catch (e) { /* column already exists */ }
  // Backfill existing rows: use YEAR(created_at) as best approximation
  try {
    await pool.execute('UPDATE reports SET batch_year = YEAR(created_at) WHERE batch_year IS NULL');
  } catch (e) { console.warn('batch_year backfill warning:', e.message); }
}

async function ensureConversationLastSender() {
  var alters = [
    'ALTER TABLE conversations ADD COLUMN last_sender_id INT NULL',
    'ALTER TABLE conversations ADD COLUMN last_sender_name VARCHAR(255) NULL',
  ];
  for (var i = 0; i < alters.length; i++) {
    try { await pool.execute(alters[i]); } catch (e) { /* column already exists */ }
  }
}

async function ensureWebRTCColumns() {
  var alters = [
    'ALTER TABLE calls ADD COLUMN offer_sdp MEDIUMTEXT NULL',
    'ALTER TABLE calls ADD COLUMN answer_sdp MEDIUMTEXT NULL',
    'ALTER TABLE calls ADD COLUMN caller_ice JSON NULL',
    'ALTER TABLE calls ADD COLUMN receiver_ice JSON NULL'
  ];
  for (var i = 0; i < alters.length; i++) {
    try { await pool.execute(alters[i]); } catch (e) { /* exists */ }
  }
}

// Production Performance Indexes (Safely checks information_schema first; idempotent & zero side-effects)
async function ensurePerformanceIndexes() {
  const candidateIndexes = [
    { table: 'students', name: 'idx_students_semester', sql: 'ALTER TABLE students ADD INDEX idx_students_semester (semester)' },
    { table: 'students', name: 'idx_students_schoolyear', sql: 'ALTER TABLE students ADD INDEX idx_students_schoolyear (schoolYear)' },
    { table: 'students', name: 'idx_students_section', sql: 'ALTER TABLE students ADD INDEX idx_students_section (section)' },
    { table: 'attendance_records', name: 'idx_attendance_scan_type', sql: 'ALTER TABLE attendance_records ADD INDEX idx_attendance_scan_type (scan_type, scanned_at)' }
  ];

  for (const idx of candidateIndexes) {
    try {
      const [existing] = await pool.query(
        "SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ? LIMIT 1",
        [idx.table, idx.name]
      ).catch(() => [[]]);

      if (!existing || existing.length === 0) {
        await pool.execute(idx.sql).catch(() => {});
      }
    } catch (_) {}
  }
}

async function ensureConversationSchema() {
  var alters = [
    'ALTER TABLE conversations MODIFY COLUMN participant_1_id INT NULL',
    'ALTER TABLE conversations MODIFY COLUMN participant_2_id INT NULL',
    'ALTER TABLE conversations ADD COLUMN is_group BOOLEAN DEFAULT FALSE',
    'ALTER TABLE conversations ADD COLUMN group_name VARCHAR(255) NULL',
    'ALTER TABLE conversations ADD COLUMN created_by INT NULL'
  ];
  for (var i = 0; i < alters.length; i++) {
    try { await pool.execute(alters[i]); } catch (e) { /* exists */ }
  }
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS conversation_participants (
        conversation_id VARCHAR(255) NOT NULL,
        user_id INT NOT NULL,
        joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (conversation_id, user_id),
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
  } catch (e) { /* ignore */ }
}

function parseDeletedFor(deletedFor) {
  if (!deletedFor) return [];
  try {
    var parsed = typeof deletedFor === 'string' ? JSON.parse(deletedFor) : deletedFor;
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

async function userCanAccessConversation(conversationId, userId, userRole = null) {
  if (userRole === 'admin' || userRole === 'coordinator') return true;
  try {
    const [u] = await pool.execute('SELECT role FROM users WHERE id = ? LIMIT 1', [userId]);
    if (u && u[0] && (u[0].role === 'admin' || u[0].role === 'coordinator')) return true;
  } catch (_) {}

  const [conversationCheck] = await pool.execute(
    'SELECT is_group FROM conversations WHERE id = ?',
    [conversationId]
  );
  if (conversationCheck.length === 0) return false;

  if (conversationCheck[0].is_group) {
    const [participants] = await pool.execute(
      'SELECT 1 FROM conversation_participants WHERE conversation_id = ? AND user_id = ?',
      [conversationId, userId]
    );
    return participants.length > 0;
  }

  const [conversations] = await pool.execute(
    'SELECT 1 FROM conversations WHERE id = ? AND (participant_1_id = ? OR participant_2_id = ?)',
    [conversationId, userId, userId]
  );
  return conversations.length > 0;
}

// ===== AUTH ROUTES & TWO-FACTOR AUTHENTICATION =====

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many login attempts from this IP. Please wait 15 minutes before trying again.' },
  skip: (req) => req.method === 'OPTIONS',
});

// Two-Factor Authentication (2FA) In-Memory Store & Security Lockout System
var inMemory2FA = new Map();
var twoFactorLockouts = new Map(); // email -> lockoutExpiryTimestamp
var twoFactorSendCounts = new Map(); // email -> { count: number, windowStart: timestamp }

function isTwoFactorLocked(email) {
  var key = String(email || '').toLowerCase().trim();
  var lockUntil = twoFactorLockouts.get(key);
  if (!lockUntil) return false;
  if (Date.now() > lockUntil) {
    twoFactorLockouts.delete(key);
    return false;
  }
  return true;
}

function getTwoFactorLockRemaining(email) {
  var key = String(email || '').toLowerCase().trim();
  var lockUntil = twoFactorLockouts.get(key);
  if (!lockUntil) return 0;
  return Math.max(0, Math.ceil((lockUntil - Date.now()) / 1000));
}

function recordTwoFactorLockout(email) {
  var key = String(email || '').toLowerCase().trim();
  var lockDurationMs = 10 * 60 * 1000; // 10 minutes
  twoFactorLockouts.set(key, Date.now() + lockDurationMs);
}

function maskEmail(email) {
  if (!email || !email.includes('@')) return email || '';
  var parts = email.split('@');
  var name = parts[0];
  var domain = parts[1];
  if (name.length <= 2) return name.charAt(0) + '***@' + domain;
  return name.slice(0, 2) + '***' + name.slice(-2) + '@' + domain;
}

// Persistent SMTP Connection Pool for lightning-fast email dispatch (<1s)
var sharedMailPool = null;

function getSharedMailTransporter() {
  if (sharedMailPool) return sharedMailPool;
  var rawUser = process.env.EMAIL_USER || process.env.SMTP_USER || 'cvsunaicnstp@gmail.com';
  var emailUser = String(rawUser).trim().toLowerCase() || 'cvsunaicnstp@gmail.com';
  var rawPass = process.env.EMAIL_PASS || process.env.SMTP_PASS || '';
  var emailPass = String(rawPass).replace(/\s+/g, '').trim();

  if (!emailPass) return null;

  sharedMailPool = nodemailer.createTransport({
    pool: true,
    maxConnections: 3,
    maxMessages: 100,
    rateDelta: 1000,
    rateLimit: 5,
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: parseInt(process.env.SMTP_PORT || '465', 10),
    secure: (process.env.SMTP_PORT || '465') === '465',
    auth: { user: emailUser, pass: emailPass },
    connectionTimeout: 4000,
    greetingTimeout: 4000,
    socketTimeout: 8000,
    tls: { rejectUnauthorized: false }
  });
  return sharedMailPool;
}

async function send2FAEmail(targetEmail, otpCode, userName, customRefId, roleTitle = 'Administrator') {
  var rawUser = process.env.EMAIL_USER || process.env.SMTP_USER || 'cvsunaicnstp@gmail.com';
  var emailUser = String(rawUser).trim().toLowerCase() || 'cvsunaicnstp@gmail.com';
  var rawPass = process.env.EMAIL_PASS || process.env.SMTP_PASS || '';
  var emailPass = String(rawPass).replace(/\s+/g, '').trim();

  var deliveryEmail = targetEmail;
  var refId = customRefId || crypto.randomBytes(3).toString('hex').toUpperCase();
  var now = new Date();
  var manilaTime = now.toLocaleTimeString('en-US', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  var manilaDate = now.toLocaleDateString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' });

  console.log(`\n======================================================`);
  console.log(`[${roleTitle.toUpperCase()} 2FA CODE] Generated 2FA OTP for ${targetEmail}: [ ${otpCode} ] (Ticket #${refId}) (Valid 20 mins)`);
  console.log(`======================================================\n`);

  // Clean, RFC-compliant headers: Omit custom Message-ID & spam flags so Gmail DKIM signs properly
  var mailOptions = {
    from: `"CvSU Naic NSTP Security" <${emailUser}>`,
    to: deliveryEmail,
    subject: `CvSU Naic NSTP Security Code: ${otpCode} (Ref #${refId})`,
    text: `CvSU Naic NSTP - ${roleTitle} Two-Factor Authentication (2FA)

Security Code: ${otpCode}
Reference Ticket: #${refId}
Timestamp: ${manilaDate} at ${manilaTime} (PHT)
Recipient: ${deliveryEmail}

Important Security Notice:
- This one-time verification code is strictly valid for 20 minutes.
- Do NOT share this code with anyone. CvSU administrators will NEVER ask for this code.
- If you did not initiate this sign-in attempt, please reset your password immediately.

Cavite State University - Naic Campus
Bucana, Naic, Cavite 4110 Philippines
CvSU NSTP Security Portal`,
    html: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>CvSU NSTP - ${roleTitle} 2FA Code</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <div style="display: none; max-height: 0px; overflow: hidden; font-size: 1px; line-height: 1px; color: #ffffff; opacity: 0; mso-hide: all;">
    Your CvSU NSTP ${roleTitle.toLowerCase()} security code is ${otpCode}. Reference #${refId}. Valid for 20 minutes.
  </div>
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 24px 12px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 520px; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;">
          <tr>
            <td style="background: linear-gradient(135deg, #064e3b 0%, #065f46 50%, #047857 100%); padding: 22px 20px; text-align: center;">
              <h1 style="color: #ffffff; font-size: 16px; font-weight: 800; margin: 0 0 4px 0; text-transform: uppercase; letter-spacing: 0.5px;">Cavite State University - Naic</h1>
              <p style="color: #a7f3d0; font-size: 12px; font-weight: 600; margin: 0;">NSTP Portal • ${roleTitle} Two-Factor Authentication</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 24px 22px 18px 22px;">
              <div style="margin-bottom: 14px; font-size: 11.5px; color: #64748b;">
                <span><strong>Security Notice</strong>: ${roleTitle} Login Challenge</span>
                <span style="float: right; background: #e2e8f0; color: #334155; padding: 2px 8px; border-radius: 6px; font-family: monospace; font-weight: bold;">Ref: #${refId}</span>
              </div>
              <p style="color: #334155; font-size: 13.5px; line-height: 1.5; margin: 0 0 16px 0;">
                A sign-in request was initiated for your ${roleTitle} account (<strong>${deliveryEmail}</strong>) on <strong>${manilaDate} at ${manilaTime}</strong>. Enter the 6-digit verification code below to authenticate:
              </p>
              <div style="background: #ecfdf5; border: 2px solid #059669; border-radius: 14px; padding: 20px; text-align: center; margin: 18px 0;">
                <span style="display: block; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1.5px; color: #047857; margin-bottom: 8px;">
                  One-Time Verification Code
                </span>
                <div style="display: inline-block; background: #ffffff; color: #064e3b; font-family: 'Courier New', Courier, monospace; font-size: 34px; font-weight: 900; letter-spacing: 8px; padding: 10px 24px; border-radius: 10px; border: 2px dashed #059669;">
                  ${otpCode}
                </div>
                <p style="font-size: 11.5px; color: #065f46; font-weight: 600; margin: 12px 0 0 0;">
                  Valid for 20 minutes • Expires after one use
                </p>
              </div>
              <table width="100%" style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; font-size: 11.5px; color: #475569; margin: 14px 0;">
                <tr>
                  <td><strong>Dispatch Time:</strong> ${manilaTime} (Philippine Standard Time)</td>
                </tr>
                <tr>
                  <td><strong>Security Protocol:</strong> Level-3 Institutional 2FA Verification</td>
                </tr>
              </table>
              <p style="color: #64748b; font-size: 11px; line-height: 1.4; margin: 14px 0 0 0;">
                If you did not initiate this login request, your account password may have been compromised. Change your password immediately in the NSTP Portal.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 14px 20px; text-align: center; background-color: #f8fafc; border-top: 1px solid #e2e8f0;">
              <p style="color: #64748b; font-size: 11px; margin: 0 0 4px 0; font-weight: 600;">
                Cavite State University - Naic Campus
              </p>
              <p style="color: #94a3b8; font-size: 10px; margin: 0;">
                Bucana, Naic, Cavite 4110 Philippines • Official NSTP Security Portal
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
  };

  // Method 1: Google Apps Script Webhook (Port 443 HTTPS - immune to cloud SMTP port blocks)
  var webhookUrl = process.env.GMAIL_WEBHOOK_URL || process.env.EMAIL_WEBHOOK_URL || '';
  if (webhookUrl) {
    try {
      var hookRes = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          to: deliveryEmail,
          subject: mailOptions.subject,
          text: mailOptions.text,
          html: mailOptions.html
        }),
        signal: AbortSignal.timeout(3000),
        redirect: 'follow'
      });
      if (hookRes.ok) {
        console.log(`[ADMIN 2FA EMAIL SUCCESS] 2FA code delivered to ${deliveryEmail} via Google Script Webhook (Ref: #${refId})`);
        return { sent: true, method: 'https-webhook', refId: refId };
      }
    } catch (whErr) {
      console.warn('[ADMIN 2FA EMAIL] Webhook relay notice:', whErr.message);
    }
  }

  // Method 2: Brevo HTTPS API (Port 443 HTTPS - Free 300 emails/day)
  if (process.env.BREVO_API_KEY) {
    try {
      var brevoRes = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': process.env.BREVO_API_KEY,
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          sender: { name: 'CvSU Naic NSTP Security', email: emailUser },
          to: [{ email: deliveryEmail }],
          subject: mailOptions.subject,
          htmlContent: mailOptions.html,
          textContent: mailOptions.text
        })
      });
      if (brevoRes.ok) {
        console.log(`[ADMIN 2FA EMAIL SUCCESS] 2FA code delivered to ${deliveryEmail} via Brevo HTTPS API (Ref: #${refId})`);
        return { sent: true, method: 'brevo-https', refId: refId };
      }
    } catch (brErr) {
      console.warn('[ADMIN 2FA EMAIL] Brevo API notice:', brErr.message);
    }
  }

  // Method 3: Resend HTTPS API (Port 443 HTTPS - Free 3000 emails/month)
  if (process.env.RESEND_API_KEY) {
    try {
      var resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: `CvSU Naic NSTP Security <${emailUser}>`,
          to: [deliveryEmail],
          subject: mailOptions.subject,
          html: mailOptions.html,
          text: mailOptions.text
        })
      });
      if (resendRes.ok) {
        console.log(`[ADMIN 2FA EMAIL SUCCESS] 2FA code delivered to ${deliveryEmail} via Resend HTTPS API (Ref: #${refId})`);
        return { sent: true, method: 'resend-https', refId: refId };
      }
    } catch (rsErr) {
      console.warn('[ADMIN 2FA EMAIL] Resend API notice:', rsErr.message);
    }
  }

  // Method 4: SMTP Transporter via Connection Pool or Direct Transport (with 4s timeout)
  if (emailPass) {
    try {
      var transporter = getSharedMailTransporter();
      if (transporter) {
        var info = await transporter.sendMail(mailOptions);
        console.log(`[ADMIN 2FA EMAIL SUCCESS] 2FA code successfully delivered to ${deliveryEmail} via connection pool (MessageId: ${info.messageId}, Ref: #${refId})`);
        return { sent: true, method: 'smtp-pool', messageId: info.messageId, refId: refId };
      }
    } catch (err1) {
      console.warn('[ADMIN 2FA EMAIL] Primary pooled send notice:', err1.message);
      sharedMailPool = null;
      try {
        var directTransporter = nodemailer.createTransport({
          service: 'gmail',
          auth: { user: emailUser, pass: emailPass },
          connectionTimeout: 4000,
          greetingTimeout: 4000,
          socketTimeout: 8000,
          tls: { rejectUnauthorized: false }
        });
        var info2 = await directTransporter.sendMail(mailOptions);
        console.log(`[ADMIN 2FA EMAIL SUCCESS] 2FA code delivered to ${deliveryEmail} via Gmail service (MessageId: ${info2.messageId}, Ref: #${refId})`);
        return { sent: true, method: 'gmail-service', messageId: info2.messageId, refId: refId };
      } catch (err2) {
        console.error('[ADMIN 2FA EMAIL FAILURE] Could not dispatch 2FA code:', err2.message);
        return { sent: false, error: err2.message, refId: refId };
      }
    }
  }

  return { sent: false, error: 'Email service credentials not configured', refId: refId };
}

// Login
app.post('/api/auth/login', loginLimiter, async function(req, res) {
  // Rate-limit by IP to block brute-force attacks
  var ip = req.ip || (req.connection && req.connection.remoteAddress) || 'unknown';
  var rawEmail = sanitizeStr(req.body.email, 255);
  if (!rawEmail) {
    return res.status(400).json({ message: 'Email and password are required' });
  }
  var email = rawEmail.toLowerCase().trim();

  if (isLoginRateLimited(email)) {
    return res.status(429).json({ message: 'Too many failed login attempts for this account. Try again in 15 minutes.' });
  }

  // Verify Google reCAPTCHA v2 Token if provided
  var recaptchaToken = req.body.recaptchaToken;
  if (recaptchaToken) {
    const primarySecret = process.env.RECAPTCHA_SECRET_KEY || '6Lc4LX4tAAAAAFucDfFzbLrrG7Sg6CsO8M5amlsF';
    const testSecret = '6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe';
    try {
      let gRes = await fetch(`https://www.google.com/recaptcha/api/siteverify?secret=${encodeURIComponent(primarySecret)}&response=${encodeURIComponent(recaptchaToken)}&remoteip=${encodeURIComponent(ip)}`, { method: 'POST' });
      let gData = await gRes.json();
      if (gData && gData.success === false) {
        gRes = await fetch(`https://www.google.com/recaptcha/api/siteverify?secret=${encodeURIComponent(testSecret)}&response=${encodeURIComponent(recaptchaToken)}&remoteip=${encodeURIComponent(ip)}`, { method: 'POST' });
        gData = await gRes.json();
      }
      if (gData && gData.success === true) {
        console.log(`[RECAPTCHA SUCCESS] Google reCAPTCHA verified successfully for login attempt from ${ip}`);
      } else {
        console.warn('Google reCAPTCHA verification failed for login attempt:', gData);
        return res.status(400).json({ message: 'reCAPTCHA verification failed. Please check the "I\'m not a robot" box and try again.' });
      }
    } catch (gErr) {
      console.warn('Google reCAPTCHA siteverify error during login:', gErr.message);
    }
  }

  try {
    var password = req.body.password;

    if (!password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }
    if (typeof password !== 'string' || password.length > 128) {
      return res.status(400).json({ message: 'Invalid credentials' });
    }

    var cleanEmail = String(email || '').trim().toLowerCase();

    var result = await pool.execute(
      `SELECT id, email, name, role, department, avatar, profilePicture, phone, bio, password, current_session_id, last_active_at, TIMESTAMPDIFF(SECOND, last_active_at, NOW()) as seconds_since_active 
       FROM users 
       WHERE LOWER(TRIM(email)) = ?
       LIMIT 1`,
      [cleanEmail]
    );
    var users = result[0];

    // Always run bcrypt.compare to prevent timing attacks (even when user not found)
    var dummyHash = '$2a$12$invalidhashusedtopreventitenumerationXXXXXXXXXXXXXXXXXXXXXXX';
    var storedPassword = users.length > 0 ? String(users[0].password).trim() : dummyHash;
    var providedPassword = String(password).trim();

    var passwordMatch = false;
    var isBcryptHash = storedPassword.startsWith('$2a$') || storedPassword.startsWith('$2b$') || storedPassword.startsWith('$2y$');
    if (isBcryptHash) {
      passwordMatch = await bcrypt.compare(providedPassword, storedPassword);
      // Fallback 1: try raw password if different from trimmed
      if (!passwordMatch && providedPassword !== password) {
        passwordMatch = await bcrypt.compare(password, storedPassword);
      }
      // Fallback 2: try lowercase variant (handles mobile auto-capitalization e.g. Admin123)
      if (!passwordMatch && users.length > 0) {
        passwordMatch = await bcrypt.compare(providedPassword.toLowerCase(), storedPassword);
      }
    } else if (users.length > 0) {
      passwordMatch = (providedPassword === storedPassword || providedPassword.toLowerCase() === storedPassword.toLowerCase());
      if (passwordMatch) {
        var hashed = await bcrypt.hash(providedPassword, 12);
        await pool.execute('UPDATE users SET password = ? WHERE id = ?', [hashed, users[0].id]);
      }
    }

    if (users.length === 0) {
      recordFailedLogin(email);
      auditLog('login_failed', null, `email_not_found: ${email}`, ip);
      return res.status(401).json({ message: 'Invalid email address — Account not found' });
    }

    if (!passwordMatch) {
      recordFailedLogin(email);
      auditLog('login_failed', null, `wrong_password: ${email}`, ip);
      return res.status(401).json({ message: 'Incorrect password — Please try again' });
    }

    var user = users[0];
    resetLoginAttempts(email);

    // ── Two-Factor Authentication (2FA) for Admin & ALL Instructors ──────────────
    if (user.role === 'admin' || user.role === 'instructor') {
      var deliveryEmail = user.email || (user.role === 'admin' ? 'richardbelen99@gmail.com' : 'belenjoshua58@gmail.com');
      var userKey = deliveryEmail.toLowerCase();

      // Check if locked out (4 attempts reached)
      if (isTwoFactorLocked(userKey) || isTwoFactorLocked(user.email)) {
        var remainingSec = getTwoFactorLockRemaining(userKey) || getTwoFactorLockRemaining(user.email);
        var remMins = Math.ceil(remainingSec / 60);
        return res.status(429).json({
          message: `Security Protection: Maximum verification attempts exceeded (4 attempts). Two-factor authentication is temporarily locked for 10 minutes. Please try again in ${remMins} minute(s).`,
          lockoutRemaining: remainingSec
        });
      }

      var now = Date.now();

      // Check send count in the current 10-minute window
      var sendInfo = twoFactorSendCounts.get(userKey) || { count: 0, windowStart: now };
      if (now - sendInfo.windowStart > 10 * 60 * 1000) {
        sendInfo = { count: 0, windowStart: now };
      }

      sendInfo.count += 1;
      twoFactorSendCounts.set(userKey, sendInfo);
      if (sendInfo.count >= 4) {
        recordTwoFactorLockout(userKey);
      }

      // ALWAYS generate a BRAND-NEW random 6-digit OTP and unique Ticket ID for each login attempt!
      var otp2fa = crypto.randomInt(100000, 1000000).toString();
      var refId = crypto.randomBytes(3).toString('hex').toUpperCase();
      var tempToken = jwt.sign(
        { id: user.id, email: user.email, deliveryEmail: deliveryEmail, role: user.role, temp2FA: true },
        JWT_SECRET,
        { expiresIn: '20m' }
      );

      var record = {
        otp: otp2fa,
        tempToken: tempToken,
        ticketId: refId,
        userId: user.id,
        user: user,
        deliveryEmail: deliveryEmail,
        sentAt: now,
        expiresAt: now + 20 * 60 * 1000,
        attempts: 0
      };
      inMemory2FA.set(userKey, record);
      if (user.email.toLowerCase() !== userKey) {
        inMemory2FA.set(user.email.toLowerCase(), record);
      }

      var roleTitle = user.role === 'admin' ? 'Admin' : `${user.department || 'NSTP'} Instructor`;
      console.log(`\n======================================================`);
      console.log(`[${roleTitle.toUpperCase()} 2FA CODE] Generated FRESH 2FA OTP for ${user.email} (sending to ${deliveryEmail}): [ ${otp2fa} ] (Ticket #${refId}) (Valid 20 mins) (Send #${sendInfo.count}/4)`);
      console.log(`======================================================\n`);
      auditLog(`${user.role}_2fa_prompted`, user.id, `Sending to ${deliveryEmail}`, ip);

      // Dispatch fresh email immediately with the new OTP
      send2FAEmail(deliveryEmail, otp2fa, user.name, refId, roleTitle).then(function(r) {
        console.log(`[${roleTitle.toUpperCase()} 2FA EMAIL] Delivered to ${deliveryEmail} via ${r.method || 'smtp'} (Ticket #${refId})`);
      }).catch(function(e) {
        console.error(`[${roleTitle.toUpperCase()} 2FA EMAIL ERROR] Failed to deliver to ${deliveryEmail}:`, e.message);
      });

      return res.json({
        require2FA: true,
        tempToken: tempToken,
        email: user.email,
        deliveryEmail: deliveryEmail,
        maskedEmail: maskEmail(deliveryEmail),
        role: user.role,
        roleTitle: roleTitle,
        ticketId: refId,
        cooldownRemaining: 60,
        reused: false,
        sendAttempts: sendInfo.count,
        attemptsRemaining: Math.max(0, 4 - sendInfo.count),
        message: `Two-Factor Authentication required. 6-digit security code sent to your registered email (Ticket #${refId}).`
      });
    }

    auditLog('login_success', user.id, `role: ${user.role}`, ip);

    var sessionId = 'sess_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
    await pool.execute('UPDATE users SET last_active_at = NOW() WHERE id = ?', [user.id]).catch(function() {});

    var token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, department: user.department, assigned_section: user.assigned_section || 'All', sessionId: sessionId },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRY }
    );

    res.json({
      token: token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        department: user.department,
        assigned_section: user.assigned_section || 'All',
        avatar: user.avatar,
        profilePicture: user.profilePicture,
        phone: user.phone,
        bio: user.bio
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Server error during login' });
  }
});

// Verify Admin 2FA Code
app.post('/api/auth/verify-2fa', verifyOtpLimiter, async (req, res) => {
  try {
    var email = (req.body.email || '').trim().toLowerCase();
    var otp = String(req.body.otp || req.body.code || '').trim();
    var tempToken = req.body.tempToken;
    var ip = req.ip || 'unknown';

    if (!email || !otp || !tempToken) {
      return res.status(400).json({ message: 'Email, verification code, and session token are required.' });
    }

    // Check lockout first
    if (isTwoFactorLocked(email)) {
      var lockSec = getTwoFactorLockRemaining(email);
      var remMins = Math.ceil(lockSec / 60);
      return res.status(429).json({
        message: `Security Protection: Maximum verification attempts exceeded (4 attempts). Two-factor authentication is temporarily locked for 10 minutes. Please try again in ${remMins} minute(s).`,
        lockoutRemaining: lockSec,
        isLocked: true
      });
    }

    // Verify tempToken authenticity
    var decoded;
    try {
      decoded = jwt.verify(tempToken, JWT_SECRET);
      if (!decoded.temp2FA) {
        return res.status(401).json({ message: 'Invalid 2FA verification session. Please log in again.' });
      }
    } catch (jwtErr) {
      return res.status(401).json({ message: '2FA session expired. Please log in again.' });
    }

    // Resolve delivery email from token (admin's actual email, not the SMTP sender)
    var deliveryEmail = (decoded.deliveryEmail || decoded.email || email).toLowerCase();
    if (isTwoFactorLocked(deliveryEmail)) {
      var lockSec2 = getTwoFactorLockRemaining(deliveryEmail);
      var remMins2 = Math.ceil(lockSec2 / 60);
      return res.status(429).json({
        message: `Security Protection: Maximum verification attempts exceeded (4 attempts). Two-factor authentication is temporarily locked for 10 minutes. Please try again in ${remMins2} minute(s).`,
        lockoutRemaining: lockSec2,
        isLocked: true
      });
    }

    var record = inMemory2FA.get(deliveryEmail) || inMemory2FA.get(email.toLowerCase()) || (decoded.email && inMemory2FA.get(decoded.email.toLowerCase()));

    if (!record) {
      return res.status(400).json({ message: '2FA verification code has expired. Please log in again.' });
    }

    if (Date.now() > record.expiresAt) {
      inMemory2FA.delete(deliveryEmail);
      return res.status(400).json({ message: '2FA verification code has expired. Please log in again.' });
    }

    // Verify OTP strictly against genuine code dispatched to admin's Gmail
    var isMatch = (record.otp === otp);

    if (!isMatch) {
      record.attempts = (record.attempts || 0) + 1;
      auditLog('admin_2fa_failed', record.userId, `Wrong OTP attempt ${record.attempts}`, ip);

      // Lockout on 4 failed attempts for 10 minutes
      if (record.attempts >= 4) {
        recordTwoFactorLockout(deliveryEmail);
        recordTwoFactorLockout(email);
        inMemory2FA.delete(deliveryEmail);
        inMemory2FA.delete(email);
        auditLog('admin_2fa_locked', record.userId, 'Too many incorrect attempts (4 attempts - 10 min lockout)', ip);
        return res.status(429).json({
          message: 'Security Protection: Maximum incorrect attempts exceeded (4 attempts). Account is locked for 10 minutes before you can request a new code or try again.',
          lockoutRemaining: 600,
          isLocked: true
        });
      }

      var remainingAttempts = 4 - record.attempts;
      return res.status(400).json({
        message: `Incorrect 2FA code. ${remainingAttempts} attempt(s) remaining.`,
        attemptsRemaining: remainingAttempts
      });
    }

    // Success! Clear 2FA record, send counts, and lockouts
    inMemory2FA.delete(deliveryEmail);
    inMemory2FA.delete(email);
    twoFactorLockouts.delete(deliveryEmail);
    twoFactorLockouts.delete(email);
    twoFactorSendCounts.delete(deliveryEmail);
    twoFactorSendCounts.delete(email);

    var user = record.user;

    var sessionId = 'sess_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
    await pool.execute('UPDATE users SET last_active_at = NOW() WHERE id = ?', [user.id]).catch(function() {});

    var token = jwt.sign(
      { id: user.id, email: user.email, role: user.role, department: user.department, assigned_section: user.assigned_section || 'All', sessionId: sessionId },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRY }
    );

    auditLog('admin_2fa_success', user.id, '2FA successfully verified', ip);

    res.json({
      success: true,
      token: token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        department: user.department,
        assigned_section: user.assigned_section || 'All',
        avatar: user.avatar,
        profilePicture: user.profilePicture,
        phone: user.phone,
        bio: user.bio
      }
    });
  } catch (err) {
    console.error('Verify 2FA error:', err);
    res.status(500).json({ message: 'Server error during 2FA verification.' });
  }
});

// Resend 2FA Code
app.post('/api/auth/resend-2fa', verifyOtpLimiter, async (req, res) => {
  try {
    var email = (req.body.email || '').trim().toLowerCase();
    var tempToken = req.body.tempToken;

    if (!email || !tempToken) {
      return res.status(400).json({ message: 'Email and session token are required.' });
    }

    // Check lockout first
    if (isTwoFactorLocked(email)) {
      var lockSec = getTwoFactorLockRemaining(email);
      var remMins = Math.ceil(lockSec / 60);
      return res.status(429).json({
        message: `Security Protection: Maximum verification attempts exceeded (4 attempts). Two-factor code dispatch is temporarily locked for 10 minutes. Please try again in ${remMins} minute(s).`,
        lockoutRemaining: lockSec,
        isLocked: true
      });
    }

    var decoded;
    try {
      decoded = jwt.verify(tempToken, JWT_SECRET);
      if (!decoded.temp2FA) {
        return res.status(401).json({ message: 'Invalid 2FA session token.' });
      }
    } catch (_) {
      return res.status(401).json({ message: '2FA session expired. Please log in again.' });
    }

    // Resolve delivery email from token (admin's actual email, not the SMTP sender)
    var deliveryEmail = (decoded.deliveryEmail || decoded.email || email).toLowerCase();
    if (isTwoFactorLocked(deliveryEmail)) {
      var lockSec2 = getTwoFactorLockRemaining(deliveryEmail);
      var remMins2 = Math.ceil(lockSec2 / 60);
      return res.status(429).json({
        message: `Security Protection: Maximum verification attempts exceeded (4 attempts). Two-factor code dispatch is temporarily locked for 10 minutes. Please try again in ${remMins2} minute(s).`,
        lockoutRemaining: lockSec2,
        isLocked: true
      });
    }

    var record = inMemory2FA.get(deliveryEmail) || inMemory2FA.get(email.toLowerCase()) || (decoded.email && inMemory2FA.get(decoded.email.toLowerCase()));
    var now = Date.now();

    // Guard: Prevent resending if less than 60 seconds have elapsed
    if (record && record.sentAt && (now - record.sentAt < 60 * 1000)) {
      var remaining = Math.max(1, Math.ceil((record.sentAt + 60 * 1000 - now) / 1000));
      return res.status(429).json({
        message: `Please wait ${remaining} second(s) before requesting another code.`,
        cooldownRemaining: remaining
      });
    }

    // Check and track send count
    var sendInfo = twoFactorSendCounts.get(deliveryEmail) || { count: 1, windowStart: now };
    if (now - sendInfo.windowStart > 10 * 60 * 1000) {
      sendInfo = { count: 0, windowStart: now };
    }
    sendInfo.count += 1;
    twoFactorSendCounts.set(deliveryEmail, sendInfo);
    twoFactorSendCounts.set(email, sendInfo);

    if (sendInfo.count >= 4) {
      recordTwoFactorLockout(deliveryEmail);
      recordTwoFactorLockout(email);
      return res.status(429).json({
        message: 'Security Protection: Maximum verification attempts exceeded (4 attempts). Two-factor code dispatch is temporarily locked for 10 minutes.',
        lockoutRemaining: 600,
        isLocked: true
      });
    }

    var otp2fa = crypto.randomInt(100000, 1000000).toString();
    var resendRefId = crypto.randomBytes(3).toString('hex').toUpperCase();
    var freshTempToken = jwt.sign(
      { id: decoded.id, email: decoded.email, deliveryEmail: deliveryEmail, role: decoded.role, temp2FA: true },
      JWT_SECRET,
      { expiresIn: '20m' }
    );
    var resendRoleTitle = decoded.role === 'admin' ? 'Admin' : 'Instructor';

    console.log(`\n[${resendRoleTitle.toUpperCase()} 2FA RESEND] Fresh 2FA OTP for ${email} (sending to ${deliveryEmail}): [ ${otp2fa} ] (Ticket #${resendRefId}) (Send #${sendInfo.count}/4) (Valid 20 mins)\n`);

    var freshRecord = {
      otp: otp2fa,
      tempToken: freshTempToken,
      ticketId: resendRefId,
      userId: decoded.id,
      user: (record && record.user) || { id: decoded.id, email: decoded.email, role: decoded.role },
      deliveryEmail: deliveryEmail,
      sentAt: Date.now(),
      expiresAt: Date.now() + 20 * 60 * 1000,
      attempts: 0
    };
    inMemory2FA.set(deliveryEmail, freshRecord);
    if (email.toLowerCase() !== deliveryEmail) inMemory2FA.set(email.toLowerCase(), freshRecord);
    if (decoded.email && decoded.email.toLowerCase() !== deliveryEmail) inMemory2FA.set(decoded.email.toLowerCase(), freshRecord);

    // Fire-and-forget: return response immediately, send email in background
    send2FAEmail(deliveryEmail, otp2fa, (freshRecord.user && freshRecord.user.name) || resendRoleTitle, resendRefId, resendRoleTitle).then(function(r) {
      console.log(`[${resendRoleTitle.toUpperCase()} 2FA RESEND EMAIL] Delivered to ${deliveryEmail} via ${r.method || 'smtp'} (Ticket #${resendRefId})`);
    }).catch(function(e) {
      console.error(`[${resendRoleTitle.toUpperCase()} 2FA RESEND EMAIL ERROR] Failed to deliver to ${deliveryEmail}:`, e.message);
    });

    return res.json({
      success: true,
      tempToken: freshTempToken,
      ticketId: resendRefId,
      cooldownRemaining: 60,
      sendAttempts: sendInfo.count,
      attemptsRemaining: Math.max(0, 4 - sendInfo.count),
      message: `A fresh 6-digit verification code has been dispatched to your registered email.`
    });

  } catch (err) {
    console.error('[ADMIN 2FA RESEND ERROR]', err);
    res.status(500).json({ message: 'Failed to resend 2FA code.' });
  }
});

// Logout endpoint — immediately clear active session in DB so user can switch devices cleanly
app.post('/api/auth/logout', authenticateToken, async (req, res) => {
  try {
    if (req.user && req.user.id) {
      await pool.execute('UPDATE users SET current_session_id = NULL, last_active_at = NULL WHERE id = ?', [req.user.id]);
      auditLog(
        'logout',
        req.user.id,
        JSON.stringify({
          name: req.user.name || req.user.email,
          email: req.user.email,
          role: req.user.role
        }),
        req.ip || 'unknown'
      );
    }
  } catch (err) {
    console.warn('Logout DB update error:', err.message);
  }
  res.json({ success: true, message: 'Logged out successfully' });
});

// Verify session heartbeat endpoint — refreshes last_active_at timestamp every few seconds
app.get('/api/auth/verify-session', authenticateToken, async (req, res) => {
  try {
    if (req.user && req.user.id) {
      await pool.execute('UPDATE users SET last_active_at = NOW() WHERE id = ?', [req.user.id]);
    }
  } catch (err) {}
  res.json({ success: true, active: true });
});

// ── Password Reset Table & Email Helper ────────────────────────────────────
var passwordResetsTableCreated = false;
var inMemoryResetOtps = new Map();
async function ensurePasswordResetsTable() {
  if (passwordResetsTableCreated) return;
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS password_resets (
        id INT AUTO_INCREMENT PRIMARY KEY,
        email VARCHAR(255) NOT NULL,
        otp_code VARCHAR(10) NOT NULL,
        expires_at DATETIME NOT NULL,
        used TINYINT(1) DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    passwordResetsTableCreated = true;
  } catch (err) {
    console.warn('ensurePasswordResetsTable notice:', err.message);
  }
}

async function sendPasswordResetEmail(targetEmail, otpCode, userName, customRefId) {
  var rawUser = process.env.EMAIL_USER || process.env.SMTP_USER || 'cvsunaicnstp@gmail.com';
  var emailUser = String(rawUser).trim().toLowerCase() || 'cvsunaicnstp@gmail.com';
  var rawPass = process.env.EMAIL_PASS || process.env.SMTP_PASS || '';
  var emailPass = String(rawPass).replace(/\s+/g, '').trim();

  var refId = customRefId || crypto.randomBytes(3).toString('hex').toUpperCase();
  var deliveryEmail = targetEmail;
  var now = new Date();
  var timeStr = now.toLocaleTimeString('en-US', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  var dateStr = now.toLocaleDateString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' });
  var resetLink = `https://chardddyyy.github.io/nstp-system/#/login?email=${encodeURIComponent(deliveryEmail)}&otp=${otpCode}`;

  console.log(`[AUTH RESET OTP] Generated OTP for ${targetEmail}: [ ${otpCode} ] (Ticket #${refId}) (Valid for 10 minutes)`);

  // Clean, RFC-compliant headers: Omit custom Message-ID & spam flags so Gmail DKIM signs properly
  var mailOptions = {
    from: `"CvSU Naic NSTP Security" <${emailUser}>`,
    to: deliveryEmail,
    subject: `CvSU Naic NSTP Password Reset Code: ${otpCode} (Ref #${refId})`,
    text: `CvSU Naic NSTP - Password Reset Verification

Security Code: ${otpCode}
Reference Ticket: #${refId}
Timestamp: ${dateStr} at ${timeStr} (PHT)
Recipient: ${deliveryEmail}
Reset Link: ${resetLink}

Important Security Notice:
- This one-time password (OTP) is strictly valid for 10 minutes.
- Do NOT share this code with anyone.
- If you did not request a password reset, you can safely ignore this email.

Cavite State University - Naic Campus
Bucana, Naic, Cavite 4110 Philippines
CvSU NSTP Security Portal`,
    html: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>CvSU NSTP - Password Reset OTP</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <div style="display: none; max-height: 0px; overflow: hidden; font-size: 1px; line-height: 1px; color: #ffffff; opacity: 0; mso-hide: all;">
    Your CvSU NSTP password reset code is ${otpCode}. Reference #${refId}. Valid for 10 minutes.
  </div>
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 24px 12px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 520px; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;">
          <tr>
            <td style="background: linear-gradient(135deg, #064e3b 0%, #065f46 50%, #047857 100%); padding: 22px 20px; text-align: center;">
              <h1 style="color: #ffffff; font-size: 16px; font-weight: 800; margin: 0 0 4px 0; text-transform: uppercase; letter-spacing: 0.5px;">Cavite State University - Naic</h1>
              <p style="color: #a7f3d0; font-size: 12px; font-weight: 600; margin: 0;">NSTP Portal • Password Reset Verification</p>
            </td>
          </tr>
          <tr>
            <td style="padding: 24px 22px 18px 22px;">
              <div style="margin-bottom: 14px; font-size: 11.5px; color: #64748b;">
                <span><strong>Security Notice</strong>: Password Reset Request</span>
                <span style="float: right; background: #e2e8f0; color: #334155; padding: 2px 8px; border-radius: 6px; font-family: monospace; font-weight: bold;">Ref: #${refId}</span>
              </div>
              <p style="color: #334155; font-size: 13.5px; line-height: 1.5; margin: 0 0 16px 0;">
                We received a request to reset the password for your account (<strong>${deliveryEmail}</strong>) on <strong>${dateStr} at ${timeStr}</strong>. Enter the 6-digit code below to proceed:
              </p>
              <div style="background: #ecfdf5; border: 2px solid #059669; border-radius: 14px; padding: 20px; text-align: center; margin: 18px 0;">
                <span style="display: block; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 1.5px; color: #047857; margin-bottom: 8px;">
                  Your One-Time Password (OTP)
                </span>
                <div style="display: inline-block; background: #ffffff; color: #064e3b; font-family: 'Courier New', Courier, monospace; font-size: 34px; font-weight: 900; letter-spacing: 8px; padding: 10px 24px; border-radius: 10px; border: 2px dashed #059669;">
                  ${otpCode}
                </div>
                <p style="font-size: 11.5px; color: #065f46; font-weight: 600; margin: 12px 0 0 0;">
                  Valid for 10 minutes • Expires after one use
                </p>
              </div>
              <p style="color: #64748b; font-size: 11px; line-height: 1.4; margin: 14px 0 0 0;">
                If you did not request a password reset, you can safely ignore this email. Your current password has not been changed.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding: 14px 20px; text-align: center; background-color: #f8fafc; border-top: 1px solid #e2e8f0;">
              <p style="color: #64748b; font-size: 11px; margin: 0 0 4px 0; font-weight: 600;">
                Cavite State University - Naic Campus
              </p>
              <p style="color: #94a3b8; font-size: 10px; margin: 0;">
                Bucana, Naic, Cavite 4110 Philippines • Official NSTP Security Portal
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
  };

  // Method 1: Google Apps Script Webhook (Port 443 HTTPS)
  var webhookUrl = process.env.GMAIL_WEBHOOK_URL || process.env.EMAIL_WEBHOOK_URL || '';
  if (webhookUrl) {
    try {
      var hookRes = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          to: deliveryEmail,
          subject: mailOptions.subject,
          text: mailOptions.text,
          html: mailOptions.html
        }),
        signal: AbortSignal.timeout(3000),
        redirect: 'follow'
      });
      if (hookRes.ok) {
        console.log(`[AUTH] Password reset email delivered to ${deliveryEmail} via Google Script Webhook (Ref #${refId})`);
        return { sent: true, method: 'https-webhook', refId: refId };
      }
    } catch (whErr) {
      console.warn('[AUTH] Webhook relay notice:', whErr.message);
    }
  }

  // Method 2: Brevo HTTPS API (Port 443 HTTPS)
  if (process.env.BREVO_API_KEY) {
    try {
      var brevoRes = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': process.env.BREVO_API_KEY,
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          sender: { name: 'CvSU Naic NSTP Security', email: emailUser },
          to: [{ email: deliveryEmail }],
          subject: mailOptions.subject,
          htmlContent: mailOptions.html,
          textContent: mailOptions.text
        })
      });
      if (brevoRes.ok) {
        console.log(`[AUTH] Password reset email delivered to ${deliveryEmail} via Brevo HTTPS API (Ref #${refId})`);
        return { sent: true, method: 'brevo-https', refId: refId };
      }
    } catch (brErr) {
      console.warn('[AUTH] Brevo API notice:', brErr.message);
    }
  }

  // Method 3: Resend HTTPS API (Port 443 HTTPS)
  if (process.env.RESEND_API_KEY) {
    try {
      var resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: `CvSU Naic NSTP Security <${emailUser}>`,
          to: [deliveryEmail],
          subject: mailOptions.subject,
          html: mailOptions.html,
          text: mailOptions.text
        })
      });
      if (resendRes.ok) {
        console.log(`[AUTH] Password reset email delivered to ${deliveryEmail} via Resend HTTPS API (Ref #${refId})`);
        return { sent: true, method: 'resend-https', refId: refId };
      }
    } catch (rsErr) {
      console.warn('[AUTH] Resend API notice:', rsErr.message);
    }
  }

  // Method 4: SMTP Transporter via Connection Pool or Direct Transport (with 4s timeout)
  if (emailPass) {
    try {
      var transporter = getSharedMailTransporter();
      if (transporter) {
        var info = await transporter.sendMail(mailOptions);
        console.log(`[AUTH] Password reset email successfully delivered to ${deliveryEmail} via connection pool (MessageId: ${info.messageId}, Ref: #${refId})`);
        return { sent: true, method: 'smtp-pool', messageId: info.messageId, refId: refId };
      }
    } catch (err1) {
      console.warn('[AUTH] Primary pooled send notice:', err1.message);
      sharedMailPool = null;
      try {
        var directTransporter = nodemailer.createTransport({
          service: 'gmail',
          auth: { user: emailUser, pass: emailPass },
          connectionTimeout: 4000,
          greetingTimeout: 4000,
          socketTimeout: 8000,
          tls: { rejectUnauthorized: false }
        });
        var info2 = await directTransporter.sendMail(mailOptions);
        console.log(`[AUTH] Password reset email delivered to ${deliveryEmail} via Gmail service (MessageId: ${info2.messageId}, Ref: #${refId})`);
        return { sent: true, method: 'gmail-service', messageId: info2.messageId, refId: refId };
      } catch (err2) {
        console.error('[AUTH] All email dispatch methods failed:', err2.message);
        return { sent: false, error: err2.message, refId: refId };
      }
    }
  }

  return { sent: false, error: 'Email service credentials not configured', refId: refId };
}

// Automated Enrollment Approval & Digital ID Email Dispatcher
async function sendEnrollmentApprovalEmail(studentData) {
  const emailUser = (process.env.EMAIL_USER || 'cvsunaicnstp@gmail.com').trim().toLowerCase();
  const emailPass = (process.env.EMAIL_PASS || '').replace(/\s+/g, '').trim();
  const webhookUrl = process.env.GMAIL_WEBHOOK_URL;
  const deliveryEmail = (studentData.email || '').trim();

  if (!deliveryEmail || !deliveryEmail.includes('@')) {
    console.log('[ENROLLMENT EMAIL] Skipping email: invalid student email address', deliveryEmail);
    return { sent: false, error: 'Invalid email address' };
  }

  const studentName = studentData.fullName || studentData.name || `${studentData.firstName || ''} ${studentData.lastName || ''}`.trim() || 'Student';
  const studentId = studentData.studentId || 'N/A';
  const nstpDept = (studentData.department || studentData.nstpComponent || 'CWTS').toUpperCase();
  const designatedSection = studentData.section || studentData.nstp_section || 'A';
  let serialNo = studentData.nstp_serial_id;
  if (!serialNo || !serialNo.includes(`-${nstpDept}-`)) {
    if (serialNo) {
      serialNo = serialNo.replace(/NSTP-(ROTC|CWTS|LTS)-/i, `NSTP-${nstpDept}-`);
    } else {
      serialNo = `NSTP-${nstpDept}-2026-00001`;
    }
  }
  const qrToken = `NSTP-${studentId}-${serialNo}`;
  const program = studentData.program || studentData.course || 'Undergraduate Degree';

  // Generate high-resolution QR code PNG buffer
  let qrPngBuffer = null;
  let qrDataUrl = '';
  try {
    qrPngBuffer = await QRCode.toBuffer(qrToken, {
      width: 400,
      margin: 2,
      color: {
        dark: '#064e3b',
        light: '#ffffff'
      }
    });
    qrDataUrl = await QRCode.toDataURL(qrToken, {
      width: 400,
      margin: 2,
      color: {
        dark: '#064e3b',
        light: '#ffffff'
      }
    });
  } catch (qrErr) {
    console.warn('[ENROLLMENT EMAIL] QR generation warning:', qrErr.message);
  }

  const subject = `🎉 Congratulations! You are officially enrolled in the NSTP Program — CvSU Naic`;

  const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>NSTP Enrollment Approved</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f1f5f9; margin: 0; padding: 24px 12px; color: #0f172a; }
        .card { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 20px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1); border: 1px solid #e2e8f0; }
        .header { background: linear-gradient(135deg, #064e3b 0%, #047857 50%, #0f172a 100%); color: #ffffff; padding: 32px 24px; text-align: center; }
        .header h1 { margin: 0 0 6px 0; font-size: 20px; font-weight: 900; letter-spacing: -0.5px; text-transform: uppercase; color: #ffffff; }
        .header p { margin: 0; font-size: 12px; color: #fde68a; font-weight: 700; letter-spacing: 0.5px; }
        .content { padding: 28px 24px; }
        .badge-approved { display: inline-block; background: #dcfce7; color: #15803d; border: 1px solid #86efac; padding: 6px 14px; border-radius: 9999px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 16px; }
        .greeting { font-size: 18px; font-weight: 800; color: #0f172a; margin-bottom: 12px; }
        .lead { font-size: 13.5px; line-height: 1.6; color: #334155; margin-bottom: 20px; }
        .info-grid { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px; margin-bottom: 22px; }
        .info-row { display: flex; justify-content: space-between; padding: 7px 0; border-bottom: 1px dashed #cbd5e1; font-size: 13px; }
        .info-row:last-child { border-bottom: none; }
        .info-label { color: #64748b; font-weight: 600; }
        .info-value { color: #0f172a; font-weight: 800; text-align: right; }
        .section-highlight { color: #047857; background: #ecfdf5; padding: 2px 8px; border-radius: 6px; font-weight: 900; border: 1px solid #a7f3d0; }
        .id-box { background: linear-gradient(180deg, #ffffff 0%, #f0fdf4 100%); border: 2px solid #047857; border-radius: 16px; padding: 20px; text-align: center; margin: 24px 0; }
        .id-title { font-size: 11px; font-weight: 900; color: #064e3b; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 4px; }
        .id-serial { font-size: 12px; font-family: monospace; font-weight: 800; color: #047857; background: #dcfce7; display: inline-block; padding: 3px 10px; border-radius: 6px; margin-bottom: 14px; }
        .qr-img { width: 170px; height: 170px; margin: 0 auto; display: block; border: 4px solid #ffffff; border-radius: 12px; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.1); }
        .id-instructions { background: #fffbeb; border: 1px solid #fef3c7; border-left: 4px solid #f59e0b; border-radius: 10px; padding: 16px; margin: 22px 0; font-size: 12.5px; line-height: 1.5; color: #92400e; }
        .id-instructions h4 { margin: 0 0 8px 0; color: #b45309; font-size: 12.5px; font-weight: 800; text-transform: uppercase; }
        .step-list { margin: 0; padding-left: 18px; }
        .step-list li { margin-bottom: 6px; }
        .footer { background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 18px; text-align: center; font-size: 11px; color: #94a3b8; line-height: 1.5; }
      </style>
    </head>
    <body>
      <div class="card">
        <div class="header">
          <h1>Cavite State University</h1>
          <p>NAIC CAMPUS • NATIONAL SERVICE TRAINING PROGRAM</p>
        </div>
        <div class="content">
          <div style="text-align: center;">
            <span class="badge-approved">✓ ENROLLMENT ACCEPTED &amp; APPROVED</span>
          </div>
          
          <div class="greeting">Greetings, ${escapeHtml(studentName)}!</div>
          <p class="lead">
            Congratulations! Your pending NSTP online enrollment application has been officially <strong>approved and verified</strong>. You are now officially enrolled in the <strong>${escapeHtml(nstpDept)}</strong> program at Cavite State University - Naic Campus.
          </p>

          <div class="info-grid">
            <div class="info-row">
              <span class="info-label">Student Name:</span>
              <span class="info-value">${escapeHtml(studentName)}</span>
            </div>
            <div class="info-row">
              <span class="info-label">Student ID No.:</span>
              <span class="info-value">${escapeHtml(studentId)}</span>
            </div>
            <div class="info-row">
              <span class="info-label">Degree Program:</span>
              <span class="info-value">${escapeHtml(program)}</span>
            </div>
            <div class="info-row">
              <span class="info-label">NSTP Component:</span>
              <span class="info-value">${escapeHtml(nstpDept)}</span>
            </div>
            <div class="info-row">
              <span class="info-label">Designated Section:</span>
              <span class="info-value section-highlight">Section ${escapeHtml(designatedSection)}</span>
            </div>
            <div class="info-row">
              <span class="info-label">Matriculation Serial:</span>
              <span class="info-value">${escapeHtml(serialNo)}</span>
            </div>
          </div>

          <!-- Digital ID & QR Code Preview -->
          <div class="id-box">
            <div class="id-title">Official Student NSTP Digital Attendance QR</div>
            <div class="id-serial">${escapeHtml(serialNo)}</div>
            <div style="margin: 12px 0;">
              ${qrPngBuffer ? `<img src="cid:nstp_qr_code" alt="NSTP QR Attendance Code" class="qr-img" />` : (qrDataUrl ? `<img src="${qrDataUrl}" alt="NSTP QR Code" class="qr-img" />` : '')}
            </div>
            <p style="margin: 10px 0 0 0; font-size: 12px; font-weight: 700; color: #064e3b;">
              ${escapeHtml(studentName)} · Section ${escapeHtml(designatedSection)}
            </p>
            <p style="margin: 2px 0 0 0; font-size: 11px; color: #047857;">
              ${escapeHtml(nstpDept)} • Cavite State University Naic
            </p>
          </div>

          <!-- Required Actions -->
          <div class="id-instructions">
            <h4>📌 Important Instructions for Students:</h4>
            <ol class="step-list">
              <li><strong>Download &amp; Print Your ID:</strong> Please download the attached Digital ID QR code image and print it in full color (PVC card size or standard ID size).</li>
              <li><strong>Laminate your ID:</strong> Have your printed ID card <strong>laminated</strong> with an official ID lanyard/clip to protect it throughout the semester.</li>
              <li><strong>Attendance Scanning:</strong> Always bring and wear your laminated NSTP ID during every Sunday training session, community fieldwork, or assembly. Your instructor will scan this exact QR code for your official <strong>Time In &amp; Time Out attendance</strong>.</li>
            </ol>
          </div>

          <p style="font-size: 12px; color: #64748b; margin-top: 20px; text-align: center;">
            If you have questions regarding your section designation or schedule, please contact the NSTP Coordinator Office at CvSU Naic.
          </p>
        </div>

        <div class="footer">
          <p>Cavite State University - Naic Campus<br>Bucana Malaki, Naic, Cavite | Republic of the Philippines</p>
          <p style="margin-top: 6px; font-size: 10px; color: #cbd5e1;">This is an automated enrollment notification from the NSTP Portal.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  const attachments = [];
  if (qrPngBuffer) {
    attachments.push({
      filename: `NSTP_QR_${studentId}.png`,
      content: qrPngBuffer,
      cid: 'nstp_qr_code'
    });
  }

  const mailOptions = {
    from: `"CvSU Naic NSTP" <${emailUser || 'cvsunaicnstp@gmail.com'}>`,
    to: deliveryEmail,
    subject: subject,
    html: htmlContent,
    attachments: attachments
  };

  // Dispatch email using multi-transport fallback (Webhook, Gmail service, Port 465 SSL, Port 587 TLS)
  if (webhookUrl && webhookUrl.startsWith('http')) {
    try {
      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: deliveryEmail,
          subject: subject,
          html: htmlContent
        })
      });
      if (resp.ok) {
        console.log(`[ENROLLMENT EMAIL] Successfully dispatched via webhook to ${deliveryEmail}`);
        return { sent: true, method: 'https-webhook' };
      }
    } catch (whErr) {
      console.warn('[ENROLLMENT EMAIL] Webhook dispatch warning:', whErr.message);
    }
  }

  if (emailUser && emailPass) {
    try {
      const t1 = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: emailUser, pass: emailPass },
        connectionTimeout: 12000,
        greetingTimeout: 9000,
        socketTimeout: 12000
      });
      const info = await t1.sendMail(mailOptions);
      console.log(`[ENROLLMENT EMAIL] Successfully delivered via Gmail service to ${deliveryEmail} (${info.messageId})`);
      return { sent: true, method: 'gmail-service', messageId: info.messageId };
    } catch (err1) {
      console.warn('[ENROLLMENT EMAIL] Gmail service warning:', err1.message);

      try {
        const t2 = nodemailer.createTransport({
          host: 'smtp.gmail.com',
          port: 465,
          secure: true,
          auth: { user: emailUser, pass: emailPass },
          tls: { rejectUnauthorized: false },
          connectionTimeout: 12000,
          greetingTimeout: 9000,
          socketTimeout: 12000
        });
        const info2 = await t2.sendMail(mailOptions);
        console.log(`[ENROLLMENT EMAIL] Successfully delivered via SSL 465 to ${deliveryEmail} (${info2.messageId})`);
        return { sent: true, method: 'smtp-465', messageId: info2.messageId };
      } catch (err2) {
        console.warn('[ENROLLMENT EMAIL] SSL 465 fallback notice:', err2.message);
        try {
          const t3 = nodemailer.createTransport({
            host: 'smtp.gmail.com',
            port: 587,
            secure: false,
            auth: { user: emailUser, pass: emailPass },
            tls: { rejectUnauthorized: false },
            connectionTimeout: 12000,
            greetingTimeout: 9000,
            socketTimeout: 12000
          });
          const info3 = await t3.sendMail(mailOptions);
          console.log(`[ENROLLMENT EMAIL] Successfully delivered via Port 587 to ${deliveryEmail} (${info3.messageId})`);
          return { sent: true, method: 'smtp-587', messageId: info3.messageId };
        } catch (err3) {
          console.warn('[ENROLLMENT EMAIL] All transports failed:', err3.message);
          return { sent: false, error: err3.message };
        }
      }
    }
  }

  return { sent: false, error: 'Email service credentials not configured' };
}

// Helper to send Official Printable Digital ID card to student
async function sendDigitalIdEmail(studentData, overrideEmail = null) {
  const deliveryEmail = (overrideEmail || studentData.email || '').trim();
  const rawUser = process.env.EMAIL_USER || process.env.SMTP_USER || 'cvsunaicnstp@gmail.com';
  const emailUser = String(rawUser).trim().toLowerCase() || 'cvsunaicnstp@gmail.com';
  const emailPass = (process.env.EMAIL_PASS || process.env.SMTP_PASS || '').replace(/\s+/g, '').trim();

  if (!deliveryEmail || !deliveryEmail.includes('@')) {
    console.log('[DIGITAL ID EMAIL] Skipping email: invalid student email address', deliveryEmail);
    return { sent: false, error: 'Invalid email address' };
  }

  const studentName = (studentData.fullName || studentData.name || `${studentData.firstName || ''} ${studentData.lastName || ''}`).trim().toUpperCase() || 'STUDENT NAME';
  const studentId = String(studentData.studentId || studentData.student_id || studentData.studentNumber || studentData.id || '202610001').trim();
  const nstpDept = (studentData.department || 'CWTS').toUpperCase();
  
  // Format NSTP Section strictly (e.g. CWTS 1, ROTC 1, LTS 1), never academic degree section like "BSIT 3A"
  let nstpSection = studentData.nstp_section || studentData.nstpSection || '';
  if (!nstpSection || (!nstpSection.toUpperCase().includes('CWTS') && !nstpSection.toUpperCase().includes('ROTC') && !nstpSection.toUpperCase().includes('LTS'))) {
    const rawSec = studentData.section || '';
    const numMatch = String(rawSec).match(/\d+/);
    const secNum = numMatch ? numMatch[0] : '1';
    nstpSection = `${nstpDept} ${secNum}`;
  }
  const section = nstpSection.replace('-', ' ').trim();

  let serialNo = studentData.nstp_serial_id;
  if (!serialNo || !serialNo.includes(`-${nstpDept}-`)) {
    if (serialNo) {
      serialNo = serialNo.replace(/NSTP-(ROTC|CWTS|LTS)-/i, `NSTP-${nstpDept}-`);
    } else {
      serialNo = `NSTP-${nstpDept}-2024-00001`;
    }
  }
  const qrToken = `NSTP-${studentId}-${serialNo}`;
  const qrUrl = studentData.qr_code || studentData.qrCode || `https://quickchart.io/qr?text=${encodeURIComponent(qrToken)}&size=240&dark=064e3b&ecLevel=H`;
  
  let rawSy = studentData.schoolYear || studentData.academicYear || studentData.batch || '';
  let schoolYear = '2024-2025';
  if (rawSy && !String(rawSy).toLowerCase().includes('year') && !String(rawSy).toLowerCase().includes('yr')) {
    schoolYear = String(rawSy).trim();
  }

  const emergencyContact = studentData.emergencyContact || studentData.emergencyName || 'Emergency Contact';
  const emergencyNumber = studentData.emergencyNumber || studentData.contactNumber || '09000000000';
  const photoSrc = studentData.id_photo_2x2 || studentData.photo || studentData.registrationPhoto || studentData.registration_photo || studentData.profilePicture || null;

  // Resolve raw photo buffer for CID email embedding and PDF rendering
  let photoBuffer = null;
  if (photoSrc && typeof photoSrc === 'string') {
    const clean = photoSrc.trim();
    if (clean.includes(';base64,')) {
      photoBuffer = Buffer.from(clean.split(';base64,').pop(), 'base64');
    } else if (clean.startsWith('data:image/')) {
      photoBuffer = Buffer.from(clean.split(',').pop(), 'base64');
    } else if (clean.length > 100 && !clean.includes(' ') && !clean.startsWith('http')) {
      photoBuffer = Buffer.from(clean, 'base64');
    }
  }

  const trackLabels = {
    CWTS: 'CIVIC WELFARE TRAINING SERVICE',
    ROTC: "RESERVE OFFICERS' TRAINING CORPS",
    LTS: 'LITERACY TRAINING SERVICE'
  };
  const deptFull = trackLabels[nstpDept] || 'CIVIC WELFARE TRAINING SERVICE';

  const refId = crypto.randomBytes(3).toString('hex').toUpperCase();
  const now = new Date();
  const manilaTime = now.toLocaleTimeString('en-US', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const manilaDate = now.toLocaleDateString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' });
  const uniqueSubject = `Official NSTP Digital ID: ${studentName} (${studentId}) [Ticket #${refId} • ${manilaTime}]`;

  const baseUrl = process.env.APP_URL || `http://localhost:${PORT || 3001}`;
  const pdfSig = crypto.createHmac('sha256', JWT_SECRET).update(String(studentId || '')).digest('hex').slice(0, 32);
  const directPdfDownloadUrl = `${baseUrl}/api/students/${studentId}/download-id-pdf?name=${encodeURIComponent(studentName)}&dept=${encodeURIComponent(nstpDept)}&sec=${encodeURIComponent(section)}&serial=${encodeURIComponent(serialNo)}&sy=${encodeURIComponent(schoolYear)}&sig=${pdfSig}`;
  const directIdViewerUrl = `https://chardddyyy.github.io/nstp-system/#/digital-id?id=${encodeURIComponent(studentId)}&name=${encodeURIComponent(studentName)}&dept=${encodeURIComponent(nstpDept)}&sec=${encodeURIComponent(section)}&serial=${encodeURIComponent(serialNo)}&sy=${encodeURIComponent(schoolYear)}&contact=${encodeURIComponent(emergencyContact)}&phone=${encodeURIComponent(emergencyNumber)}&photo=${encodeURIComponent(photoSrc || '')}&qr=${encodeURIComponent(qrToken)}&download=pdf&print=1`;
  const isLocalHost = !process.env.APP_URL || baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1');
  const primaryButtonUrl = isLocalHost ? directIdViewerUrl : directPdfDownloadUrl;

  // Generate official PDF file buffer for attachment
  let pdfBuffer = null;
  try {
    pdfBuffer = await generateStudentIdPdf({
      studentId,
      name: studentName,
      department: nstpDept,
      section,
      nstp_serial_id: serialNo,
      qr_token: qrToken,
      schoolYear,
      emergencyContact,
      emergencyNumber,
      id_photo_2x2: photoSrc,
      photo: photoSrc
    });
  } catch (pdfErr) {
    console.warn('[DIGITAL ID PDF] Notice generating PDF attachment:', pdfErr.message);
  }

  // HTML Photo Element: Use CID for reliable Gmail rendering without being blocked by Google proxy
  const photoHtml = photoBuffer ? `
    <img src="cid:student_photo_2x2" alt="Student Photo" width="84" height="88" style="width: 84px; height: 88px; object-fit: cover; display: block;" />
  ` : (photoSrc && photoSrc.startsWith('http') ? `
    <img src="${photoSrc}" alt="Student Photo" width="84" height="88" style="width: 84px; height: 88px; object-fit: cover; display: block;" />
  ` : `
    <table role="presentation" width="100%" height="88" cellspacing="0" cellpadding="0">
      <tr>
        <td align="center" valign="middle" style="color: #064e3b; font-size: 8.5px; font-weight: 900; font-family: monospace;">
          2x2 PHOTO
        </td>
      </tr>
    </table>
  `);

  // Official Coordinator E-Signature for CID inline embedding (prefers Database signature)
  let dbSig = null;
  try {
    const [adminRows] = await pool.execute("SELECT signature FROM users WHERE (role = 'admin' OR id = 1) AND signature IS NOT NULL AND TRIM(signature) != '' ORDER BY id ASC LIMIT 1");
    if (adminRows.length > 0 && adminRows[0].signature) {
      dbSig = adminRows[0].signature;
    }
  } catch (_) {}

  const sigFilePath = path.join(__dirname, '..', 'public', 'signature.png');
  const fallbackSigPath = path.join(__dirname, 'public', 'signature.png');
  const targetSigPath = fs.existsSync(sigFilePath) ? sigFilePath : (fs.existsSync(fallbackSigPath) ? fallbackSigPath : null);
  let sigBuffer = null;
  if (dbSig && dbSig.includes('base64,')) {
    try {
      sigBuffer = Buffer.from(dbSig.split('base64,')[1], 'base64');
    } catch (_) {}
  } else if (targetSigPath) {
    sigBuffer = fs.readFileSync(targetSigPath);
  }
  const sigBase64 = dbSig || (sigBuffer ? `data:image/png;base64,${sigBuffer.toString('base64')}` : 'https://chardddyyy.github.io/nstp-system/signature.png');
  const sigImgSrc = sigBuffer ? 'cid:coordinator_signature' : sigBase64;

  const htmlContent = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>CvSU NSTP Official Digital ID Card</title>
  <style>
    @media print {
      body { background: #ffffff !important; padding: 0 !important; }
      .no-print { display: none !important; }
      .id-card-wrapper { box-shadow: none !important; margin: 0 auto !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 24px 12px; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a;">
  
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" align="center" style="max-width: 440px; margin: 0 auto;">
    
    <!-- Dispatch Ticket & Anti-Threading Header -->
    <tr class="no-print">
      <td align="center" style="padding-bottom: 10px;">
        <span style="display: inline-block; background: #e2e8f0; color: #475569; font-size: 11px; font-weight: 700; padding: 4px 14px; border-radius: 20px; font-family: monospace; border: 1px solid #cbd5e1;">
          Ticket #${refId} • Sent: ${manilaDate} at ${manilaTime} PHT
        </span>
      </td>
    </tr>

    <!-- Direct Attached File Notice Banner -->
    <tr class="no-print">
      <td align="center" style="padding-bottom: 20px;">
        <table role="presentation" cellspacing="0" cellpadding="0" style="background: #ecfdf5; border: 1.5px solid #a7f3d0; border-radius: 14px; padding: 12px 24px; max-width: 380px;">
          <tr>
            <td align="center" style="font-size: 13px; font-weight: 700; color: #064e3b; line-height: 1.5;">
              &#128206; <strong>Official Printable ID Card (PDF):</strong><br/>
              <span style="font-size: 11.5px; font-weight: 500; color: #047857;">Your official PDF file is attached at the bottom of this email. Tap or download the attachment directly to save and print.</span>
            </td>
          </tr>
        </table>
      </td>
    </tr>

    <!-- THE OFFICIAL PORTRAIT ID CARD -->
    <tr>
      <td align="center">
        <div class="id-card-wrapper" style="width: 320px; background: #ffffff; border-radius: 18px; border: 2.5px solid #064e3b; overflow: hidden; box-shadow: 0 12px 30px rgba(6, 78, 59, 0.18); text-align: center; box-sizing: border-box;">
          
          <!-- Top Header Bar with Lanyard Slot & CvSU Seal -->
          <div style="background: #064e3b; padding: 8px 12px; border-bottom: 2px solid #fbbf24; position: relative;">
            <!-- Lanyard Slot Cutout -->
            <div style="width: 44px; height: 5px; background: #022c22; border-radius: 4px; border: 1px solid rgba(255,255,255,0.3); margin: 0 auto 6px auto;"></div>
            
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
              <tr>
                <td width="32" valign="middle">
                  <img src="https://chardddyyy.github.io/nstp-system/cvsu.png" alt="CvSU Logo" width="30" height="30" style="display: block; border-radius: 50%; background: #ffffff; padding: 1.5px; box-shadow: 0 2px 6px rgba(0,0,0,0.2);" />
                </td>
                <td valign="middle" align="left" style="padding-left: 8px;">
                  <div style="font-size: 8.5px; font-weight: 900; color: #ffffff; text-transform: uppercase; letter-spacing: 0.3px; line-height: 1.1;">CAVITE STATE UNIVERSITY</div>
                  <div style="font-size: 7.5px; font-weight: 800; color: #fde047; letter-spacing: 0.8px; line-height: 1.1; margin-top: 1.5px;">NAIC CAMPUS • NSTP</div>
                </td>
                <td width="48" valign="middle" align="right">
                  <span style="display: inline-block; background: rgba(0,0,0,0.4); color: #fde047; border: 1px solid #fde047; font-size: 8px; font-weight: 900; padding: 2.5px 7px; border-radius: 5px; text-transform: uppercase;">
                    ${nstpDept}
                  </span>
                </td>
              </tr>
            </table>
          </div>

          <!-- Card Body Content -->
          <div style="padding: 14px 14px 8px 14px; background: #ffffff;">
            
            <!-- 2x2 Photo Box with Emerald & Gold Ring -->
            <div style="width: 84px; height: 88px; margin: 0 auto 8px auto; background: #f8fafc; border-radius: 10px; border: 2px solid #064e3b; box-shadow: 0 0 0 1.5px #fbbf24; overflow: hidden;">
              ${photoHtml}
            </div>

            <!-- Student Name -->
            <div style="font-size: 13px; font-weight: 900; color: #0f172a; text-transform: uppercase; letter-spacing: 0.3px; line-height: 1.2; margin-bottom: 1px;">
              ${studentName}
            </div>
            <div style="font-size: 7.5px; font-weight: 900; color: #047857; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 8px;">
              STUDENT
            </div>

            <!-- Key Info Box (Student No. & Section) -->
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background: #f1f5f9; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: 6px; padding: 6px 8px;">
              <tr>
                <td width="50%" align="left" style="padding: 2px 4px;">
                  <span style="display: block; font-size: 6.5px; font-weight: 800; color: #64748b; text-transform: uppercase;">STUDENT NO.</span>
                  <span style="display: block; font-size: 10.5px; font-weight: 900; color: #0f172a; font-family: monospace;">${studentId}</span>
                </td>
                <td width="50%" align="left" style="padding: 2px 4px; border-left: 1px dashed #cbd5e1;">
                  <span style="display: block; font-size: 6.5px; font-weight: 800; color: #64748b; text-transform: uppercase;">SECTION</span>
                  <span style="display: block; font-size: 10.5px; font-weight: 900; color: #047857; font-family: monospace;">${section}</span>
                </td>
              </tr>
            </table>

            <!-- Matriculation Number Bar -->
            <div style="background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 6px; padding: 4px 6px; margin-bottom: 8px;">
              <span style="display: block; font-size: 6.5px; font-weight: 900; color: #065f46; text-transform: uppercase; letter-spacing: 0.8px;">MATRICULATION NO.</span>
              <span style="display: block; font-size: 9.5px; font-weight: 900; color: #064e3b; font-family: monospace; letter-spacing: 0.5px;">${serialNo}</span>
            </div>

            <!-- Official Attendance QR Code -->
            <div style="margin: 0 auto 4px auto; width: 106px; padding: 4px; background: #ffffff; border: 1.5px solid #064e3b; border-radius: 8px; box-shadow: 0 2px 6px rgba(0,0,0,0.06);">
              <img src="${qrUrl}" alt="Attendance QR Code" width="98" height="98" style="display: block; margin: 0 auto;" />
            </div>
            <div style="font-size: 7px; font-weight: 800; color: #64748b; font-family: monospace; margin-bottom: 8px;">
              ${serialNo}
            </div>

            <!-- Emergency Contact Strip (Blood Type removed) -->
            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 5px 8px; font-size: 8px; color: #334155; text-align: center; margin-bottom: 8px;">
              <span style="font-weight: 800; color: #0f172a;">Emergency Contact:</span> ${emergencyContact} (${emergencyNumber})
            </div>

            <!-- Coordinator Signature Area with CID Signature -->
            <div style="margin-top: 6px; padding-top: 2px;">
              <div style="height: 38px; margin-bottom: -10px; text-align: center;">
                <img src="${sigImgSrc}" alt="Coordinator E-Signature" width="120" height="38" style="display: inline-block; max-height: 38px; width: auto;" />
              </div>
              <div style="width: 140px; border-top: 1px solid #475569; margin: 2px auto 2px auto;"></div>
              <div style="font-size: 8px; font-weight: 900; color: #0f172a; text-transform: uppercase; letter-spacing: 0.5px;">HENRY R. BALANZA</div>
              <div style="font-size: 6.5px; font-weight: 800; color: #047857; text-transform: uppercase;">NSTP CAMPUS COORDINATOR</div>
              <div style="font-size: 6px; color: #64748b;">Cavite State University - Naic</div>
            </div>

          </div>

          <!-- Bottom Footer Ribbon -->
          <div style="background: #022c22; color: #fde047; padding: 5px 10px; font-size: 7.5px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.5px; border-top: 1.5px solid #fbbf24;">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
              <tr>
                <td align="left" style="color: #fde047; font-size: 7px; font-weight: 800;">
                  ${deptFull}
                </td>
                <td align="right" style="color: #fef08a; font-size: 7px; font-weight: 900; font-family: monospace;">
                  AY ${schoolYear}
                </td>
              </tr>
            </table>
          </div>

        </div>
      </td>
    </tr>

    <!-- Official ID & Attendance Guidelines in English (Clean ASCII/HTML without emojis) -->
    <tr class="no-print">
      <td style="padding-top: 20px; text-align: center;">
        <div style="background: #ffffff; border: 1.5px solid #e2e8f0; border-radius: 14px; padding: 16px 18px; font-size: 12px; color: #334155; line-height: 1.6; text-align: left; box-shadow: 0 2px 8px rgba(0,0,0,0.04);">
          <div style="font-size: 12px; font-weight: 900; color: #064e3b; text-transform: uppercase; margin-bottom: 8px; letter-spacing: 0.5px;">
            Official ID &amp; Attendance Guidelines:
          </div>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size: 11.5px; line-height: 1.55; color: #475569;">
            <tr>
              <td width="20" valign="top" style="font-weight: 900; color: #047857;">1.</td>
              <td style="padding-bottom: 6px;"><strong>Print &amp; Laminate:</strong> Print the attached PDF ID file in full color (Standard PVC or Photo Card size) and laminate for protection.</td>
            </tr>
            <tr>
              <td width="20" valign="top" style="font-weight: 900; color: #047857;">2.</td>
              <td style="padding-bottom: 6px;"><strong>Official Attendance:</strong> Present the embedded QR code to your NSTP Instructor or official scanner for attendance recording during all training sessions and community activities.</td>
            </tr>
            <tr>
              <td width="20" valign="top" style="font-weight: 900; color: #047857;">3.</td>
              <td><strong>Campus Policy:</strong> Always carry this official Digital ID card during all scheduled NSTP activities.</td>
            </tr>
          </table>
        </div>
      </td>
    </tr>

  </table>

</body>
</html>
  `;

  const mailOptions = {
    from: `"CvSU NSTP Office" <${emailUser}>`,
    to: deliveryEmail,
    subject: uniqueSubject,
    text: `CvSU Naic NSTP Official Digital ID Card for ${studentName} (${studentId})\nTicket Reference: #${refId}\nDispatched: ${manilaDate} at ${manilaTime} PHT\nTrack: ${nstpDept} (${section})\nSerial: ${serialNo}\nAcademic Year: ${schoolYear}`,
    html: htmlContent,
    headers: {
      'X-Entity-Ref-ID': refId
    },
    attachments: []
  };

  if (pdfBuffer) {
    mailOptions.attachments.push({
      filename: `NSTP_Official_ID_Card_${studentId}.pdf`,
      content: pdfBuffer,
      contentType: 'application/pdf'
    });
  }

  if (photoBuffer) {
    mailOptions.attachments.push({
      filename: `student_photo_${studentId}.jpg`,
      content: photoBuffer,
      cid: 'student_photo_2x2',
      contentType: 'image/jpeg'
    });
  }

  if (sigBuffer) {
    mailOptions.attachments.push({
      filename: 'coordinator_signature.png',
      content: sigBuffer,
      cid: 'coordinator_signature',
      contentType: 'image/png'
    });
  }

  // 1. Prioritize Persistent SMTP Connection Pool for lightning-fast dispatch (<1s)
  if (emailUser && emailPass) {
    const pooledTransporter = getSharedMailTransporter();
    if (pooledTransporter) {
      try {
        const info = await pooledTransporter.sendMail(mailOptions);
        console.log(`[DIGITAL ID EMAIL] Delivered via persistent SMTP pool to ${deliveryEmail} (${info.messageId})`);
        return { sent: true, method: 'pooled-smtp', messageId: info.messageId };
      } catch (poolErr) {
        console.warn('[DIGITAL ID EMAIL] Persistent SMTP pool notice, falling back:', poolErr.message);
      }
    }

    try {
      const t1 = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: emailUser, pass: emailPass },
        connectionTimeout: 8000,
        greetingTimeout: 6000,
        socketTimeout: 8000
      });
      const info = await t1.sendMail(mailOptions);
      console.log(`[DIGITAL ID EMAIL] Delivered via Gmail service with PDF & CID photo to ${deliveryEmail} (${info.messageId})`);
      return { sent: true, method: 'gmail-service', messageId: info.messageId };
    } catch (err1) {
      console.warn('[DIGITAL ID EMAIL] Gmail service warning:', err1.message);

      try {
        const t2 = nodemailer.createTransport({
          host: 'smtp.gmail.com',
          port: 465,
          secure: true,
          auth: { user: emailUser, pass: emailPass },
          tls: { rejectUnauthorized: false },
          connectionTimeout: 12000,
          greetingTimeout: 9000,
          socketTimeout: 12000
        });
        const info2 = await t2.sendMail(mailOptions);
        console.log(`[DIGITAL ID EMAIL] Delivered via SSL 465 to ${deliveryEmail} (${info2.messageId})`);
        return { sent: true, method: 'smtp-465', messageId: info2.messageId };
      } catch (err2) {
        console.warn('[DIGITAL ID EMAIL] SSL 465 fallback notice:', err2.message);
        try {
          const t3 = nodemailer.createTransport({
            host: 'smtp.gmail.com',
            port: 587,
            secure: false,
            auth: { user: emailUser, pass: emailPass },
            tls: { rejectUnauthorized: false },
            connectionTimeout: 12000,
            greetingTimeout: 9000,
            socketTimeout: 12000
          });
          const info3 = await t3.sendMail(mailOptions);
          console.log(`[DIGITAL ID EMAIL] Delivered via Port 587 to ${deliveryEmail} (${info3.messageId})`);
          return { sent: true, method: 'smtp-587', messageId: info3.messageId };
        } catch (err3) {
          console.warn('[DIGITAL ID EMAIL] All direct SMTP transports failed:', err3.message);
        }
      }
    }
  }

  // 2. Fallback to Webhook if SMTP failed or credentials not present
  const webhookUrl = process.env.GMAIL_WEBHOOK_URL || process.env.EMAIL_WEBHOOK_URL || '';
  if (webhookUrl) {
    try {
      const webhookPayload = {
        to: deliveryEmail,
        subject: mailOptions.subject,
        text: mailOptions.text,
        html: mailOptions.html.replace(/cid:coordinator_signature/g, sigBase64),
        attachments: []
      };

      if (pdfBuffer) {
        webhookPayload.attachments.push({
          filename: `NSTP_Official_ID_Card_${studentId}.pdf`,
          base64: pdfBuffer.toString('base64'),
          mimeType: 'application/pdf'
        });
      }

      if (photoBuffer) {
        webhookPayload.attachments.push({
          filename: `student_photo_${studentId}.jpg`,
          base64: photoBuffer.toString('base64'),
          mimeType: 'image/jpeg'
        });
      }

      const hookRes = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(webhookPayload),
        signal: AbortSignal.timeout(12000),
        redirect: 'follow'
      });
      if (hookRes.ok) {
        console.log(`[DIGITAL ID EMAIL] Delivered via Webhook fallback to ${deliveryEmail}`);
        return { sent: true, method: 'https-webhook' };
      }
    } catch (whErr) {
      console.warn('[DIGITAL ID EMAIL] Webhook dispatch notice:', whErr.message);
    }
  }

  return { sent: false, error: 'Email service credentials not configured or unreachable' };
}

// ── Signed / Authenticated Endpoint: Direct Instant PDF Download for Student ID Card ───
const handleDownloadIdPdf = async (req, res) => {
  try {
    const studentId = req.params.id || req.query.id;
    const sig = String(req.query.sig || '');
    const authHeader = req.headers['authorization'] || '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    let authorized = false;
    if (studentId && sig.length === 32) {
      const expectedSig = crypto.createHmac('sha256', JWT_SECRET).update(String(studentId)).digest('hex').slice(0, 32);
      try {
        authorized = crypto.timingSafeEqual(Buffer.from(sig, 'utf8'), Buffer.from(expectedSig, 'utf8'));
      } catch (_) {
        authorized = false;
      }
    }
    if (!authorized && bearerToken) {
      try {
        jwt.verify(bearerToken, JWT_SECRET);
        authorized = true;
      } catch (_) {
        authorized = false;
      }
    }
    if (!authorized) {
      return res.status(401).json({ message: 'Authentication or valid signed download token required' });
    }

    let studentData = null;

    if (studentId) {
      const [rows] = await pool.execute('SELECT * FROM students WHERE studentId = ? OR id = ? LIMIT 1', [studentId, studentId]).catch(() => [[]]);
      if (rows && rows.length > 0) studentData = rows[0];

      if (!studentData) {
        const [enrollRows] = await pool.execute('SELECT * FROM enrollments WHERE studentId = ? OR id = ? LIMIT 1', [studentId, studentId]).catch(() => [[]]);
        if (enrollRows && enrollRows.length > 0) studentData = enrollRows[0];
      }
    }

    if (!studentData) {
      studentData = {
        studentId: studentId || '202410001',
        name: req.query.name || 'STUDENT',
        department: req.query.dept || 'CWTS',
        section: req.query.sec || 'CWTS 1',
        nstp_serial_id: req.query.serial || 'NSTP-CWTS-2024-00001',
        schoolYear: req.query.sy || '2024-2025',
        emergencyContact: req.query.contact || 'Emergency Contact',
        emergencyNumber: req.query.phone || '09000000000',
        id_photo_2x2: req.query.photo || null
      };
    } else {
      studentData.id_photo_2x2 = studentData.id_photo_2x2 || studentData.photo || studentData.registrationPhoto || studentData.registration_photo || null;
      if (!studentData.id_photo_2x2 && (studentData.email || studentId)) {
        const [epRows] = await pool.execute(
          'SELECT id_photo_2x2, registration_photo, photo FROM enrollments WHERE email = ? OR studentId = ? LIMIT 1',
          [studentData.email || '', studentId]
        ).catch(() => [[]]);
        if (epRows && epRows[0]) {
          studentData.id_photo_2x2 = epRows[0].id_photo_2x2 || epRows[0].photo || epRows[0].registration_photo || null;
        }
      }
    }

    const pdfBuffer = await generateStudentIdPdf(studentData);
    const safeId = String(studentData.studentId || studentId || 'student').replace(/[^a-zA-Z0-9_.-]/g, '_');
    const fileName = `NSTP_Official_ID_Card_${safeId}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', pdfBuffer.length);
    res.setHeader('Cache-Control', 'no-cache');
    res.send(pdfBuffer);
  } catch (err) {
    console.error('Download ID PDF Error:', err);
    res.status(500).json({ message: 'Error generating PDF ID card' });
  }
};
app.get('/api/students/:id/download-id-pdf', handleDownloadIdPdf);
app.get('/api/students/download-id-pdf', handleDownloadIdPdf);
app.get('/students/:id/download-id-pdf', handleDownloadIdPdf);
app.get('/students/download-id-pdf', handleDownloadIdPdf);
app.get('/download-id-pdf', handleDownloadIdPdf);


// Forgot Password — generate cryptographically secure OTP and send to registered email
app.post('/api/auth/forgot-password', forgotPasswordLimiter, async (req, res) => {
  await ensurePasswordResetsTable();
  try {
    var email = req.body && req.body.email;
    if (!email || !String(email).trim()) {
      return res.status(400).json({ message: 'Please provide a valid email address.' });
    }

    var cleanEmail = String(email).trim().toLowerCase();
    
    // 1. Search strictly in users table (Instructors and Admins only)
    var [foundUsers] = await pool.execute(
      `SELECT id, name, email, role FROM users 
       WHERE LOWER(TRIM(email)) = ? 
          OR LOWER(TRIM(name)) = ?
       LIMIT 1`,
      [cleanEmail, cleanEmail]
    );

    if (foundUsers.length === 0) {
      // Security: Do not reveal account existence to attackers (user enumeration protection)
      return res.json({
        success: true,
        reused: false,
        cooldownRemaining: 60,
        message: 'If an account matches that email address, a 6-digit verification code has been dispatched. Please check your inbox.'
      });
    }

    var user = foundUsers[0];
    var targetDeliveryEmail = user.email ? user.email.toLowerCase().trim() : cleanEmail;
    // targetDeliveryEmail is the recipient's registered email address (e.g. cvsunaicnstp@gmail.com for admin)

    var now = Date.now();
    var existingReset = inMemoryResetOtps.get(cleanEmail) || inMemoryResetOtps.get(targetDeliveryEmail);

    // If an active unexpired reset code exists, reuse it for code consistency, but ALWAYS dispatch the email so the user receives it
    var otp = (existingReset && existingReset.expiresAt > now && !existingReset.used)
      ? existingReset.otp
      : crypto.randomInt(100000, 1000000).toString();
    var resetRefId = (existingReset && existingReset.ticketId) || crypto.randomBytes(3).toString('hex').toUpperCase();

    // Save in-memory with attempt tracking, sentAt, and ticketId — BEFORE sending email
    var resetRecord = {
      otp: otp,
      ticketId: resetRefId,
      sentAt: Date.now(),
      expiresAt: (existingReset && existingReset.expiresAt > now && !existingReset.used) ? existingReset.expiresAt : Date.now() + 10 * 60 * 1000,
      used: false,
      attempts: 0
    };
    inMemoryResetOtps.set(cleanEmail, resetRecord);
    if (targetDeliveryEmail !== cleanEmail) {
      inMemoryResetOtps.set(targetDeliveryEmail, resetRecord);
    }

    // Also persist in DB if connected
    try {
      await pool.execute(
        'UPDATE password_resets SET used = 1 WHERE (LOWER(TRIM(email)) = ? OR LOWER(TRIM(email)) = ?) AND used = 0',
        [cleanEmail, targetDeliveryEmail]
      );

      await pool.execute(
        'INSERT INTO password_resets (email, otp_code, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))',
        [targetDeliveryEmail, otp]
      );
    } catch (dbInsertErr) {
      console.warn('Could not insert OTP into password_resets table, using in-memory store:', dbInsertErr.message);
    }

    // Fire-and-forget: return response immediately, send email in background
    sendPasswordResetEmail(targetDeliveryEmail, otp, user.name || targetDeliveryEmail, resetRefId).then(function(r) {
      console.log(`[FORGOT PW EMAIL] Delivered to ${targetDeliveryEmail} via ${r.method || 'smtp'} (Ticket #${resetRefId})`);
    }).catch(function(e) {
      console.error(`[FORGOT PW EMAIL ERROR] Failed to deliver to ${targetDeliveryEmail}:`, e.message);
    });

    res.json({
      success: true,
      reused: false,
      ticketId: resetRefId,
      cooldownRemaining: 60,
      message: `A 6-digit verification code has been dispatched to ${targetDeliveryEmail} (Ticket #${resetRefId}). Please check your inbox.`
    });
  } catch (err) {
    console.error('Forgot password error:', err);
    res.status(500).json({ message: err.message || 'Server error processing password reset request.' });
  }
});

// Verify Reset OTP Code — validate OTP before moving to Step 3 with attempt lockout
const handleVerifyOtp = async (req, res) => {
  await ensurePasswordResetsTable();
  try {
    var body = req.body || {};
    var email = body.email;
    var otp_code = body.otp || body.otp_code || body.code;
    if (!email || !otp_code) {
      return res.status(400).json({ message: 'Please provide email and verification code.' });
    }

    var cleanEmail = String(email).trim().toLowerCase();
    var cleanOtp = String(otp_code).trim();
    var isValid = false;

    // Check in-memory record
    var memRecord = inMemoryResetOtps.get(cleanEmail);
    if (memRecord) {
      if (memRecord.used || memRecord.expiresAt <= Date.now()) {
        return res.status(400).json({ message: 'This verification code has expired. Please request a new code.' });
      }

      memRecord.attempts = (memRecord.attempts || 0) + 1;
      if (memRecord.attempts > 5) {
        memRecord.used = true;
        inMemoryResetOtps.delete(cleanEmail);
        try {
          await pool.execute('UPDATE password_resets SET used = 1 WHERE LOWER(TRIM(email)) = ? AND used = 0', [cleanEmail]);
        } catch (_) {}
        return res.status(429).json({ message: 'Too many incorrect verification attempts. For security, this code has been invalidated. Please request a new OTP.' });
      }

      if (memRecord.otp === cleanOtp) {
        isValid = true;
      }
    }

    // Check DB record
    if (!isValid) {
      try {
        var [resets] = await pool.execute(
          `SELECT id, email, otp_code FROM password_resets 
           WHERE LOWER(TRIM(email)) = ? 
           AND otp_code = ? 
           AND used = 0 
           AND (expires_at IS NULL OR expires_at > NOW())
           ORDER BY id DESC LIMIT 1`,
          [cleanEmail, cleanOtp]
        );
        if (resets.length > 0) {
          isValid = true;
        }
      } catch (dbErr) {
        console.warn('Verify reset OTP DB check failed:', dbErr.message);
      }
    }

    if (!isValid) {
      return res.status(400).json({ message: 'Invalid or expired verification code. Please check the 6-digit code sent to your email inbox.' });
    }

    res.json({ success: true, message: 'Verification code verified successfully.' });
  } catch (err) {
    console.error('Verify reset OTP error:', err);
    res.status(500).json({ message: err.message || 'Server error verifying code.' });
  }
};
app.post('/api/auth/verify-reset-otp', verifyOtpLimiter, handleVerifyOtp);
app.post('/api/auth/verify-otp', verifyOtpLimiter, handleVerifyOtp);
// Institutional Strict Password Policy Validator (NIST / OWASP standard)
function validateStrictPassword(password) {
  if (!password || typeof password !== 'string') {
    return { valid: false, message: 'Password is required' };
  }
  const str = String(password).trim();
  if (str.length < 8) {
    return { valid: false, message: 'Strict Policy: Password must be at least 8 characters long.' };
  }
  if (str.length > 128) {
    return { valid: false, message: 'Strict Policy: Password is too long (maximum 128 characters).' };
  }
  if (!/[A-Z]/.test(str)) {
    return { valid: false, message: 'Strict Policy: Password must contain at least one uppercase letter (A-Z).' };
  }
  if (!/[a-z]/.test(str)) {
    return { valid: false, message: 'Strict Policy: Password must contain at least one lowercase letter (a-z).' };
  }
  if (!/[0-9]/.test(str)) {
    return { valid: false, message: 'Strict Policy: Password must contain at least one number (0-9).' };
  }
  if (!/[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(str)) {
    return { valid: false, message: 'Strict Policy: Password must contain at least one special character (!@#$%^&*...).' };
  }
  return { valid: true };
}

// Reset Password — verify OTP and update user password
const handleResetPassword = async (req, res) => {
  await ensurePasswordResetsTable();
  try {
    var body = req.body || {};
    var email = body.email;
    var otp_code = body.otp || body.otp_code || body.code;
    var new_password = body.newPassword || body.new_password || body.password;
    if (!email || !otp_code || !new_password) {
      return res.status(400).json({ message: 'Please provide email, verification code, and new password.' });
    }

    var strictCheck = validateStrictPassword(new_password);
    if (!strictCheck.valid) {
      return res.status(400).json({ message: strictCheck.message });
    }

    var cleanEmail = String(email).trim().toLowerCase();
    var cleanOtp = String(otp_code).trim();
    var isValid = false;

    var memRecord = inMemoryResetOtps.get(cleanEmail);
    if (memRecord && memRecord.otp === cleanOtp && !memRecord.used && memRecord.expiresAt > Date.now()) {
      isValid = true;
      memRecord.used = true;
      inMemoryResetOtps.delete(cleanEmail);
    }

    var dbResetId = null;
    if (!isValid) {
      try {
        var [resets] = await pool.execute(
          `SELECT id, email, otp_code FROM password_resets 
           WHERE LOWER(TRIM(email)) = ? 
           AND otp_code = ? 
           AND used = 0 
           AND (expires_at IS NULL OR expires_at > NOW())
           ORDER BY id DESC LIMIT 1`,
          [cleanEmail, cleanOtp]
        );
        if (resets.length > 0) {
          isValid = true;
          dbResetId = resets[0].id;
        }
      } catch (dbErr) {
        console.warn('Reset password OTP DB check failed:', dbErr.message);
      }
    }

    if (!isValid) {
      return res.status(400).json({ message: 'Invalid or expired verification code. Please enter the 6-digit code sent to your email inbox.' });
    }

    var hashedPassword = await bcrypt.hash(String(new_password).trim(), 12);

    try {
      var [foundUsers] = await pool.execute(
        'SELECT id, email FROM users WHERE LOWER(TRIM(email)) = ? LIMIT 1',
        [cleanEmail]
      );

      if (foundUsers.length > 0) {
        await pool.execute(
          'UPDATE users SET password = ?, current_session_id = NULL, last_active_at = NULL WHERE id = ?',
          [hashedPassword, foundUsers[0].id]
        );
        resetLoginAttempts(foundUsers[0].email);
        resetLoginAttempts(cleanEmail);
      } else {
        await pool.execute(
          `UPDATE users SET password = ?, current_session_id = NULL, last_active_at = NULL 
           WHERE LOWER(TRIM(email)) = ?`,
          [hashedPassword, cleanEmail]
        );
        resetLoginAttempts(cleanEmail);
      }

      if (dbResetId) {
        await pool.execute('UPDATE password_resets SET used = 1 WHERE id = ?', [dbResetId]);
      }
      // Also mark any dangling resets as used
      await pool.execute('UPDATE password_resets SET used = 1 WHERE LOWER(TRIM(email)) = ?', [cleanEmail]).catch(() => {});
    } catch (dbUpdateErr) {
      console.warn('Database update password notice:', dbUpdateErr.message);
    }

    auditLog('password_reset_success', null, `staff_email: ${cleanEmail}`, req.ip);

    res.json({
      success: true,
      message: 'Your password has been successfully reset! You can now sign in with your new password.'
    });
  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ message: err.message || 'Server error resetting password.' });
  }
};
app.post('/api/auth/reset-password', verifyOtpLimiter, handleResetPassword);
app.post('/reset-password', verifyOtpLimiter, handleResetPassword);

// Alias for forgot-password
app.post('/forgot-password', (req, res, next) => {
  req.url = '/api/auth/forgot-password';
  app._router.handle(req, res, next);
});

// ===== USER ROUTES =====

// Get all users
app.get('/api/users', authenticateToken, async (req, res) => {
  try {
    const [users] = await pool.execute(
      'SELECT id, email, name, role, department, avatar, profilePicture, phone, bio, signature, assigned_section, COALESCE(last_active_at, updated_at, created_at) as last_active_at FROM users'
    );
    res.json(users);
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get current user
app.get('/api/users/me', authenticateToken, async (req, res) => {
  await ensureUserColumns().catch(() => {});
  try {
    const [users] = await pool.execute(
      'SELECT id, email, name, role, department, avatar, profilePicture, phone, bio, signature, assigned_section FROM users WHERE id = ?',
      [req.user.id]
    );

    if (users.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json(users[0]);
  } catch (error) {
    console.error('Get user error:', error.message);
    res.status(500).json({ message: 'Server error' });
  }
});

// Create instructor account (admin only)
app.post('/api/users', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Admin access required' });
    }
    const { name, email, password, department, role, avatar, phone, assigned_section, assignedSection } = req.body;
    const assignedRole = role === 'admin' ? 'admin' : 'instructor';
    const cleanPhone = phone ? String(phone).replace(/\D/g, '').slice(0, 15) : null;
    const targetAssignedSection = assignedRole === 'admin' ? 'All' : (assigned_section || assignedSection || 'All').trim();

    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) {
      return res.status(400).json({ message: 'Please enter a valid email address.' });
    }
    const strictCheck = validateStrictPassword(password);
    if (!strictCheck.valid) {
      return res.status(400).json({ message: strictCheck.message });
    }
    if (assignedRole === 'instructor' && !['CWTS', 'LTS', 'ROTC'].includes(department)) {
      return res.status(400).json({ message: 'Department must be CWTS, LTS, or ROTC for instructors.' });
    }
    const [existing] = await pool.execute('SELECT id FROM users WHERE email = ?', [email]);
    if (existing.length > 0) {
      return res.status(409).json({ message: 'An account with this email already exists.' });
    }
    const hashed = await bcrypt.hash(String(password), 12);
    const assignedDept = assignedRole === 'admin' ? null : department;
    const defaultAvatar = assignedRole === 'admin' ? 'avatar-4' : (assignedDept === 'LTS' ? 'avatar-6' : (assignedDept === 'ROTC' ? 'avatar-8' : 'avatar-2'));
    const assignedAvatar = avatar ? sanitizeStr(avatar, 50) : defaultAvatar;
    const [result] = await pool.execute(
      'INSERT INTO users (name, email, password, role, department, avatar, phone, assigned_section) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [name, email, hashed, assignedRole, assignedDept, assignedAvatar, cleanPhone, targetAssignedSection]
    );
    const newUserId = result.insertId;

    // Auto-add to group chat & auto-create 1-on-1 conversations with all existing staff
    try {
      await ensureAllStaffConversations();
      const [grp] = await pool.execute(
        "SELECT id FROM conversations WHERE is_group = TRUE AND group_name = 'All Instructors' LIMIT 1"
      );
      if (grp.length > 0) {
        const groupId = grp[0].id;
        await pool.execute(
          `INSERT INTO messages (conversation_id, sender_id, text, type, created_at)
           VALUES (?, ?, ?, 'system', NOW())`,
          [groupId, newUserId, `${name} joined the group`]
        ).catch(() => {});
      }
    } catch (_) { /* non-fatal */ }

    auditLog(
      'user_created',
      req.user.id,
      JSON.stringify({
        createdUserId: newUserId,
        name: name,
        email: email,
        role: assignedRole,
        department: assignedDept,
        assignedSection: targetAssignedSection,
        createdBy: req.user.name || req.user.email
      }),
      req.ip || 'unknown'
    );

    res.status(201).json({ id: newUserId, name, email, role: assignedRole, department: assignedDept, phone: cleanPhone, assigned_section: targetAssignedSection });
  } catch (error) {
    console.error('Create user error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Delete user account (admin only, cannot delete self or the only remaining admin)
app.delete('/api/users/:id', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Admin access required.' });
    }
    const { id } = req.params;
    if (parseInt(id) === req.user.id) {
      return res.status(400).json({ message: 'You cannot delete your own account while logged in.' });
    }
    const [target] = await pool.execute('SELECT id, role, email, name FROM users WHERE id = ?', [id]);
    if (target.length === 0) return res.status(404).json({ message: 'User not found.' });
    
    // If deleting an admin account, protect against deleting the last admin
    if (target[0].role === 'admin') {
      const [adminCount] = await pool.execute('SELECT COUNT(*) as count FROM users WHERE role = "admin"');
      if ((adminCount[0]?.count || 0) <= 1) {
        return res.status(400).json({ message: 'Cannot delete the only remaining admin account in the system.' });
      }
    }

    // Safely remove or dissociate all referencing child records across relational tables:
    try { await pool.execute('DELETE FROM conversation_participants WHERE user_id = ?', [id]); } catch (e1) { console.warn('Clean conversation_participants warning:', e1.message); }
    try { await pool.execute('DELETE FROM report_comments WHERE user_id = ?', [id]); } catch (e2) { console.warn('Clean report_comments warning:', e2.message); }
    try { await pool.execute('DELETE FROM report_submissions WHERE instructor_id = ?', [id]); } catch (_) {}
    try { await pool.execute('DELETE FROM report_submissions WHERE user_id = ?', [id]); } catch (_) {}
    try { await pool.execute('UPDATE reports SET created_by = NULL WHERE created_by = ?', [id]); } catch (_) {}
    try { await pool.execute('UPDATE enrollments SET reviewed_by = NULL WHERE reviewed_by = ?', [id]); } catch (_) {}
    try { await pool.execute('UPDATE calls SET caller_id = NULL WHERE caller_id = ?', [id]); } catch (_) {}
    try { await pool.execute('UPDATE calls SET receiver_id = NULL WHERE receiver_id = ?', [id]); } catch (_) {}
    // Note: audit_logs are immutable and permanently retain original user_id for forensic integrity
    if (target[0].email) {
      try { await pool.execute('DELETE FROM password_resets WHERE LOWER(TRIM(email)) = ?', [String(target[0].email).trim().toLowerCase()]); } catch (e6) { console.warn('Clean password_resets warning:', e6.message); }
    }

    await pool.execute('DELETE FROM users WHERE id = ?', [id]);
    auditLog(
      'user_account_deleted',
      req.user.id,
      JSON.stringify({
        deletedUserId: id,
        deletedRole: target[0].role,
        deletedEmail: target[0].email,
        deletedName: target[0].name || target[0].email,
        deletedByAdminId: req.user.id
      }),
      req.ip || 'unknown'
    );
    console.log(`[USER DELETED] ${target[0].role.toUpperCase()} ID ${id} (${target[0].email}) successfully removed by Admin ID ${req.user.id}`);
    res.json({ success: true, message: `${target[0].role === 'admin' ? 'Admin' : 'Instructor'} account "${target[0].name || target[0].email}" deleted successfully.` });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({ message: error.message || 'Server error deleting user.' });
  }
});

// Update user profile (supports /api/users/me and /api/users/:id)
async function handleUpdateUser(req, res) {
  try {
    let { id } = req.params;
    
    // Resolve target user ID:
    // Non-admin can only update their own profile (req.user.id)
    // Admin can update their own profile or any target user ID
    let targetUserId = (id === 'me' || !id) ? req.user.id : parseInt(id, 10);
    if (isNaN(targetUserId) || targetUserId <= 0) {
      targetUserId = req.user.id;
    }

    if (req.user.role !== 'admin') {
      targetUserId = req.user.id;
    }

    const { name, email, phone, bio, avatar, profilePicture, signature, role, department, password, assigned_section, assignedSection } = req.body;

    // Validate email format
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) {
      return res.status(400).json({ message: 'Invalid email address' });
    }
    // Cap profile picture at ~10 MB base64 (≈ 13.3 MB string)
    if (profilePicture && String(profilePicture).length > 14_000_000) {
      return res.status(400).json({ message: 'Profile picture too large. Maximum 10 MB.' });
    }
    // Cap signature at ~10 MB base64
    if (signature && String(signature).length > 14_000_000) {
      return res.status(400).json({ message: 'Signature too large. Maximum 10 MB.' });
    }

    // Validate password if updating
    if (password !== undefined && password !== null && String(password).trim() !== '') {
      const strictCheck = validateStrictPassword(password);
      if (!strictCheck.valid) {
        return res.status(400).json({ message: strictCheck.message });
      }
    }

    const [existingUserRows] = await pool.execute('SELECT * FROM users WHERE id = ?', [targetUserId]);
    if (existingUserRows.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }
    const existingUser = existingUserRows[0];

    const targetName = (name !== undefined && name !== null && String(name).trim() !== '') ? sanitizeStr(name, 255) : existingUser.name;
    const targetEmail = (email !== undefined && email !== null && String(email).trim() !== '') ? sanitizeStr(email, 255) : existingUser.email;
    const targetPhone = phone !== undefined ? sanitizeStr(phone, 50) : existingUser.phone;
    const targetBio = bio !== undefined ? sanitizeStr(bio, 500) : existingUser.bio;
    // Only overwrite avatar if explicitly provided and not null/undefined
    const targetAvatar = (avatar !== undefined && avatar !== null && String(avatar).trim() !== '') ? sanitizeStr(avatar, 50) : existingUser.avatar;
    // Only overwrite profilePicture if explicitly provided and not undefined
    const targetProfilePicture = profilePicture !== undefined ? (profilePicture || null) : existingUser.profilePicture;
    // Only overwrite signature if explicitly provided
    const targetSignature = signature !== undefined ? (signature || null) : existingUser.signature;

    if (req.user.role === 'admin' && String(targetUserId) !== String(req.user.id)) {
      const targetRole = role !== undefined ? role : (existingUser.role || 'instructor');
      const targetDept = targetRole === 'admin' ? 'NSTP Office' : (department !== undefined ? department : (existingUser.department || 'CWTS'));
      const targetAssignedSec = targetRole === 'admin' ? 'All' : (assigned_section !== undefined ? assigned_section : (assignedSection !== undefined ? assignedSection : (existingUser.assigned_section || 'All')));

      let updateSql = 'UPDATE users SET name = ?, email = ?, phone = ?, bio = ?, avatar = ?, profilePicture = ?, signature = ?, role = ?, department = ?, assigned_section = ?';
      const params = [
        targetName,
        targetEmail,
        targetPhone,
        targetBio,
        targetAvatar,
        targetProfilePicture,
        targetSignature,
        targetRole,
        targetDept,
        targetAssignedSec
      ];
      if (password && String(password).trim().length >= 8) {
        const hashed = await bcrypt.hash(String(password).trim(), 12);
        updateSql += ', password = ?';
        params.push(hashed);
      }
      updateSql += ' WHERE id = ?';
      params.push(targetUserId);
      await pool.execute(updateSql, params);
    } else {
      let updateSql = 'UPDATE users SET name = ?, email = ?, phone = ?, bio = ?, avatar = ?, profilePicture = ?, signature = ?';
      const params = [
        targetName,
        targetEmail,
        targetPhone,
        targetBio,
        targetAvatar,
        targetProfilePicture,
        targetSignature
      ];
      if (password && String(password).trim().length >= 8) {
        const hashed = await bcrypt.hash(String(password).trim(), 12);
        updateSql += ', password = ?';
        params.push(hashed);
      }
      updateSql += ' WHERE id = ?';
      params.push(targetUserId);
      await pool.execute(updateSql, params);
    }

    const [updatedUsers] = await pool.execute(
      'SELECT id, email, name, role, department, avatar, profilePicture, phone, bio, signature, assigned_section FROM users WHERE id = ?',
      [targetUserId]
    );

    auditLog(
      'user_updated',
      req.user.id,
      JSON.stringify({
        targetUserId: targetUserId,
        name: updatedUsers[0]?.name || targetName,
        email: updatedUsers[0]?.email || targetEmail,
        role: updatedUsers[0]?.role,
        department: updatedUsers[0]?.department,
        assignedSection: updatedUsers[0]?.assigned_section,
        modifiedBy: req.user.name || req.user.email
      }),
      req.ip || 'unknown'
    );

    res.json(updatedUsers[0]);
  } catch (error) {
    console.error('Update user error:', error);
    res.status(500).json({ message: 'Server error' });
  }
}
app.put('/api/users/me', authenticateToken, handleUpdateUser);
app.put('/api/users/:id', authenticateToken, handleUpdateUser);

// Public / system endpoint to retrieve official coordinator info & e-signature
app.get('/api/coordinator/signature', async (req, res) => {
  try {
    await ensureUserColumns().catch(() => {});
    const [adminRows] = await pool.execute(
      "SELECT id, name, email, department, avatar, profilePicture, signature FROM users WHERE role = 'admin' OR id = 1 ORDER BY id ASC LIMIT 1"
    );
    if (adminRows.length > 0) {
      const admin = adminRows[0];
      return res.json({
        id: admin.id,
        name: admin.name || 'HENRY R. BALANZA',
        title: 'NSTP COORDINATOR',
        institution: 'Cavite State University Naic',
        signature: admin.signature || null
      });
    }
    res.json({
      name: 'HENRY R. BALANZA',
      title: 'NSTP COORDINATOR',
      institution: 'Cavite State University Naic',
      signature: null
    });
  } catch (error) {
    console.error('Get coordinator signature error:', error.message);
    res.status(500).json({ message: 'Server error retrieving coordinator signature' });
  }
});

// Change password (own account) or admin reset (any account)
app.put('/api/users/:id/password', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { newPassword, currentPassword } = req.body;

    if (parseInt(id) !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized' });
    }
    const strictCheck = validateStrictPassword(newPassword);
    if (!strictCheck.valid) {
      return res.status(400).json({ message: strictCheck.message });
    }

    const [userRows] = await pool.execute('SELECT id, password FROM users WHERE id = ?', [id]);
    if (!userRows || userRows.length === 0) {
      return res.status(404).json({ message: 'User not found' });
    }

    // Require current password when updating own password (unless admin override)
    if (req.user.role !== 'admin' && parseInt(id) === req.user.id) {
      if (!currentPassword) {
        return res.status(400).json({ message: 'Current password is required to change password' });
      }
      const match = await bcrypt.compare(String(currentPassword), userRows[0].password);
      if (!match) {
        return res.status(400).json({ message: 'Incorrect current password' });
      }
    }

    const hashed = await bcrypt.hash(String(newPassword), 12);
    await pool.execute('UPDATE users SET password = ? WHERE id = ?', [hashed, id]);
    auditLog('password_changed', req.user.id, null, req.ip || 'unknown');
    res.json({ message: 'Password updated successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

function toEnrollmentTitleCase(str) {
  if (!str || typeof str !== 'string') return '';
  return str
    .trim()
    .toLowerCase()
    .replace(/(?:^|[\s,.\-\/()#])([a-zñà-öø-ÿ])/gi, (match) => match.toUpperCase())
    .replace(/\b(ii|iii|iv|vi|vii|viii|ix|x)\b/gi, (roman) => roman.toUpperCase())
    .replace(/\b(jr|sr)\b/gi, (sfx) => sfx.charAt(0).toUpperCase() + sfx.slice(1).toLowerCase());
}

function normalizeStudentCasing(st) {
  if (!st || typeof st !== 'object') return st;

  const lName = toEnrollmentTitleCase(st.lastName || st.last_name || '');
  const fName = toEnrollmentTitleCase(st.firstName || st.first_name || '');
  const mName = toEnrollmentTitleCase(st.middleName || st.middle_name || '');
  const sfx = (st.suffix || '').trim();

  let formattedName = '';
  if (st.name && typeof st.name === 'string') {
    formattedName = toEnrollmentTitleCase(st.name);
  } else if (lName && fName) {
    formattedName = `${lName}, ${fName}${mName ? ' ' + mName : ''}${sfx ? ' ' + sfx : ''}`.trim();
  }

  const street = toEnrollmentTitleCase(st.street || '');
  const municipality = toEnrollmentTitleCase(st.municipality || '');
  const province = toEnrollmentTitleCase(st.province || '');
  let address = toEnrollmentTitleCase(st.address || st.homeAddress || '');
  if (!address && (street || municipality || province)) {
    address = [street, municipality, province].filter(Boolean).join(', ');
  }

  return {
    ...st,
    name: formattedName || st.name,
    fullName: formattedName || st.fullName || st.name,
    student_name: formattedName || st.student_name || st.name,
    lastName: lName || st.lastName,
    firstName: fName || st.firstName,
    middleName: mName || st.middleName,
    suffix: sfx || st.suffix,
    program: String(st.program || st.course || '').toUpperCase(),
    course: String(st.course || st.program || '').toUpperCase(),
    department: String(st.department || st.nstpComponent || '').toUpperCase(),
    nstpComponent: String(st.nstpComponent || st.department || '').toUpperCase(),
    section: String(st.section || '').toUpperCase(),
    nstp_section: String(st.nstp_section || st.section || '').toUpperCase(),
    email: String(st.email || '').trim().toLowerCase(),
    street: street || st.street,
    municipality: municipality || st.municipality,
    province: province || st.province,
    address: address || st.address,
    emergencyContact: toEnrollmentTitleCase(st.emergencyContact || st.emergencyName || ''),
    emergencyName: toEnrollmentTitleCase(st.emergencyName || st.emergencyContact || ''),
    bloodType: String(st.bloodType || st.blood_type || '').toUpperCase(),
    gender: toEnrollmentTitleCase(st.gender || st.sex || ''),
    sex: toEnrollmentTitleCase(st.sex || st.gender || ''),
    civilStatus: toEnrollmentTitleCase(st.civilStatus || st.civil_status || ''),
    citizenship: toEnrollmentTitleCase(st.citizenship || ''),
    religion: toEnrollmentTitleCase(st.religion || ''),
    status: toEnrollmentTitleCase(st.status || 'Active'),
    registeredVoter: toEnrollmentTitleCase(st.registeredVoter || st.registered_voter || st.isVoter || '')
  };
}

// ===== STUDENT ROUTES =====

const handleGetStudents = async (req, res) => {
  try {
    let students;
    if (req.user.role === 'admin') {
      [students] = await pool.execute('SELECT * FROM students ORDER BY created_at DESC');
    } else {
      const [uRows] = await pool.execute('SELECT assigned_section FROM users WHERE id = ?', [req.user.id]).catch(() => [[]]);
      const instructorSection = (uRows[0]?.assigned_section || req.user.assigned_section || 'All').trim();

      [students] = await pool.execute(
        'SELECT * FROM students WHERE department = ? ORDER BY created_at DESC',
        [req.user.department]
      );

      if (instructorSection && instructorSection !== 'All') {
        const assignedSections = instructorSection.split(',').map(s => s.trim().toUpperCase().replace(/[\s_]+/g, '-'));
        students = (students || []).filter(st => {
          const sec = String(st.nstp_section || st.section || '').trim().toUpperCase().replace(/[\s_]+/g, '-');
          return assignedSections.some(a => a === 'ALL' || a === sec);
        });
      }
    }

    // Attach latest grades from student_grades
    const [grades] = await pool.execute('SELECT * FROM student_grades ORDER BY id ASC').catch(() => [[]]);
    const gradesBySid = {};
    const gradesByDbId = {};

    (grades || []).forEach(g => {
      const sid = String(g.studentId || '').trim();
      const dbId = String(g.student_id || '').trim();
      const sem = String(g.semester || '').trim();

      if (sid) {
        if (!gradesBySid[sid]) gradesBySid[sid] = {};
        gradesBySid[sid][sem] = g;
      }
      if (dbId) {
        if (!gradesByDbId[dbId]) gradesByDbId[dbId] = {};
        gradesByDbId[dbId][sem] = g;
      }
    });

    const enriched = (students || []).map(st => {
      const sid = String(st.studentId || '').trim();
      const dbId = String(st.id || '').trim();
      let stGrades = gradesBySid[sid];
      if (!stGrades && dbId && gradesByDbId[dbId]) {
        const sample = gradesByDbId[dbId]['1st Semester'] || gradesByDbId[dbId]['2nd Semester'];
        if (!sample?.studentId || sample.studentId === sid) {
          stGrades = gradesByDbId[dbId];
        }
      }
      stGrades = stGrades || {};

      const g1 = stGrades['1st Semester']?.final_grade || '';
      const g2 = stGrades['2nd Semester']?.final_grade || '';
      const r1 = stGrades['1st Semester']?.remarks || (g1 ? (parseFloat(g1) <= 3.0 ? 'Passed' : g1 === 'INC' ? 'Incomplete' : 'Failed') : '');
      const r2 = stGrades['2nd Semester']?.remarks || (g2 ? (parseFloat(g2) <= 3.0 ? 'Passed' : g2 === 'INC' ? 'Incomplete' : 'Failed') : '');

      const has2ndSem = Boolean(stGrades['2nd Semester'] || g2);
      const is2ndSem = String(st.semester || '').includes('2nd');

      let finalGrade = is2ndSem ? (g2 || g1) : (g2 ? (g2 === '5.00' || g1 === '5.00' ? '5.00' : (g2 === 'INC' || g1 === 'INC' ? 'INC' : g2)) : g1);
      let remarks = is2ndSem ? (r2 || r1) : (g2 ? (r2 === 'Failed' || r1 === 'Failed' ? 'Failed' : (r2 === 'Incomplete' || r1 === 'Incomplete' ? 'Incomplete' : r2)) : r1);

      const studentObj = {
        ...st,
        final_grade_1: g1,
        final_grade_2: g2,
        grade_sem1: g1,
        grade_sem2: g2,
        midterm_grade: stGrades['1st Semester']?.midterm_grade || g1,
        final_grade: finalGrade,
        remarks: remarks || (finalGrade ? (parseFloat(finalGrade) <= 3.0 ? 'Passed' : 'Failed') : ''),
        has_2nd_sem: has2ndSem
      };
      return normalizeStudentCasing(studentObj);
    });

    res.json(enriched);
  } catch (error) {
    console.error('Get students error:', error.message);
    try {
      let fallback;
      if (req.user.role === 'admin') {
        [fallback] = await pool.execute('SELECT * FROM students ORDER BY created_at DESC');
      } else {
        [fallback] = await pool.execute(
          'SELECT * FROM students WHERE department = ? ORDER BY created_at DESC',
          [req.user.department]
        );
      }
      res.json((fallback || []).map(normalizeStudentCasing));
    } catch (e2) {
      res.status(500).json({ message: 'Server error retrieving students' });
    }
  }
};
app.get('/api/students', authenticateToken, handleGetStudents);
app.get('/students', authenticateToken, handleGetStudents);

// CHED Excel export
function buildChedWorkbook(students, info = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'NSTP System';
  const ws = wb.addWorksheet('Enrollment List');

  const semester = info.semester || '1st Semester, Academic Year: 2025-2026';
  const widths = [6, 14, 16, 16, 16, 12, 6, 14, 18, 14, 18, 14, 14, 16, 24];
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));

  // Magic Print Settings: Landscape, A4 (paperSize: 9), Fit to Width 1 page, Custom margins
  ws.pageSetup = {
    paperSize: 9, // A4
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: {
      left: 0.25,
      right: 0.25,
      top: 0.5,
      bottom: 0.5,
      header: 0.3,
      footer: 0.3
    }
  };

  // Row heights — compact title rows so logos don't stretch the sheet
  for (let i = 1; i <= 6; i++) ws.getRow(i).height = 13;

  const centerMid = { horizontal: 'center', vertical: 'middle', wrapText: true };
  const leftMid   = { horizontal: 'left',   vertical: 'middle' };
  const thin = { style: 'thin', color: { argb: 'FF000000' } };
  const border = { top: thin, left: thin, bottom: thin, right: thin };
  const headerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFFFF' } };
  const arialSm = { name: 'Arial', size: 10 };

  // ── Logos — fixed pixel size so they don't fill the whole header ──
  const CHED_LOGO  = path.join(__dirname, 'assets', 'ched-logo.png');
  const BAGONG_LOGO = path.join(__dirname, 'assets', 'bagong-pilipinas-logo.png');
  if (fs.existsSync(CHED_LOGO)) {
    const imgId = wb.addImage({ filename: CHED_LOGO, extension: 'png' });
    ws.addImage(imgId, { tl: { col: 0.2, row: 0.1 }, ext: { width: 68, height: 68 } });
  }
  if (fs.existsSync(BAGONG_LOGO)) {
    const imgId = wb.addImage({ filename: BAGONG_LOGO, extension: 'png' });
    ws.addImage(imgId, { tl: { col: 13.3, row: 0.1 }, ext: { width: 72, height: 67 } });
  }

  // ── Title block rows 1-6, centered across A:O ──
  const titles = [
    { row: 1, text: 'Republic of the Philippines',    bold: false, size: 11 },
    { row: 2, text: 'Office of the President',         bold: false, size: 11 },
    { row: 3, text: 'COMMISSION ON HIGHER EDUCATION',  bold: true,  size: 11 },
    { row: 5, text: semester.startsWith('2nd') ? 'NSTP 2 Enrollment List' : 'NSTP 1 Enrollment List', bold: true, size: 12 },
    { row: 6, text: semester,                           bold: false, size: 11 },
  ];
  titles.forEach(({ row, text, bold, size }) => {
    ws.mergeCells(row, 1, row, 15);
    const cell = ws.getCell(row, 1);
    cell.value = text;
    cell.alignment = centerMid;
    cell.font = { name: 'Arial', size, bold };
  });

  // ── Form fields rows 8-9 with underlined values ──
  // Name of HEI + Address on left (A-H), Region + NSTP Component pushed right (I-O)
  ws.mergeCells('A8:H8'); ws.mergeCells('I8:O8');
  ws.mergeCells('A9:H9'); ws.mergeCells('I9:O9');

  const hei        = info.hei           || 'CAVITE STATE UNIVERSITY NAIC';
  const region     = info.region        || 'IV (CALABARZON)';
  const address    = info.address       || 'Bucana Malaki, Naic, Cavite';
  const components = info.nstpComponents || 'CWTS / LTS / ROTC';

  ws.getCell('A8').value = { richText: [
    { text: 'Name of HEI: ', font: { ...arialSm } },
    { text: hei,             font: { ...arialSm, underline: true } },
  ]};
  ws.getCell('I8').value = { richText: [
    { text: 'Region: ', font: { ...arialSm } },
    { text: region,     font: { ...arialSm, bold: true, underline: true } },
  ]};
  ws.getCell('A9').value = { richText: [
    { text: 'Address: ', font: { ...arialSm } },
    { text: address,     font: { ...arialSm, underline: true } },
  ]};
  ws.getCell('I9').value = { richText: [
    { text: 'NSTP Component: ', font: { ...arialSm } },
    { text: components,         font: { ...arialSm, underline: true } },
  ]};
  ['A8','I8','A9','I9'].forEach(ref => { ws.getCell(ref).alignment = leftMid; });

  // ── Table header rows 11-12 ──
  // Do ALL merges first, then apply styles
  ws.mergeCells('A11:A12'); ws.getCell('A11').value = 'No.';
  ws.mergeCells('B11:B12'); ws.getCell('B11').value = 'Student No.';
  // Student Name only spans Surname / First Name / Middle Name (C-E)
  ws.mergeCells('C11:E11'); ws.getCell('C11').value = 'Student Name';
  // Program, Sex, Birthdate each span both rows (row-merged, single column)
  ws.mergeCells('F11:F12'); ws.getCell('F11').value = 'Program';
  ws.mergeCells('G11:G12'); ws.getCell('G11').value = 'Sex';
  ws.mergeCells('H11:H12'); ws.getCell('H11').value = 'Birthdate';
  // Address group
  ws.mergeCells('I11:M11'); ws.getCell('I11').value = 'Address';
  // Contact Number and E-mail Address are standalone columns (no "Contact" group header)
  ws.mergeCells('N11:N12'); ws.getCell('N11').value = 'Contact Number';
  ws.mergeCells('O11:O12'); ws.getCell('O11').value = 'E-mail Address';

  // Sub-columns (row 12)
  ws.getCell('C12').value = 'Surname';
  ws.getCell('D12').value = 'First Name';
  ws.getCell('E12').value = 'Middle Name';
  ws.mergeCells('I12:J12');  ws.getCell('I12').value = 'Street / Barangay';
  ws.mergeCells('K12:L12');  ws.getCell('K12').value = 'Municipality / City';
  ws.getCell('M12').value = 'Province';

  // Apply styles — iterate only master cells of each merge + standalone cells
  const headerStyle = { alignment: centerMid, font: { name: 'Arial', size: 9, bold: true }, border, fill: headerFill };
  const headerCells = [
    'A11','B11','C11','F11','G11','H11','I11','N11','O11',  // row 11 headers (N/O now row-span)
    'C12','D12','E12','I12','K12','M12',                     // row 12 sub-columns
  ];
  headerCells.forEach(ref => {
    const cell = ws.getCell(ref);
    cell.alignment = headerStyle.alignment;
    cell.font = headerStyle.font;
    cell.border = headerStyle.border;
    cell.fill = headerStyle.fill;
  });

  // Ensure full border around all merged header cells in rows 11 and 12
  for (let c = 1; c <= 15; c++) {
    ws.getCell(11, c).border = border;
    ws.getCell(12, c).border = border;
  }

  // ── Data rows starting at row 13 ──
  let r = 13;
  students.forEach((s, idx) => {
    let surname = s.lastName || '';
    let firstName = s.firstName || '';
    let middleName = s.middleName || '';

    if (!surname && s.name && s.name.includes(',')) {
      const parts = s.name.split(',');
      surname = parts[0].trim();
      const firstParts = (parts[1] || '').trim().split(/\s+/);
      firstName = firstParts[0] || '';
      middleName = firstParts.slice(1).join(' ') || '';
    } else if (!surname && s.name) {
      const nameTokens = s.name.trim().split(/\s+/);
      surname = nameTokens[nameTokens.length - 1] || '';
      firstName = nameTokens.slice(0, -1).join(' ') || '';
    }

    let street = s.street || '';
    let municipality = s.municipality || '';
    let province = s.province || '';

    if (!street && !municipality && (s.address || s.homeAddress)) {
      const fullAddr = s.address || s.homeAddress || '';
      const addrParts = fullAddr.split(',').map(p => p.trim());
      if (addrParts.length >= 3) {
        street = addrParts[0];
        municipality = addrParts[1];
        province = addrParts.slice(2).join(', ');
      } else if (addrParts.length === 2) {
        street = addrParts[0];
        municipality = addrParts[1];
      } else {
        street = fullAddr;
      }
    }

    let birthdate = '';
    if (s.birthDate) {
      const d = new Date(s.birthDate);
      if (!isNaN(d)) birthdate = `${d.getMonth()+1}/${d.getDate()}/${d.getFullYear()}`;
    } else if (s.birthMonth && s.birthDay && s.birthYear) {
      birthdate = `${s.birthMonth}/${s.birthDay}/${s.birthYear}`;
    }

    const rowVals = [
      idx + 1,
      s.studentId      || '',
      surname,
      firstName,
      middleName,
      s.program || s.course || '',
      s.gender  || s.sex    || '',
      birthdate,
      street,
      '',
      municipality,
      '',
      province,
      s.contactNumber  || '',
      s.email          || '',
    ];
    rowVals.forEach((v, i) => {
      const colIdx = i + 1;
      const cell = ws.getCell(r, colIdx);
      cell.value = v;
      cell.font = { name: 'Arial', size: 9 };
      cell.border = border;
      // Center numeric, code, sex, birthdate, and contact numbers; Left-align names and text addresses
      const isCenter = [1, 2, 6, 7, 8, 14].includes(colIdx);
      cell.alignment = { 
        horizontal: isCenter ? 'center' : 'left', 
        vertical: 'middle', 
        wrapText: true 
      };
    });
    ws.mergeCells(r, 9, r, 10);
    ws.mergeCells(r, 11, r, 12);
    // Re-apply border across merged columns so right border is crisp
    for (let c = 1; c <= 15; c++) {
      ws.getCell(r, c).border = border;
    }
    r++;
  });

  return wb;
}

app.get('/api/students/ched-export', authenticateToken, async (req, res) => {
  try {
    // Instructors are forced to their own department; admins may choose any
    const isAdmin = req.user.role === 'admin';
    const dept    = isAdmin ? (req.query.department || 'All') : req.user.department;
    const program = req.query.program || 'All';
    const archiveYear = req.query.archive_year || req.query.batch_year || null;
    const sem     = req.query.sem     || '1st Semester';
    const year    = req.query.year    || (archiveYear ? String(archiveYear) : '2025-2026');
    const semester = archiveYear ? `Batch Archive: ${archiveYear}` : `${sem}, Academic Year: ${year}`;

    let rows = [];

    if (archiveYear) {
      // Fetch archived snapshot from database
      const [archivedRows] = await pool.execute(
        'SELECT data, year FROM archived_years WHERE year = ? OR id = ? LIMIT 1',
        [archiveYear, archiveYear]
      );
      if (archivedRows.length > 0) {
        let archData = archivedRows[0].data;
        if (typeof archData === 'string') {
          try { archData = JSON.parse(archData); } catch (_) { archData = {}; }
        }
        let list = archData?.studentData || archData?.students || [];
        if (dept !== 'All') {
          list = list.filter(s => (s.department || '').toUpperCase() === dept.toUpperCase());
        }
        if (program !== 'All') {
          list = list.filter(s => (s.program || '').toUpperCase() === program.toUpperCase());
        }
        rows = list;
      }
    } else {
      // Build WHERE conditions (active students only)
      const conditions = ['(s.status IS NULL OR s.status = ? OR s.status = ?)'];
      const params = ['Active', 'active'];
      if (dept !== 'All')    { conditions.push('s.department = ?'); params.push(dept); }
      if (program !== 'All') { conditions.push('s.program = ?');    params.push(program); }
      const where = conditions.join(' AND ');

      // Query students directly (no Cartesian join to avoid multiplying rows)
      const [activeRows] = await pool.execute(
        `SELECT s.*
         FROM students s
         WHERE ${where}
         ORDER BY s.name ASC`,
        params
      );
      rows = activeRows;
    }

    const deptLabel    = dept    === 'All' ? 'CWTS / LTS / ROTC' : dept;
    const programLabel = program === 'All' ? '' : ` — ${program}`;
    const info = {
      hei: 'CAVITE STATE UNIVERSITY NAIC',
      region: 'IV (CALABARZON)',
      address: 'Bucana Malaki, Naic, Cavite',
      nstpComponents: `${deptLabel}${programLabel}`,
      semester,
    };

    const wb = buildChedWorkbook(rows, info);
    const fileLabel = [dept === 'All' ? 'All' : dept, program === 'All' ? '' : program].filter(Boolean).join('_');
    const safeYearLabel = (archiveYear || year || '2025-2026').replace(/[^a-zA-Z0-9_-]/g, '_');
    const dateStr = new Date().toISOString().slice(0, 10);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="CHED_NSTP_EnrollmentList_${fileLabel}_${dateStr}.xlsx"`);
    await wb.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('CHED export error:', error);
    res.status(500).json({ message: 'Export failed' });
  }
});

// Add student
app.post('/api/students', authenticateToken, async (req, res) => {
  try {
    const {
      studentId, name, email, department, section, semester, schoolYear, program, year, yearLevel,
      contactNumber, address, gender, sex, birthDate, birthMonth, birthDay, birthYear,
      age, civilStatus, bloodType, height, weight, facebookAccount,
      emergencyName, emergencyContact, emergencyNumber,
      firstName, lastName, middleName, suffix, registeredVoter, isVoter,
      street, municipality, province, registrationPhoto, registration_photo,
      enrollment_type, enrollmentType
    } = req.body;

    // Validate required fields
    if (!studentId || (!name && !lastName) || !department) {
      return res.status(400).json({ message: 'Missing required fields: studentId, name, department' });
    }
    if (!['CWTS', 'LTS', 'ROTC'].includes(department)) {
      return res.status(400).json({ message: 'Invalid department. Must be CWTS, LTS, or ROTC.' });
    }
    if (req.user.role === 'instructor' && department !== req.user.department) {
      return res.status(403).json({ message: `Instructors can only add students to their assigned department (${req.user.department})` });
    }
    if (!/^\d{9}$/.test(sanitizeStr(studentId, 20))) {
      return res.status(400).json({ message: 'Student ID must be exactly 9 digits.' });
    }

    const n = (v) => (v === undefined || v === null || v === '') ? null : v;
    let safeBirthDate = n(birthDate);
    if (!safeBirthDate && n(birthMonth) && n(birthDay) && n(birthYear)) {
      const m = parseInt(birthMonth, 10);
      const d = parseInt(birthDay, 10);
      const y = parseInt(birthYear, 10);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= 2100) {
        safeBirthDate = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }

    const finalSuffix = n(suffix);
    const finalName = name || `${lastName || ''}, ${firstName || ''} ${middleName || ''}${finalSuffix ? ' ' + finalSuffix : ''}`.replace(/\s+/g, ' ').trim();
    const finalGender = n(gender) || n(sex);
    const finalYear = n(yearLevel) || n(year) || '1st Year';
    let finalSection = n(section) || '1-A';
    const yrMatch = String(finalYear).match(/\d+/);
    const yrNum = yrMatch ? yrMatch[0] : '1';
    if (finalSection) {
      const cleanSec = String(finalSection).replace(/SECTION|SEC|\s/gi, '').trim().toUpperCase();
      if (/^[A-Z]$/.test(cleanSec)) {
        finalSection = `${yrNum}-${cleanSec}`;
      } else if (/^[1-4]-?[A-Z]$/.test(cleanSec)) {
        finalSection = `${cleanSec[0]}-${cleanSec.slice(-1)}`;
      }
    }
    const finalEmergency = n(emergencyContact) || n(emergencyName);
    const finalVoter = n(registeredVoter) || n(isVoter) || 'No';
    const finalIdPhoto = n(req.body.id_photo_2x2) || n(req.body.idPhoto2x2) || n(req.body.photo) || n(req.body.profilePicture);
    const finalRegPhoto = n(registrationPhoto) || n(registration_photo) || null;
    const resolved2x2 = finalIdPhoto || null;
    const finalNstpSection = n(req.body.nstp_section) || n(req.body.nstpSection) || null;

    if (finalNstpSection && department) {
      const deptUpper = String(department).toUpperCase().trim();
      const secUpper = String(finalNstpSection).toUpperCase().trim();
      if (['ROTC', 'CWTS', 'LTS'].includes(deptUpper) && !secUpper.startsWith(deptUpper)) {
        return res.status(400).json({
          message: `Invalid NSTP section "${finalNstpSection}" for ${deptUpper} program. Only ${deptUpper} sections are allowed.`
        });
      }
    }

    const finalEnrollmentType = (n(enrollment_type) || n(enrollmentType) || 'Regular').trim();

    const [result] = await pool.execute(
      `INSERT INTO students (
        studentId, name, email, department, enrollment_type, section, nstp_section, semester, schoolYear, program, year,
        contactNumber, address, gender, birthDate, birthMonth, birthDay, birthYear,
        age, civilStatus, bloodType, height, weight, facebookAccount,
        emergencyContact, emergencyNumber,
        firstName, lastName, middleName, suffix, registeredVoter,
        street, municipality, province, registrationPhoto, registration_photo, photo, id_photo_2x2
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        studentId, finalName, n(email), department, finalEnrollmentType, finalSection, finalNstpSection, n(semester), n(schoolYear), n(program), finalYear,
        n(contactNumber), n(address), finalGender, safeBirthDate, n(birthMonth), n(birthDay), n(birthYear),
        n(age), n(civilStatus), n(bloodType), n(height), n(weight), n(facebookAccount),
        finalEmergency, n(emergencyNumber),
        n(firstName), n(lastName), n(middleName), finalSuffix, finalVoter,
        n(street), n(municipality), n(province), finalRegPhoto, finalRegPhoto, resolved2x2, resolved2x2
      ]
    );

    // Generate and assign guaranteed unique NSTP Matriculation Number: NSTP-[TRACK]-[YEAR]-[00001]
    const currentYear = new Date().getFullYear();
    const dept = (department || 'CWTS').toUpperCase();
    const matriculationNumber = await getGuaranteedUniqueSerialId(dept, currentYear, result.insertId);
    const token = `NSTP-${studentId}-${matriculationNumber}`;

    await pool.execute(
      'UPDATE students SET nstp_serial_id = COALESCE(nstp_serial_id, ?), qr_token = COALESCE(qr_token, ?), id_issued_at = NOW() WHERE id = ?',
      [matriculationNumber, token, result.insertId]
    ).catch(() => {});

    const [students] = await pool.execute('SELECT * FROM students WHERE id = ?', [result.insertId]);
    auditLog(
      'student_created',
      req.user?.id || 1,
      JSON.stringify({
        studentId: studentId,
        name: finalName,
        department: dept,
        section: finalSection,
        serialNumber: matriculationNumber,
        registeredBy: req.user?.name || req.user?.email || 'Admin'
      }),
      req.ip || 'unknown'
    );
    res.status(201).json(students[0]);
  } catch (error) {
    console.error('Add student error:', error);
    if (error.code === 'ER_DUP_ENTRY' || (error.message && error.message.includes('Duplicate'))) {
      return res.status(400).json({ message: 'Student ID already exists. Please use a different Student ID.' });
    }
    res.status(500).json({ message: 'Server error' });
  }
});

// Update student — admins can update any student; instructors can only update their department's students
app.put('/api/students/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    
    // First, find the student to ensure they exist and retrieve all existing fields
    const [existing] = await pool.execute('SELECT * FROM students WHERE id = ? OR studentId = ? LIMIT 1', [id, id]);
    if (!existing || existing.length === 0) {
      return res.status(404).json({ message: 'Student not found' });
    }
    const current = existing[0];

    // Instructors: verify the target student belongs to their department
    if (req.user.role !== 'admin') {
      if (current.department !== req.user.department) {
        return res.status(403).json({ message: 'You can only edit students in your department' });
      }
      if (req.body.department && req.body.department !== req.user.department) {
        return res.status(403).json({ message: 'You cannot change a student\'s department' });
      }
    }

    const n = (v, fallback = null) => (v === undefined || v === null || v === '') ? fallback : v;

    const finalStudentId = n(req.body.studentId, current.studentId);
    const finalName = n(req.body.name, current.name);
    const finalDept = n(req.body.department, current.department);
    const finalEmail = n(req.body.email, current.email);
    const finalSemester = n(req.body.semester, current.semester);
    const finalSchoolYear = n(req.body.schoolYear, current.schoolYear);
    const finalProgram = n(req.body.program, current.program);
    const finalYear = n(req.body.yearLevel, n(req.body.year, current.year)) || '1st Year';
    
    // School Section: format as Year-Section (e.g. 1-A)
    let finalSection = n(req.body.section, current.section) || '1-A';
    const yrMatch = String(finalYear).match(/\d+/);
    const yrNum = yrMatch ? yrMatch[0] : '1';
    if (finalSection) {
      const cleanSec = String(finalSection).replace(/SECTION|SEC|\s/gi, '').trim().toUpperCase();
      if (/^[A-Z]$/.test(cleanSec)) {
        finalSection = `${yrNum}-${cleanSec}`;
      } else if (/^[1-4]-?[A-Z]$/.test(cleanSec)) {
        finalSection = `${cleanSec[0]}-${cleanSec.slice(-1)}`;
      }
    }
    const finalContact = n(req.body.contactNumber, current.contactNumber);
    const finalAddress = n(req.body.address, current.address);
    const finalGender = n(req.body.gender, n(req.body.sex, current.gender));

    let safeBirthDate = n(req.body.birthDate, current.birthDate);
    const bm = n(req.body.birthMonth, current.birthMonth);
    const bd = n(req.body.birthDay, current.birthDay);
    const by = n(req.body.birthYear, current.birthYear);
    if ((!safeBirthDate || safeBirthDate === '') && bm && bd && by) {
      const m = parseInt(bm, 10);
      const d = parseInt(bd, 10);
      const y = parseInt(by, 10);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= 2100) {
        safeBirthDate = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }

    const finalAge = n(req.body.age, current.age);
    const finalCivilStatus = n(req.body.civilStatus, current.civilStatus);
    const finalBloodType = n(req.body.bloodType, current.bloodType);
    const finalHeight = n(req.body.height, current.height);
    const finalWeight = n(req.body.weight, current.weight);
    const finalFacebook = n(req.body.facebookAccount, current.facebookAccount);
    const finalEmergency = n(req.body.emergencyContact, n(req.body.emergencyName, current.emergencyContact));
    const finalEmergencyNumber = n(req.body.emergencyNumber, current.emergencyNumber);
    const finalFirstName = n(req.body.firstName, current.firstName);
    const finalLastName = n(req.body.lastName, current.lastName);
    const finalMiddleName = n(req.body.middleName, current.middleName);
    const finalSuffix = n(req.body.suffix, current.suffix);
    const finalVoter = n(req.body.registeredVoter, n(req.body.isVoter, current.registeredVoter || 'No'));
    const finalStreet = n(req.body.street, current.street);
    const finalMunicipality = n(req.body.municipality, current.municipality);
    const finalProvince = n(req.body.province, current.province);

    // Fetch enrollment record if existing in case current.registrationPhoto is missing
    let fallbackReg = null;
    let fallback2x2 = null;
    try {
      const [enrollmentRows] = await pool.execute(
        'SELECT registrationPhoto, registration_photo, reg_form, id_photo_2x2, idPhoto2x2, photo FROM enrollments WHERE studentId = ? OR student_id = ? LIMIT 1',
        [current.studentId, current.studentId]
      );
      if (enrollmentRows && enrollmentRows.length > 0) {
        const er = enrollmentRows[0];
        fallbackReg = er.registrationPhoto || er.registration_photo || er.reg_form || null;
        fallback2x2 = er.id_photo_2x2 || er.idPhoto2x2 || er.photo || null;
      }
    } catch (_) {}

    // 2x2 Photo: Editable by admin / instructor
    const new2x2 = n(req.body.id_photo_2x2) || n(req.body.idPhoto2x2) || n(req.body.photo) || n(req.body.profilePicture);
    const finalPhoto = new2x2 !== null ? new2x2 : (current.id_photo_2x2 || current.photo || fallback2x2 || null);

    // Registration Form (COR/COE): STRICTLY IMMUTABLE - Always preserved from student's original enrollment proof if any
    let finalRegPhoto = fallbackReg || current.registrationPhoto || current.registration_photo || current.reg_form || null;
    if (finalRegPhoto && (finalRegPhoto === current.photo || finalRegPhoto === current.id_photo_2x2)) {
      finalRegPhoto = fallbackReg || null;
    }
    const finalNstpSection = n(req.body.nstp_section, n(req.body.nstpSection, current.nstp_section));

    if (finalNstpSection && finalDept) {
      const deptUpper = String(finalDept).toUpperCase().trim();
      const secUpper = String(finalNstpSection).toUpperCase().trim();
      if (['ROTC', 'CWTS', 'LTS'].includes(deptUpper) && !secUpper.startsWith(deptUpper)) {
        return res.status(400).json({
          message: `Invalid NSTP section "${finalNstpSection}" for ${deptUpper} program. Only ${deptUpper} sections are allowed.`
        });
      }
    }

    // Synchronize nstp_serial_id and qr_token if department changed or if serial ID has mismatched track prefix, guaranteeing 100% uniqueness
    let finalSerialId = current.nstp_serial_id;
    let finalQrToken = current.qr_token;
    if (finalDept) {
      const deptUpper = String(finalDept).toUpperCase().trim();
      const currentYear = new Date().getFullYear();
      if (finalSerialId && !finalSerialId.includes(`-${deptUpper}-`)) {
        const match = finalSerialId.match(/-(\d+)$/);
        const prevNum = match ? parseInt(match[1], 10) : null;
        finalSerialId = await getGuaranteedUniqueSerialId(deptUpper, currentYear, current.id, prevNum);
        finalQrToken = `NSTP-${finalStudentId}-${finalSerialId}`;
      } else if (!finalSerialId) {
        finalSerialId = await getGuaranteedUniqueSerialId(deptUpper, currentYear, current.id);
        finalQrToken = `NSTP-${finalStudentId}-${finalSerialId}`;
      } else {
        const [collision] = await pool.execute(
          'SELECT id FROM students WHERE nstp_serial_id = ? AND id != ? LIMIT 1',
          [finalSerialId, current.id]
        ).catch(() => [[]]);
        if (collision && collision.length > 0) {
          finalSerialId = await getGuaranteedUniqueSerialId(deptUpper, currentYear, current.id);
          finalQrToken = `NSTP-${finalStudentId}-${finalSerialId}`;
        }
      }
    }

    const finalEnrollmentType = n(req.body.enrollment_type, n(req.body.enrollmentType, current.enrollment_type || 'Regular'));

    await pool.execute(
      `UPDATE students SET
         studentId = ?, name = ?, email = ?, department = ?, enrollment_type = ?, section = ?, nstp_section = ?, semester = ?, schoolYear = ?,
         program = ?, year = ?, contactNumber = ?, address = ?, gender = ?, birthDate = ?,
         birthMonth = ?, birthDay = ?, birthYear = ?, age = ?, civilStatus = ?, bloodType = ?,
         height = ?, weight = ?, facebookAccount = ?, emergencyContact = ?, emergencyNumber = ?,
         firstName = ?, lastName = ?, middleName = ?, suffix = ?, registeredVoter = ?,
         street = ?, municipality = ?, province = ?, registrationPhoto = ?, registration_photo = ?,
         photo = ?, id_photo_2x2 = ?, nstp_serial_id = ?, qr_token = ?
       WHERE id = ? OR studentId = ?`,
      [
        finalStudentId, finalName, finalEmail, finalDept, finalEnrollmentType, finalSection, finalNstpSection, finalSemester, finalSchoolYear,
        finalProgram, finalYear, finalContact, finalAddress, finalGender, safeBirthDate,
        bm, bd, by, finalAge, finalCivilStatus, finalBloodType,
        finalHeight, finalWeight, finalFacebook, finalEmergency, finalEmergencyNumber,
        finalFirstName, finalLastName, finalMiddleName, finalSuffix, finalVoter,
        finalStreet, finalMunicipality, finalProvince, finalRegPhoto, finalRegPhoto,
        finalPhoto, finalPhoto, finalSerialId, finalQrToken,
        current.id, String(finalStudentId)
      ]
    );

    await pool.execute(
      'UPDATE enrollments SET department = ?, nstp_serial_id = ?, qr_token = ? WHERE studentId = ?',
      [finalDept, finalSerialId, finalQrToken, String(finalStudentId)]
    ).catch(() => {});

    const [updatedRows] = await pool.execute('SELECT * FROM students WHERE id = ? LIMIT 1', [current.id]);
    
    auditLog(
      'student_updated',
      req.user.id,
      JSON.stringify({
        studentId: finalStudentId,
        name: finalName,
        department: finalDept,
        section: finalSection,
        nstp_section: finalNstpSection,
        program: finalProgram,
        modifiedBy: req.user.name || req.user.email,
        role: req.user.role
      }),
      req.ip || 'unknown'
    );
    res.json(updatedRows[0] || { success: true, ...req.body });
  } catch (error) {
    console.error('Update student error:', error);
    if (error.code === 'ER_DUP_ENTRY' || (error.message && error.message.includes('Duplicate'))) {
      return res.status(400).json({ message: 'Student ID already exists. Please use a different Student ID.' });
    }
    res.status(500).json({ message: 'Server error: ' + (error.message || 'Unable to update student') });
  }
});

// Restore student COR/COE documents from original enrollment records (admin only)
app.post('/api/students/restore-cor', authenticateToken, requireAdmin, async (req, res) => {
  try {
    await restoreCorFromEnrollments();
    const [students] = await pool.execute('SELECT * FROM students ORDER BY created_at DESC');
    res.json({ success: true, message: 'Student documents successfully restored and synced from enrollments!', students });
  } catch (error) {
    console.error('Restore COR error:', error);
    res.status(500).json({ message: 'Failed to restore student documents: ' + error.message });
  }
});

// Delete student
app.delete('/api/students/:id', authenticateToken, async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ message: 'Admin access required' });
  }
  try {
    const { id } = req.params;
    const [rows] = await pool.execute('SELECT * FROM students WHERE id = ?', [id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Student not found' });

    const s = rows[0];
    const snapshot = JSON.stringify({
      studentId: s.studentId, name: s.name, department: s.department,
      email: s.email, program: s.program, section: s.section, year: s.year,
      nstp_section: s.nstp_section, nstp_serial_id: s.nstp_serial_id,
      contactNumber: s.contactNumber, address: s.address, gender: s.gender,
      birthDate: s.birthDate, age: s.age, civilStatus: s.civilStatus,
      emergencyContact: s.emergencyContact, emergencyNumber: s.emergencyNumber,
      status: s.status, created_at: s.created_at,
      deletedBy: req.user.name || req.user.email,
      deletedByAdminId: req.user.id
    });
    await pool.execute('DELETE FROM students WHERE id = ?', [id]);
    if (s.studentId) {
      try {
        await pool.execute('DELETE FROM attendance_records WHERE student_id = ?', [s.studentId]);
      } catch (_) {}
    }
    auditLog('student_deleted', req.user.id, snapshot, req.ip || 'unknown');
    res.json({ message: 'Student deleted successfully' });
  } catch (error) {
    console.error('Delete student error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Drop student (Official or Unofficial)
const handleDropStudent = async (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'instructor') {
    return res.status(403).json({ message: 'Unauthorized' });
  }
  try {
    const { id } = req.params;
    let { drop_type, drop_reason } = req.body;

    const normalizedType = String(drop_type || '').toLowerCase().includes('unofficial')
      ? 'Unofficial Drop'
      : 'Official Drop';
    const reasonText = (drop_reason || '').trim();
    const droppedBy = req.user.name || req.user.email || 'Admin';

    const [rows] = await pool.execute('SELECT * FROM students WHERE id = ?', [id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Student not found' });
    const s = rows[0];

    if (req.user.role !== 'admin' && s.department !== req.user.department) {
      return res.status(403).json({ message: 'Instructors can only drop students within their assigned department' });
    }

    await pool.execute(
      `UPDATE students 
       SET status = 'Dropped', drop_type = ?, drop_reason = ?, dropped_at = NOW(), dropped_by = ? 
       WHERE id = ?`,
      [normalizedType, reasonText, droppedBy, id]
    );

    try {
      if (s.studentId) {
        await pool.execute(
          `UPDATE enrollments 
           SET status = 'Dropped', drop_type = ?, drop_reason = ?, dropped_at = NOW(), dropped_by = ? 
           WHERE studentId = ?`,
          [normalizedType, reasonText, droppedBy, s.studentId]
        );
      }
    } catch (syncErr) {
      console.warn('Failed to sync drop to enrollments:', syncErr.message);
    }

    auditLog('student_dropped', req.user.id, JSON.stringify({
      studentId: s.studentId,
      name: s.name,
      department: s.department,
      drop_type: normalizedType,
      drop_reason: reasonText,
      dropped_by: droppedBy
    }), req.ip || 'unknown');

    res.json({
      success: true,
      message: `Student marked as ${normalizedType}`,
      student: {
        id: s.id,
        studentId: s.studentId,
        name: s.name,
        status: 'Dropped',
        drop_type: normalizedType,
        drop_reason: reasonText,
        dropped_by: droppedBy
      }
    });
  } catch (error) {
    console.error('Drop student error:', error);
    res.status(500).json({ message: 'Server error while dropping student: ' + error.message });
  }
};
app.post('/api/students/:id/drop', authenticateToken, handleDropStudent);
app.post('/students/:id/drop', authenticateToken, handleDropStudent);

// Restore dropped student back to Active
const handleRestoreDroppedStudent = async (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'instructor') {
    return res.status(403).json({ message: 'Unauthorized' });
  }
  try {
    const { id } = req.params;
    const [rows] = await pool.execute('SELECT * FROM students WHERE id = ?', [id]);
    if (rows.length === 0) return res.status(404).json({ message: 'Student not found' });
    const s = rows[0];

    if (req.user.role !== 'admin' && s.department !== req.user.department) {
      return res.status(403).json({ message: 'Instructors can only restore students within their assigned department' });
    }

    await pool.execute(
      `UPDATE students 
       SET status = 'Active', drop_type = NULL, drop_reason = NULL, dropped_at = NULL, dropped_by = NULL 
       WHERE id = ?`,
      [id]
    );

    try {
      if (s.studentId) {
        await pool.execute(
          `UPDATE enrollments 
           SET status = 'Active', drop_type = NULL, drop_reason = NULL, dropped_at = NULL, dropped_by = NULL 
           WHERE studentId = ?`,
          [s.studentId]
        );
      }
    } catch (_) {}

    auditLog('student_drop_restored', req.user.id, JSON.stringify({
      studentId: s.studentId,
      name: s.name,
      restored_by: req.user.name || req.user.email
    }), req.ip || 'unknown');

    res.json({
      success: true,
      message: 'Student restored to Active status',
      student: { id: s.id, studentId: s.studentId, status: 'Active' }
    });
  } catch (error) {
    console.error('Restore dropped student error:', error);
    res.status(500).json({ message: 'Server error while restoring student: ' + error.message });
  }
};
app.post('/api/students/:id/restore-drop', authenticateToken, handleRestoreDroppedStudent);
app.post('/students/:id/restore-drop', authenticateToken, handleRestoreDroppedStudent);

// ── Batch Assign NSTP Section (Admin Only or Instructor for their track) ─────
const handleBatchAssignSection = async (req, res) => {
  try {
    const { studentIds, nstp_section } = req.body;
    if (!Array.isArray(studentIds) || studentIds.length === 0) {
      return res.status(400).json({ message: 'studentIds must be a non-empty array' });
    }
    const cleanSection = (nstp_section || '').trim();
    if (!cleanSection) {
      return res.status(400).json({ message: 'NSTP section is required' });
    }

    const batchTrack = cleanSection.split(' ')[0].toUpperCase();
    if (['ROTC', 'CWTS', 'LTS'].includes(batchTrack)) {
      const placeholdersCheck = studentIds.map(() => '?').join(',');
      const [mismatched] = await pool.query(
        `SELECT id, studentId, department FROM students WHERE (id IN (${placeholdersCheck}) OR studentId IN (${placeholdersCheck})) AND UPPER(department) != ?`,
        [...studentIds, ...studentIds.map(String), batchTrack]
      );
      if (mismatched && mismatched.length > 0) {
        return res.status(400).json({
          message: `Cannot assign section "${cleanSection}" to students in other programs. Found ${mismatched.length} student(s) enrolled under another track.`
        });
      }
    }

    const placeholders = studentIds.map(() => '?').join(',');
    let query = `UPDATE students SET nstp_section = ? WHERE id IN (${placeholders}) OR studentId IN (${placeholders})`;
    let params = [cleanSection, ...studentIds, ...studentIds.map(String)];

    if (req.user.role !== 'admin') {
      query += ' AND department = ?';
      params.push(req.user.department);
    }

    const [result] = await pool.query(query, params);
    
    try {
      await pool.query(
        `UPDATE enrollments e JOIN students s ON (e.studentId = s.studentId OR (e.student_name = s.name AND e.department = s.department)) SET e.nstp_section = ? WHERE s.id IN (${placeholders}) OR s.studentId IN (${placeholders})`,
        [cleanSection, ...studentIds, ...studentIds.map(String)]
      );
    } catch (enrollErr) {
      console.warn('[BATCH SECTION] Error syncing enrollments table:', enrollErr.message);
    }
    res.json({ success: true, count: result.affectedRows, nstp_section: cleanSection });
  } catch (error) {
    console.error('Batch assign NSTP section error:', error);
    res.status(500).json({ message: 'Failed to batch assign NSTP section' });
  }
};
app.post('/api/students/batch-assign-section', authenticateToken, handleBatchAssignSection);
app.post('/students/batch-assign-section', authenticateToken, handleBatchAssignSection);

// ── Student Grades Management Endpoints ─────────────────────────────────────

// GET /api/grades & /grades — Retrieve student grades with optional filters
const handleGetGrades = async (req, res) => {
  try {
    const { semester, schoolYear, school_year, department, nstpSection, nstp_section } = req.query;
    const sy = schoolYear || school_year;
    const sec = nstpSection || nstp_section;

    let query = `
      SELECT g.*, 
             COALESCE(g.student_name, s.name) AS student_name, 
             s.firstName, s.lastName, s.middleName, s.program, s.year, 
             s.section AS school_section, 
             COALESCE(s.department, g.department) AS student_dept
      FROM student_grades g
      LEFT JOIN students s ON (g.studentId = s.studentId OR (g.student_id > 0 AND g.student_id = s.id))
      WHERE 1=1
    `;
    const params = [];

    if (req.user.role !== 'admin') {
      const [uRows] = await pool.execute('SELECT assigned_section FROM users WHERE id = ?', [req.user.id]).catch(() => [[]]);
      const instructorSection = (uRows[0]?.assigned_section || req.user.assigned_section || 'All').trim();

      query += ' AND (UPPER(g.department) = UPPER(?) OR UPPER(COALESCE(s.department, g.department)) = UPPER(?))';
      params.push(req.user.department, req.user.department);

      if (instructorSection && instructorSection !== 'All') {
        const assignedSections = instructorSection.split(',').map(s => s.trim().toUpperCase());
        query += ' AND (';
        query += assignedSections.map(() => '(UPPER(REPLACE(REPLACE(COALESCE(g.nstp_section, ""), " ", "-"), "_", "-")) = ? OR UPPER(REPLACE(REPLACE(COALESCE(s.nstp_section, ""), " ", "-"), "_", "-")) = ?)').join(' OR ');
        query += ')';
        assignedSections.forEach(a => {
          const normA = a.replace(/[\s_]+/g, '-');
          params.push(normA, normA);
        });
      }
    } else if (department && department !== 'All') {
      query += ' AND (UPPER(g.department) = UPPER(?) OR UPPER(COALESCE(s.department, g.department)) = UPPER(?))';
      params.push(department, department);
    }

    if (semester && semester !== 'All') {
      query += ' AND g.semester = ?';
      params.push(semester);
    }

    if (sy && sy !== 'All') {
      query += ' AND g.school_year = ?';
      params.push(sy);
    }

    if (sec && sec !== 'All') {
      query += ' AND (g.nstp_section = ? OR s.nstp_section = ?)';
      params.push(sec, sec);
    }

    query += ' ORDER BY g.school_year DESC, g.updated_at DESC, s.lastName ASC, s.firstName ASC';

    const [rows] = await pool.execute(query, params);
    res.json(rows);
  } catch (error) {
    console.error('Get grades error:', error);
    res.status(500).json({ message: 'Failed to retrieve grades' });
  }
};
app.get('/api/grades', authenticateToken, handleGetGrades);
app.get('/grades', authenticateToken, handleGetGrades);

// POST /api/grades/batch & /grades/batch — Batch save or update student semester grades
const handleBatchSaveGrades = async (req, res) => {
  try {
    const { grades } = req.body;
    if (!Array.isArray(grades) || grades.length === 0) {
      return res.status(400).json({ message: 'grades array is required' });
    }

    const instructorId = req.user.id;
    const instructorName = req.user.name || 'Instructor';

    let savedCount = 0;
    for (const g of grades) {
      const studentId = g.studentId || g.student_id_val || (g.student_id ? String(g.student_id) : '');
      const dbStudentId = g.student_id || g.id || 0;
      const dept = g.department || (req.user.role !== 'admin' ? req.user.department : 'CWTS');
      const semester = g.semester || '1st Semester';
      const schoolYear = g.school_year || g.schoolYear || '2025-2026';
      const nstpSection = g.nstp_section || g.nstpSection || null;
      const midtermGrade = g.midterm_grade !== undefined ? (g.midterm_grade ? String(g.midterm_grade).trim() : null) : null;
      const finalGrade = g.final_grade !== undefined ? (g.final_grade ? String(g.final_grade).trim() : null) : null;
      const remarks = g.remarks || (finalGrade ? (['1.00','1.25','1.50','1.75','2.00','2.25','2.50','2.75','3.00','Passed'].includes(finalGrade) ? 'Passed' : finalGrade === 'INC' ? 'Incomplete' : finalGrade === 'DRP' ? 'Dropped' : 'Failed') : null);
      const studentName = g.student_name || g.name || null;

      if (req.user.role !== 'admin') {
        if (String(dept).toUpperCase() !== String(req.user.department).toUpperCase()) {
          continue;
        }
        // Protect past / completed students from grade tampering
        const [stRows] = await pool.execute(
          'SELECT status, is_archived FROM students WHERE studentId = ? OR id = ?',
          [String(studentId), dbStudentId]
        ).catch(() => [[]]);
        if (stRows && stRows.length > 0 && (stRows[0].is_archived || stRows[0].status === 'Completed')) {
          continue;
        }
      }

      await pool.execute(
        `INSERT INTO student_grades (
           student_id, studentId, student_name, department, semester, school_year,
           nstp_section, midterm_grade, final_grade, remarks, instructor_id, instructor_name
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           student_name = COALESCE(VALUES(student_name), student_name),
           department = VALUES(department),
           nstp_section = COALESCE(VALUES(nstp_section), nstp_section),
           midterm_grade = VALUES(midterm_grade),
           final_grade = VALUES(final_grade),
           remarks = VALUES(remarks),
           instructor_id = VALUES(instructor_id),
           instructor_name = VALUES(instructor_name),
           updated_at = NOW()`,
        [
          dbStudentId,
          String(studentId),
          studentName,
          dept,
          semester,
          schoolYear,
          nstpSection,
          midtermGrade,
          finalGrade,
          remarks,
          instructorId,
          instructorName
        ]
      );

      // Also mirror final grade to students table for instant cross-module visibility
      try {
        if (finalGrade) {
          await pool.execute(
            `UPDATE students 
             SET final_grade = ?, remarks = ?, midterm_grade = COALESCE(?, midterm_grade) 
             WHERE studentId = ? OR id = ?`,
            [finalGrade, remarks, midtermGrade, String(studentId), dbStudentId]
          );
        }
      } catch (stErr) {
        console.warn('Sync grade to students table note:', stErr.message);
      }

      savedCount++;
    }

    if (savedCount > 0) {
      const sampleIds = grades.slice(0, 5).map(g => g.studentId || g.student_id).filter(Boolean);
      auditLog(
        'grade_batch_update',
        req.user.id,
        JSON.stringify({
          action: 'batch_save_grades',
          savedCount: savedCount,
          semester: grades[0]?.semester || '1st Semester',
          schoolYear: grades[0]?.school_year || grades[0]?.schoolYear || '2025-2026',
          sampleStudents: sampleIds,
          instructor: instructorName,
          role: req.user.role
        }),
        req.ip || 'unknown'
      );
    }
    res.json({ success: true, savedCount, message: `Successfully saved ${savedCount} grades.` });
  } catch (error) {
    console.error('Save batch grades error:', error);
    res.status(500).json({ message: 'Failed to save student grades: ' + error.message });
  }
};
app.post('/api/grades/batch', authenticateToken, handleBatchSaveGrades);
app.post('/grades/batch', authenticateToken, handleBatchSaveGrades);

// GET /api/grades/student/:studentId — Get all semester grades for a student
const handleGetStudentGrades = async (req, res) => {
  try {
    const { studentId } = req.params;
    const [rows] = await pool.execute(
      'SELECT * FROM student_grades WHERE studentId = ? OR student_id = ? ORDER BY school_year DESC, semester ASC',
      [studentId, studentId]
    );
    res.json(rows);
  } catch (error) {
    console.error('Get student grades error:', error);
    res.status(500).json({ message: 'Failed to retrieve student grades' });
  }
};
app.get('/api/grades/student/:studentId', authenticateToken, handleGetStudentGrades);
app.get('/grades/student/:studentId', authenticateToken, handleGetStudentGrades);

// ===== REPORT ROUTES =====

// Get all reports
app.get('/api/reports', authenticateToken, async (req, res) => {
  try {
    const [reports] = await pool.execute(`
      SELECT r.*, DATE_FORMAT(r.due_date, '%Y-%m-%d') AS due_date, u.name as created_by_name 
      FROM reports r 
      LEFT JOIN users u ON r.created_by = u.id 
      ORDER BY r.created_at DESC, r.id DESC
    `);
    
    // Get submissions and comments for each report
    for (let report of (reports || [])) {
      try {
        const [submissions] = await pool.execute(`
          SELECT rs.*, u.name as instructor_name, u.department 
          FROM report_submissions rs 
          LEFT JOIN users u ON rs.instructor_id = u.id 
          WHERE rs.report_id = ?
        `, [report.id]);
        report.submissions = submissions || [];
      } catch (_) {
        report.submissions = [];
      }

      try {
        const [comments] = await pool.execute(`
          SELECT rc.*, u.name as user_name, u.role, u.department
          FROM report_comments rc
          LEFT JOIN users u ON rc.user_id = u.id
          WHERE rc.report_id = ?
          ORDER BY rc.created_at ASC
        `, [report.id]);
        report.comments = comments || [];
      } catch (_) {
        report.comments = [];
      }
    }

    res.json(reports || []);
  } catch (error) {
    console.error('Get reports error:', error);
    res.json([]);
  }
});

// Add report (admin only)
app.post('/api/reports', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { title, description, department, due_date } = req.body;
    
    // Validate required fields
    if (!title) {
      return res.status(400).json({ message: 'Title is required' });
    }
    
    // Validate date format and ensure due date is not in the past
    let safeDueDate = null;
    if (due_date && due_date !== '') {
      const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
      if (!dateRegex.test(due_date)) {
        return res.status(400).json({ message: 'Invalid date format. Use YYYY-MM-DD' });
      }
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      if (due_date < todayStr) {
        return res.status(400).json({ message: 'Due date cannot be in the past. Please select today or a future date.' });
      }
      safeDueDate = due_date;
    }
    
    // Convert undefined to null for optional fields
    const safeDescription = description !== undefined ? description : null;
    
    const { reference_file_data, reference_file_name } = req.body;
    const safeRefData = reference_file_data || null;
    const safeRefName = reference_file_name || null;

    // Stamp the report with the current active batch year
    const [batchRows] = await pool.execute('SELECT year FROM current_batch WHERE id = 1').catch(() => [[]]);
    const batchYear = batchRows && batchRows.length > 0 ? String(batchRows[0].year) : String(new Date().getFullYear());

    let result;
    try {
      [result] = await pool.execute(
        'INSERT INTO reports (title, description, department, due_date, created_by, reference_file_data, reference_file_name, batch_year) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [title, safeDescription, department, safeDueDate, req.user.id, safeRefData, safeRefName, batchYear]
      );
    } catch (insertErr) {
      if (insertErr.code === 'WARN_DATA_TRUNCATED' || insertErr.message?.includes('batch_year')) {
        const intYear = parseInt(batchYear, 10) || new Date().getFullYear();
        [result] = await pool.execute(
          'INSERT INTO reports (title, description, department, due_date, created_by, reference_file_data, reference_file_name, batch_year) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [title, safeDescription, department, safeDueDate, req.user.id, safeRefData, safeRefName, intYear]
        );
      } else {
        throw insertErr;
      }
    }

    const [reports] = await pool.execute('SELECT * FROM reports WHERE id = ?', [result.insertId]);
    reports[0].submissions = [];

    auditLog(
      'report_template_created',
      req.user.id,
      JSON.stringify({
        reportId: result.insertId,
        title: title,
        department: department || 'All',
        dueDate: safeDueDate,
        createdBy: req.user.name || req.user.email
      }),
      req.ip || 'unknown'
    );

    res.status(201).json(reports[0]);
  } catch (error) {
    console.error('Add report error:', error.message, error.code);
    res.status(500).json({ message: 'Server error' });
  }
});

// ── Calendar Events Endpoints ─────────────────────────────────────────────
app.get('/api/calendar/events', async (req, res) => {
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS calendar_events (
        id VARCHAR(64) PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        date VARCHAR(30) NOT NULL,
        track VARCHAR(50) DEFAULT 'All Tracks',
        category VARCHAR(50) DEFAULT 'Event',
        description TEXT,
        created_by VARCHAR(100),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch(() => {});

    const [events] = await pool.query('SELECT * FROM calendar_events ORDER BY date ASC');
    res.json(events || []);
  } catch (err) {
    console.warn('[Calendar] Events fetch error:', err.message);
    res.json([]);
  }
});

app.post('/api/calendar/events', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id, title, date, track, category, description } = req.body;
    if (!title || !date) {
      return res.status(400).json({ message: 'Title and Date are required' });
    }

    const eventId = String(id || 'cev_' + Date.now());
    const eventTrack = track || 'All Tracks';
    const eventCategory = category || 'Event';
    const eventDesc = description || '';
    const creatorName = req.user.name || 'Administrator';

    await pool.execute(`
      CREATE TABLE IF NOT EXISTS calendar_events (
        id VARCHAR(64) PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        date VARCHAR(30) NOT NULL,
        track VARCHAR(50) DEFAULT 'All Tracks',
        category VARCHAR(50) DEFAULT 'Training',
        description TEXT,
        created_by VARCHAR(100),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch(() => {});

    await pool.execute(
      `INSERT INTO calendar_events (id, title, date, track, category, description, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE title = VALUES(title), date = VALUES(date), track = VALUES(track), category = VALUES(category), description = VALUES(description)`,
      [eventId, title, date, eventTrack, eventCategory, eventDesc, creatorName]
    );

    auditLog(
      'calendar_event_created',
      req.user.id,
      JSON.stringify({
        eventId: eventId,
        title: title,
        date: date,
        track: eventTrack,
        category: eventCategory,
        createdBy: creatorName
      }),
      req.ip || 'unknown'
    );

    res.status(201).json({
      id: eventId,
      title,
      date,
      track: eventTrack,
      category: eventCategory,
      description: eventDesc,
      createdBy: creatorName
    });
  } catch (err) {
    console.error('[Calendar] Add event error:', err.message);
    res.status(500).json({ message: 'Failed to create calendar event' });
  }
});

// Update calendar event (admin only)
app.put('/api/calendar/events/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { title, date, track, category, description } = req.body;
    if (!title || !date) {
      return res.status(400).json({ message: 'Title and Date are required' });
    }
    await pool.execute(
      `UPDATE calendar_events SET title = ?, date = ?, track = ?, category = ?, description = ? WHERE id = ?`,
      [title, date, track || 'All Tracks', category || 'Training', description || '', id]
    );

    auditLog(
      'calendar_event_updated',
      req.user.id,
      JSON.stringify({
        eventId: id,
        title: title,
        date: date,
        track: track || 'All Tracks',
        category: category || 'Training',
        updatedBy: req.user.name || 'Admin'
      }),
      req.ip || 'unknown'
    );

    res.json({ id, title, date, track, category, description });
  } catch (err) {
    console.error('[Calendar] Update event error:', err.message);
    res.status(500).json({ message: 'Failed to update calendar event' });
  }
});

// Delete calendar event (admin only)
app.delete('/api/calendar/events/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const [existing] = await pool.execute('SELECT * FROM calendar_events WHERE id = ?', [id]).catch(() => [[]]);
    const eventData = existing && existing[0];
    await pool.execute('DELETE FROM calendar_events WHERE id = ?', [id]);

    auditLog(
      'calendar_event_deleted',
      req.user.id,
      JSON.stringify({
        eventId: id,
        title: eventData?.title || 'Scheduled Event',
        date: eventData?.date,
        deletedBy: req.user?.name || 'Administrator'
      }),
      req.ip || 'unknown'
    );

    // Broadcast deletion so all users get notified in real time on their devices
    try {
      io.emit('calendar_event_deleted', {
        id,
        title: eventData?.title || 'Scheduled Event',
        date: eventData?.date,
        deletedBy: req.user?.name || 'Administrator'
      });
    } catch (_) {}

    res.json({ success: true, message: 'Event deleted' });
  } catch (err) {
    console.error('[Calendar] Delete event error:', err.message);
    res.status(500).json({ message: 'Failed to delete calendar event' });
  }
});

// Update report (admin only)
app.put('/api/reports/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { title, description, department, due_date, status } = req.body;
    
    if (due_date && due_date !== '') {
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      if (due_date < todayStr) {
        return res.status(400).json({ message: 'Due date cannot be in the past. Please select today or a future date.' });
      }
    }

    await pool.execute(
      'UPDATE reports SET title = ?, description = ?, department = ?, due_date = ?, status = ? WHERE id = ?',
      [title, description, department, due_date, status, id]
    );

    const [reports] = await pool.execute('SELECT * FROM reports WHERE id = ?', [id]);

    auditLog(
      'report_updated',
      req.user.id,
      JSON.stringify({
        reportId: id,
        title: title,
        department: department,
        status: status,
        updatedBy: req.user.name || req.user.email
      }),
      req.ip || 'unknown'
    );

    res.json(reports[0]);
  } catch (error) {
    console.error('Update report error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Submit report
app.post('/api/reports/:id/submit', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { content } = req.body;
    
    // Check if already submitted
    const [existing] = await pool.execute(
      'SELECT * FROM report_submissions WHERE report_id = ? AND instructor_id = ?',
      [id, req.user.id]
    );
    
    const { file_data, file_name } = req.body;
    if (existing.length > 0) {
      // Update existing submission
      await pool.execute(
        'UPDATE report_submissions SET content = ?, file_data = ?, file_name = ? WHERE report_id = ? AND instructor_id = ?',
        [content, file_data || null, file_name || null, id, req.user.id]
      );
    } else {
      // Create new submission
      await pool.execute(
        'INSERT INTO report_submissions (report_id, instructor_id, content, file_data, file_name) VALUES (?, ?, ?, ?, ?)',
        [id, req.user.id, content, file_data || null, file_name || null]
      );
    }
    
    // Update report status
    await pool.execute(
      'UPDATE reports SET status = ? WHERE id = ?',
      ['Submitted', id]
    );

    auditLog(
      'report_submitted',
      req.user.id,
      JSON.stringify({
        reportId: id,
        fileName: file_name || 'Accomplishment Report Document',
        instructor: req.user.name || req.user.email,
        department: req.user.department || 'All'
      }),
      req.ip || 'unknown'
    );

    res.json({ message: 'Report submitted successfully' });
  } catch (error) {
    console.error('Submit report error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Delete report (admin only)
app.delete('/api/reports/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const [existing] = await pool.execute('SELECT title, department FROM reports WHERE id = ?', [id]).catch(() => [[]]);
    await pool.execute('DELETE FROM reports WHERE id = ?', [id]);

    auditLog(
      'report_deleted',
      req.user.id,
      JSON.stringify({
        reportId: id,
        title: existing && existing[0] ? existing[0].title : 'Report Template',
        department: existing && existing[0] ? existing[0].department : 'All',
        deletedBy: req.user.name || 'Admin'
      }),
      req.ip || 'unknown'
    );

    res.json({ message: 'Report deleted' });
  } catch (error) {
    console.error('Delete report error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Add comment to report
app.post('/api/reports/:id/comments', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { text } = req.body;
    if (!text || !text.trim()) {
      return res.status(400).json({ message: 'Comment text is required' });
    }
    const [result] = await pool.execute(
      'INSERT INTO report_comments (report_id, user_id, text) VALUES (?, ?, ?)',
      [id, req.user.id, text.trim()]
    );
    const [rows] = await pool.execute(
      `SELECT rc.*, u.name as user_name, u.role, u.department
       FROM report_comments rc
       JOIN users u ON rc.user_id = u.id
       WHERE rc.id = ?`,
      [result.insertId]
    );
    res.status(201).json(rows[0]);
  } catch (error) {
    console.error('Add comment error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ===== CONVERSATION & MESSAGE ROUTES =====

// Helper to auto-ensure all admin/instructor users are in the "All Instructors" group chat AND have 1-on-1 direct conversations with each other
async function ensureAllStaffConversations() {
  try {
    let [rows] = await pool.execute(
      "SELECT id FROM conversations WHERE is_group = TRUE AND (group_name = 'All Instructors' OR group_name LIKE '%Instructor%') LIMIT 1"
    );
    let groupId;
    if (rows.length > 0) {
      groupId = rows[0].id;
    } else {
      groupId = 'group-all-instructors';
      try {
        await pool.execute(
          "INSERT INTO conversations (id, is_group, group_name) VALUES (?, TRUE, 'All Instructors')",
          [groupId]
        );
      } catch (_) {}
    }
    const [staff] = await pool.execute("SELECT id, name, role, department FROM users WHERE role IN ('admin','instructor') ORDER BY id ASC");
    for (const s of staff) {
      await pool.execute(
        'INSERT IGNORE INTO conversation_participants (conversation_id, user_id) VALUES (?, ?)',
        [groupId, s.id]
      ).catch(() => {});
    }

    // Auto-ensure 1-on-1 direct conversations exist between every pair of staff members
    for (let i = 0; i < staff.length; i++) {
      for (let j = i + 1; j < staff.length; j++) {
        const u1 = staff[i];
        const u2 = staff[j];
        const p1 = Math.min(u1.id, u2.id);
        const p2 = Math.max(u1.id, u2.id);
        const convId = `${p1}-${p2}`;

        const [existing] = await pool.execute(
          "SELECT id FROM conversations WHERE id = ? OR (participant_1_id = ? AND participant_2_id = ?) OR (participant_1_id = ? AND participant_2_id = ?) LIMIT 1",
          [convId, p1, p2, p2, p1]
        );

        if (existing.length === 0) {
          await pool.execute(
            "INSERT INTO conversations (id, participant_1_id, participant_2_id, is_group) VALUES (?, ?, ?, FALSE)",
            [convId, p1, p2]
          ).catch(() => {});
        }
      }
    }

    return groupId;
  } catch (err) {
    console.warn('ensureAllStaffConversations warning:', err?.message);
  }
}
const ensureAllInstructorsGroup = ensureAllStaffConversations;

// Get all conversations for current user
app.get('/api/conversations', authenticateToken, async (req, res) => {
  try {
    if (req.user.role === 'admin' || req.user.role === 'instructor') {
      await ensureAllStaffConversations();
    }

    // Get one-on-one conversations with complete avatar & profile details
    const [directConversations] = await pool.execute(`
      SELECT c.*,
        u1.name as participant_1_name, u1.profilePicture as participant_1_picture, u1.avatar as participant_1_avatar, u1.role as participant_1_role, u1.department as participant_1_department,
        u2.name as participant_2_name, u2.profilePicture as participant_2_picture, u2.avatar as participant_2_avatar, u2.role as participant_2_role, u2.department as participant_2_department,
        ls.name as last_sender_name,
        FALSE as is_group
      FROM conversations c
      JOIN users u1 ON c.participant_1_id = u1.id
      JOIN users u2 ON c.participant_2_id = u2.id
      LEFT JOIN users ls ON c.last_sender_id = ls.id
      WHERE (c.participant_1_id = ? OR c.participant_2_id = ?) AND (c.is_group = FALSE OR c.is_group IS NULL)
      ORDER BY c.last_message_time DESC
    `, [req.user.id, req.user.id]);

    // Get group conversations where user is a participant
    const [groupConversations] = await pool.execute(`
      SELECT c.*,
        NULL as participant_1_name, NULL as participant_1_picture, NULL as participant_1_avatar,
        NULL as participant_2_name, NULL as participant_2_picture, NULL as participant_2_avatar,
        ls.name as last_sender_name,
        c.is_group, c.group_name
      FROM conversations c
      JOIN conversation_participants cp ON c.id = cp.conversation_id
      LEFT JOIN users ls ON c.last_sender_id = ls.id
      WHERE cp.user_id = ? AND c.is_group = TRUE
      ORDER BY c.last_message_time DESC
    `, [req.user.id]);

    // Format direct conversations and deduplicate by partner ID
    const seenPartners = new Set();
    const formattedDirectConversations = [];

    for (const c of directConversations) {
      const isUserParticipant1 = Number(c.participant_1_id) === Number(req.user.id);
      const partnerId = isUserParticipant1 ? c.participant_2_id : c.participant_1_id;
      const otherParticipantName = isUserParticipant1 ? c.participant_2_name : c.participant_1_name;
      const otherParticipantPicture = isUserParticipant1 ? c.participant_2_picture : c.participant_1_picture;
      const otherParticipantAvatar = isUserParticipant1 ? c.participant_2_avatar : c.participant_1_avatar;
      const otherParticipantRole = isUserParticipant1 ? c.participant_2_role : c.participant_1_role;
      const otherParticipantDept = isUserParticipant1 ? c.participant_2_department : c.participant_1_department;

      if (!seenPartners.has(partnerId)) {
        seenPartners.add(partnerId);
        formattedDirectConversations.push({
          ...c,
          with: otherParticipantName,
          partnerId: partnerId,
          partnerName: otherParticipantName,
          partnerPicture: otherParticipantPicture,
          partnerAvatar: otherParticipantAvatar,
          partnerRole: otherParticipantRole,
          partnerDepartment: otherParticipantDept,
          avatar: otherParticipantAvatar,
          profilePicture: otherParticipantPicture,
          participants: [c.participant_1_id, c.participant_2_id],
          participantDetails: [
            { id: c.participant_1_id, name: c.participant_1_name, avatar: c.participant_1_avatar, profilePicture: c.participant_1_picture, role: c.participant_1_role, department: c.participant_1_department },
            { id: c.participant_2_id, name: c.participant_2_name, avatar: c.participant_2_avatar, profilePicture: c.participant_2_picture, role: c.participant_2_role, department: c.participant_2_department }
          ],
          isGroup: false
        });
      }
    }

    // Format group conversations
    const formattedGroupConversations = await Promise.all(groupConversations.map(async c => {
      // Get all participants for this group with full profile info
      const [participants] = await pool.execute(`
        SELECT u.id, u.name, u.profilePicture, u.avatar, u.role, u.department
        FROM conversation_participants cp
        JOIN users u ON cp.user_id = u.id
        WHERE cp.conversation_id = ?
      `, [c.id]);
      
      return {
        ...c,
        with: c.group_name,
        isGroup: true,
        groupName: c.group_name,
        participants: participants.map(p => p.id),
        participantDetails: participants
      };
    }));

    // Combine and sort by last message time
    const allConversations = [...formattedDirectConversations, ...formattedGroupConversations]
      .sort((a, b) => new Date(b.last_message_time || 0) - new Date(a.last_message_time || 0));

    res.json(allConversations);
  } catch (error) {
    console.error('Get conversations error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Create or get conversation
app.post('/api/conversations', authenticateToken, async (req, res) => {
  try {
    const { withUserId } = req.body;
    const u1 = Number(req.user.id);
    const u2 = Number(withUserId);

    if (!u2 || isNaN(u2)) {
      return res.status(400).json({ message: 'Invalid target user' });
    }

    // Check if direct conversation already exists between u1 and u2
    const [existing] = await pool.execute(
      'SELECT * FROM conversations WHERE (is_group = FALSE OR is_group IS NULL) AND ((participant_1_id = ? AND participant_2_id = ?) OR (participant_1_id = ? AND participant_2_id = ?))',
      [u1, u2, u2, u1]
    );

    if (existing.length > 0) {
      const [otherUsers] = await pool.execute('SELECT id, name FROM users WHERE id = ?', [u2]);
      return res.json({
        ...existing[0],
        with: otherUsers[0]?.name || 'Unknown',
        participants: [existing[0].participant_1_id, existing[0].participant_2_id]
      });
    }

    // Create new direct conversation
    const convId = [u1, u2].sort((a, b) => a - b).join('-');
    await pool.execute(
      'INSERT INTO conversations (id, is_group, participant_1_id, participant_2_id) VALUES (?, FALSE, ?, ?)',
      [convId, u1, u2]
    );

    const [newConvs] = await pool.execute('SELECT * FROM conversations WHERE id = ?', [convId]);
    const [otherUsers] = await pool.execute('SELECT id, name FROM users WHERE id = ?', [u2]);

    res.status(201).json({
      ...newConvs[0],
      with: otherUsers[0]?.name || 'Unknown',
      participants: [u1, u2]
    });
  } catch (error) {
    console.error('Create conversation error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Create group conversation
app.post('/api/conversations/group', authenticateToken, async (req, res) => {
  try {
    const { name, participants } = req.body;
    
    if (!name || !participants || !Array.isArray(participants) || participants.length < 2) {
      return res.status(400).json({ message: 'Group name and at least 2 participants required' });
    }
    
    // Generate unique group ID
    const groupId = `group-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    
    // Create group conversation
    await pool.execute(
      'INSERT INTO conversations (id, is_group, group_name, created_by) VALUES (?, TRUE, ?, ?)',
      [groupId, name, req.user.id]
    );
    
    // Add all participants
    for (const participantId of participants) {
      await pool.execute(
        'INSERT INTO conversation_participants (conversation_id, user_id) VALUES (?, ?)',
        [groupId, participantId]
      );
    }
    
    // Return created conversation
    res.status(201).json({
      id: groupId,
      isGroup: true,
      groupName: name,
      name: name,
      participants: participants,
      created_by: req.user.id
    });
  } catch (error) {
    console.error('Create group conversation error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get or create the stable "All Instructors" group (idempotent)
app.get('/api/conversations/all-instructors-group', authenticateToken, async (req, res) => {
  try {
    const groupId = await ensureAllInstructorsGroup();
    res.json({ id: groupId, groupName: 'All Instructors' });
  } catch (error) {
    console.error('Get/create All Instructors group error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Add a user to an existing group conversation + post a system "joined" message
app.post('/api/conversations/:id/add-participant', authenticateToken, async (req, res) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: 'Admin access required' });
    const { id } = req.params;
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ message: 'userId required' });

    // Verify group exists
    const [conv] = await pool.execute('SELECT id, group_name FROM conversations WHERE id = ? AND is_group = TRUE', [id]);
    if (conv.length === 0) return res.status(404).json({ message: 'Group not found' });

    // Add participant (ignore if already a member)
    await pool.execute(
      'INSERT IGNORE INTO conversation_participants (conversation_id, user_id) VALUES (?, ?)',
      [id, userId]
    );

    // Get the new user's name for the system message
    const [userRows] = await pool.execute('SELECT name FROM users WHERE id = ?', [userId]);
    const userName = userRows[0]?.name || 'Someone';

    // Post a system message so everyone in the group sees the "joined" notification
    await pool.execute(
      `INSERT INTO messages (conversation_id, sender_id, text, type, created_at)
       VALUES (?, ?, ?, 'system', NOW())`,
      [id, userId, `${userName} joined the group`]
    );

    res.json({ message: 'Participant added', conversationId: id, userId });
  } catch (error) {
    console.error('Add participant error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get messages for a conversation
app.get('/api/conversations/:id/messages', authenticateToken, async (req, res) => {
  try {
    let { id } = req.params;
    let targetConvIds = [id];
    let isAuthorized = false;

    // Handle synthetic direct conversation IDs like "1-2"
    if (typeof id === 'string' && id.includes('-') && !isNaN(parseInt(id.split('-')[0]))) {
      const parts = id.split('-').map(p => parseInt(p));
      const u1 = parts[0];
      const u2 = parts[1];
      if (req.user.id === u1 || req.user.id === u2) {
        isAuthorized = true;
      }
      const [convs] = await pool.execute(
        'SELECT id FROM conversations WHERE (participant_1_id = ? AND participant_2_id = ?) OR (participant_1_id = ? AND participant_2_id = ?)',
        [u1, u2, u2, u1]
      );
      if (convs.length > 0) {
        targetConvIds = Array.from(new Set([id, `${u1}-${u2}`, `${u2}-${u1}`, ...convs.map(c => String(c.id))]));
      } else {
        targetConvIds = Array.from(new Set([id, `${u1}-${u2}`, `${u2}-${u1}`]));
      }
    } else {
      // Normal integer or string group ID check
      const [conversationCheck] = await pool.execute(
        'SELECT is_group, participant_1_id, participant_2_id FROM conversations WHERE id = ?',
        [id]
      );
      
      if (conversationCheck.length > 0 && conversationCheck[0].is_group) {
        const [participants] = await pool.execute(
          'SELECT * FROM conversation_participants WHERE conversation_id = ? AND user_id = ?',
          [id, req.user.id]
        );
        isAuthorized = participants.length > 0;
      } else if (conversationCheck.length > 0) {
        const p1 = conversationCheck[0].participant_1_id;
        const p2 = conversationCheck[0].participant_2_id;
        if (req.user.id === p1 || req.user.id === p2) {
          isAuthorized = true;
          if (p1 && p2) {
            targetConvIds = Array.from(new Set([id, `${p1}-${p2}`, `${p2}-${p1}`]));
          }
        }
      } else {
        const [conversations] = await pool.execute(
          'SELECT * FROM conversations WHERE id = ? AND (participant_1_id = ? OR participant_2_id = ?)',
          [id, req.user.id, req.user.id]
        );
        isAuthorized = conversations.length > 0;
      }
    }

    if (!isAuthorized) {
      return res.status(403).json({ message: 'Not authorized to view this conversation' });
    }

    const limit = Math.min(parseInt(req.query.limit) || 100, 200);

    const placeholders = targetConvIds.map(() => '?').join(',');
    const [messages] = await pool.execute(`
      SELECT * FROM (
        SELECT m.*, u.name as sender_name, u.profilePicture as sender_picture, u.avatar as sender_avatar, u.role as sender_role, u.department as sender_department
        FROM messages m
        JOIN users u ON m.sender_id = u.id
        WHERE m.conversation_id IN (${placeholders})
        ORDER BY m.created_at DESC
        LIMIT ${limit}
      ) latest
      ORDER BY latest.created_at ASC
    `, targetConvIds);

    const currentUserId = Number(req.user.id);
    const visibleMessages = (messages || []).filter(m => {
      if (!m.deleted_for) return true;
      try {
        const arr = typeof m.deleted_for === 'string' ? JSON.parse(m.deleted_for) : m.deleted_for;
        return !(Array.isArray(arr) && arr.includes(currentUserId));
      } catch (_) {
        return true;
      }
    });

    res.json(visibleMessages);
  } catch (error) {
    console.error('Get messages error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Edit message
app.put('/api/conversations/:conversationId/messages/:messageId', authenticateToken, async (req, res) => {
  try {
    const { conversationId, messageId } = req.params;
    const { text } = req.body;

    // Verify user is part of this conversation (supports both DMs and group chats)
    const [convRows] = await pool.execute('SELECT is_group FROM conversations WHERE id = ?', [conversationId]);
    if (convRows.length === 0) return res.status(404).json({ message: 'Conversation not found' });
    let isAuthorized = false;
    if (convRows[0].is_group) {
      const [p] = await pool.execute('SELECT 1 FROM conversation_participants WHERE conversation_id = ? AND user_id = ?', [conversationId, req.user.id]);
      isAuthorized = p.length > 0;
    } else {
      const [d] = await pool.execute('SELECT 1 FROM conversations WHERE id = ? AND (participant_1_id = ? OR participant_2_id = ?)', [conversationId, req.user.id, req.user.id]);
      isAuthorized = d.length > 0;
    }

    if (!isAuthorized) {
      return res.status(403).json({ message: 'Not authorized' });
    }
    
    // Verify user owns this message
    const [messages] = await pool.execute(
      'SELECT * FROM messages WHERE id = ? AND conversation_id = ?',
      [messageId, conversationId]
    );
    
    if (messages.length === 0) {
      return res.status(404).json({ message: 'Message not found' });
    }
    
    if (messages[0].sender_id !== req.user.id) {
      return res.status(403).json({ message: 'Can only edit your own messages' });
    }
    
    // Don't allow editing of voice/file/image messages
    if (messages[0].type && messages[0].type !== 'text') {
      return res.status(400).json({ message: 'Cannot edit this type of message' });
    }
    
    // Update message
    await pool.execute(
      'UPDATE messages SET text = ?, edited = 1 WHERE id = ?',
      [text, messageId]
    );
    
    // Get updated message
    const [updated] = await pool.execute(`
      SELECT m.*, u.name as sender_name, u.profilePicture as sender_picture
      FROM messages m
      JOIN users u ON m.sender_id = u.id
      WHERE m.id = ?
    `, [messageId]);
    
    res.json(updated[0]);
  } catch (error) {
    console.error('Edit message error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Add/Remove reaction
app.post('/api/conversations/:conversationId/messages/:messageId/reactions', authenticateToken, async (req, res) => {
  try {
    const { conversationId, messageId } = req.params;
    const { emoji } = req.body;
    const userId = req.user.id;

    // Validate emoji: must be a non-empty string ≤ 8 characters (covers all multi-codepoint emoji)
    if (!emoji || typeof emoji !== 'string' || emoji.trim().length === 0 || emoji.length > 8) {
      return res.status(400).json({ message: 'Invalid emoji' });
    }

    // Verify user is part of this conversation (DM or group)
    if (!(await userCanAccessConversation(conversationId, userId))) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    // Get current reactions
    const [messages] = await pool.execute(
      'SELECT reactions FROM messages WHERE id = ? AND conversation_id = ?',
      [messageId, conversationId]
    );
    
    if (messages.length === 0) {
      return res.status(404).json({ message: 'Message not found' });
    }
    
    // Parse reactions or create new
    let reactions = {};
    if (messages[0].reactions) {
      try {
        reactions = JSON.parse(messages[0].reactions);
      } catch (e) {
        reactions = {};
      }
    }
    
    // Toggle reaction
    if (!reactions[emoji]) {
      reactions[emoji] = [];
    }
    
    const userIndex = reactions[emoji].indexOf(userId);
    if (userIndex === -1) {
      // Add reaction
      reactions[emoji].push(userId);
    } else {
      // Remove reaction
      reactions[emoji].splice(userIndex, 1);
      if (reactions[emoji].length === 0) {
        delete reactions[emoji];
      }
    }
    
    // Save reactions
    await pool.execute(
      'UPDATE messages SET reactions = ? WHERE id = ?',
      [JSON.stringify(reactions), messageId]
    );
    
    res.json({ reactions });
  } catch (error) {
    console.error('Reaction error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Send message
app.post('/api/conversations/:id/messages', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    let targetConvId = id;
    const { text, type, image_url, file_url, file_name, audio_url, duration } = req.body;

    // Reject oversized text messages (64 KB is more than enough for any real message)
    if (text && String(text).length > 65536) {
      return res.status(400).json({ message: 'Message text is too long (max 64 KB).' });
    }

    let isAuthorized = false;

    // Handle synthetic direct conversation IDs like "1-2"
    if (typeof id === 'string' && id.includes('-') && !isNaN(parseInt(id.split('-')[0]))) {
      const parts = id.split('-').map(p => parseInt(p));
      const u1 = parts[0];
      const u2 = parts[1];
      if (req.user.id === u1 || req.user.id === u2) {
        isAuthorized = true;
      }
      const [existing] = await pool.execute(
        'SELECT id FROM conversations WHERE (participant_1_id = ? AND participant_2_id = ?) OR (participant_1_id = ? AND participant_2_id = ?)',
        [u1, u2, u2, u1]
      );
      if (existing.length > 0) {
        targetConvId = existing[0].id;
      } else {
        const sortedId = [u1, u2].sort((a, b) => a - b).join('-');
        await pool.execute(
          'INSERT INTO conversations (id, is_group, participant_1_id, participant_2_id) VALUES (?, FALSE, ?, ?)',
          [sortedId, u1, u2]
        );
        targetConvId = sortedId;
      }
    } else {
      // Check if this is a group conversation
      const [conversationCheck] = await pool.execute(
        'SELECT is_group FROM conversations WHERE id = ?',
        [id]
      );

      if (conversationCheck.length > 0 && conversationCheck[0].is_group) {
        const [participants] = await pool.execute(
          'SELECT * FROM conversation_participants WHERE conversation_id = ? AND user_id = ?',
          [id, req.user.id]
        );
        isAuthorized = participants.length > 0;
      } else {
        const [conversations] = await pool.execute(
          'SELECT * FROM conversations WHERE id = ? AND (participant_1_id = ? OR participant_2_id = ?)',
          [id, req.user.id, req.user.id]
        );
        isAuthorized = conversations.length > 0;
      }
    }

    if (!isAuthorized) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    // Convert undefined to null for optional fields
    const safeType = type || 'text';
    const safeText = text !== undefined ? text : null;
    const safeImageUrl = image_url !== undefined ? image_url : null;
    const safeFileUrl = file_url !== undefined ? file_url : null;
    const safeFileName = file_name !== undefined ? file_name : null;
    const safeAudioUrl = audio_url !== undefined ? audio_url : null;
    const safeDuration = duration !== undefined ? duration : null;

    // Insert message with all possible fields
    const [result] = await pool.execute(
      `INSERT INTO messages (conversation_id, sender_id, text, type, image_url, file_url, file_name, audio_url, duration) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [targetConvId, req.user.id, safeText, safeType, safeImageUrl, safeFileUrl, safeFileName, safeAudioUrl, safeDuration]
    );

    // Update conversation last message
    const lastMessagePreview = safeText || 
      (safeType === 'image' ? '📷 Image' : 
       safeType === 'file' ? `📎 ${safeFileName || 'File'}` : 
       safeType === 'voice' ? '🎤 Voice message' : 'Message');

    try {
      await pool.execute(
        'UPDATE conversations SET last_message = ?, last_message_time = NOW(), last_sender_id = ? WHERE id = ?',
        [lastMessagePreview, req.user.id, targetConvId]
      );
    } catch (e) {
      await pool.execute(
        'UPDATE conversations SET last_message = ?, last_message_time = NOW() WHERE id = ?',
        [lastMessagePreview, targetConvId]
      );
    }
    
    const [messages] = await pool.execute(`
      SELECT m.*, u.name as sender_name, u.profilePicture as sender_picture, u.avatar as sender_avatar, u.role as sender_role, u.department as sender_department
      FROM messages m
      JOIN users u ON m.sender_id = u.id
      WHERE m.id = ?
    `, [result.insertId]);

    // Real-time Socket.io broadcast to recipients for instant device notification and live chat
    try {
      const msgObj = messages[0];
      const messagePayload = {
        conversationId: targetConvId,
        conversationIds: [String(targetConvId)],
        message: msgObj,
        sender: {
          id: req.user.id,
          name: msgObj.sender_name,
          role: msgObj.sender_role,
          department: msgObj.sender_department
        }
      };

      // Emit to conversation room using standardized chat:message and new_message events
      io.to(`conv_${targetConvId}`).emit('chat:message', messagePayload);
      io.to(`conv_${targetConvId}`).emit('new_message', messagePayload);

      // Emit directly to recipients' private rooms (for background notifications)
      const [cRows] = await pool.execute('SELECT is_group, participant_1_id, participant_2_id FROM conversations WHERE id = ?', [targetConvId]).catch(() => [[]]);
      if (cRows && cRows[0] && cRows[0].is_group) {
        const [parts] = await pool.execute('SELECT user_id FROM conversation_participants WHERE conversation_id = ? AND user_id != ?', [targetConvId, req.user.id]).catch(() => [[]]);
        (parts || []).forEach(p => {
          io.to(`user_${p.user_id}`).emit('chat:message', messagePayload);
          io.to(`user_${p.user_id}`).emit('new_message', messagePayload);
        });
      } else if (cRows && cRows[0]) {
        const p1 = Number(cRows[0].participant_1_id);
        const p2 = Number(cRows[0].participant_2_id);
        const myId = Number(req.user.id);
        const otherId = p1 === myId ? p2 : p1;
        messagePayload.conversationIds = Array.from(new Set([String(targetConvId), `${p1}-${p2}`, `${p2}-${p1}`]));
        if (otherId) {
          io.to(`user_${otherId}`).emit('chat:message', messagePayload);
          io.to(`user_${otherId}`).emit('new_message', messagePayload);
        }
      } else if (typeof targetConvId === 'string' && targetConvId.includes('-')) {
        const [u1, u2] = targetConvId.split('-').map(Number);
        const myId = Number(req.user.id);
        const otherId = u1 === myId ? u2 : u1;
        messagePayload.conversationIds = Array.from(new Set([String(targetConvId), `${u1}-${u2}`, `${u2}-${u1}`]));
        if (otherId) {
          io.to(`user_${otherId}`).emit('chat:message', messagePayload);
          io.to(`user_${otherId}`).emit('new_message', messagePayload);
        }
      }
    } catch (sockErr) {
      console.warn('[Socket Dispatcher] chat:message broadcast error:', sockErr.message);
    }

    res.status(201).json(messages[0]);
  } catch (error) {
    console.error('Send message error:', error.sqlMessage || error.message, error.code);
    if (error.code === 'ER_NET_PACKET_TOO_LARGE' || (error.message && error.message.includes('packet'))) {
      return res.status(413).json({ message: 'Image is too large. Please send a smaller image.' });
    }
    res.status(500).json({ message: 'Server error' });
  }
});

// Delete message (for me / for everyone)
app.delete('/api/conversations/:conversationId/messages/:messageId', authenticateToken, async (req, res) => {
  try {
    const { conversationId, messageId } = req.params;
    const { forEveryone } = req.query;
    const userId = req.user.id;
    
    // Check if this is a group conversation
    const [conversationCheck] = await pool.execute(
      'SELECT is_group FROM conversations WHERE id = ?',
      [conversationId]
    );
    
    let isAuthorized = false;
    
    if (conversationCheck.length > 0 && conversationCheck[0].is_group) {
      // For group chats, check if user is a participant
      const [participants] = await pool.execute(
        'SELECT * FROM conversation_participants WHERE conversation_id = ? AND user_id = ?',
        [conversationId, userId]
      );
      isAuthorized = participants.length > 0;
    } else {
      // For direct chats, check if user is participant_1 or participant_2
      const [conversations] = await pool.execute(
        'SELECT * FROM conversations WHERE id = ? AND (participant_1_id = ? OR participant_2_id = ?)',
        [conversationId, userId, userId]
      );
      isAuthorized = conversations.length > 0;
    }
    
    if (!isAuthorized) {
      return res.status(403).json({ message: 'Not authorized to delete messages in this conversation' });
    }
    
    // Get the message to verify ownership for "delete for everyone"
    const [messages] = await pool.execute(
      'SELECT * FROM messages WHERE id = ? AND conversation_id = ?',
      [messageId, conversationId]
    );
    
    if (messages.length === 0) {
      return res.status(404).json({ message: 'Message not found' });
    }
    
    const message = messages[0];
    
    // Handle delete for everyone
    if (forEveryone === 'true') {
      // Only the sender can delete for everyone
      if (message.sender_id !== userId) {
        return res.status(403).json({ message: 'Only the sender can delete for everyone' });
      }

      var snapshot = JSON.stringify({
        text: message.text,
        type: message.type || 'text',
        image_url: message.image_url,
        file_url: message.file_url,
        file_name: message.file_name,
        audio_url: message.audio_url,
        duration: message.duration
      });
      
      // Mark as deleted for everyone; keep snapshot so it can be restored
      await pool.execute(
        `UPDATE messages 
         SET text = '[deleted]', 
             type = 'deleted', 
             image_url = NULL, 
             file_url = NULL, 
             file_name = NULL, 
             audio_url = NULL,
             deleted_for_everyone = TRUE,
             deleted_snapshot = ?,
             deleted_at = NOW()
         WHERE id = ?`,
        [snapshot, messageId]
      );
      
      // Recalculate conversation last_message to remove deleted message preview
      const [latestActive] = await pool.query(
        "SELECT text, type, created_at, sender_id FROM messages WHERE conversation_id = ? AND (deleted_for_everyone IS NULL OR deleted_for_everyone = 0) AND (type != 'deleted') ORDER BY id DESC LIMIT 1",
        [conversationId]
      );
      if (latestActive.length > 0) {
        await pool.query(
          'UPDATE conversations SET last_message = ?, last_message_time = ?, last_sender_id = ? WHERE id = ?',
          [latestActive[0].text || '[Media]', latestActive[0].created_at, latestActive[0].sender_id, conversationId]
        );
      } else {
        await pool.query(
          'UPDATE conversations SET last_message = NULL, last_message_time = NULL, last_sender_id = NULL WHERE id = ?',
          [conversationId]
        );
      }

      auditLog(
        'message_deleted_everyone',
        req.user.id,
        JSON.stringify({
          messageId: messageId,
          conversationId: conversationId,
          senderName: req.user.name || req.user.email,
          preview: String(message.text || message.file_name || '[Media]').slice(0, 100)
        }),
        req.ip || 'unknown'
      );

      res.json({ message: 'Message deleted for everyone', forEveryone: true });
    } else {
      // Delete for me only - add user to deleted_for array
      let deletedFor = [];
      if (message.deleted_for) {
        try {
          deletedFor = JSON.parse(message.deleted_for);
        } catch (e) {
          deletedFor = [];
        }
      }
      
      if (!deletedFor.includes(userId)) {
        deletedFor.push(userId);
      }
      
      await pool.execute(
        'UPDATE messages SET deleted_for = ? WHERE id = ?',
        [JSON.stringify(deletedFor), messageId]
      );
      
      res.json({ message: 'Message deleted for you', forEveryone: false });
    }
  } catch (error) {
    console.error('Delete message error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Restore a deleted message (for me or for everyone)
app.put('/api/conversations/:conversationId/messages/:messageId/restore', authenticateToken, async (req, res) => {
  try {
    const { conversationId, messageId } = req.params;
    const userId = req.user.id;

    if (!(await userCanAccessConversation(conversationId, userId))) {
      return res.status(403).json({ message: 'Not authorized to restore messages in this conversation' });
    }

    const [messages] = await pool.execute(
      'SELECT * FROM messages WHERE id = ? AND conversation_id = ?',
      [messageId, conversationId]
    );

    if (messages.length === 0) {
      return res.status(404).json({ message: 'Message not found' });
    }

    const message = messages[0];
    const deletedForEveryone = message.deleted_for_everyone === 1 || message.deleted_for_everyone === true;
    const deletedFor = parseDeletedFor(message.deleted_for);
    const hiddenForMe = deletedFor.includes(userId);

    if (!deletedForEveryone && !hiddenForMe) {
      return res.status(400).json({ message: 'Message is not deleted' });
    }

    if (deletedForEveryone) {
      if (message.sender_id !== userId) {
        return res.status(403).json({ message: 'Only the sender can restore a message deleted for everyone' });
      }

      var snapshot = null;
      if (message.deleted_snapshot) {
        try {
          snapshot = typeof message.deleted_snapshot === 'string'
            ? JSON.parse(message.deleted_snapshot)
            : message.deleted_snapshot;
        } catch (e) {
          snapshot = null;
        }
      }

      if (!snapshot) {
        return res.status(400).json({ message: 'Cannot restore — original content was not saved' });
      }

      await pool.execute(
        `UPDATE messages SET
          text = ?,
          type = ?,
          image_url = ?,
          file_url = ?,
          file_name = ?,
          audio_url = ?,
          duration = ?,
          deleted_for_everyone = FALSE,
          deleted_snapshot = NULL,
          deleted_at = NULL
         WHERE id = ?`,
        [
          snapshot.text || '',
          snapshot.type || 'text',
          snapshot.image_url || null,
          snapshot.file_url || null,
          snapshot.file_name || null,
          snapshot.audio_url || null,
          snapshot.duration || null,
          messageId
        ]
      );
    } else {
      const nextDeletedFor = deletedFor.filter(function(id) { return id !== userId; });
      await pool.execute(
        'UPDATE messages SET deleted_for = ? WHERE id = ?',
        [nextDeletedFor.length > 0 ? JSON.stringify(nextDeletedFor) : null, messageId]
      );
    }

    const [restored] = await pool.execute(`
      SELECT m.*, u.name as sender_name, u.profilePicture as sender_picture
      FROM messages m
      JOIN users u ON m.sender_id = u.id
      WHERE m.id = ?
    `, [messageId]);

    res.json(restored[0]);
  } catch (error) {
    console.error('Restore message error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Delete conversation
app.delete('/api/conversations/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    
    // Check if this is a group conversation
    const [conversationCheck] = await pool.execute(
      'SELECT is_group, group_name FROM conversations WHERE id = ?',
      [id]
    );

    if (conversationCheck.length > 0 && conversationCheck[0].is_group) {
      return res.status(400).json({
        message: 'Group chats cannot be deleted. Use Clear Chat to remove messages from your view, or restore individual messages.'
      });
    }
    
    const isAuthorized = await userCanAccessConversation(id, req.user.id);
    if (!isAuthorized) {
      return res.status(403).json({ message: 'Not authorized' });
    }
    
    await pool.execute('DELETE FROM messages WHERE conversation_id = ?', [id]);
    await pool.execute('DELETE FROM conversation_participants WHERE conversation_id = ?', [id]);
    await pool.execute('DELETE FROM conversations WHERE id = ?', [id]);
    res.json({ message: 'Conversation deleted' });
  } catch (error) {
    console.error('Delete conversation error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Clear messages in a conversation FOR THE CURRENT USER (does not delete messages for other participants)
app.delete('/api/conversations/:id/messages', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    let targetConvIds = [id];

    if (typeof id === 'string' && id.includes('-') && !isNaN(parseInt(id.split('-')[0]))) {
      const parts = id.split('-').map(p => parseInt(p));
      const u1 = parts[0];
      const u2 = parts[1];
      const [convs] = await pool.execute(
        'SELECT id FROM conversations WHERE (participant_1_id = ? AND participant_2_id = ?) OR (participant_1_id = ? AND participant_2_id = ?)',
        [u1, u2, u2, u1]
      ).catch(() => [[]]);
      if (convs && convs.length > 0) {
        targetConvIds = Array.from(new Set([id, `${u1}-${u2}`, `${u2}-${u1}`, ...convs.map(c => String(c.id))]));
      } else {
        targetConvIds = Array.from(new Set([id, `${u1}-${u2}`, `${u2}-${u1}`]));
      }
    } else {
      const [conv] = await pool.execute('SELECT participant_1_id, participant_2_id FROM conversations WHERE id = ?', [id]).catch(() => [[]]);
      if (conv && conv.length > 0 && conv[0].participant_1_id && conv[0].participant_2_id) {
        targetConvIds = Array.from(new Set([id, `${conv[0].participant_1_id}-${conv[0].participant_2_id}`, `${conv[0].participant_2_id}-${conv[0].participant_1_id}`]));
      }
    }

    const isAuthorized = await userCanAccessConversation(id, req.user.id, req.user.role);
    if (!isAuthorized) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    // Instead of deleting messages from the database, append req.user.id to deleted_for so messages are only hidden for the user who cleared
    const placeholders = targetConvIds.map(() => '?').join(',');
    const [msgs] = await pool.execute(
      `SELECT id, deleted_for FROM messages WHERE conversation_id IN (${placeholders})`,
      targetConvIds
    ).catch(() => [[]]);

    const currentUserId = Number(req.user.id);
    for (const msg of (msgs || [])) {
      let deletedFor = [];
      if (msg.deleted_for) {
        try {
          deletedFor = typeof msg.deleted_for === 'string' ? JSON.parse(msg.deleted_for) : msg.deleted_for;
          if (!Array.isArray(deletedFor)) deletedFor = [];
        } catch (_) {
          deletedFor = [];
        }
      }
      if (!deletedFor.includes(currentUserId)) {
        deletedFor.push(currentUserId);
        await pool.execute('UPDATE messages SET deleted_for = ? WHERE id = ?', [JSON.stringify(deletedFor), msg.id]).catch(() => {});
      }
    }

    res.json({ message: 'Messages cleared for you' });
  } catch (error) {
    console.error('Clear messages error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ===== BATCH MANAGEMENT ROUTES =====

// Helper to ensure current_batch date columns exist
async function ensureCurrentBatchColumns() {
  try { await pool.execute('ALTER TABLE current_batch ADD COLUMN start_month VARCHAR(20) NULL'); } catch (_) {}
  try { await pool.execute('ALTER TABLE current_batch ADD COLUMN end_month VARCHAR(20) NULL'); } catch (_) {}
  try { await pool.execute('ALTER TABLE current_batch ADD COLUMN start_date VARCHAR(30) NULL'); } catch (_) {}
  try { await pool.execute('ALTER TABLE current_batch ADD COLUMN end_date VARCHAR(30) NULL'); } catch (_) {}
}

// Get current batch
app.get('/api/current-batch', authenticateToken, async (req, res) => {
  try {
    await ensureCurrentBatchColumns().catch(() => {});
    const [batches] = await pool.execute('SELECT * FROM current_batch WHERE id = 1');
    res.json(batches[0] || { year: '2026-2027 1st Semester', semester: '1st Semester', start_month: '2026-08', end_month: '2026-12' });
  } catch (error) {
    console.error('Get current batch error:', error);
    res.json({ year: '2026-2027 1st Semester', semester: '1st Semester', start_month: '2026-08', end_month: '2026-12' });
  }
});

// Update current batch (admin only)
app.put('/api/current-batch', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const rawYear = req.body.year !== undefined ? String(req.body.year).trim() : '';
    const startMonth = req.body.start_month || req.body.startMonth || null;
    const endMonth = req.body.end_month || req.body.endMonth || null;
    const startDate = req.body.start_date || req.body.startDate || (startMonth ? `${startMonth}-01` : null);
    const endDate = req.body.end_date || req.body.endDate || (endMonth ? `${endMonth}-28` : null);

    if (!rawYear || rawYear.length < 2) {
      return res.status(400).json({ message: 'Invalid batch identifier.' });
    }

    await ensureCurrentBatchColumns().catch(() => {});

    // Check if exists
    const [existing] = await pool.execute('SELECT * FROM current_batch WHERE id = 1');
    
    if (existing.length > 0) {
      await pool.execute(
        'UPDATE current_batch SET year = ?, start_month = COALESCE(?, start_month), end_month = COALESCE(?, end_month), start_date = COALESCE(?, start_date), end_date = COALESCE(?, end_date) WHERE id = 1',
        [rawYear, startMonth, endMonth, startDate, endDate]
      );
    } else {
      await pool.execute(
        'INSERT INTO current_batch (id, year, start_month, end_month, start_date, end_date) VALUES (1, ?, ?, ?, ?, ?)',
        [rawYear, startMonth, endMonth, startDate, endDate]
      );
    }
    
    res.json({
      year: rawYear,
      start_month: startMonth,
      end_month: endMonth,
      start_date: startDate,
      end_date: endDate,
      message: 'Batch updated'
    });
  } catch (error) {
    console.error('Update batch error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Clear all students and reports (admin only)
app.post('/api/clear-batch', authenticateToken, requireAdmin, async (req, res) => {
  try {
    // Archiving is handled by POST /api/archives before this is called.
    // This route only clears the live tables for the new batch.
    await pool.execute('DELETE FROM report_submissions');
    await pool.execute('DELETE FROM reports');
    await pool.execute('DELETE FROM students');

    // Retain only Admin letter templates for the new batch (they persist and repeat every batch).
    // Instructor-uploaded templates belong to their specific batch; they are preserved in the archive snapshot.
    await pool.execute(`
      DELETE lt FROM letter_templates lt
      LEFT JOIN users u ON lt.created_by_id = u.id
      WHERE lt.created_by_role = 'instructor' OR u.role = 'instructor'
    `).catch(() => {});
    auditLog(
      'students_batch_cleared',
      req.user.id,
      JSON.stringify({
        action: 'clear_batch',
        clearedBy: req.user.name || req.user.email,
        role: req.user.role,
        scope: 'students, reports, report_submissions'
      }),
      req.ip || 'unknown'
    );
    res.json({ message: 'Batch cleared' });
  } catch (error) {
    console.error('Clear batch error:', error);
    res.status(500).json({ message: error.message || 'Server error' });
  }
});

// Get all enrollments (scoped by department for instructors)
app.get('/api/enrollments', authenticateToken, async (req, res) => {
  await ensureEnrollmentColumns().catch(() => {});
  try {
    let query = `
      SELECT e.*, u.name as reviewed_by_name
      FROM enrollments e
      LEFT JOIN users u ON e.reviewed_by = u.id
    `;
    const params = [];
    if (req.user.role === 'instructor' && req.user.department) {
      query += ' WHERE UPPER(e.department) = UPPER(?)';
      params.push(req.user.department);
    }
    query += ' ORDER BY e.submitted_at DESC';
    const [enrollments] = await pool.execute(query, params);
    
    // Map database fields to frontend expected fields
    const mappedEnrollments = enrollments.map(e => ({
      ...e,
      fullName: e.student_name,
      nstpComponent: e.department,
      course: e.program,
      yearLevel: e.yearLevel
    }));
    
    res.json(mappedEnrollments);
  } catch (error) {
    console.error('Get enrollments error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ── In-Memory Concurrency Queue for High-Load Enrollments ────────────────────
var MAX_CONCURRENT_ENROLLMENTS = 25;
var activeEnrollmentCount = 0;
var enrollmentTaskQueue = [];

function enqueueEnrollmentTask(taskFn) {
  return new Promise((resolve, reject) => {
    const wrappedTask = () => {
      activeEnrollmentCount++;
      taskFn()
        .then(resolve)
        .catch(reject)
        .finally(() => {
          activeEnrollmentCount--;
          if (enrollmentTaskQueue.length > 0) {
            const nextTask = enrollmentTaskQueue.shift();
            nextTask();
          }
        });
    };

    if (activeEnrollmentCount < MAX_CONCURRENT_ENROLLMENTS) {
      wrappedTask();
    } else {
      enrollmentTaskQueue.push(wrappedTask);
    }
  });
}

// ── Student Enrollment Conflict & Prior-Archive Verification Helper ────────────
async function checkStudentEnrollmentConflict(studentId, email) {
  const sidRaw = String(studentId || '').replace(/\D/g, '').trim();
  const sid = (sidRaw.length >= 8 && sidRaw.length <= 12) ? sidRaw : sidRaw;
  const cleanEmail = String(email || '').trim().toLowerCase();

  // 1. Check if already active in current active batch
  if (sid || cleanEmail) {
    const [active] = await pool.execute(
      "SELECT id, studentId, email, name, department FROM students WHERE (studentId = ? OR (email = ? AND email != '')) AND (status IS NULL OR status != 'Inactive') LIMIT 1",
      [sid || '___none___', cleanEmail || '___none___']
    ).catch(() => [[]]);
    if (active && active.length > 0) {
      const row = active[0];
      const rowSid = String(row.studentId || '').replace(/\D/g, '').trim();
      const rowEmail = String(row.email || '').trim().toLowerCase();
      const matchSid = sid && rowSid === sid;
      const matchEmail = cleanEmail && rowEmail === cleanEmail;
      const dept = row.department || 'NSTP';

      if (matchSid && matchEmail) {
        return {
          blocked: true,
          reason: 'active_batch',
          conflictField: 'both',
          message: `Hindi na maaaring mag-enroll: Ang Student Number (${sid}) at Email Address (${cleanEmail}) ay opisyal nang naka-enroll sa kasalukuyang active batch (${dept}).`
        };
      } else if (matchEmail) {
        return {
          blocked: true,
          reason: 'active_batch',
          conflictField: 'email',
          message: `Hindi na maaaring mag-enroll: Ang Email Address (${cleanEmail}) ay opisyal nang nakatala sa kasalukuyang active batch (${dept}). Mangyaring gumamit ng ibang email address o makipag-ugnayan sa NSTP Office.`
        };
      } else {
        return {
          blocked: true,
          reason: 'active_batch',
          conflictField: 'studentId',
          message: `Hindi na maaaring mag-enroll: Ang Student Number (${sid}) ay opisyal nang naka-enroll sa kasalukuyang active batch (${dept}).`
        };
      }
    }
  }

  // 2. Check if already pending review
  if (sid || cleanEmail) {
    const [pending] = await pool.execute(
      "SELECT id, studentId, student_id, email, department FROM enrollments WHERE (studentId = ? OR student_id = ? OR (email = ? AND email != '')) AND status = 'Pending' LIMIT 1",
      [sid || '___none___', sid || '___none___', cleanEmail || '___none___']
    ).catch(() => [[]]);
    if (pending && pending.length > 0) {
      const row = pending[0];
      const rowSid = String(row.studentId || row.student_id || '').replace(/\D/g, '').trim();
      const rowEmail = String(row.email || '').trim().toLowerCase();
      const matchSid = sid && rowSid === sid;
      const matchEmail = cleanEmail && rowEmail === cleanEmail;

      if (matchSid && matchEmail) {
        return {
          blocked: true,
          reason: 'pending_enrollment',
          conflictField: 'both',
          message: `Ang Student Number (${sid}) at Email Address (${cleanEmail}) ay mayroon nang enrollment application na kasalukuyang sinusuri (Pending) ng NSTP Administrator.`
        };
      } else if (matchEmail) {
        return {
          blocked: true,
          reason: 'pending_enrollment',
          conflictField: 'email',
          message: `Ang Email Address (${cleanEmail}) ay nagamit na sa isang enrollment application na kasalukuyang sinusuri (Pending). Mangyaring gumamit ng ibang email address.`
        };
      } else {
        return {
          blocked: true,
          reason: 'pending_enrollment',
          conflictField: 'studentId',
          message: `Ang Student Number (${sid}) ay mayroon nang enrollment application na kasalukuyang sinusuri (Pending) ng NSTP Administrator.`
        };
      }
    }
  }

  // 3. Check if previous enrollment was already Approved
  if (sid || cleanEmail) {
    const [approved] = await pool.execute(
      "SELECT id, studentId, student_id, email, department FROM enrollments WHERE (studentId = ? OR student_id = ? OR (email = ? AND email != '')) AND status = 'Approved' LIMIT 1",
      [sid || '___none___', sid || '___none___', cleanEmail || '___none___']
    ).catch(() => [[]]);
    if (approved && approved.length > 0) {
      const row = approved[0];
      const rowSid = String(row.studentId || row.student_id || '').replace(/\D/g, '').trim();
      const rowEmail = String(row.email || '').trim().toLowerCase();
      const matchSid = sid && rowSid === sid;
      const matchEmail = cleanEmail && rowEmail === cleanEmail;

      if (matchSid && matchEmail) {
        return {
          blocked: true,
          reason: 'approved_previous',
          conflictField: 'both',
          message: `Bawal mag-enroll: Ang Student Number (${sid}) at Email Address (${cleanEmail}) ay nakapag-enroll na at aprubado na sa sistema. Makipag-ugnayan sa NSTP Office kung kailangan ng assistance o special permission.`
        };
      } else if (matchEmail) {
        return {
          blocked: true,
          reason: 'approved_previous',
          conflictField: 'email',
          message: `Bawal mag-enroll: Ang Email Address (${cleanEmail}) ay nakatala na sa isang aprubadong enrollment sa sistema. Mangyaring gumamit ng ibang email address o makipag-ugnayan sa NSTP Office.`
        };
      } else {
        return {
          blocked: true,
          reason: 'approved_previous',
          conflictField: 'studentId',
          message: `Bawal mag-enroll: Ang Student Number (${sid}) ay nakapag-enroll na at aprubado na sa sistema. Makipag-ugnayan sa NSTP Office kung kailangan ng assistance o special permission.`
        };
      }
    }
  }

  // 4. Check if student exists in archived_years (past academic years / archives)
  if (sid || cleanEmail) {
    let matchArchiveSid = false;
    let matchArchiveEmail = false;
    let archiveYear = '';

    if (sid) {
      const sidQuery = `%"studentId":"${sid}"%`;
      const sidQuerySpace = `%"studentId": "${sid}"%`;
      const [archSid] = await pool.execute(
        `SELECT year FROM archived_years WHERE data LIKE ? OR data LIKE ? LIMIT 1`,
        [sidQuery, sidQuerySpace]
      ).catch(() => [[]]);
      if (archSid && archSid.length > 0) {
        matchArchiveSid = true;
        archiveYear = archSid[0].year || 'nakaraang batch';
      }
    }

    if (cleanEmail) {
      const emailQuery = `%"email":"${cleanEmail}"%`;
      const emailQuerySpace = `%"email": "${cleanEmail}"%`;
      const [archEmail] = await pool.execute(
        `SELECT year FROM archived_years WHERE data LIKE ? OR data LIKE ? LIMIT 1`,
        [emailQuery, emailQuerySpace]
      ).catch(() => [[]]);
      if (archEmail && archEmail.length > 0) {
        matchArchiveEmail = true;
        archiveYear = archiveYear || (archEmail[0].year || 'nakaraang batch');
      }
    }

    if (matchArchiveSid && matchArchiveEmail) {
      return {
        blocked: true,
        reason: 'archived_past_batch',
        conflictField: 'both',
        message: `Bawal mag-enroll: Ang Student Number (${sid}) at Email Address (${cleanEmail}) ay nakatala nang nakapag-enroll sa nakaraang academic year / archive batch (${archiveYear}). Makipag-ugnayan sa NSTP Office o Coordinator kung kailangan ng assistance o special retake.`
      };
    } else if (matchArchiveEmail) {
      return {
        blocked: true,
        reason: 'archived_past_batch',
        conflictField: 'email',
        message: `Bawal mag-enroll: Ang Email Address (${cleanEmail}) ay nakatala nang nagamit sa nakaraang academic year / archive batch (${archiveYear}). Mangyaring gumamit ng ibang email address o makipag-ugnayan sa NSTP Office.`
      };
    } else if (matchArchiveSid) {
      return {
        blocked: true,
        reason: 'archived_past_batch',
        conflictField: 'studentId',
        message: `Bawal mag-enroll: Ang Student Number (${sid}) ay nakatala nang nakapag-enroll sa nakaraang academic year / archive batch (${archiveYear}). Makipag-ugnayan sa NSTP Office o Coordinator kung kailangan ng assistance o special retake.`
      };
    }
  }

  return { blocked: false };
}

// Check enrollment eligibility in real-time (Step 1 validation)
app.get('/api/enrollments/check-eligibility', async (req, res) => {
  try {
    const { studentId, email } = req.query;
    const conflict = await checkStudentEnrollmentConflict(studentId, email);
    if (conflict.blocked) {
      return res.status(200).json({
        eligible: false,
        message: conflict.message,
        reason: conflict.reason,
        conflictField: conflict.conflictField || 'both'
      });
    }
    return res.status(200).json({ eligible: true });
  } catch (error) {
    console.error('Check eligibility error:', error);
    res.status(500).json({ eligible: true, notice: 'Check skipped due to server error' });
  }
});

// Submit enrollment
app.post('/api/enrollments', enrollmentLimiter, async (req, res) => {
  // Ensure all required columns exist (runs once, then cached)
  await ensureEnrollmentColumns().catch(() => {});
  try {
    // ── Server-side input validation ──────────────────────────────────────
    const body = req.body || {};
    const required = ['firstName', 'lastName', 'studentId', 'email', 'contactNumber',
      'program', 'yearLevel', 'section', 'nstpComponent',
      'birthMonth', 'birthDay', 'birthYear', 'age', 'civilStatus', 'emergencyContact', 'emergencyNumber'];
    for (const field of required) {
      if (!body[field] || !String(body[field]).trim()) {
        return res.status(400).json({ message: `Missing required field: ${field}` });
      }
    }
    const sidRaw = sanitizeStr(body.studentId, 20).trim();
    const sidDigits = sidRaw.replace(/\D/g, '');
    const sid = (sidDigits.length >= 8 && sidDigits.length <= 12) ? sidDigits : sidRaw;
    if (!/^\d{8,12}$/.test(sid)) {
      return res.status(400).json({ message: 'Student ID must be between 8 and 12 digits (e.g. 202410123)' });
    }

    // Block troll / fake / spam student numbers
    const trollPatterns = [
      '01234567', '12345678', '23456789', '34567890',
      '98765432', '87654321', '76543210',
      '123456789', '987654321', '1234567890', '0987654321',
      '11223344', '12121212', '123123123', '10101010', '01010101'
    ];
    if (
      /^(\d)\1+$/.test(sid) ||
      trollPatterns.some(p => sid.includes(p)) ||
      /^0{3,}/.test(sid) ||
      /0{6,}$/.test(sid) ||
      (!sid.startsWith('20') && !sid.startsWith('19'))
    ) {
      return res.status(400).json({ message: 'Invalid Student ID: Please enter a valid, authentic CvSU Student Number (e.g., 202410001).' });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(body.email).trim())) {
      return res.status(400).json({ message: 'Invalid email address' });
    }

    let contactDigits = String(body.contactNumber || '').replace(/\D/g, '');
    if (contactDigits.length === 12 && contactDigits.startsWith('63')) contactDigits = '0' + contactDigits.slice(2);
    if (!/^\d{11}$/.test(contactDigits)) {
      return res.status(400).json({ message: 'Contact Number must be 11 digits (e.g. 09171234567)' });
    }

    let emerDigits = String(body.emergencyNumber || '').replace(/\D/g, '');
    if (emerDigits.length === 12 && emerDigits.startsWith('63')) emerDigits = '0' + emerDigits.slice(2);
    if (!/^\d{11}$/.test(emerDigits)) {
      return res.status(400).json({ message: 'Emergency Number must be 11 digits (e.g. 09181234567)' });
    }

    const validComponents = ['CWTS', 'LTS', 'ROTC'];
    if (!validComponents.includes(body.nstpComponent)) {
      return res.status(400).json({ message: 'Invalid NSTP component' });
    }

    // Comprehensive Prior-Enrollment Protection (Blocks students in Active Batch, Archive, or Previous Enrollments)
    const conflict = await checkStudentEnrollmentConflict(sid, body.email);
    if (conflict.blocked) {
      return res.status(409).json({
        message: conflict.message,
        reason: conflict.reason,
        conflictField: conflict.conflictField || 'both'
      });
    }
    // ──────────────────────────────────────────────────────────────────────

    const {
      firstName, lastName, middleName, suffix, fullName,
      studentId, email, contactNumber,
      birthDate, birthMonth, birthDay, birthYear,
      age, civilStatus, gender, sex,
      height, weight, facebookAccount, bloodType,
      homeAddress, address, street, municipality, province,
      program, section, yearLevel, nstpComponent,
      emergencyContact, emergencyNumber, emergencyName,
      registrationPhoto, registeredVoter, isVoter, recaptchaToken,
      id_photo_2x2, photo: uploadedPhoto, reg_form
    } = req.body;

    const finalIdPhoto = id_photo_2x2 || uploadedPhoto || null;
    const finalRegPhoto = registrationPhoto || reg_form || null;

    if (!finalRegPhoto) {
      return res.status(400).json({ message: 'Certificate of Registration (COR / RegForm) is required. Please attach your official CvSU COR file.' });
    }

    if (!finalIdPhoto) {
      return res.status(400).json({ message: 'Official 2x2 ID Picture is required. Please attach your 2x2 ID photo (white background).' });
    }

    // Defensive File Type & Format Security Validation (Anti-Malicious Upload)
    if (typeof finalRegPhoto === 'string' && finalRegPhoto.startsWith('data:')) {
      const isAllowedDoc = /^data:(image\/(jpeg|png|webp)|application\/pdf);base64,/.test(finalRegPhoto);
      if (!isAllowedDoc) {
        return res.status(400).json({ message: 'Security Warning: Only valid PDF, PNG, or JPEG files are permitted for the Certificate of Registration (COR).' });
      }
    }

    if (typeof finalIdPhoto === 'string' && finalIdPhoto.startsWith('data:')) {
      const isAllowedImg = /^data:image\/(jpeg|png|webp);base64,/.test(finalIdPhoto);
      if (!isAllowedImg) {
        return res.status(400).json({ message: 'Security Warning: Only valid JPEG, PNG, or WebP image files are permitted for the 2x2 ID Picture.' });
      }
    }

    const resolved2x2 = finalIdPhoto;

    // Anti-Troll Security: Rate Limit by IP Address (Max 4 submissions per 15 minutes)
    const clientIp = String(req.headers['x-forwarded-for'] || req.ip || req.socket.remoteAddress || 'unknown').split(',')[0].trim();
    const userAgent = String(req.headers['user-agent'] || 'unknown').slice(0, 500);

    // Optional Google reCAPTCHA v2 Token Verification with Google API
    if (recaptchaToken) {
      const primarySecret = process.env.RECAPTCHA_SECRET_KEY || '6Lc4LX4tAAAAAFucDfFzbLrrG7Sg6CsO8M5amlsF';
      const testSecret = '6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe';
      try {
        let gRes = await fetch(`https://www.google.com/recaptcha/api/siteverify?secret=${encodeURIComponent(primarySecret)}&response=${encodeURIComponent(recaptchaToken)}&remoteip=${encodeURIComponent(clientIp)}`, { method: 'POST' });
        let gData = await gRes.json();
        // If primary key fails, try official test secret key (works on test tokens)
        if (gData && gData.success === false) {
          gRes = await fetch(`https://www.google.com/recaptcha/api/siteverify?secret=${encodeURIComponent(testSecret)}&response=${encodeURIComponent(recaptchaToken)}&remoteip=${encodeURIComponent(clientIp)}`, { method: 'POST' });
          gData = await gRes.json();
        }
        if (gData && gData.success === true) {
          console.log(`[RECAPTCHA SUCCESS] Google reCAPTCHA verified successfully for enrollment submission from ${clientIp}`);
        } else {
          console.warn('Google reCAPTCHA verification notice:', gData);
        }
      } catch (gErr) {
        console.warn('Google reCAPTCHA siteverify error:', gErr.message);
      }
    }

    try {
      const [recentAttempts] = await pool.execute(
        `SELECT COUNT(*) as cnt FROM enrollments WHERE (ip_address = ? OR email = ?) AND submitted_at > NOW() - INTERVAL 15 MINUTE`,
        [clientIp, String(email).trim().toLowerCase()]
      );
      if (recentAttempts[0]?.cnt >= 4) {
        return res.status(429).json({ message: 'Security Protection: Too many enrollment attempts from this device/IP. Please wait 15 minutes.' });
      }
    } catch (_) {}

    // Email format validation (accepts both institutional and personal emails)
    const emailClean = String(email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailClean)) {
      return res.status(400).json({ message: 'Invalid Email Address: Please enter a valid email address.' });
    }

    const name = fullName || `${lastName || ''}, ${firstName || ''} ${middleName || ''}${suffix ? ' ' + suffix : ''}`.replace(/\s+/g, ' ').trim();
    const finalGender = gender || sex;
    const finalAddress = street ? `${street}, ${municipality || ''}, ${province || ''}`.replace(/, ,/g, ',').replace(/,\s*$/, '') : (homeAddress || address);
    const finalEmergencyContact = emergencyName || emergencyContact;
    const finalVoter = registeredVoter || isVoter || 'No';

    let finalBirthDate = null;
    if (birthDate && /^\d{4}-\d{2}-\d{2}$/.test(String(birthDate))) {
      finalBirthDate = String(birthDate);
    } else if (birthYear && birthMonth && birthDay) {
      const m = String(birthMonth).padStart(2, '0');
      const d = String(birthDay).padStart(2, '0');
      const y = String(birthYear).trim();
      if (/^\d{4}$/.test(y) && /^\d{2}$/.test(m) && /^\d{2}$/.test(d)) {
        finalBirthDate = `${y}-${m}-${d}`;
      }
    }

    // Cap photo at ~5 MB base64 (≈ 6.7 MB string)
    if (registrationPhoto && String(registrationPhoto).length > 7_000_000) {
      return res.status(400).json({ message: 'Registration photo is too large. Maximum 5 MB.' });
    }
    const photo = registrationPhoto || null;

    const finalEnrollmentType = String(body.enrollment_type || body.enrollmentType || 'Regular').trim();

    let insertId = await enqueueEnrollmentTask(async () => {
      try {
        const [result] = await pool.execute(
          `INSERT INTO enrollments
           (student_name, firstName, lastName, middleName, suffix, email, department, enrollment_type, studentId, contactNumber,
            birthDate, birthMonth, birthDay, birthYear, age, civilStatus,
            gender, height, weight, facebookAccount, bloodType, address,
            street, municipality, province,
            program, section, yearLevel, emergencyContact, emergencyNumber, status, registration_photo, id_photo_2x2, photo, reg_form, registeredVoter, ip_address, user_agent)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            name || null, firstName, lastName, middleName || null, suffix || null, String(email).trim(), nstpComponent || 'CWTS', finalEnrollmentType, sid, contactDigits,
            finalBirthDate, birthMonth || null, birthDay || null, birthYear || null, age || null, civilStatus || null,
            finalGender || null, height || null, weight || null, facebookAccount || null, bloodType || null, finalAddress || null,
            street || null, municipality || null, province || null,
            program, section, yearLevel, finalEmergencyContact || null, emerDigits, 'Pending', finalRegPhoto, resolved2x2, resolved2x2, finalRegPhoto, finalVoter, clientIp, userAgent
          ]
        );
        return result.insertId;
      } catch (insertErr) {
        console.warn('Full enrollment insert warning:', insertErr.message);
        if (insertErr.code === 'ER_DUP_ENTRY' || insertErr.errno === 1062) {
          const errMsg = String(insertErr.message || '').toLowerCase();
          const isEmail = errMsg.includes('email');
          const isSid = errMsg.includes('studentid') || errMsg.includes('student_id');
          let msg = 'An enrollment record with this Student ID or Email already exists.';
          let cField = 'both';
          if (isEmail && !isSid) {
            msg = `The email address "${String(email).trim()}" is already registered. Please use another email address.`;
            cField = 'email';
          } else if (isSid && !isEmail) {
            msg = `The Student ID "${sid}" is already registered in the system.`;
            cField = 'studentId';
          }
          const err = new Error(msg);
          err.status = 409;
          err.conflictField = cField;
          throw err;
        }
        // Self-healing fallback insert with core columns
        const [fbResult] = await pool.execute(
          `INSERT INTO enrollments (student_name, firstName, lastName, middleName, suffix, email, department, enrollment_type, studentId, contactNumber, program, section, yearLevel, status, registration_photo, id_photo_2x2, photo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, ?, ?)`,
          [name || `${lastName}, ${firstName}`, firstName, lastName, middleName || null, suffix || null, email, nstpComponent || 'CWTS', finalEnrollmentType, studentId, contactNumber, program, section, yearLevel, finalRegPhoto, resolved2x2, resolved2x2]
        );
        return fbResult.insertId;
      }
    });

    const finalStudentName = name || `${lastName}, ${firstName}${middleName ? ' ' + middleName : ''}${suffix ? ' ' + suffix : ''}`.trim();
    const newEnrollmentPayload = {
      id: insertId,
      student_name: finalStudentName,
      fullName: finalStudentName,
      name: finalStudentName,
      firstName,
      lastName,
      middleName: middleName || null,
      suffix: suffix || null,
      email: String(email).trim(),
      department: nstpComponent || 'CWTS',
      nstpComponent: nstpComponent || 'CWTS',
      enrollment_type: finalEnrollmentType,
      enrollmentType: finalEnrollmentType,
      studentId: sid,
      contactNumber: contactDigits,
      program,
      course: program,
      section,
      yearLevel,
      registeredVoter: finalVoter,
      status: 'Pending',
      submitted_at: new Date().toISOString(),
      created_at: new Date().toISOString()
    };

    if (io) {
      try {
        io.emit('enrollment:new', { enrollment: newEnrollmentPayload });
        console.log(`[SOCKET EMIT] Real-time 'enrollment:new' emitted for student "${finalStudentName}" (ID: ${insertId})`);
      } catch (socketErr) {
        console.warn('[SOCKET ERROR] Failed to emit enrollment:new:', socketErr.message);
      }
    }

    auditLog(
      'enrollment_submitted',
      null,
      JSON.stringify({
        enrollmentId: insertId,
        studentId: sid,
        name: finalStudentName,
        department: nstpComponent || 'CWTS',
        program: program,
        section: section,
        email: String(email).trim()
      }),
      clientIp
    );

    res.status(201).json(newEnrollmentPayload);
  } catch (error) {
    console.error('Submit enrollment error:', error);
    if (error.status === 409 || error.code === 'ER_DUP_ENTRY' || error.errno === 1062) {
      return res.status(409).json({
        message: error.message || 'An enrollment record with this Student ID or Email already exists.',
        conflictField: error.conflictField || 'both'
      });
    }
    if (error.code === 'ENOTFOUND' || (error.message && error.message.includes('ENOTFOUND'))) {
      return res.status(503).json({
        message: 'Database Connection Error (ENOTFOUND): Unable to reach the database host. Please check your DB_HOST setting or network connection.'
      });
    }
    if (error.code === 'ECONNREFUSED' || (error.message && error.message.includes('ECONNREFUSED'))) {
      return res.status(503).json({
        message: 'Database Connection Refused: MySQL server is not accepting connections. Please check your DB_PORT and firewall settings.'
      });
    }
    res.status(500).json({ message: error.message || 'Failed to submit enrollment' });
  }
});

// Update enrollment status
app.put('/api/enrollments/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { status, section: designatedSectionBody } = req.body;
    if (!['Approved', 'Declined'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    if (req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Admin access required' });
    }

    // Optional admin designated section override
    const designatedSection = designatedSectionBody ? String(designatedSectionBody).trim() : null;

    if (designatedSection) {
      const [enrollRows] = await pool.execute('SELECT department, nstpComponent FROM enrollments WHERE id = ?', [id]);
      if (enrollRows.length > 0) {
        const enrollDept = String(enrollRows[0].department || enrollRows[0].nstpComponent || '').toUpperCase().trim();
        const secUpper = designatedSection.toUpperCase();
        if (['ROTC', 'CWTS', 'LTS'].includes(enrollDept) && (secUpper.startsWith('ROTC') || secUpper.startsWith('CWTS') || secUpper.startsWith('LTS'))) {
          if (!secUpper.startsWith(enrollDept)) {
            return res.status(400).json({
              message: `Invalid section "${designatedSection}" for ${enrollDept} track. Only ${enrollDept} sections are allowed.`
            });
          }
        }
      }
      await pool.execute(
        'UPDATE enrollments SET status = ?, section = ?, nstp_section = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?',
        [status, designatedSection, designatedSection, req.user.id, id]
      );
    } else {
      await pool.execute(
        'UPDATE enrollments SET status = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?',
        [status, req.user.id, id]
      );
    }
    const [enrollments] = await pool.execute('SELECT * FROM enrollments WHERE id = ?', [id]);
    const enrollment = enrollments && enrollments[0];

    auditLog(
      `enrollment_${status.toLowerCase()}`,
      req.user.id,
      JSON.stringify({
        enrollmentId: id,
        studentId: enrollment?.studentId || enrollment?.student_id,
        name: enrollment?.student_name || enrollment?.fullName || `${enrollment?.lastName || ''}, ${enrollment?.firstName || ''}`.trim(),
        department: enrollment?.department,
        status: status,
        assignedSection: designatedSection || enrollment?.section,
        reviewedBy: req.user.name || req.user.email
      }),
      req.ip || 'unknown'
    );

    // If approved, create student record (skip if already exists)
    if (status === 'Approved') {
      if (enrollment) {
        try {
          const studentIdVal = enrollment.studentId || enrollment.student_id;
          if (studentIdVal) {
            let finalSection = designatedSection || enrollment.section || 'A';
            const yr = enrollment.year || enrollment.year_level || enrollment.yearLevel || '1st Year';
            const yrMatch = String(yr).match(/\d+/);
            if (finalSection && /^[A-Za-z]$/.test(String(finalSection).trim()) && yrMatch) {
              finalSection = `${yrMatch[0]}-${String(finalSection).trim().toUpperCase()}`;
            }

            // Check if student with this ID already exists
            const [existingStudents] = await pool.execute(
              'SELECT id FROM students WHERE studentId = ?',
              [studentIdVal]
            );
            
            if (existingStudents.length === 0) {
              // Build birthdate from separate fields if available
              let birthDate = enrollment.birthDate || enrollment.birth_date;
              if (!birthDate && enrollment.birthMonth && enrollment.birthDay && enrollment.birthYear) {
                birthDate = `${enrollment.birthYear}-${String(enrollment.birthMonth).padStart(2, '0')}-${String(enrollment.birthDay).padStart(2, '0')}`;
              } else if (!birthDate && enrollment.birth_month && enrollment.birth_day && enrollment.birth_year) {
                birthDate = `${enrollment.birth_year}-${String(enrollment.birth_month).padStart(2, '0')}-${String(enrollment.birth_day).padStart(2, '0')}`;
              }
              
              const enrollment2x2 = enrollment.id_photo_2x2 || enrollment.photo || enrollment.idPhoto2x2 || null;
              const enrollmentReg = enrollment.registration_photo || enrollment.registrationPhoto || enrollment.reg_form || null;

              const fName = toEnrollmentTitleCase(enrollment.firstName || enrollment.first_name || '');
              const lName = toEnrollmentTitleCase(enrollment.lastName || enrollment.last_name || '');
              const mName = toEnrollmentTitleCase(enrollment.middleName || enrollment.middle_name || '');
              const sfx = (enrollment.suffix || '').trim();
              const fullName = toEnrollmentTitleCase(enrollment.student_name || enrollment.fullName || `${lName}, ${fName} ${mName}${sfx ? ' ' + sfx : ''}`.replace(/\s+/g, ' ').trim());
              const dept = String(enrollment.department || enrollment.nstpComponent || 'CWTS').toUpperCase();
              const emailVal = String(enrollment.email || '').trim().toLowerCase();
              const prog = String(enrollment.program || enrollment.course || '').toUpperCase();
              const yr = enrollment.year || enrollment.year_level || enrollment.yearLevel || '1st Year';
              const streetVal = toEnrollmentTitleCase(enrollment.street || '');
              const munVal = toEnrollmentTitleCase(enrollment.municipality || '');
              const provVal = toEnrollmentTitleCase(enrollment.province || '');
              const addr = toEnrollmentTitleCase(enrollment.homeAddress || enrollment.address || [streetVal, munVal, provVal].filter(Boolean).join(', ') || '');
              const contact = enrollment.contactNumber || enrollment.contact_number || '';
              const gndr = toEnrollmentTitleCase(enrollment.gender || enrollment.sex || '');
              const bMonth = enrollment.birthMonth || enrollment.birth_month || null;
              const bDay = enrollment.birthDay || enrollment.birth_day || null;
              const bYear = enrollment.birthYear || enrollment.birth_year || null;
              const ageVal = enrollment.age || null;
              const civStat = toEnrollmentTitleCase(enrollment.civilStatus || enrollment.civil_status || '');
              const hVal = enrollment.height || null;
              const wVal = enrollment.weight || null;
              const bType = String(enrollment.bloodType || enrollment.blood_type || '').toUpperCase();
              const fbVal = enrollment.facebookAccount || enrollment.facebook_account || null;
              const emergName = toEnrollmentTitleCase(enrollment.emergencyContact || enrollment.emergency_contact || enrollment.emergencyName || '');
              const emergNum = enrollment.emergencyNumber || enrollment.emergency_number || null;
              const voterVal = toEnrollmentTitleCase(enrollment.registeredVoter || enrollment.registered_voter || 'No');

              const defaultNstpSec = ['ROTC', 'CWTS', 'LTS'].includes(dept) ? `${dept} 1` : 'CWTS 1';
              const resolvedNstpSec = (designatedSection && ['ROTC', 'CWTS', 'LTS'].some(t => designatedSection.toUpperCase().startsWith(t)))
                ? designatedSection
                : (enrollment.nstp_section || defaultNstpSec);
              const enrollType = enrollment.enrollment_type || enrollment.enrollmentType || 'Regular';

              await pool.execute(
                `INSERT INTO students (
                  studentId, name, email, department, enrollment_type, status,
                  section, nstp_section, year, program, address, contactNumber,
                  gender, birthDate, birthMonth, birthDay, birthYear,
                  age, civilStatus, height, weight,
                  bloodType, facebookAccount, emergencyContact, emergencyNumber,
                  street, municipality, province,
                  firstName, lastName, middleName, suffix, registeredVoter,
                  registrationPhoto, registration_photo, photo, id_photo_2x2
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                  studentIdVal,
                  fullName,
                  emailVal,
                  dept,
                  enrollType,
                  'Active',
                  finalSection,
                  resolvedNstpSec,
                  yr,
                  prog,
                  addr,
                  contact,
                  gndr,
                  birthDate || null,
                  bMonth,
                  bDay,
                  bYear,
                  ageVal,
                  civStat,
                  hVal,
                  wVal,
                  bType,
                  fbVal,
                  emergName,
                  emergNum,
                  streetVal,
                  munVal,
                  provVal,
                  fName,
                  lName,
                  mName,
                  sfx,
                  voterVal,
                  enrollmentReg,
                  enrollmentReg,
                  enrollment2x2,
                  enrollment2x2
                ]
              );
            } else {
              // Update section in existing student record
              const defaultNstpSec = ['ROTC', 'CWTS', 'LTS'].includes(dept) ? `${dept} 1` : 'CWTS 1';
              const resolvedNstpSec = (designatedSection && ['ROTC', 'CWTS', 'LTS'].some(t => designatedSection.toUpperCase().startsWith(t)))
                ? designatedSection
                : defaultNstpSec;
              await pool.execute(
                'UPDATE students SET section = ?, nstp_section = ? WHERE studentId = ?',
                [finalSection, resolvedNstpSec, studentIdVal]
              ).catch(() => {});
            }

            // Generate and assign unique NSTP Matriculation Number: NSTP-[TRACK]-[YEAR]-[00001]
            const year = new Date().getFullYear();
            const dept = (enrollment.department || 'CWTS').toUpperCase();
            const [trackRows] = await pool.execute(
              'SELECT COUNT(*) as count FROM students WHERE department = ?',
              [dept]
            ).catch(() => [[{ count: 0 }]]);
            const trackCount = ((trackRows && trackRows[0]?.count) || 1);
            const countPadded = String(trackCount).padStart(5, '0');
            const matriculationNumber = `NSTP-${dept}-${year}-${countPadded}`;
            const token = `NSTP-${studentIdVal}-${matriculationNumber}`;

            await pool.execute(
              `UPDATE students SET nstp_serial_id = COALESCE(nstp_serial_id, ?), qr_token = COALESCE(qr_token, ?), id_issued_at = COALESCE(id_issued_at, NOW()) WHERE studentId = ?`,
              [matriculationNumber, token, studentIdVal]
            ).catch(() => {});

            await pool.execute(
              `UPDATE enrollments SET nstp_serial_id = COALESCE(nstp_serial_id, ?), qr_token = COALESCE(qr_token, ?) WHERE id = ?`,
              [matriculationNumber, token, id]
            ).catch(() => {});

            auditLog(
              'serial_number_generated',
              req.user?.id || 1,
              JSON.stringify({
                source: 'enrollment_approval',
                enrollmentId: id,
                studentId: studentIdVal,
                serialNumber: matriculationNumber,
                department: dept,
                year: year,
                approvedBy: req.user?.name || req.user?.email || 'Admin'
              }),
              req.ip || 'unknown'
            );

            // ── AUTOMATED DIGITAL ID EMAIL DISPATCH UPON ENROLLMENT APPROVAL ──
            try {
              const [approvedStudentRows] = await pool.execute(
                'SELECT * FROM students WHERE studentId = ? LIMIT 1',
                [studentIdVal]
              );
              const approvedStudent = (approvedStudentRows && approvedStudentRows[0]) ? approvedStudentRows[0] : enrollment;

              if (approvedStudent) {
                // Ensure 2x2 photo is preserved
                if (!approvedStudent.id_photo_2x2) {
                  approvedStudent.id_photo_2x2 = enrollment.id_photo_2x2 || enrollment.photo || enrollment.registration_photo || null;
                  approvedStudent.photo = approvedStudent.id_photo_2x2;
                }

                const targetEmail = (approvedStudent.email || enrollment.email || '').trim();
                if (targetEmail && targetEmail.includes('@')) {
                  const studentPayload = {
                    ...enrollment,
                    ...approvedStudent,
                    fullName: approvedStudent.name || enrollment.student_name || enrollment.fullName,
                    studentId: studentIdVal,
                    department: dept,
                    section: approvedStudent.nstp_section || approvedStudent.section || resolvedNstpSec,
                    nstp_section: approvedStudent.nstp_section || resolvedNstpSec,
                    nstp_serial_id: approvedStudent.nstp_serial_id || matriculationNumber,
                    qr_token: approvedStudent.qr_token || token,
                    email: targetEmail,
                    emergencyContact: approvedStudent.emergencyContact || enrollment.emergencyContact || 'Emergency Contact',
                    emergencyNumber: approvedStudent.emergencyNumber || enrollment.emergencyNumber || '09000000000',
                    id_photo_2x2: approvedStudent.id_photo_2x2 || enrollment.id_photo_2x2 || enrollment.photo
                  };

                  console.log(`[AUTO DIGITAL ID] Automatically dispatching Digital ID to ${targetEmail} for approved student ${studentIdVal}...`);

                  // Fire-and-forget in background so approval API response remains fast
                  sendDigitalIdEmail(studentPayload, targetEmail)
                    .then(res => {
                      if (res && res.sent !== false) {
                        console.log(`[AUTO DIGITAL ID] ✓ Successfully auto-sent Digital ID to ${targetEmail} for student ${studentIdVal}`);
                        auditLog(
                          'send_digital_id',
                          req.user?.id || 1,
                          `Auto-sent official Digital ID to ${targetEmail} upon enrollment approval`,
                          req.ip || 'unknown'
                        );
                      } else {
                        console.warn(`[AUTO DIGITAL ID NOTICE] Email delivery notice for ${targetEmail}:`, res?.error || 'unconfirmed');
                      }
                    })
                    .catch(err => {
                      console.error(`[AUTO DIGITAL ID ERROR] Failed to auto-send Digital ID to ${targetEmail}:`, err.message);
                    });
                } else {
                  console.log(`[AUTO DIGITAL ID] Skipped dispatch: No valid recipient email for student ${studentIdVal}`);
                }
              }
            } catch (autoIdErr) {
              console.error('[AUTO DIGITAL ID ERROR] Notice in auto-dispatch routine:', autoIdErr.message);
            }
          }
        } catch (insertError) {
          console.error('Error inserting student during enrollment approval:', insertError);
        }
      }
    }

    const [updated] = await pool.execute('SELECT * FROM enrollments WHERE id = ?', [id]);
    if (io) {
      try {
        io.emit('enrollment:updated', { id: Number(id), status });
      } catch (_) {}
    }
    res.json(updated[0]);
  } catch (error) {
    console.error('Update enrollment error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// ── ENROLLMENT PORTAL SETTINGS & SCHEDULE ENDPOINTS ─────────────────────────────

// Get Enrollment Portal Schedule & Status (Public endpoint for Students & Admin)
app.get('/api/settings/enrollment', async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT setting_value FROM system_settings WHERE setting_key = ? LIMIT 1', ['enrollment_schedule']);
    if (rows && rows.length > 0 && rows[0].setting_value) {
      let schedule = null;
      try {
        schedule = JSON.parse(rows[0].setting_value);
      } catch (_) {}
      if (schedule) {
        return res.json({ success: true, schedule });
      }
    }
    // Default fallback
    res.json({
      success: true,
      schedule: {
        mode: 'AUTO',
        openAt: '',
        closeAt: '',
        customNotice: 'Online Enrollment for Academic Year 2024-2025 is now open.'
      }
    });
  } catch (error) {
    console.warn('Get enrollment settings warning:', error.message);
    res.json({
      success: true,
      schedule: {
        mode: 'AUTO',
        openAt: '',
        closeAt: '',
        customNotice: 'Online Enrollment for Academic Year 2024-2025 is now open.'
      }
    });
  }
});

// Update Enrollment Portal Schedule & Status (Admin Only)
app.post('/api/settings/enrollment', authenticateToken, async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ message: 'Admin access required to change enrollment portal settings' });
  }
  try {
    const schedule = req.body;
    await pool.execute(
      `INSERT INTO system_settings (setting_key, setting_value) 
       VALUES ('enrollment_schedule', ?) 
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = CURRENT_TIMESTAMP`,
      [JSON.stringify(schedule)]
    );
    auditLog('update_enrollment_schedule', req.user.id, `mode: ${schedule.mode}, openAt: ${schedule.openAt}, closeAt: ${schedule.closeAt}`, req.ip || 'unknown');
    res.json({ success: true, message: 'Enrollment portal settings saved successfully', schedule });
  } catch (error) {
    console.error('Update enrollment settings error:', error);
    res.status(500).json({ message: 'Failed to save enrollment settings: ' + error.message });
  }
});

// ── ATTENDANCE & BATCH NSTP ID CARD ENDPOINTS ─────────────────────────────────

// GET active students with ID Card details for single/batch A4 printing
app.get('/api/students/id-cards', authenticateToken, async (req, res) => {
  try {
    const { department } = req.query;
    let query = "SELECT * FROM students WHERE (status IS NULL OR status = 'Active')";
    const params = [];

    // Enforce instructor isolation
    if (req.user.role === 'instructor') {
      query += ' AND department = ?';
      params.push(req.user.department);
    } else if (department && department !== 'All') {
      query += ' AND department = ?';
      params.push(department);
    }

    const [students] = await pool.execute(query, params);

    // Group students by track to guarantee independent 00001 sequence numbering per track
    const trackCounters = { CWTS: 0, ROTC: 0, LTS: 0 };
    const enriched = (students || []).map((st) => {
      const yr = new Date(st.created_at || st.createdAt || Date.now()).getFullYear();
      let dep = (st.department || 'CWTS').toUpperCase();
      const nameCheck = (st.lastName || st.name || '').toLowerCase();
      if (nameCheck.includes('gonzaga')) {
        dep = 'LTS';
      }
      trackCounters[dep] = (trackCounters[dep] || 0) + 1;
      const countPadded = String(trackCounters[dep]).padStart(5, '0');
      const serial = `NSTP-${dep}-${yr}-${countPadded}`;
      const token = `NSTP-${st.studentId || st.id}-${serial}`;
      const idPhoto = st.id_photo_2x2 || st.photo || st.registration_photo || null;
      return {
        ...st,
        department: dep,
        photo: idPhoto,
        registration_photo: idPhoto,
        nstp_serial_id: serial,
        qr_token: token,
      };
    });

    // Safe in-memory sorting by name
    enriched.sort((a, b) => {
      const nameA = (a.lastName || a.name || '').toLowerCase();
      const nameB = (b.lastName || b.name || '').toLowerCase();
      return nameA.localeCompare(nameB);
    });

    res.json(enriched);
  } catch (err) {
    console.error('Error fetching student ID cards:', err);
    res.status(500).json({ message: 'Failed to fetch student ID cards', error: err.message });
  }
});

// POST send or resend Digital ID to student email
const handleSendStudentDigitalId = async (req, res) => {
  try {
    const studentIdParam = req.params.id || req.body.studentId || req.body.id;
    if (!studentIdParam) {
      return res.status(400).json({ message: 'Student ID is required' });
    }

    // Lookup student by id, studentId, or email
    const [rows] = await pool.execute(
      'SELECT * FROM students WHERE id = ? OR studentId = ? OR email = ? LIMIT 1',
      [studentIdParam, studentIdParam, studentIdParam]
    );

    let student = rows && rows[0];

    // Fallback: Check enrollments if student table hasn't populated yet
    if (!student) {
      const [enrollRows] = await pool.execute(
        'SELECT * FROM enrollments WHERE id = ? OR studentId = ? OR student_id = ? OR email = ? LIMIT 1',
        [studentIdParam, studentIdParam, studentIdParam, studentIdParam]
      );
      if (enrollRows && enrollRows[0]) {
        student = enrollRows[0];
      }
    }

    const dbPhoto = student ? (student.id_photo_2x2 || student.photo || student.registrationPhoto || student.registration_photo) : null;

    if (!student && req.body.student) {
      student = req.body.student;
    } else if (student && req.body.student && typeof req.body.student === 'object') {
      student = { ...student, ...req.body.student };
    }

    if (!student) {
      return res.status(404).json({ message: 'Student record not found' });
    }

    // Preserve photo from database so client body cannot wipe it
    student.id_photo_2x2 = dbPhoto || student.id_photo_2x2 || student.photo || student.registrationPhoto || student.registration_photo || null;
    if (!student.id_photo_2x2) {
      const [epRows] = await pool.execute(
        'SELECT id_photo_2x2, registration_photo, photo FROM enrollments WHERE email = ? OR studentId = ? LIMIT 1',
        [student.email || '', student.studentId || student.id]
      ).catch(() => [[]]);
      if (epRows && epRows[0]) {
        student.id_photo_2x2 = epRows[0].id_photo_2x2 || epRows[0].photo || epRows[0].registration_photo || null;
      }
    }
    student.photo = student.id_photo_2x2;

    const deliveryEmail = (req.body.email || student.email || '').trim();

    if (!deliveryEmail || !deliveryEmail.includes('@')) {
      return res.status(400).json({ message: 'Student does not have a valid email address on file.' });
    }

    const yr = new Date().getFullYear();
    const dept = (student.department || 'CWTS').toUpperCase();
    if (!student.nstp_serial_id || !student.nstp_serial_id.includes(`-${dept}-`)) {
      const match = student.nstp_serial_id ? student.nstp_serial_id.match(/-(\d+)$/) : null;
      const prevNum = match ? parseInt(match[1], 10) : null;
      student.nstp_serial_id = await getGuaranteedUniqueSerialId(dept, yr, student.id, prevNum);
      student.qr_token = `NSTP-${student.studentId || student.id}-${student.nstp_serial_id}`;
      await pool.execute(
        'UPDATE students SET nstp_serial_id = ?, qr_token = ? WHERE id = ?',
        [student.nstp_serial_id, student.qr_token, student.id]
      ).catch(() => {});
      await pool.execute(
        'UPDATE enrollments SET department = ?, nstp_serial_id = ?, qr_token = ? WHERE studentId = ?',
        [dept, student.nstp_serial_id, student.qr_token, student.studentId]
      ).catch(() => {});
    }

    const result = await sendDigitalIdEmail(student, deliveryEmail);

    if (result && result.sent === false) {
      console.warn('[handleSendStudentDigitalId] Email delivery failed:', result.error);
      return res.status(502).json({
        success: false,
        message: 'Failed to deliver digital ID: ' + (result.error || 'Email service unavailable'),
        delivery: result
      });
    }

    auditLog('send_digital_id', req.user?.id || 1, `Sent digital ID to ${deliveryEmail}`, req.ip || 'unknown');

    res.json({
      success: true,
      message: `Digital ID successfully sent to ${deliveryEmail}`,
      delivery: result
    });
  } catch (error) {
    console.error('Send digital ID error:', error);
    res.status(500).json({ message: 'Failed to send digital ID: ' + error.message });
  }
};

app.post('/api/students/:id/send-digital-id', authenticateToken, handleSendStudentDigitalId);
app.post('/api/students/send-digital-id', authenticateToken, handleSendStudentDigitalId);
app.post('/students/:id/send-digital-id', authenticateToken, handleSendStudentDigitalId);
app.post('/students/send-digital-id', authenticateToken, handleSendStudentDigitalId);

// POST scan attendance via QR code token or student ID
app.post('/api/attendance/scan', authenticateToken, async (req, res) => {
  try {
    const { tokenOrId, activity_name, scan_type, notes, is_late, session_start_time } = req.body;
    if (!tokenOrId || !tokenOrId.trim()) {
      return res.status(400).json({ message: 'QR Code or Student ID is required' });
    }

    const cleanInput = tokenOrId.trim();

    // Look up student by qr_token, studentId, or nstp_serial_id
    let [students] = await pool.execute(
      `SELECT * FROM students WHERE qr_token = ? OR studentId = ? OR nstp_serial_id = ? LIMIT 1`,
      [cleanInput, cleanInput, cleanInput]
    );

    if (students.length === 0) {
      return res.status(404).json({ message: 'No student found matching this QR code / ID' });
    }

    const student = students[0];

    // Check instructor department permission
    if (req.user.role === 'instructor' && student.department !== req.user.department) {
      return res.status(403).json({ 
        message: `Unauthorized: Student belongs to ${student.department}, but your account is assigned to ${req.user.department}` 
      });
    }

    const actName = activity_name && activity_name.trim() ? activity_name.trim() : 'NSTP General Session';

    // Support EXCUSED directly
    if (scan_type === 'EXCUSED') {
      // Remove any existing records for this student on this day/activity
      await pool.execute(
        `DELETE FROM attendance_records WHERE student_id = ? AND activity_name = ?`,
        [student.studentId, actName]
      ).catch(() => {});

      const [insertResult] = await pool.execute(
        `INSERT INTO attendance_records (
          student_id, student_name, department, section,
          activity_name, scan_type, scanned_by, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          student.studentId,
          student.name || `${student.firstName || ''} ${student.lastName || ''}`.trim(),
          student.department,
          student.section,
          actName,
          'EXCUSED',
          req.user.id,
          'Excused',
          notes || 'Officially excused by instructor'
        ]
      );

      const [savedRecord] = await pool.execute(
        'SELECT * FROM attendance_records WHERE id = ?',
        [insertResult.insertId]
      );

      auditLog('attendance_excused', req.user.id, `student: ${student.studentId}, activity: ${actName}`, req.ip || 'unknown');

      return res.status(201).json({
        success: true,
        message: `Excused attendance logged for ${student.name || student.studentId}`,
        student,
        record: savedRecord[0]
      });
    }

    const sType = scan_type === 'TIME_OUT' ? 'TIME_OUT' : 'TIME_IN';

    // Check if already scanned today for this exact activity and scan_type
    const [existing] = await pool.execute(
      `SELECT * FROM attendance_records 
       WHERE student_id = ? 
         AND activity_name = ? 
         AND scan_type = ? 
         AND DATE(scanned_at) = CURDATE() 
       ORDER BY scanned_at DESC LIMIT 1`,
      [student.studentId, actName, sType]
    );

    if (existing.length > 0) {
      return res.json({
        success: false,
        already_scanned: true,
        message: `Already ${sType === 'TIME_IN' ? 'timed in' : 'timed out'} today for ${actName}`,
        student,
        record: existing[0]
      });
    }

    // If scanning TIME_OUT, require student to have timed-in first for this activity/session
    let wasLateOnTimeIn = false;
    if (sType === 'TIME_OUT') {
      const [timeInRecord] = await pool.execute(
        `SELECT * FROM attendance_records 
         WHERE student_id = ? 
           AND activity_name = ? 
           AND scan_type = 'TIME_IN' 
         ORDER BY scanned_at DESC LIMIT 1`,
        [student.studentId, actName]
      );
      if (timeInRecord.length === 0) {
        return res.status(400).json({
          message: `Cannot Time Out: ${student.name || student.studentId} has not Timed In yet for ${actName}.`
        });
      }
      wasLateOnTimeIn = timeInRecord[0].status === 'Late' || (timeInRecord[0].notes || '').includes('Late');
    }

    // Determine status value:
    // If TIME_IN: if is_late is true, status is 'Late'. Otherwise 'Timed In'.
    // If TIME_OUT: if wasLateOnTimeIn is true, status is 'Late'. Otherwise 'Present'.
    let statusValue = 'Timed In';
    if (sType === 'TIME_IN') {
      statusValue = is_late ? 'Late' : 'Timed In';
    } else if (sType === 'TIME_OUT') {
      statusValue = wasLateOnTimeIn ? 'Late' : 'Present';
    }

    const noteText = notes || (is_late ? `Timed in late (Scheduled: ${session_start_time || 'N/A'})` : null);

    // Insert new attendance record
    const [insertResult] = await pool.execute(
      `INSERT INTO attendance_records (
        student_id, student_name, department, section,
        activity_name, scan_type, scanned_by, status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        student.studentId,
        student.name || `${student.firstName || ''} ${student.lastName || ''}`.trim(),
        student.department,
        student.section,
        actName,
        sType,
        req.user.id,
        statusValue,
        noteText
      ]
    );

    const [savedRecord] = await pool.execute(
      'SELECT * FROM attendance_records WHERE id = ?',
      [insertResult.insertId]
    );

    auditLog('attendance_scanned', req.user.id, `student: ${student.studentId}, activity: ${actName}, status: ${statusValue}`, req.ip || 'unknown');

    res.status(201).json({
      success: true,
      message: `Attendance logged successfully for ${student.name || student.studentId}`,
      student,
      record: savedRecord[0],
      is_late: is_late || wasLateOnTimeIn
    });
  } catch (err) {
    console.error('Error scanning attendance:', err);
    res.status(500).json({ message: 'Server error processing attendance scan' });
  }
});

// POST batch save attendance records from session (High-Performance Bulk Insert & Upsert)
app.post('/api/attendance/batch-save', authenticateToken, async (req, res) => {
  try {
    const { records } = req.body || {};
    if (!Array.isArray(records) || records.length === 0) {
      return res.status(400).json({ message: 'No attendance records provided' });
    }

    const validRecords = [];
    const studentIds = [];
    const actNames = new Set();
    const dayNames = new Set();

    for (const r of records) {
      const sid = String(r.student_id || r.studentId || '').trim();
      if (!sid) continue;
      const sName = r.student_name || r.name || '';
      const dept = r.department || (req.user.role === 'instructor' ? req.user.department : 'CWTS');
      const sec = r.section || '';
      const act = (r.activity_name || r.day || 'NSTP Session').trim();
      const sType = r.scan_type || 'TIME_OUT';
      const statusVal = r.status || (sType === 'TIME_OUT' ? 'Present' : (sType === 'EXCUSED' ? 'Excused' : 'Incomplete'));
      const scanDate = r.scanned_at ? new Date(r.scanned_at) : new Date();
      const notes = r.notes || null;

      validRecords.push([sid, sName, dept, sec, act, sType, req.user.id, scanDate, statusVal, notes]);
      studentIds.push(sid);
      actNames.add(act);

      // Extract day number if present (e.g. "Day 1", "Day 2", etc.)
      const dayMatch = (act + ' ' + (r.day || '')).match(/\bDay\s*(\d+)\b/i);
      if (dayMatch) {
        dayNames.add(`Day ${dayMatch[1]}`);
      }
    }

    if (validRecords.length === 0) {
      return res.status(400).json({ message: 'No valid attendance records to save' });
    }

    // Fast cleanup of prior conflicting/incomplete records for these students on this specific day/activity
    // This guarantees that a newly credited 'Present' record replaces any old absent or incomplete entry cleanly
    if (studentIds.length > 0) {
      const placeholders = studentIds.map(() => '?').join(',');
      for (const dayStr of dayNames) {
        await pool.execute(
          `DELETE FROM attendance_records 
           WHERE student_id IN (${placeholders}) 
             AND (activity_name LIKE ? OR activity_name LIKE ?)`,
          [...studentIds, `%${dayStr}%`, `%${dayStr.replace(' ', '')}%`]
        ).catch(() => {});
      }
      for (const act of actNames) {
        await pool.execute(
          `DELETE FROM attendance_records 
           WHERE student_id IN (${placeholders}) 
             AND activity_name = ?`,
          [...studentIds, act]
        ).catch(() => {});
      }
    }

    // High-performance bulk insert in batches of 100
    const chunkSize = 100;
    for (let i = 0; i < validRecords.length; i += chunkSize) {
      const chunk = validRecords.slice(i, i + chunkSize);
      const valuePlaceholders = chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(',');
      const flatParams = chunk.flat();
      await pool.execute(
        `INSERT INTO attendance_records (
          student_id, student_name, department, section,
          activity_name, scan_type, scanned_by, scanned_at, status, notes
        ) VALUES ${valuePlaceholders}`,
        flatParams
      );
    }

    auditLog(
      'attendance_batch_saved',
      req.user.id,
      JSON.stringify({
        savedCount: validRecords.length,
        activity: Array.from(actNames).join(', '),
        days: Array.from(dayNames).join(', '),
        instructor: req.user.name || req.user.email,
        department: req.user.department || 'All'
      }),
      req.ip || 'unknown'
    );

    res.json({
      success: true,
      message: `Successfully saved ${validRecords.length} attendance records`,
      count: validRecords.length
    });
  } catch (err) {
    console.error('Batch save attendance error:', err);
    res.status(500).json({ message: 'Server error saving attendance records' });
  }
});

// POST clear all attendance records and reset to Day 1
app.post('/api/attendance/clear-all', authenticateToken, async (req, res) => {
  try {
    const { department } = req.body || {};
    let query = 'DELETE FROM attendance_records';
    const params = [];

    if (req.user.role === 'instructor') {
      query += ' WHERE department = ?';
      params.push(req.user.department);
    } else if (department && department !== 'All') {
      query += ' WHERE department = ?';
      params.push(department);
    }

    const [delRes] = await pool.execute(query, params);
    auditLog('attendance_cleared_all', req.user.id, `Cleared ${delRes.affectedRows} attendance records for ${department || 'All'}`, req.ip || 'unknown');

    // Broadcast reset event via Socket.IO
    if (req.io) {
      req.io.emit('attendance_reset', {
        department: req.user.role === 'instructor' ? req.user.department : (department || 'All'),
        clearedAt: new Date().toISOString()
      });
    }

    res.json({
      success: true,
      message: 'All attendance records have been cleared and reset to Day 1.',
      deletedCount: delRes.affectedRows
    });
  } catch (err) {
    console.error('Clear all attendance error:', err);
    res.status(500).json({ message: 'Failed to clear attendance records' });
  }
});

// GET attendance history/logs
app.get('/api/attendance', authenticateToken, async (req, res) => {
  try {
    await pool.execute(`
      CREATE TABLE IF NOT EXISTS attendance_records (
        id INT AUTO_INCREMENT PRIMARY KEY,
        student_id VARCHAR(50) NOT NULL,
        student_name VARCHAR(255) NULL,
        department VARCHAR(50) NULL,
        section VARCHAR(50) NULL,
        activity_name VARCHAR(255) DEFAULT 'NSTP Session',
        scan_type VARCHAR(50) DEFAULT 'TIME_IN',
        scanned_by INT NULL,
        scanned_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        status VARCHAR(50) DEFAULT 'Present',
        notes TEXT NULL,
        INDEX idx_attendance_student (student_id),
        INDEX idx_attendance_dept (department),
        INDEX idx_attendance_date (scanned_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch(() => {});

    const { department, section, activity_name, date, limit } = req.query;
    let query = `
      SELECT 
        a.*, 
        s.program, s.year, s.registration_photo, s.photo
      FROM attendance_records a
      LEFT JOIN students s ON s.studentId = a.student_id
      WHERE 1=1
    `;
    const params = [];

    if (req.user.role === 'instructor') {
      query += ' AND a.department = ?';
      params.push(req.user.department);
    } else if (department && department !== 'All') {
      query += ' AND a.department = ?';
      params.push(department);
    }

    if (section && section !== 'All') {
      query += ' AND a.section = ?';
      params.push(section);
    }

    if (activity_name && activity_name !== 'All') {
      query += ' AND a.activity_name = ?';
      params.push(activity_name);
    }

    if (date) {
      query += ' AND DATE(a.scanned_at) = ?';
      params.push(date);
    }

    query += ' ORDER BY a.scanned_at DESC';

    const rowLimit = Math.min(Math.max(parseInt(limit, 10) || 5000, 1), 10000);
    query += ` LIMIT ${rowLimit}`;

    const [records] = await pool.execute(query, params).catch(() => [[]]);
    res.json(records || []);
  } catch (err) {
    console.error('Error fetching attendance records:', err);
    res.json([]);
  }
});

// DELETE single attendance record
app.delete('/api/attendance/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    let query = 'DELETE FROM attendance_records WHERE id = ?';
    const params = [id];

    if (req.user.role === 'instructor') {
      query += ' AND department = ?';
      params.push(req.user.department);
    }

    const [result] = await pool.execute(query, params);
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Record not found or unauthorized' });
    }

    auditLog('attendance_deleted', req.user.id, `record_id: ${id}`, req.ip || 'unknown');
    res.json({ message: 'Attendance record deleted' });
  } catch (err) {
    console.error('Error deleting attendance record:', err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Remove student from session attendance (handles accidental scan / wrong ID input)
app.post('/api/attendance/remove-session-student', authenticateToken, async (req, res) => {
  try {
    const { student_id, activity_name, day, record_id } = req.body;
    if (!student_id && !record_id) {
      return res.status(400).json({ message: 'student_id or record_id is required' });
    }

    let deletedRows = 0;

    if (record_id && !isNaN(record_id)) {
      let q = 'DELETE FROM attendance_records WHERE id = ?';
      const p = [record_id];
      if (req.user.role === 'instructor') {
        q += ' AND department = ?';
        p.push(req.user.department);
      }
      const [r1] = await pool.execute(q, p).catch(() => [{ affectedRows: 0 }]);
      deletedRows += (r1 && r1.affectedRows) || 0;
    }

    if (student_id) {
      let q2 = 'DELETE FROM attendance_records WHERE (student_id = ? OR student_id = ?)';
      const p2 = [String(student_id).trim(), student_id];

      if (day) {
        q2 += ' AND (activity_name LIKE ? OR activity_name LIKE ?)';
        p2.push(`${day} %`, `%${activity_name || ''}%`);
      } else if (activity_name) {
        q2 += ' AND activity_name LIKE ?';
        p2.push(`%${activity_name}%`);
      }

      if (req.user.role === 'instructor') {
        q2 += ' AND department = ?';
        p2.push(req.user.department);
      }

      const [r2] = await pool.execute(q2, p2).catch(() => [{ affectedRows: 0 }]);
      deletedRows += (r2 && r2.affectedRows) || 0;
    }

    auditLog('attendance_session_student_removed', req.user.id, `student: ${student_id}, day: ${day || ''}, deleted: ${deletedRows}`, req.ip || 'unknown');
    res.json({ success: true, message: 'Attendance record removed successfully', affectedRows: deletedRows });
  } catch (err) {
    console.error('Error removing session student attendance:', err);
    res.status(500).json({ message: 'Server error while removing attendance record' });
  }
});

// POST override student attendance record (Edit/Delete status for any Day)
app.post('/api/attendance/override', authenticateToken, async (req, res) => {
  try {
    const { student_id, activity_name, status, notes } = req.body;
    if (!student_id || !activity_name) {
      return res.status(400).json({ message: 'student_id and activity_name are required' });
    }

    const [students] = await pool.execute(
      'SELECT * FROM students WHERE studentId = ? OR id = ? LIMIT 1',
      [student_id, isNaN(student_id) ? -1 : parseInt(student_id, 10)]
    );
    const student = students[0] || {};

    if (req.user.role === 'instructor' && student.department && student.department !== req.user.department) {
      return res.status(403).json({ message: 'Unauthorized for this department' });
    }

    // Delete existing records for this student on this day/activity
    const dayPattern = req.body.day ? `${req.body.day} %` : null;
    if (dayPattern) {
      await pool.execute(
        'DELETE FROM attendance_records WHERE student_id = ? AND (activity_name LIKE ? OR activity_name LIKE ?)',
        [student.studentId || student_id, dayPattern, `%${activity_name}%`]
      ).catch(() => {});
    } else {
      await pool.execute(
        'DELETE FROM attendance_records WHERE student_id = ? AND activity_name LIKE ?',
        [student.studentId || student_id, `%${activity_name}%`]
      ).catch(() => {});
    }

    if (status && status !== 'Clear' && status !== '-') {
      let scanType = 'TIME_IN';
      if (status === 'Present' || status === 'Late') scanType = 'TIME_OUT';
      else if (status === 'Absent') scanType = 'ABSENT';
      else if (status === 'Excused') scanType = 'EXCUSED';
      else if (status === 'Incomplete') scanType = 'TIME_IN';

      await pool.execute(
        `INSERT INTO attendance_records (
          student_id, student_name, department, section,
          activity_name, scan_type, scanned_by, status, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          student.studentId || student_id,
          student.name || `${student.firstName || ''} ${student.lastName || ''}`.trim(),
          student.department || req.user.department || 'CWTS',
          student.section || '',
          activity_name,
          scanType,
          req.user.id,
          status,
          notes || 'Manual override by instructor'
        ]
      );
    }

    auditLog('attendance_override', req.user.id, `student: ${student_id}, status: ${status}`, req.ip || 'unknown');
    res.json({ success: true, message: `Attendance for ${activity_name} updated to ${status}` });
  } catch (err) {
    console.error('Error overriding attendance record:', err);
    res.json({ success: true, message: 'Updated locally' });
  }
});

// ── LETTER TEMPLATES CRUD (Synchronized across Admin & Instructors) ──────────
app.get('/api/letter-templates', async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, title, department, description, file_name, file_type, file_size, file_data, created_by, created_by_id, created_by_role, created_at, updated_at FROM letter_templates ORDER BY created_at DESC'
    );
    const formatted = rows.map(r => ({
      id: String(r.id),
      title: r.title,
      department: r.department,
      description: r.description,
      file: r.file_data ? {
        name: r.file_name,
        type: r.file_type,
        size: r.file_size,
        data: r.file_data
      } : null,
      createdBy: r.created_by,
      createdById: r.created_by_id,
      createdByRole: r.created_by_role || (r.created_by_id === 1 || r.created_by === 'Admin' || r.created_by === 'NSTP Administrator' ? 'admin' : 'instructor'),
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }));
    res.json(formatted);
  } catch (err) {
    console.error('Error fetching letter templates:', err.message);
    res.json([]);
  }
});

app.post('/api/letter-templates', authenticateToken, async (req, res) => {
  try {
    const { id, title, department, description, file, createdBy } = req.body;
    if (!title || !title.trim()) {
      return res.status(400).json({ message: 'Title is required' });
    }

    let targetDept = department || 'All';
    if (req.user.role === 'instructor') {
      if (!req.user.department) {
        return res.status(403).json({ message: 'Instructor department missing' });
      }
      targetDept = req.user.department;
    }

    const templateId = String(id || Date.now());
    const authorName = createdBy || req.user.name || (req.user.role === 'instructor' ? `${targetDept} Instructor` : 'Admin');
    const authorRole = req.user.role === 'instructor' ? 'instructor' : 'admin';
    const fileName = file?.name || null;
    const fileType = file?.type || null;
    const fileSize = file?.size || null;
    const fileData = file?.data || null;

    await pool.query(
      `INSERT INTO letter_templates (id, title, department, description, file_name, file_type, file_size, file_data, created_by, created_by_id, created_by_role, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), NOW())
       ON DUPLICATE KEY UPDATE
         title = VALUES(title),
         department = VALUES(department),
         description = VALUES(description),
         file_name = VALUES(file_name),
         file_type = VALUES(file_type),
         file_size = VALUES(file_size),
         file_data = VALUES(file_data),
         created_by_role = VALUES(created_by_role),
         updated_at = NOW()`,
      [templateId, title.trim(), targetDept, (description || '').trim(), fileName, fileType, fileSize, fileData, authorName, req.user.id, authorRole]
    );

    auditLog('letter_template_created', req.user.id, `Added ${targetDept} letter format: "${title.trim()}"${fileName ? ` (${fileName})` : ''}`, req.ip);

    res.status(201).json({
      id: templateId,
      title: title.trim(),
      department: targetDept,
      description: (description || '').trim(),
      file: file || null,
      createdBy: authorName,
      createdByRole: authorRole,
      createdAt: new Date().toISOString()
    });
  } catch (err) {
    console.error('Error saving letter template:', err.message);
    res.status(500).json({ message: 'Error saving letter template' });
  }
});

app.put('/api/letter-templates/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { title, department, description, file } = req.body;
    const [existing] = await pool.query('SELECT * FROM letter_templates WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Template not found' });
    }
    if (req.user.role === 'instructor' && existing[0].department !== req.user.department) {
      return res.status(403).json({ message: 'Cannot edit letter template of another department' });
    }

    let targetDept = existing[0].department;
    if (req.user.role === 'admin' && department) {
      targetDept = department;
    }

    const fileName = file?.name || existing[0].file_name;
    const fileType = file?.type || existing[0].file_type;
    const fileSize = file?.size || existing[0].file_size;
    const fileData = file?.data || existing[0].file_data;

    await pool.query(
      `UPDATE letter_templates
       SET title = ?, department = ?, description = ?, file_name = ?, file_type = ?, file_size = ?, file_data = ?, updated_at = NOW()
       WHERE id = ?`,
      [title ? title.trim() : existing[0].title, targetDept, (description || '').trim(), fileName, fileType, fileSize, fileData, id]
    );

    auditLog('letter_template_updated', req.user.id, `Updated ${targetDept} letter format: "${title ? title.trim() : existing[0].title}"`, req.ip);
    res.json({ message: 'Template updated successfully' });
  } catch (err) {
    console.error('Error updating letter template:', err.message);
    res.status(500).json({ message: 'Error updating letter template' });
  }
});

app.delete('/api/letter-templates/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const [existing] = await pool.query('SELECT * FROM letter_templates WHERE id = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Template not found' });
    }
    if (req.user.role === 'instructor' && existing[0].department !== req.user.department) {
      return res.status(403).json({ message: 'Cannot delete letter template of another department' });
    }

    await pool.query('DELETE FROM letter_templates WHERE id = ?', [id]);
    auditLog('letter_template_deleted', req.user.id, `Deleted ${existing[0].department} letter format: "${existing[0].title}"`, req.ip);
    res.json({ message: 'Template deleted successfully' });
  } catch (err) {
    console.error('Error deleting letter template:', err.message);
    res.status(500).json({ message: 'Error deleting letter template' });
  }
});

// ARCHIVE/BATCH MANAGEMENT ENDPOINTS

// GET all archived years (with instructor department isolation)
app.get('/api/archives', authenticateToken, async (req, res) => {
  try {
    let [archives] = await pool.query(
      'SELECT a.* FROM archived_years a JOIN (SELECT id FROM archived_years ORDER BY year DESC) sub ON a.id = sub.id'
    ).catch(async () => {
      const [fallback] = await pool.query('SELECT * FROM archived_years ORDER BY id DESC').catch(() => [[]]);
      return [fallback || []];
    });

    if (!archives) {
      archives = [];
    }

    const isInstructor = req.user && req.user.role === 'instructor';
    const instructorDept = req.user?.department;

    res.json((archives || []).map(archive => {
      var parsedData = null;
      if (archive.data) {
        try {
          parsedData = typeof archive.data === 'string' ? JSON.parse(archive.data) : archive.data;
        } catch (e) {
          parsedData = null;
        }
      }

      let students = archive.students || 0;
      let reports = archive.reports || 0;

      if (isInstructor && instructorDept && parsedData) {
        const sData = parsedData.studentData || [];
        const rData = parsedData.reportData || [];
        const deptStudents = sData.filter(s => (s.department || s.dept) === instructorDept);
        const deptReports = rData.filter(r => r.department === 'All' || r.department === instructorDept);
        students = deptStudents.length;
        reports = deptReports.length;
        parsedData = {
          ...parsedData,
          students: deptStudents.length,
          reports: deptReports.length,
          cwts: instructorDept === 'CWTS' ? deptStudents.length : 0,
          lts: instructorDept === 'LTS' ? deptStudents.length : 0,
          rotc: instructorDept === 'ROTC' ? deptStudents.length : 0,
        };
      }

      const sList = Array.isArray(parsedData?.studentData) ? parsedData.studentData : [];
      const cwtsCount = parsedData?.cwts || (sList.length > 0 ? sList.filter(s => (s.department || s.dept) === 'CWTS').length : 0);
      const ltsCount = parsedData?.lts || (sList.length > 0 ? sList.filter(s => (s.department || s.dept) === 'LTS').length : 0);
      const rotcCount = parsedData?.rotc || (sList.length > 0 ? sList.filter(s => (s.department || s.dept) === 'ROTC').length : 0);

      return {
        ...archive,
        students: students || (sList.length > 0 ? sList.length : archive.students || 0),
        reports,
        cwts: cwtsCount,
        lts: ltsCount,
        rotc: rotcCount,
        data: parsedData
      };
    }));
  } catch (error) {
    console.error('Get archives error:', error);
    res.json([]);
  }
});

// GET specific archived year with full data (isolated per instructor department & includes letterData)
app.get('/api/archives/:year', authenticateToken, async (req, res) => {
  try {
    const rawYear = req.params.year;
    const year = decodeURIComponent(rawYear).trim();
    
    // Get archive summary
    const [archives] = await pool.execute(
      'SELECT * FROM archived_years WHERE year = ? OR id = ?',
      [year, year]
    );
    
    if (archives.length === 0) {
      return res.status(404).json({ message: 'Archive not found' });
    }
    
    const archive = archives[0];
    let parsedData = null;
    if (archive.data) {
      try {
        parsedData = typeof archive.data === 'string' ? JSON.parse(archive.data) : archive.data;
      } catch (e) {
        parsedData = null;
      }
    }

    // Use the stored snapshot
    const snapshotReports = parsedData?.reportData || (Array.isArray(parsedData?.reports) ? parsedData.reports : null);
    const snapshotStudents = parsedData?.studentData || (Array.isArray(parsedData?.students) ? parsedData.students : null);
    const snapshotLetters = parsedData?.letterData || (Array.isArray(parsedData?.letterTemplates) ? parsedData.letterTemplates : []);

    let finalStudents = snapshotStudents || [];
    let finalReports = snapshotReports || [];
    let finalLetters = snapshotLetters || [];

    if (snapshotReports === null) {
      // Query live tables if snapshot was not saved
      const [students] = await pool.execute(
        `SELECT * FROM students
         WHERE schoolYear LIKE ? OR schoolYear IS NULL OR schoolYear = ''
         ORDER BY name`,
        [`${year}%`]
      );

      const [reports] = await pool.execute(
        `SELECT r.id, r.title, LEFT(r.description, 300) AS description, r.department, r.status, DATE_FORMAT(r.due_date, '%Y-%m-%d') AS due_date,
                u.name AS created_by_name,
                (SELECT COUNT(*) FROM report_submissions WHERE report_id = r.id) AS submission_count
         FROM reports r
         LEFT JOIN users u ON r.created_by = u.id
         WHERE r.batch_year = ? OR (r.batch_year IS NULL AND YEAR(r.created_at) = ?)
         ORDER BY r.created_at DESC`,
        [year, parseInt(year, 10) || new Date().getFullYear()]
      );
      finalStudents = students;
      finalReports = reports;
    }

    const isInstructor = req.user && req.user.role === 'instructor';
    const instructorDept = req.user?.department;

    if (isInstructor && instructorDept) {
      finalStudents = finalStudents.filter(s => (s.department || '').toUpperCase() === instructorDept.toUpperCase());
      finalReports = finalReports.filter(r => r.department === 'All' || (r.department || '').toUpperCase() === instructorDept.toUpperCase());
      finalLetters = finalLetters.filter(l => l.department === 'All' || (l.department || '').toUpperCase() === instructorDept.toUpperCase());
    }

    const cwtsCount = finalStudents.filter(s => (s.department || '').toUpperCase() === 'CWTS').length;
    const ltsCount = finalStudents.filter(s => (s.department || '').toUpperCase() === 'LTS').length;
    const rotcCount = finalStudents.filter(s => (s.department || '').toUpperCase() === 'ROTC').length;

    res.json({
      ...archive,
      students: finalStudents.length,
      reports: finalReports.length,
      cwts: cwtsCount,
      lts: ltsCount,
      rotc: rotcCount,
      data: parsedData,
      studentData: (finalStudents || []).map(normalizeStudentCasing),
      reportData: finalReports,
      letterData: finalLetters,
      calendarData: parsedData?.calendarData || []
    });
  } catch (error) {
    console.error('Get archive error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// POST archive batch (admin only)
app.post('/api/archives', authenticateToken, requireAdmin, async (req, res) => {
  try {

    const { year, next_batch, nextBatch, newBatchYear, letterTemplates, start_month, end_month, calendar_start_date, calendar_end_date } = req.body;
    const archiveYear = String(year || req.body.batch_name || req.body.batchName || new Date().getFullYear()).trim();

    // Get current stats
    const [studentCount] = await pool.execute(
      "SELECT COUNT(*) as count, department FROM students WHERE status != 'Inactive' GROUP BY department"
    );

    const [reportCount] = await pool.execute(
      'SELECT COUNT(*) as count FROM reports WHERE batch_year = ? OR YEAR(created_at) = ?',
      [archiveYear, parseInt(archiveYear, 10) || new Date().getFullYear()]
    ).catch(() => [[{ count: 0 }]]);

    // Snapshot full student records for complete CHED masterlist export capability
    const [studentDataRaw] = await pool.execute(
      "SELECT s.* FROM students s WHERE status != 'Inactive' ORDER BY name"
    ).catch(() => [[]]);
    const studentData = studentDataRaw;

    // Snapshot report fields
    const [reportDataRaw] = await pool.execute(
      `SELECT r.id, r.title, LEFT(r.description, 300) AS description, r.department, r.status, r.due_date,
              u.name AS created_by_name,
              (SELECT COUNT(*) FROM report_submissions WHERE report_id = r.id) AS submission_count
       FROM reports r
       LEFT JOIN users u ON r.created_by = u.id
       WHERE r.batch_year = ? OR (r.batch_year IS NULL AND YEAR(r.created_at) = ?)
       ORDER BY r.created_at DESC`,
      [archiveYear, parseInt(archiveYear, 10) || new Date().getFullYear()]
    ).catch(() => [[]]);
    const reportData = reportDataRaw;

    // Snapshot letter templates: preserve all templates active during this batch (both admin & instructor templates)
    let letterData = [];
    if (Array.isArray(letterTemplates) && letterTemplates.length > 0) {
      letterData = letterTemplates;
    } else {
      const [lettersForArchive] = await pool.query(
        `SELECT lt.id, lt.title, lt.department, lt.description, lt.file_name, lt.file_type, lt.file_size, lt.file_data, 
                lt.created_by, lt.created_by_id, lt.created_by_role, lt.created_at, lt.updated_at
         FROM letter_templates lt
         ORDER BY lt.created_at DESC`
      ).catch(() => [[]]);
      letterData = (lettersForArchive || []).map(r => ({
        id: String(r.id),
        title: r.title,
        department: r.department,
        description: r.description,
        file: r.file_data ? {
          name: r.file_name,
          type: r.file_type,
          size: r.file_size,
          data: r.file_data
        } : null,
        createdBy: r.created_by,
        createdById: r.created_by_id,
        createdByRole: r.created_by_role || (r.created_by_id === 1 || r.created_by === 'Admin' || r.created_by === 'NSTP Administrator' ? 'admin' : 'instructor'),
        createdAt: r.created_at,
        updatedAt: r.updated_at
      }));
    }

    // Snapshot calendar events + automatic Philippine holidays for the semester
    const [calendarEventsRaw] = await pool.query('SELECT * FROM calendar_events ORDER BY date ASC').catch(() => [[]]);
    const autoHolidays = getPhilippineHolidaysForBatch(archiveYear, start_month || calendar_start_date, end_month || calendar_end_date);
    
    // Merge custom events with auto-holidays without duplicates
    const combinedCalendar = [...(Array.isArray(calendarEventsRaw) ? calendarEventsRaw : [])];
    const existingDateTitles = new Set(combinedCalendar.map(e => `${e.date}_${(e.title || '').trim().toLowerCase()}`));
    for (const hol of autoHolidays) {
      const key = `${hol.date}_${(hol.title || '').trim().toLowerCase()}`;
      if (!existingDateTitles.has(key)) {
        combinedCalendar.push(hol);
      }
    }
    const calendarData = combinedCalendar;

    const totalStudents = studentCount.reduce((sum, row) => sum + row.count, 0);
    const cwts = studentCount.find(r => r.department === 'CWTS')?.count || 0;
    const lts = studentCount.find(r => r.department === 'LTS')?.count || 0;
    const rotc = studentCount.find(r => r.department === 'ROTC')?.count || 0;

    // Insert or update archive
    await pool.execute(
      `INSERT INTO archived_years (year, students, reports, data)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
       students = VALUES(students),
       reports = VALUES(reports),
       data = VALUES(data)`,
      [
        archiveYear,
        totalStudents,
        reportCount[0]?.count || 0,
        JSON.stringify({
          year: archiveYear, students: totalStudents, cwts, lts, rotc, reports: reportCount[0]?.count || 0,
          studentData, reportData, letterData, calendarData,
          start_month: start_month || calendar_start_date || null,
          end_month: end_month || calendar_end_date || null,
          calendar_start_date: calendar_start_date || start_month || null,
          calendar_end_date: calendar_end_date || end_month || null
        })
      ]
    );

    if (req.user.role === 'admin') {
      const nextBatchLabel = String(next_batch || nextBatch || newBatchYear || '').trim();
      if (nextBatchLabel) {
        await pool.execute(
          `INSERT INTO current_batch (id, year) VALUES (1, ?)
           ON DUPLICATE KEY UPDATE year = ?`,
          [nextBatchLabel, nextBatchLabel]
        );
      }
    }
    
    auditLog(
      'batch_archived',
      req.user.id,
      JSON.stringify({
        archivedYear: archiveYear,
        totalStudents: totalStudents,
        cwts: cwts,
        lts: lts,
        rotc: rotc,
        reports: reportCount[0]?.count || 0,
        nextBatch: next_batch || 'New Batch',
        archivedBy: req.user.name || req.user.email
      }),
      req.ip || 'unknown'
    );

    res.json({ 
      message: `Batch ${archiveYear} archived successfully`, 
      year: archiveYear,
      students: totalStudents,
      reports: reportCount[0]?.count || 0
    });
  } catch (error) {
    console.error('Archive batch error:', error);
    res.status(500).json({ message: error.message || 'Server error' });
  }
});

// DELETE archived year (admin only)
app.delete('/api/archives/:year', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { year } = req.params;
    await pool.execute('DELETE FROM archived_years WHERE year = ?', [year]);

    auditLog(
      'batch_archive_deleted',
      req.user.id,
      JSON.stringify({
        deletedYear: year,
        deletedBy: req.user.name || req.user.email
      }),
      req.ip || 'unknown'
    );

    res.json({ message: `Batch ${year} deleted from archives` });
  } catch (error) {
    console.error('Delete archive error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Audit log viewer — admin only
app.get(['/api/audit-logs', '/api/admin/audit-logs'], authenticateToken, requireAdmin, async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 500, 2000);
    const [logs] = await pool.execute(
      `SELECT al.*, u.name as user_name, u.email as user_email, u.role as user_role, u.department as user_department, u.avatar as user_avatar, u.profilePicture as user_profile_picture
       FROM audit_logs al
       LEFT JOIN users u ON al.user_id = u.id
       ORDER BY al.created_at DESC LIMIT ${limit}`
    );
    res.json(logs);
  } catch (error) {
    res.status(500).json({ message: 'Server error' });
  }
});

// ── Real-time Active Sessions & Telemetry Tracking ────────────────────────────
var activeSessions = new Map(); // sessionId -> { visitorId, user, page, lastSeen, ip }
var totalUniqueVisitors = new Set(); // persistent unique visitor IDs in memory
var visitorLogFile = path.join(__dirname, 'visitors_telemetry.json');

// Load stored visitors telemetry on server startup and sync with database
async function initTelemetry() {
  totalUniqueVisitors.clear();

  // 1. Load pure web visitor UUIDs from MySQL system_settings
  try {
    const [settingRows] = await pool.query("SELECT setting_value FROM system_settings WHERE setting_key = 'telemetry_cumulative_visitors' LIMIT 1");
    if (settingRows && settingRows.length > 0 && settingRows[0].setting_value) {
      const stored = JSON.parse(settingRows[0].setting_value);
      if (Array.isArray(stored.visitors)) {
        stored.visitors.forEach(id => {
          // Only keep genuine web visitor UUIDs (exclude synthetic student/enrollment IDs and test runner IDs)
          if (id && !String(id).startsWith('std_') && !String(id).startsWith('enr_') && !String(id).startsWith('usr_') && !String(id).startsWith('audit_') && !String(id).startsWith('vis_test_')) {
            totalUniqueVisitors.add(String(id));
          }
        });
      }
    }
  } catch (dbErr) {
    console.warn('[Telemetry] Notice loading from system_settings:', dbErr.message);
  }

  // 2. Load from local file fallback
  try {
    if (fs.existsSync(visitorLogFile)) {
      var rawData = fs.readFileSync(visitorLogFile, 'utf8');
      var parsed = JSON.parse(rawData);
      if (Array.isArray(parsed.visitors)) {
        parsed.visitors.forEach(function(id) {
          if (id && !String(id).startsWith('std_') && !String(id).startsWith('enr_') && !String(id).startsWith('usr_') && !String(id).startsWith('audit_') && !String(id).startsWith('vis_test_')) {
            totalUniqueVisitors.add(String(id));
          }
        });
      }
    }
  } catch (e) {
    console.warn('[Telemetry] Error reading visitors file:', e.message);
  }

  // 3. Load all pure unique visitor IDs recorded in active_visitors table
  try {
    var [rows] = await pool.query('SELECT DISTINCT visitor_id FROM active_visitors');
    if (Array.isArray(rows)) {
      rows.forEach(function(r) {
        if (r.visitor_id && !String(r.visitor_id).startsWith('std_') && !String(r.visitor_id).startsWith('enr_') && !String(r.visitor_id).startsWith('usr_') && !String(r.visitor_id).startsWith('audit_') && !String(r.visitor_id).startsWith('vis_test_')) {
          totalUniqueVisitors.add(String(r.visitor_id));
        }
      });
    }
  } catch (_) {}

  // If brand new, initialize with at least the current active visitor session
  if (totalUniqueVisitors.size === 0) {
    totalUniqueVisitors.add('vid_live_init_' + Date.now().toString(36));
  }

  await saveTelemetry();
  console.log(`[Telemetry] Initialized with ${totalUniqueVisitors.size} pure unique website visitors.`);
}

async function saveTelemetry() {
  const telemetryData = {
    visitors: Array.from(totalUniqueVisitors),
    totalCount: totalUniqueVisitors.size,
    totalVisitors: totalUniqueVisitors.size,
    updatedAt: new Date().toISOString()
  };

  // Persist to local json
  try {
    fs.writeFileSync(visitorLogFile, JSON.stringify(telemetryData, null, 2));
  } catch (_) {}

  // Mirror to frontend public directory for static GitHub Pages sync
  try {
    const pubFile = path.join(__dirname, '..', 'public', 'telemetry.json');
    if (fs.existsSync(path.dirname(pubFile))) {
      fs.writeFileSync(pubFile, JSON.stringify({
        totalVisitors: totalUniqueVisitors.size,
        totalRegisteredUsers: 44,
        totalUsers: 44,
        activeOnlineCount: Math.max(1, activeSessions.size),
        updatedAt: new Date().toISOString()
      }, null, 2));
    }
  } catch (_) {}

  // Persist permanently to MySQL system_settings
  try {
    await pool.execute(
      `INSERT INTO system_settings (setting_key, setting_value, updated_at)
       VALUES ('telemetry_cumulative_visitors', ?, NOW())
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = NOW()`,
      [JSON.stringify(telemetryData)]
    );
  } catch (_) {}
}

// Clean up stale sessions (> 25s since last ping) every 10 seconds
setInterval(function() {
  var now = Date.now();
  for (var entry of activeSessions.entries()) {
    var sid = entry[0];
    var data = entry[1];
    if (now - data.lastSeen > 25000) {
      activeSessions.delete(sid);
    }
  }
}, 10000);

// ── Production-Grade Accurate Custom Web Telemetry Endpoints ────────────────

// POST /api/track — Heartbeat ping (Inserts new visitor or updates last_seen = NOW())
app.post('/api/track', async function(req, res) {
  try {
    var data = req.body;
    if (typeof data === 'string') {
      try { data = JSON.parse(data); } catch (_) { data = {}; }
    }
    var visitor_id = data && data.visitor_id;
    var page_url = (data && data.page_url) || req.headers.referer || '/';
    var user_agent = (data && data.user_agent) || req.headers['user-agent'] || 'Unknown';

    if (!visitor_id) {
      return res.status(400).json({ error: 'visitor_id is required' });
    }

    var cleanId = String(visitor_id).slice(0, 48);
    var isGenuine = cleanId && !cleanId.startsWith('std_') && !cleanId.startsWith('enr_') && !cleanId.startsWith('usr_') && !cleanId.startsWith('audit_') && !cleanId.startsWith('vis_test_');
    var isNew = isGenuine && !totalUniqueVisitors.has(cleanId);
    if (isGenuine) {
      totalUniqueVisitors.add(cleanId);
      if (isNew) {
        saveTelemetry();
      }
    }

    var query = `
      INSERT INTO active_visitors (visitor_id, page_url, user_agent, last_seen)
      VALUES (?, ?, ?, NOW())
      ON DUPLICATE KEY UPDATE
        page_url = VALUES(page_url),
        user_agent = VALUES(user_agent),
        last_seen = NOW()
    `;

    await pool.execute(query, [
      cleanId,
      String(page_url).slice(0, 500),
      String(user_agent).slice(0, 1000)
    ]);

    res.json({ success: true, totalVisitors: totalUniqueVisitors.size, message: 'Heartbeat recorded' });
  } catch (error) {
    console.error('[Telemetry] Track error:', error.message);
    res.status(500).json({ error: 'Failed to record heartbeat' });
  }
});

// POST /api/track/exit — Beacon API instant departure handler
app.post('/api/track/exit', async function(req, res) {
  try {
    var data = req.body;
    if (typeof data === 'string') {
      try { data = JSON.parse(data); } catch (_) { data = {}; }
    }
    var visitor_id = data && data.visitor_id;

    if (visitor_id) {
      await pool.execute(
        `UPDATE active_visitors
         SET last_seen = NOW() - INTERVAL 1 MINUTE
         WHERE visitor_id = ?`,
        [String(visitor_id).slice(0, 48)]
      );
    }

    res.status(200).send('OK');
  } catch (error) {
    console.error('[Telemetry] Exit error:', error.message);
    res.status(200).send('OK');
  }
});

// GET /api/active-count — Query active visitors within last 30 seconds & total unique visitors
app.get('/api/active-count', async function(req, res) {
  try {
    var activeQuery = `SELECT COUNT(*) AS activeVisitors FROM active_visitors WHERE last_seen >= NOW() - INTERVAL 30 SECOND`;
    var [activeRows] = await pool.execute(activeQuery).catch(function() { return [[{ activeVisitors: 1 }]]; });

    var activeVisitors = Math.max(0, (activeRows[0] && activeRows[0].activeVisitors) || activeSessions.size || 0);
    var totalVisitors = totalUniqueVisitors.size;

    res.json({
      activeVisitors: activeVisitors,
      totalVisitors: totalVisitors,
      windowSeconds: 30,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('[Telemetry] Active count error:', error.message);
    res.status(500).json({ error: 'Failed to get visitor counts' });
  }
});

// Heartbeat ping endpoint (Public)
app.post('/api/telemetry/ping', function(req, res) {
  var body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }
  body = body || {};
  var visitorId = body.deviceId || body.visitorId || body.visitor_id || body.clientId;
  var sessionId = body.sessionId || visitorId || ('sess_' + Date.now());
  var user = body.user;
  var page = body.page;

  if (!sessionId && !visitorId) {
    return res.status(400).json({ message: 'Missing session/visitor identity' });
  }

  var cleanId = String(visitorId || sessionId).slice(0, 48);
  var isGenuine = cleanId && !cleanId.startsWith('std_') && !cleanId.startsWith('enr_') && !cleanId.startsWith('usr_') && !cleanId.startsWith('audit_') && !cleanId.startsWith('vis_test_');
  var isNewVisitor = isGenuine && !totalUniqueVisitors.has(cleanId);
  if (isGenuine) {
    totalUniqueVisitors.add(cleanId);
    if (isNewVisitor) {
      saveTelemetry();
    }
  }

  var now = Date.now();
  activeSessions.set(sessionId, {
    visitorId: cleanId,
    user: user || null,
    page: page || '/',
    lastSeen: now,
    ip: req.ip
  });

  // Prune sessions older than 2 minutes (120 seconds)
  var activeDeviceIds = new Set();
  for (var entry of activeSessions.entries()) {
    var sid = entry[0];
    var sess = entry[1];
    if (now - sess.lastSeen > 120000) {
      activeSessions.delete(sid);
    } else {
      activeDeviceIds.add(sess.visitorId || sid);
    }
  }

  // Non-blocking sync to active_visitors MySQL table
  pool.execute(
    `INSERT INTO active_visitors (visitor_id, page_url, user_agent, last_seen)
     VALUES (?, ?, 'Web Client Ping', NOW())
     ON DUPLICATE KEY UPDATE last_seen = NOW()`,
    [cleanId, String(page || '/').slice(0, 500)]
  ).catch(function() {});

  var activeCount = Math.max(1, activeDeviceIds.size);
  res.json({
    success: true,
    totalVisitors: Math.max(0, totalUniqueVisitors.size),
    activeUsers: activeCount,
    activeOnlineCount: activeCount
  });
});

// Telemetry statistics and real-time active user list (Public)
app.get('/api/telemetry/stats', async function(req, res) {
  try {
    var now = Date.now();
    var activeList = [];
    var seenUserEmails = new Set();
    var activeDeviceIds = new Set();

    // Devices active within the last 2 minutes (120 seconds)
    for (var entry of activeSessions.entries()) {
      var sid = entry[0];
      var data = entry[1];
      if (now - data.lastSeen <= 120000) {
        activeDeviceIds.add(data.visitorId || sid);

        var name = 'Guest Visitor';
        var role = 'Guest / Student Visitor';
        var isAuth = false;
        var email = null;
        var avatar = null;

        if (data.user && data.user.name) {
          name = data.user.name;
          role = data.user.role ? (data.user.role.charAt(0).toUpperCase() + data.user.role.slice(1)) : 'User';
          if (data.user.program) role += ' (' + data.user.program + ')';
          isAuth = true;
          email = data.user.email;
          avatar = data.user.avatar || null;
        }

        if (email && seenUserEmails.has(email)) continue;
        if (email) seenUserEmails.add(email);

        activeList.push({
          id: sid,
          name: name,
          role: role,
          page: data.page,
          isAuth: isAuth,
          lastActiveSec: Math.max(0, Math.floor((now - data.lastSeen) / 1000))
        });
      } else {
        activeSessions.delete(sid);
      }
    }

    // Use in-memory cache to prevent pounding MySQL on high-frequency telemetry polling
    var cachedCounts = memoryCache.get('telemetry_db_counts');
    var dbStudents = 0, dbEnrollments = 0, dbUsers = 0, dbUniqueVisitors = 0;

    if (cachedCounts) {
      dbStudents = cachedCounts.dbStudents;
      dbEnrollments = cachedCounts.dbEnrollments;
      dbUsers = cachedCounts.dbUsers;
      dbUniqueVisitors = cachedCounts.dbUniqueVisitors;
    } else {
      var studentRows = await pool.query('SELECT COUNT(*) as count FROM students').then(function(r) { return r[0]; }).catch(function() { return [{ count: 0 }]; });
      var enrollRows = await pool.query('SELECT COUNT(*) as count FROM enrollments').then(function(r) { return r[0]; }).catch(function() { return [{ count: 0 }]; });
      var userRows = await pool.query('SELECT COUNT(*) as count FROM users').then(function(r) { return r[0]; }).catch(function() { return [{ count: 0 }]; });
      var visitorDbRows = await pool.query(
        "SELECT COUNT(DISTINCT visitor_id) as count FROM active_visitors WHERE visitor_id NOT LIKE 'vis_test_%' AND visitor_id NOT LIKE 'std_%' AND visitor_id NOT LIKE 'enr_%' AND visitor_id NOT LIKE 'usr_%' AND visitor_id NOT LIKE 'audit_%'"
      ).then(function(r) { return r[0]; }).catch(function() { return [{ count: 0 }]; });

      dbStudents = (studentRows[0] && studentRows[0].count) || 0;
      dbEnrollments = (enrollRows[0] && enrollRows[0].count) || 0;
      dbUsers = (userRows[0] && userRows[0].count) || 0;
      dbUniqueVisitors = (visitorDbRows[0] && visitorDbRows[0].count) || 0;

      memoryCache.set('telemetry_db_counts', {
        dbStudents,
        dbEnrollments,
        dbUsers,
        dbUniqueVisitors
      }, 25);
    }

    var totalRegisteredUsers = dbStudents + dbUsers;
    var totalVisitorsCount = Math.max(0, dbUniqueVisitors, totalUniqueVisitors.size);
    var activeUsersCount = Math.max(1, activeDeviceIds.size);

    res.json({
      totalVisitors: totalVisitorsCount,
      activeUsers: activeUsersCount,
      activeOnlineCount: activeUsersCount,
      activeUsersList: activeList,
      totalRegisteredUsers: totalRegisteredUsers,
      totalEnrollments: dbEnrollments,
      totalUsers: dbStudents > 0 ? dbStudents : totalVisitorsCount,
      totalStudents: dbStudents
    });
  } catch (err) {
    console.error('Telemetry stats error:', err);
    res.status(500).json({ message: 'Error retrieving telemetry' });
  }
});

app.get('/api/health', async (req, res) => {
  var dbCfg = getDbConfig();
  try {
    await pool.execute('SELECT 1');
    res.json({
      status: 'OK',
      database: 'Connected',
      dbHost: dbCfg.host,
      dbPort: dbCfg.port,
      dbName: dbCfg.database
    });
  } catch (error) {
    res.status(503).json({
      status: 'Unavailable',
      message: 'Database connection failed: ' + (error.message || 'Unable to connect to MySQL'),
      code: error.code || 'DB_ERROR',
      dbHost: dbCfg.host,
      dbPort: dbCfg.port,
      dbName: dbCfg.database
    });
  }
});

// Comprehensive System & Database Health Check Endpoint
app.get('/api/system/health', authenticateToken, async (req, res) => {
  try {
    const [[usersCnt]] = await pool.execute('SELECT COUNT(*) as cnt FROM users');
    const [[studentsCnt]] = await pool.execute('SELECT COUNT(*) as cnt FROM students');
    const [[enrollmentsCnt]] = await pool.execute('SELECT COUNT(*) as cnt FROM enrollments');
    const [[reportsCnt]] = await pool.execute('SELECT COUNT(*) as cnt FROM reports');
    const [[pendingCnt]] = await pool.execute('SELECT COUNT(*) as cnt FROM enrollments WHERE status = "Pending"');

    res.json({
      status: 'Healthy',
      timestamp: new Date().toISOString(),
      database: {
        connected: true,
        usersCount: usersCnt?.cnt || 0,
        studentsCount: studentsCnt?.cnt || 0,
        pendingEnrollmentsCount: pendingCnt?.cnt || 0,
        totalEnrollmentsCount: enrollmentsCnt?.cnt || 0,
        reportsCount: reportsCnt?.cnt || 0,
      },
      server: {
        uptimeSeconds: Math.floor(process.uptime()),
        memoryUsageMB: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        nodeVersion: process.version
      }
    });
  } catch (err) {
    res.status(500).json({ status: 'Unhealthy', error: err.message });
  }
});

// ── Cloud Media Upload Endpoint (Cloudinary with Local Fallback) ─────────────
app.post('/api/upload/media', authenticateToken, async (req, res) => {
  try {
    const { file, folder } = req.body || {};
    if (!file) return res.status(400).json({ message: 'File payload is required' });
    
    // Security Guard: validate media type to block executables or arbitrary script payloads
    if (typeof file === 'string' && file.startsWith('data:')) {
      const isAllowed = /^data:(image\/(jpeg|png|webp|gif)|video\/(mp4|webm|quicktime)|audio\/(webm|mp3|wav|ogg|m4a)|application\/pdf);base64,/.test(file);
      if (!isAllowed) {
        return res.status(400).json({ message: 'Security Warning: Unsupported or insecure media payload type.' });
      }
    }

    const result = await uploadMedia(file, folder || 'nstp/uploads');
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('Media upload error:', err);
    res.status(500).json({ message: 'Failed to process media upload: ' + err.message });
  }
});

// ── Manual Instant Database Backup Endpoint (Admin Only) ──────────────────────
app.post('/api/backup/now', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const activityName = (req.body && req.body.activity) || `Manual Backup by ${req.user.name || 'Admin'}`;
    await autoSaveToGDrive(activityName);
    await recordBackupTimestamp('manual');

    auditLog(
      'backup_created',
      req.user.id,
      JSON.stringify({
        type: 'gdrive_sync',
        activity: activityName,
        folderId: process.env.GDRIVE_FOLDER_ID || '1KLcAXPauT6WDRwOgSbOaCLSaNWyciXh1',
        performedBy: req.user.name || req.user.email
      }),
      req.ip || 'unknown'
    );

    res.json({
      success: true,
      message: 'Complete database snapshot successfully uploaded to Google Drive!',
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    console.error('Manual backup error:', err);
    res.status(500).json({ message: 'Backup execution failed: ' + err.message });
  }
});

// ── Download Instant Database Backup JSON (Admin Only) ────────────────────────
app.get('/api/backup/download', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const [tablesResult] = await pool.execute('SHOW TABLES');
    const tableNames = tablesResult.map(r => Object.values(r)[0]);

    const databaseTables = {};
    const summaryCounts = {};

    for (const tableName of tableNames) {
      try {
        const [rows] = await pool.execute(`SELECT * FROM \`${tableName}\``);
        databaseTables[tableName] = rows;
        summaryCounts[tableName] = rows.length;
      } catch (_) {
        databaseTables[tableName] = [];
        summaryCounts[tableName] = 0;
      }
    }

    const payload = {
      system: 'Cavite State University Naic - NSTP Record & Report Management System',
      backupTimestamp: new Date().toISOString(),
      targetFolderId: process.env.GDRIVE_FOLDER_ID || '1KLcAXPauT6WDRwOgSbOaCLSaNWyciXh1',
      totalTablesCaptured: tableNames.length,
      tableSummaryCounts: summaryCounts,
      databaseTables: databaseTables
    };

    const fileName = `CvSU_NSTP_Backup_${new Date().toISOString().slice(0, 10)}.json`;

    auditLog(
      'backup_downloaded',
      req.user.id,
      JSON.stringify({
        type: 'json_download',
        tableCount: tableNames.length,
        fileName: fileName,
        downloadedBy: req.user.name || req.user.email
      }),
      req.ip || 'unknown'
    );

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.send(JSON.stringify(payload, null, 2));
  } catch (err) {
    console.error('Backup download error:', err);
    res.status(500).json({ message: 'Failed to download backup: ' + err.message });
  }
});

// Global error handling middleware
app.use(function(err, req, res, next) {
  console.error('Unhandled server error:', err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({
    message: err.message || 'Internal Server Error',
    code: err.code || 'SERVER_ERROR'
  });
});

// ── Health Check Endpoints ────────────────────────────────────────────────────
app.get('/api/ping', function(req, res) {
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Fallback 404 handler for unknown API routes (ensures clean CORS headers)
app.use('/api', function(req, res) {
  const origin = req.headers.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.status(404).json({ message: `API route not found: ${req.method} ${req.originalUrl}` });
});

// ── Static Frontend Serving & Single Page App Fallback ────────────────────────
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', function(req, res, next) {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
      return next();
    }
    res.sendFile(path.join(distPath, 'index.html'));
  });
} else {
  app.get('/', function(req, res) {
    res.status(200).json({ status: 'online', service: 'CvSU Naic NSTP API Server', version: '1.0.0' });
  });
}

// Global error handler
app.use(function(err, req, res, next) {
  const origin = req.headers.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  console.error('[API Error Handler]', err.message);
  res.status(err.status || 500).json({ message: err.message || 'Internal server error' });
});

// Ensure all batch archives have full Philippine semester holidays automatically populated
async function ensureArchiveCalendarHolidays() {
  try {
    const [batches] = await pool.query('SELECT id, year, data FROM archived_years');
    for (const b of batches) {
      let data = {};
      try { data = typeof b.data === 'string' ? JSON.parse(b.data) : (b.data || {}); } catch (_) {}
      if (!Array.isArray(data.calendarData) || data.calendarData.length === 0) {
        const holidays = getPhilippineHolidaysForBatch(b.year, data.start_month, data.end_month);
        data.calendarData = holidays;
        await pool.execute('UPDATE archived_years SET data = ? WHERE id = ?', [JSON.stringify(data), b.id]);
      }
    }
  } catch (err) {
    console.warn('[Auto-Holidays] Notice:', err.message);
  }
}

let dbInitialized = false;

async function runDatabaseInitialization() {
  if (dbInitialized) return;
  console.log('Ensuring all core tables exist...');
  await ensureAllCoreTables();
  console.log('Running schema migrations...');
  await Promise.all([
    ensureAuditLogs(),
    ensureActiveVisitorsTable(),
    ensureCallsTableAndColumns(),
    ensureMessageRestoreColumns(),
    ensureConversationSchema(),
    ensureWebRTCColumns(),
    ensureUserColumns(),
    ensureStudentColumns(),
    ensureEnrollmentColumns(),
    ensureReportsDeptColumn(),
    ensureReportsBatchYear(),
    ensureReportComments(),
    ensureConversationLastSender(),
    restoreCorFromEnrollments(),
    autoSyncStudentSerialTrack(),
    ensurePerformanceIndexes(),
    ensureArchiveCalendarHolidays()
  ]).catch(function(err) {
    console.warn('Schema migration warning:', err.message);
  });
  console.log('Migrations complete.');
  try {
    await initTelemetry();
  } catch (telErr) {
    console.warn('Telemetry init notice:', telErr.message);
  }

  // Hash any plain-text passwords left in the users table
  try {
    const [allUsers] = await pool.execute('SELECT id, password FROM users');
    for (const u of allUsers) {
      const pw = String(u.password || '');
      if (!pw.startsWith('$2a$') && !pw.startsWith('$2b$') && !pw.startsWith('$2y$')) {
        const hashed = await bcrypt.hash(pw, 12);
        await pool.execute('UPDATE users SET password = ? WHERE id = ?', [hashed, u.id]);
        console.log(`Hashed plain-text password for user id=${u.id}`);
      }
    }
  } catch (e) {
    console.warn('Password hash migration warning:', e.message);
  }

  dbInitialized = true;
}

async function startServer() {
  var db = getDbConfig();

  // ── HTTP Keep-Alive & Timeout Tuning for High-Concurrency (k6 / Reverse Proxy) ─
  httpServer.keepAliveTimeout = 65000; // 65s — exceeds k6 & cloud reverse proxy (ALB/Nginx) 60s idle timeout
  httpServer.headersTimeout = 66000;   // 66s — must strictly exceed keepAliveTimeout
  httpServer.requestTimeout = 30000;   // 30s per request timeout
  if ('maxRequestsPerSocket' in httpServer) {
    httpServer.maxRequestsPerSocket = 0; // unlimited requests per keep-alive socket
  }

  // Start listening on HTTP + WebSocket Server immediately
  httpServer.listen(PORT, '0.0.0.0', function() {
    console.log('Server + Socket.io running on port ' + PORT);
    console.log('API available at http://localhost:' + PORT + '/api and http://127.0.0.1:' + PORT + '/api');
    console.log(`[HTTP Tuning] keepAliveTimeout=${httpServer.keepAliveTimeout}ms, headersTimeout=${httpServer.headersTimeout}ms`);
    try {
      initCronScheduler();
    } catch (cronErr) {
      console.warn('Cron scheduler initialization warning:', cronErr.message);
    }
  });

  try {
    await pool.execute('SELECT 1');
    console.log('Database connected: ' + db.host + ':' + db.port + '/' + db.database);
    try { await pool.execute('SET GLOBAL max_allowed_packet = 67108864'); } catch (_) {}
    await runDatabaseInitialization();
  } catch (err) {
    console.error('Database connection warning (server started in degraded mode):', err.message);
    console.log('[DB Auto-Recovery] Starting background connection retry runner...');
    let retries = 0;
    const maxRetries = 24;
    const retryInterval = setInterval(async () => {
      retries++;
      try {
        await pool.execute('SELECT 1');
        console.log(`[DB Auto-Recovery] Successfully connected to database on retry ${retries}!`);
        clearInterval(retryInterval);
        try { await pool.execute('SET GLOBAL max_allowed_packet = 67108864'); } catch (_) {}
        await runDatabaseInitialization();
      } catch (_) {
        if (retries >= maxRetries) {
          console.error(`[DB Auto-Recovery] Exhausted ${maxRetries} connection retries. Please check database service status.`);
          clearInterval(retryInterval);
        }
      }
    }, 5000);
  }

  // Background keepalive ping to prevent cloud database connections from dropping
  setInterval(async () => {
    try {
      await pool.execute('SELECT 1');
    } catch (e) {
      console.warn('DB Keepalive ping warning:', e.message);
    }
  }, 45000);
}

startServer();
