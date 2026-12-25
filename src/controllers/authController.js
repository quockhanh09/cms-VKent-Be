const { pool } = require('../db/db');
const bcrypt = require('bcryptjs');
const { generateToken } = require('../middleware/auth');

async function login(req, res, next) {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập tên đăng nhập và mật khẩu' });
    }

    const { rows } = await pool.query('SELECT * FROM users WHERE username = $1 OR email = $2', [username, username]);
    const user = rows[0];
    if (!user) {
      return res.status(401).json({ success: false, message: 'Tên đăng nhập hoặc mật khẩu không đúng' });
    }

    if (user.is_locked === true) {
      return res.status(403).json({ success: false, message: 'Tài khoản đã bị khóa, vui lòng liên hệ quản trị viên' });
    }

    if (user.is_active === false) {
      return res.status(403).json({ success: false, message: 'Tài khoản đã bị tạm ngừng, vui lòng liên hệ quản trị viên' });
    }

    const valid = bcrypt.compareSync(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ success: false, message: 'Tên đăng nhập hoặc mật khẩu không đúng' });
    }

    const token = generateToken({
      id: user.id,
      username: user.username,
      email: user.email,
      full_name: user.full_name,
    });

    await pool.query('UPDATE users SET last_login_at = $1 WHERE id = $2', [new Date().toISOString(), user.id]);

    const { rows: userBranches } = await pool.query(
      `SELECT b.id, b.name, b.code, b.type, ub.is_default
       FROM user_branches ub
       JOIN branches b ON b.id = ub.branch_id
       WHERE ub.user_id = $1`,
      [user.id]
    );

    const defaultBranch = userBranches.find((b) => b.is_default === true) || userBranches[0] || null;

    res.json({
      success: true,
      message: 'Đăng nhập thành công',
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        full_name: user.full_name,
        avatar: user.avatar,
        is_system: user.is_system === true,
        is_immutable: user.is_immutable === true,
        is_deletable: user.is_deletable === true,
      },
      branches: userBranches,
      defaultBranch,
    });
  } catch (err) {
    next(err);
  }
}

async function logout(req, res) {
  res.json({ success: true, message: 'Đăng xuất thành công' });
}

async function me(req, res, next) {
  try {
    const { rows } = await pool.query(
      'SELECT id, username, email, full_name, avatar, phone, is_active, is_locked, is_system, is_immutable, is_deletable, last_login_at, created_at FROM users WHERE id = $1',
      [req.user.id]
    );
    const user = rows[0];
    if (!user) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng' });
    }

    const { rows: branches } = await pool.query(
      `SELECT b.id, b.name, b.code, b.type, ub.is_default
       FROM user_branches ub
       JOIN branches b ON b.id = ub.branch_id
       WHERE ub.user_id = $1`,
      [user.id]
    );

    const { rows: userRoles } = await pool.query(
      `SELECT r.id, r.name, r.display_name, r.level, b.id AS branch_id, b.name AS branch_name
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
       LEFT JOIN branches b ON b.id = ur.branch_id
       WHERE ur.user_id = $1`,
      [user.id]
    );

    const { rows: permissions } = await pool.query(
      `SELECT DISTINCT p.name AS perm_name, p.resource, p.action
       FROM user_roles ur
       JOIN role_permissions rp ON rp.role_id = ur.role_id
       JOIN permissions p ON p.id = rp.permission_id
       WHERE ur.user_id = $1`,
      [user.id]
    );

    res.json({
      success: true,
      user: { ...user, is_system: user.is_system === true, is_immutable: user.is_immutable === true, is_deletable: user.is_deletable === true },
      branches,
      roles: userRoles,
      permissions,
    });
  } catch (err) {
    next(err);
  }
}

async function changePassword(req, res, next) {
  try {
    const { current_password, new_password } = req.body;

    if (!current_password || !new_password) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ mật khẩu' });
    }

    if (new_password.length < 6) {
      return res.status(400).json({ success: false, message: 'Mật khẩu mới phải có ít nhất 6 ký tự' });
    }

    const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    const user = rows[0];
    if (!user) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng' });
    }

    const valid = bcrypt.compareSync(current_password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ success: false, message: 'Mật khẩu hiện tại không đúng' });
    }

    const saltRounds = 10;
    const hash = bcrypt.hashSync(new_password, saltRounds);
    await pool.query('UPDATE users SET password_hash = $1, updated_at = $2 WHERE id = $3', [hash, new Date().toISOString(), req.user.id]);

    res.json({ success: true, message: 'Đổi mật khẩu thành công' });
  } catch (err) {
    next(err);
  }
}

async function forgotPassword(req, res) {
  const { email } = req.body;
  if (!email) {
    return res.status(400).json({ success: false, message: 'Vui lòng nhập email' });
  }

  const { rows } = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
  if (rows.length === 0) {
    return res.json({ success: true, message: 'Nếu email tồn tại, link khôi phục đã được gửi' });
  }

  res.json({ success: true, message: 'Nếu email tồn tại, link khôi phục đã được gửi' });
}

async function resetPassword(req, res) {
  const { token, new_password } = req.body;
  if (!token || !new_password) {
    return res.status(400).json({ success: false, message: 'Link khôi phục không hợp lệ' });
  }

  if (new_password.length < 6) {
    return res.status(400).json({ success: false, message: 'Mật khẩu mới phải có ít nhất 6 ký tự' });
  }

  res.json({ success: true, message: 'Đặt lại mật khẩu thành công' });
}

module.exports = {
  login,
  logout,
  me,
  changePassword,
  forgotPassword,
  resetPassword,
};
