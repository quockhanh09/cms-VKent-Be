const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');

const config = require('./config');
const { init, pool } = require('./db/db');
const auditMiddleware = require('./middleware/audit');

const app = express();

app.use(helmet());
app.use(cors({ origin: (origin, cb) => cb(null, config.isAllowedOrigin(origin)), credentials: true }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(auditMiddleware);

app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));

const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const roleRoutes = require('./routes/roles');
const branchRoutes = require('./routes/branches');
const permissionRoutes = require('./routes/permissions');
const notificationRoutes = require('./routes/notifications');
const documentRoutes = require('./routes/documents');
const formsRoutes = require('./routes/forms');
const staffRoutes = require('./routes/staff');
const hrRoutes = require('./routes/hr');
const attendanceRoutes = require('./routes/attendance');
const financeRoutes = require('./routes/finance');
const financeModulePermissionRoutes = require('./routes/financeModulePermissions');
const modulePermissionRoutes = require('./routes/modulePermissions');
const auditRoutes = require('./routes/audit');

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/branches', branchRoutes);
app.use('/api/permissions', permissionRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/forms', formsRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/hr', hrRoutes);
app.use('/api/attendance', attendanceRoutes);
app.use('/api/finance', financeRoutes);
app.use('/api/finance-module-permissions', financeModulePermissionRoutes);
app.use('/api/module-permissions', modulePermissionRoutes);
app.use('/api/audit', auditRoutes);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'vkent-be', timestamp: new Date().toISOString() });
});

app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal Server Error',
    ...(config.NODE_ENV === 'development' && { stack: err.stack }),
  });
});

async function start() {
  try {
    await init();
    console.log('Supabase connection established.');
  } catch (err) {
    console.error('Supabase init failed:', err.message);
    console.log('Starting server anyway - DB-dependent routes will fail until SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY are set.');
  }
  const server = app.listen(config.PORT, () => {
    console.log(`VK Ent CMS Backend running on port ${config.PORT}`);
    console.log(`Environment: ${config.NODE_ENV}`);
  });
}

start();

module.exports = { app, pool };
