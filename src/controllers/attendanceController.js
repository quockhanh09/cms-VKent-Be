const { pool } = require('../db/db');

const VN_TIME_ZONE = 'Asia/Ho_Chi_Minh';

function todayVN() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: VN_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function normalizeMonth(value) {
  if (/^\d{4}-\d{2}$/.test(value || '')) return value;
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function nextMonthKey(month) {
  const [year, mon] = month.split('-').map(Number);
  return mon === 12 ? `${year + 1}-01` : `${year}-${String(mon + 1).padStart(2, '0')}`;
}

async function getMyAttendance(req, res, next) {
  try {
    const month = normalizeMonth(req.query.month);
    const today = todayVN();
    const { rows } = await pool.query(
      `SELECT *
       FROM user_attendance
       WHERE user_id = $1
         AND work_date >= $2::date
         AND work_date < $3::date
       ORDER BY work_date DESC`,
      [req.user.id, `${month}-01`, `${nextMonthKey(month)}-01`]
    );

    const todayRecord = rows.find((r) => r.work_date === today) || null;

    res.json({ success: true, data: { month, today, records: rows, todayRecord } });
  } catch (err) {
    next(err);
  }
}

async function checkIn(req, res, next) {
  try {
    const today = todayVN();
    const { rows } = await pool.query(
      `INSERT INTO user_attendance (user_id, work_date, check_in, status)
       VALUES ($1, $2::date, NOW(), 'present')
       ON CONFLICT (user_id, work_date) DO UPDATE
       SET check_in = COALESCE(user_attendance.check_in, EXCLUDED.check_in),
           updated_at = NOW()
       RETURNING *`,
      [req.user.id, today]
    );
    res.json({ success: true, message: 'Điểm danh thành công', data: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function checkOut(req, res, next) {
  try {
    const today = todayVN();
    const { rows } = await pool.query(
      `UPDATE user_attendance
       SET check_out = NOW(), updated_at = NOW()
       WHERE user_id = $1
         AND work_date = $2::date
         AND check_in IS NOT NULL
         AND check_out IS NULL
       RETURNING *`,
      [req.user.id, today]
    );

    if (rows.length > 0) {
      return res.json({ success: true, message: 'Tan ca thành công', data: rows[0] });
    }

    const { rows: existing } = await pool.query(
      `SELECT * FROM user_attendance WHERE user_id = $1 AND work_date = $2::date`,
      [req.user.id, today]
    );
    const record = existing[0];

    if (!record) {
      return res.status(400).json({ success: false, message: 'Bạn chưa điểm danh hôm nay' });
    }
    if (record.check_out) {
      return res.json({ success: true, message: 'Bạn đã tan ca hôm nay', data: record });
    }
    return res.status(400).json({ success: false, message: 'Không thể tan ca' });
  } catch (err) {
    next(err);
  }
}

module.exports = { getMyAttendance, checkIn, checkOut };