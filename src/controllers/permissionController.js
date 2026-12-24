const { pool } = require('../db/db');

async function listPermissions(req, res, next) {
  try {
    const { resource } = req.query;
    let where = 'WHERE 1=1';
    const params = [];
    if (resource) { where += ' AND resource = $1'; params.push(resource); }
    const { rows: permissions } = await pool.query(`SELECT * FROM permissions ${where} ORDER BY resource ASC, action ASC`, params);
    res.json({ success: true, data: permissions });
  } catch (err) {
    next(err);
  }
}

async function listPermissionResources(req, res, next) {
  try {
    const { rows: resources } = await pool.query('SELECT DISTINCT resource FROM permissions ORDER BY resource ASC');
    const result = [];
    for (const r of resources) {
      const { rows: perms } = await pool.query('SELECT * FROM permissions WHERE resource = $1 ORDER BY action ASC', [r.resource]);
      result.push({ resource: r.resource, permissions: perms });
    }
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listPermissions,
  listPermissionResources,
};
