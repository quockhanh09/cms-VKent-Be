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
});

async function listDocuments(req, res, next) {
  try {
    const { page = 1, limit = 50, search, category, file_type } = req.query;
    let where = 'WHERE 1=1';
    const params = [];
    let idx = 1;
    if (search) {
      where += ` AND (d.title ILIKE $${idx} OR d.file_name ILIKE $${idx + 1} OR d.category ILIKE $${idx + 2})`;
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
      idx += 3;
    }
    if (category) { where += ` AND d.category = $${idx++}`; params.push(category); }
    if (file_type) { where += ` AND d.file_type = $${idx++}`; params.push(file_type); }

    const query = `
      SELECT d.id, d.title, d.category, d.file_name, d.file_path, d.file_size, d.mime_type,
             d.file_type, d.drive_link, d.uploaded_by, u.full_name AS uploader_name,
             d.branch_id, b.name AS branch_name, d.is_public, d.created_at, d.updated_at
      FROM documents d
      LEFT JOIN users u ON u.id = d.uploaded_by
      LEFT JOIN branches b ON b.id = d.branch_id
      ${where}
      ORDER BY d.created_at DESC
    `;

    const offset = (parseInt(page, 10) - 1) * parseInt(limit, 10);
    const countQuery = `SELECT COUNT(*) AS cnt FROM (${query}) AS sub`;
    const { rows: countRows } = await pool.query(countQuery, params);
    const total = parseInt(countRows[0].cnt, 10);

    const { rows: documents } = await pool.query(query + ` LIMIT $${idx} OFFSET $${idx + 1}`, [...params, parseInt(limit, 10), offset]);

    res.json({
      success: true,
      data: documents,
      pagination: { page: parseInt(page, 10), limit: parseInt(limit, 10), total, totalPages: Math.ceil(total / parseInt(limit, 10)) },
    });
  } catch (err) {
    next(err);
  }
}

async function getDocument(req, res, next) {
  try {
    const docId = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT * FROM documents WHERE id = $1', [docId]);
    const doc = rows[0];
    if (!doc) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài liệu' });
    }
    res.json({ success: true, data: doc });
  } catch (err) {
    next(err);
  }
}

async function uploadDocument(req, res, next) {
  try {
    const { title, category, branch_id, is_public, drive_link } = req.body;
    const file = req.file;

    if (!title) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập tiêu đề tài liệu' });
    }

    const now = new Date().toISOString();
    const ext = file ? path.extname(file.originalname).toLowerCase() : '';
    const fileTypeMap = { '.pdf': 'pdf', '.docx': 'word', '.doc': 'word', '.xlsx': 'excel', '.xls': 'excel' };
    const fileType = file ? (fileTypeMap[ext] || 'other') : (drive_link ? 'link' : 'other');

    const { rows } = await pool.query(
      `INSERT INTO documents (title, category, file_name, file_path, file_size, mime_type, file_type, drive_link, uploaded_by, branch_id, is_public, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
      [
        title,
        category || null,
        file ? file.originalname : null,
        file ? file.filename : null,
        file ? file.size : null,
        file ? file.mimetype : null,
        fileType,
        drive_link || null,
        req.user.id,
        branch_id || null,
        is_public === 'true',
        now,
        now,
      ]
    );

    res.status(201).json({ success: true, message: 'Tải lên tài liệu thành công', data: { id: rows[0].id, file_path: file ? file.filename : null } });
  } catch (err) {
    next(err);
  }
}

async function downloadDocument(req, res, next) {
  try {
    const docId = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT * FROM documents WHERE id = $1', [docId]);
    const doc = rows[0];
    if (!doc) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài liệu' });
    }

    if (doc.drive_link) {
      return res.json({ success: true, data: { drive_link: doc.drive_link } });
    }

    if (!doc.file_path) {
      return res.status(404).json({ success: false, message: 'Tệp không tồn tại' });
    }

    const filePath = path.join(uploadDir, doc.file_path);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ success: false, message: 'Tệp không còn tồn tại trên máy chủ' });
    }

    res.download(filePath, doc.file_name);
  } catch (err) {
    next(err);
  }
}

async function deleteDocument(req, res, next) {
  try {
    const docId = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT * FROM documents WHERE id = $1', [docId]);
    const doc = rows[0];
    if (!doc) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài liệu' });
    }

    if (doc.uploaded_by !== req.user.id && req.user.is_system !== true) {
      return res.status(403).json({ success: false, message: 'Không có quyền xóa tài liệu này' });
    }

    if (doc.file_path) {
      const filePath = path.join(uploadDir, doc.file_path);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }

    await pool.query('DELETE FROM documents WHERE id = $1', [docId]);
    res.json({ success: true, message: 'Xóa tài liệu thành công' });
  } catch (err) {
    next(err);
  }
}

async function getDocumentCategories(req, res, next) {
  try {
    const { rows: categories } = await pool.query('SELECT DISTINCT category FROM documents WHERE category IS NOT NULL ORDER BY category ASC');
    res.json({ success: true, data: categories.map((c) => c.category) });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  upload,
  listDocuments,
  getDocument,
  uploadDocument,
  downloadDocument,
  deleteDocument,
  getDocumentCategories,
};
