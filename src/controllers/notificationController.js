const { pool } = require('../db/db');

async function listNotifications(req, res, next) {
  try {
    const { page = 1, limit = 50, unread_only } = req.query;
    const userId = req.user.id;

    let baseQuery = `
      SELECT n.id, n.title, n.content, n.type, n.sender_id, u.full_name AS sender_name,
             n.recipient_type, n.recipient_value, n.branch_scope, n.deep_link, n.created_at, n.expires_at,
             nr.id AS read_id, nr.read_at
      FROM notifications n
      LEFT JOIN users u ON u.id = n.sender_id
      LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = $1
      WHERE (n.expires_at IS NULL OR n.expires_at > $2)
    `;
    const params = [userId, new Date().toISOString()];

    if (unread_only === 'true') {
      baseQuery += ` AND nr.id IS NULL`;
    }

    baseQuery += ` ORDER BY n.created_at DESC`;

    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const countQuery = `SELECT COUNT(*) AS cnt FROM (${baseQuery}) AS sub`;
    const { rows: countRows } = await pool.query(countQuery, params);
    const total = parseInt(countRows[0].cnt, 10);

    const { rows: notifications } = await pool.query(baseQuery + ` LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, parseInt(limit, 10), offset]);

    const mapped = notifications.map((n) => ({
      ...n,
      is_read: n.read_id !== null,
      read_at: n.read_at || null,
    }));

    const { rows: unreadRows } = await pool.query(
      `SELECT COUNT(*) AS cnt FROM notifications n
       LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = $1
       WHERE nr.id IS NULL AND (n.expires_at IS NULL OR n.expires_at > $2)`,
      [userId, new Date().toISOString()]
    );
    const unreadCount = parseInt(unreadRows[0].cnt, 10);

    res.json({
      success: true,
      data: mapped,
      unread_count: unreadCount,
      pagination: { page: parseInt(page, 10), limit: parseInt(limit, 10), total, totalPages: Math.ceil(total / parseInt(limit, 10)) },
    });
  } catch (err) {
    next(err);
  }
}

async function getNotification(req, res, next) {
  try {
    const notificationId = parseInt(req.params.id, 10);
    const userId = req.user.id;

    const { rows } = await pool.query(
      `SELECT n.*, u.full_name AS sender_name
       FROM notifications n
       LEFT JOIN users u ON u.id = n.sender_id
       WHERE n.id = $1`,
      [notificationId]
    );
    const notif = rows[0];
    if (!notif) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy thông báo' });
    }

    const { rows: readRows } = await pool.query(
      `SELECT 1 FROM notification_reads WHERE notification_id = $1 AND user_id = $2`,
      [notificationId, userId]
    );

    res.json({
      success: true,
      data: { ...notif, is_read: readRows.length > 0 },
    });
  } catch (err) {
    next(err);
  }
}

async function createNotification(req, res, next) {
  try {
    const { title, content, type, recipient_type, recipient_value, branch_scope, deep_link, expires_at } = req.body;

    if (!title) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập tiêu đề thông báo' });
    }

    const now = new Date().toISOString();
    const { rows } = await pool.query(
      `INSERT INTO notifications (title, content, type, sender_id, recipient_type, recipient_value, branch_scope, deep_link, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [title, content || null, type || 'info', req.user.id, recipient_type || 'all', recipient_value || null, branch_scope || null, deep_link || null, now, expires_at || null]
    );

    res.status(201).json({ success: true, message: 'Tạo thông báo thành công', data: { id: rows[0].id } });
  } catch (err) {
    next(err);
  }
}

async function markAsRead(req, res, next) {
  try {
    const notificationId = parseInt(req.params.id, 10);
    const userId = req.user.id;

    const { rows } = await pool.query('SELECT id FROM notifications WHERE id = $1', [notificationId]);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy thông báo' });
    }

    await pool.query(
      `INSERT INTO notification_reads (notification_id, user_id, read_at) VALUES ($1, $2, $3)
       ON CONFLICT (notification_id, user_id) DO NOTHING`,
      [notificationId, userId, new Date().toISOString()]
    );

    res.json({ success: true, message: 'Đã đánh dấu thông báo là đã đọc' });
  } catch (err) {
    next(err);
  }
}

async function markAllAsRead(req, res, next) {
  try {
    const userId = req.user.id;
    const now = new Date().toISOString();
    await pool.query(
      `INSERT INTO notification_reads (notification_id, user_id, read_at)
       SELECT n.id, $1, $2 FROM notifications n
       WHERE (n.expires_at IS NULL OR n.expires_at > $3)
         AND NOT EXISTS (SELECT 1 FROM notification_reads nr WHERE nr.notification_id = n.id AND nr.user_id = $1)`,
      [userId, now, now]
    );
    res.json({ success: true, message: 'Đã đánh dấu tất cả thông báo là đã đọc' });
  } catch (err) {
    next(err);
  }
}

async function deleteNotification(req, res, next) {
  try {
    const notificationId = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT sender_id FROM notifications WHERE id = $1', [notificationId]);
    const notif = rows[0];
    if (!notif) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy thông báo' });
    }

    if (notif.sender_id !== req.user.id && req.user.is_system !== true) {
      return res.status(403).json({ success: false, message: 'Không có quyền xóa thông báo này' });
    }

    await pool.query('DELETE FROM notifications WHERE id = $1', [notificationId]);
    res.json({ success: true, message: 'Xóa thông báo thành công' });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listNotifications,
  getNotification,
  createNotification,
  markAsRead,
  markAllAsRead,
  deleteNotification,
};
