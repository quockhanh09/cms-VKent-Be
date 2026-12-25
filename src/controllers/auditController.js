const { pool } = require('../db/db');

async function listAuditLogs(req, res, next) {
  try {
    const { page = 1, limit = 50, user_id, action, resource, start_date, end_date } = req.query;
    let where = 'WHERE 1=1';
    const params = [];
    let idx = 1;
    if (user_id) { where += ` AND al.user_id = $${idx++}`; params.push(user_id); }
    if (action) { where += ` AND al.action = $${idx++}`; params.push(action); }
    if (resource) { where += ` AND al.resource = $${idx++}`; params.push(resource); }
    if (start_date) { where += ` AND al.created_at >= $${idx++}`; params.push(start_date); }
    if (end_date) { where += ` AND al.created_at <= $${idx++}`; params.push(end_date); }

    const query = `
      SELECT al.id, al.user_id, u.full_name AS user_name, u.username,
             al.action, al.resource, al.resource_id, al.details,
             al.ip_address, al.user_agent, al.created_at
      FROM audit_logs al
      LEFT JOIN users u ON u.id = al.user_id
      ${where}
      ORDER BY al.created_at DESC
    `;

    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const countQuery = `SELECT COUNT(*) AS cnt FROM (${query}) AS sub`;
    const { rows: countRows } = await pool.query(countQuery, params);
    const total = parseInt(countRows[0].cnt, 10);

    const { rows: logs } = await pool.query(query + ` LIMIT $${idx} OFFSET $${idx + 1}`, [...params, parseInt(limit, 10), offset]);

    const mapped = logs.map((l) => {
      let details = null;
      try { details = JSON.parse(l.details); } catch (e) {}
      return { ...l, details };
    });

    res.json({
      success: true,
      data: mapped,
      pagination: { page: parseInt(page, 10), limit: parseInt(limit, 10), total, totalPages: Math.ceil(total / parseInt(limit, 10)) },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { listAuditLogs };
