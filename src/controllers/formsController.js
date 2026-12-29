const { pool } = require('../db/db');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const config = require('../config');

const uploadDir = config.UPLOAD_DIR;
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    const ext = path.extname(file.originalname);
    cb(null, `${unique}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: config.MAX_FILE_SIZE },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = ['.pdf', '.docx', '.doc', '.xlsx', '.xls'];
    if (!allowed.includes(ext)) {
      return cb(new Error('Chỉ cho phép tải lên file Word, Excel hoặc PDF'), false);
    }
    cb(null, true);
  },
});

function fileTypeFromExt(ext) {
  const map = { '.pdf': 'pdf', '.docx': 'word', '.doc': 'word', '.xlsx': 'excel', '.xls': 'excel' };
  return map[ext] || 'other';
}

async function listForms(req, res, next) {
  try {
    const { page = 1, limit = 50, search, group_name, status, file_type } = req.query;
    let where = 'WHERE 1=1';
    const params = [];
    let idx = 1;
    if (search) {
      where += ` AND (f.code ILIKE $${idx} OR f.name ILIKE $${idx + 1} OR f.group_name ILIKE $${idx + 2} OR f.description ILIKE $${idx + 3})`;
      params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
      idx += 4;
    }
    if (group_name) { where += ` AND f.group_name = $${idx++}`; params.push(group_name); }
    if (status) { where += ` AND f.status = $${idx++}`; params.push(status); }
    if (file_type) { where += ` AND f.file_type = $${idx++}`; params.push(file_type); }

    const baseQuery = `FROM forms_templates f LEFT JOIN users u ON u.id = f.uploaded_by ${where}`;
    const select = `SELECT f.id, f.code, f.name, f.group_name, f.description, f.file_name, f.file_path, f.file_size, f.mime_type, f.file_type, f.version, f.uploaded_by, u.full_name AS uploader_name, f.status, f.created_at, f.updated_at ${baseQuery}`;
    const countQuery = `SELECT COUNT(*) AS cnt ${baseQuery}`;

    const { rows: countRows } = await pool.query(countQuery, params);
    const total = parseInt(countRows[0].cnt, 10);

    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const { rows: forms } = await pool.query(
      `${select} ORDER BY f.created_at DESC LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, parseInt(limit, 10), offset]
    );

    res.json({
      success: true,
      data: forms,
      pagination: { page: parseInt(page, 10), limit: parseInt(limit, 10), total, totalPages: Math.ceil(total / parseInt(limit, 10)) },
    });
  } catch (err) { next(err); }
}

async function getForm(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT f.id, f.code, f.name, f.group_name, f.description, f.file_name, f.file_path, f.file_size, f.mime_type, f.file_type, f.version, f.uploaded_by, u.full_name AS uploader_name, f.status, f.created_at, f.updated_at
       FROM forms_templates f LEFT JOIN users u ON u.id = f.uploaded_by WHERE f.id = $1`,
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy biểu mẫu' });
    res.json({ success: true, data: rows[0] });
  } catch (err) { next(err); }
}

async function uploadForm(req, res, next) {
  try {
    const { code, name, group_name, description, version, status } = req.body;
    const file = req.file;
    if (!code || !name || !group_name) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập mã, tên và nhóm biểu mẫu' });
    }
    if (!file) {
      return res.status(400).json({ success: false, message: 'Vui lòng tải lên file biểu mẫu (Word, Excel, PDF)' });
    }
    const existing = await pool.query('SELECT id FROM forms_templates WHERE code = $1', [code]);
    if (existing.rows[0]) {
      return res.status(400).json({ success: false, message: 'Mã biểu mẫu đã tồn tại' });
    }
    const ext = path.extname(file.originalname).toLowerCase();
    const now = new Date().toISOString();
    const { rows } = await pool.query(
      `INSERT INTO forms_templates (code, name, group_name, description, file_name, file_path, file_size, mime_type, file_type, version, status, uploaded_by, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13) RETURNING *`,
      [
        code, name, group_name, description || null,
        file.originalname, file.filename, file.size, file.mimetype, fileTypeFromExt(ext),
        version || '1.0', status || 'active', req.user.id, now
      ]
    );
    res.status(201).json({ success: true, message: 'Thêm biểu mẫu mới thành công', data: rows[0] });
  } catch (err) { next(err); }
}

async function updateForm(req, res, next) {
  try {
    const { rows } = await pool.query('SELECT * FROM forms_templates WHERE id = $1', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy biểu mẫu' });
    const form = rows[0];
    const { code, name, group_name, description, version, status } = req.body;
    if (code && code !== form.code) {
      const dup = await pool.query('SELECT id FROM forms_templates WHERE code = $1 AND id <> $2', [code, form.id]);
      if (dup.rows[0]) {
        return res.status(400).json({ success: false, message: 'Mã biểu mẫu đã tồn tại' });
      }
    }
    const fields = {};
    if (code !== undefined) fields.code = code;
    if (name !== undefined) fields.name = name;
    if (group_name !== undefined) fields.group_name = group_name;
    if (description !== undefined) fields.description = description;
    if (version !== undefined) fields.version = version;
    if (status !== undefined) fields.status = status;
    fields.updated_at = new Date().toISOString();
    const setClause = Object.keys(fields).map((k, i) => `${k} = $${i + 1}`).join(', ');
    const values = [...Object.values(fields), req.params.id];
    const { rows: updated } = await pool.query(`UPDATE forms_templates SET ${setClause} WHERE id = $${values.length} RETURNING *`, values);
    res.json({ success: true, message: 'Cập nhật biểu mẫu thành công', data: updated[0] });
  } catch (err) { next(err); }
}

async function deleteForm(req, res, next) {
  try {
    const { rows } = await pool.query('SELECT * FROM forms_templates WHERE id = $1', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Không tìm thấy biểu mẫu' });
    const form = rows[0];
    if (form.uploaded_by !== req.user.id && req.user.is_system !== true) {
      return res.status(403).json({ success: false, message: 'Không có quyền xóa biểu mẫu này' });
    }
    if (form.file_path) {
      const filePath = path.join(uploadDir, form.file_path);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
    await pool.query('DELETE FROM forms_templates WHERE id = $1', [req.params.id]);
    res.json({ success: true, message: 'Xóa biểu mẫu thành công' });
  } catch (err) { next(err); }
}

async function getFormGroups(req, res, next) {
  try {
    const { rows } = await pool.query("SELECT DISTINCT group_name FROM forms_templates WHERE group_name IS NOT NULL ORDER BY group_name ASC");
    res.json({ success: true, data: rows.map((r) => r.group_name) });
  } catch (err) { next(err); }
}

module.exports = { upload, listForms, getForm, uploadForm, updateForm, deleteForm, getFormGroups };
