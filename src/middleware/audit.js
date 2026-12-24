const { pool } = require('../db/db');

function auditMiddleware(req, res, next) {
  const originalSend = res.send;
  res.send = function (body) {
    if (req.user && req.user.id && req.method !== 'GET' && req.path.startsWith('/api/')) {
      pool.query(
        `INSERT INTO audit_logs (user_id, action, resource, resource_id, details, ip_address, user_agent, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          req.user.id,
          req.method,
          req.path.split('/').pop() || 'unknown',
          req.params.id || req.body.id || '',
          JSON.stringify({ method: req.method, path: req.path, body: req.body }),
          req.ip || req.connection.remoteAddress || '',
          req.get('User-Agent') || '',
          new Date().toISOString(),
        ]
      ).catch((e) => console.error('Audit log error:', e.message));
    }
    return originalSend.call(this, body);
  };
  next();
}

module.exports = auditMiddleware;
