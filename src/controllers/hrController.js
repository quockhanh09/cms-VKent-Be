const { pool } = require('../db/db');
const fs = require('fs');
const path = require('path');
const config = require('../config');

const uploadDir = config.UPLOAD_DIR;
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

async function getStaffDetail(req, res, next) {
  try {
    const staffId = parseInt(req.params.id, 10);
    const { rows } = await pool.query('SELECT * FROM VkStaff WHERE id = $1', [staffId]);
    const staff = rows[0];
    if (!staff) return res.status(404).json({ success: false, message: 'Không tìm thấy nhân sự' });

    const { rows: contracts } = await pool.query('SELECT * FROM contracts WHERE staff_id = $1 ORDER BY start_date DESC', [staffId]);
    const { rows: attendance } = await pool.query('SELECT * FROM attendance WHERE staff_id = $1 ORDER BY work_date DESC LIMIT 90', [staffId]);
    const { rows: leaves } = await pool.query('SELECT * FROM leave_requests WHERE staff_id = $1 ORDER BY created_at DESC', [staffId]);
    const { rows: documents } = await pool.query('SELECT * FROM employee_documents WHERE staff_id = $1 ORDER BY created_at DESC', [staffId]);
    const { rows: assets } = await pool.query('SELECT * FROM employee_assets WHERE staff_id = $1 ORDER BY created_at DESC', [staffId]);

    res.json({ success: true, data: { ...staff, contracts, attendance, leaves, documents, assets } });
  } catch (err) {
    next(err);
  }
}

async function updateStaffDetails(req, res, next) {
  try {
    const staffId = parseInt(req.params.id, 10);
    const { full_name, role, dept, email, phone, status, insurance_no, tax_id, bank_account, bank_name, start_date, end_date } = req.body;

    const updateFields = [];
    const params = [];
    let idx = 1;
    if (full_name !== undefined) { updateFields.push(`full_name = $${idx++}`); params.push(full_name); }
    if (role !== undefined) { updateFields.push(`role = $${idx++}`); params.push(role); }
    if (dept !== undefined) { updateFields.push(`dept = $${idx++}`); params.push(dept); }
    if (email !== undefined) { updateFields.push(`email = $${idx++}`); params.push(email); }
    if (phone !== undefined) { updateFields.push(`phone = $${idx++}`); params.push(phone); }
    if (status !== undefined) { updateFields.push(`status = $${idx++}`); params.push(status); }
    if (insurance_no !== undefined) { updateFields.push(`insurance_no = $${idx++}`); params.push(insurance_no); }
    if (tax_id !== undefined) { updateFields.push(`tax_id = $${idx++}`); params.push(tax_id); }
    if (bank_account !== undefined) { updateFields.push(`bank_account = $${idx++}`); params.push(bank_account); }
    if (bank_name !== undefined) { updateFields.push(`bank_name = $${idx++}`); params.push(bank_name); }
    if (start_date !== undefined) { updateFields.push(`start_date = $${idx++}`); params.push(start_date); }
    if (end_date !== undefined) { updateFields.push(`end_date = $${idx++}`); params.push(end_date); }
    updateFields.push(`updated_at = $${idx++}`);
    params.push(new Date().toISOString());
    params.push(staffId);

    if (updateFields.length > 1) {
      await pool.query(`UPDATE VkStaff SET ${updateFields.join(', ')} WHERE id = $${idx}`, params);
    }
    res.json({ success: true, message: 'Cập nhật chi tiết nhân sự thành công' });
  } catch (err) {
    next(err);
  }
}

async function listJobPositions(req, res, next) {
  try {
    const { rows } = await pool.query('SELECT * FROM job_positions ORDER BY name ASC');
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
}

async function createJobPosition(req, res, next) {
  try {
    const { name, dept, level } = req.body;
    if (!name) return res.status(400).json({ success: false, message: 'Vui lòng nhập chức danh' });
    const { rows } = await pool.query(
      `INSERT INTO job_positions (name, dept, level) VALUES ($1, $2, $3) RETURNING id`,
      [name, dept || null, level || 1]
    );
    res.status(201).json({ success: true, message: 'Tạo chức danh thành công', data: { id: rows[0].id } });
  } catch (err) {
    next(err);
  }
}

async function deleteJobPosition(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    await pool.query('DELETE FROM job_positions WHERE id = $1', [id]);
    res.json({ success: true, message: 'Xóa chức danh thành công' });
  } catch (err) {
    next(err);
  }
}

async function createContract(req, res, next) {
  try {
    const { staff_id, contract_type, start_date, end_date } = req.body;
    if (!staff_id || !start_date) return res.status(400).json({ success: false, message: 'Thiếu thông tin hợp đồng' });
    const now = new Date().toISOString();
    const { rows } = await pool.query(
      `INSERT INTO contracts (staff_id, contract_type, start_date, end_date, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, 'active', $5, $5) RETURNING id`,
      [staff_id, contract_type || 'full_time', start_date, end_date || null, now]
    );
    res.status(201).json({ success: true, message: 'Tạo hợp đồng thành công', data: { id: rows[0].id } });
  } catch (err) {
    next(err);
  }
}

async function createAttendance(req, res, next) {
  try {
    const { staff_id, work_date, check_in, check_out, status } = req.body;
    if (!staff_id || !work_date) return res.status(400).json({ success: false, message: 'Thiếu thông tin chấm công' });
    const { rows } = await pool.query(
      `INSERT INTO attendance (staff_id, work_date, check_in, check_out, status)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (staff_id, work_date)
       DO UPDATE SET check_in = $3, check_out = $4, status = $5
       RETURNING id`,
      [staff_id, work_date, check_in || null, check_out || null, status || 'present']
    );
    res.status(201).json({ success: true, message: 'Lưu chấm công thành công', data: { id: rows[0].id } });
  } catch (err) {
    next(err);
  }
}

async function createLeaveRequest(req, res, next) {
  try {
    const { staff_id, leave_type, start_date, end_date, reason } = req.body;
    if (!staff_id || !start_date || !end_date) return res.status(400).json({ success: false, message: 'Thiếu thông tin nghỉ phép' });
    const days = Math.round((new Date(end_date) - new Date(start_date)) / 86400000) + 1;
    const { rows } = await pool.query(
      `INSERT INTO leave_requests (staff_id, leave_type, start_date, end_date, days, reason, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending') RETURNING id`,
      [staff_id, leave_type || 'annual', start_date, end_date, days, reason || null]
    );
    res.status(201).json({ success: true, message: 'Tạo đơn nghỉ phép thành công', data: { id: rows[0].id } });
  } catch (err) {
    next(err);
  }
}

async function createAsset(req, res, next) {
  try {
    const { staff_id, asset_name, asset_code, handover_date, return_date } = req.body;
    if (!staff_id || !asset_name) return res.status(400).json({ success: false, message: 'Thiếu thông tin tài sản' });
    const { rows } = await pool.query(
      `INSERT INTO employee_assets (staff_id, asset_name, asset_code, handover_date, return_date, status)
       VALUES ($1, $2, $3, $4, $5, 'handed_over') RETURNING id`,
      [staff_id, asset_name, asset_code || null, handover_date || null, return_date || null]
    );
    res.status(201).json({ success: true, message: 'Tạo tài sản bàn giao thành công', data: { id: rows[0].id } });
  } catch (err) {
    next(err);
  }
}

async function uploadStaffDocument(req, res, next) {
  try {
    const { file } = req;
    const { staff_id, document_name, doc_type } = req.body;
    if (!staff_id || !document_name) return res.status(400).json({ success: false, message: 'Thiếu thông tin tài liệu' });
    const filename = `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname)}`;
    const src = path.join(uploadDir, file.filename);
    const dest = path.join(uploadDir, filename);
    fs.renameSync(src, dest);
    const { rows } = await pool.query(
      `INSERT INTO employee_documents (staff_id, document_name, file_path, file_size, doc_type, uploaded_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [staff_id, document_name, filename, file.size, doc_type || null, req.user?.id || null]
    );
    res.status(201).json({ success: true, message: 'Tải lên hồ sơ thành công', data: { id: rows[0].id } });
  } catch (err) {
    next(err);
  }
}

async function getStaffReport(req, res, next) {
  try {
    const { rows: total } = await pool.query('SELECT COUNT(*) AS cnt FROM VkStaff');
    const { rows: byStatus } = await pool.query(
      `SELECT status, COUNT(*) AS cnt FROM VkStaff GROUP BY status`
    );
    const { rows: byDept } = await pool.query(
      `SELECT dept, COUNT(*) AS cnt FROM VkStaff GROUP BY dept ORDER BY cnt DESC`
    );
    const { rows: expiringContracts } = await pool.query(
      `SELECT c.id, c.staff_id, s.full_name, c.end_date
       FROM contracts c JOIN VkStaff s ON s.id = c.staff_id
       WHERE c.status = 'active' AND c.end_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 30
       ORDER BY c.end_date ASC`
    );
    res.json({
      success: true,
      data: {
        total_staff: parseInt(total[0].cnt, 10),
        by_status: byStatus,
        by_dept: byDept,
        expiring_contracts: expiringContracts,
      },
    });
  } catch (err) {
    next(err);
  }
}

async function exportStaff(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT s.id, s.full_name, s.role, s.dept, s.email, s.phone, s.status,
              s.start_date, s.end_date, s.insurance_no, s.tax_id, s.bank_account, s.bank_name
       FROM VkStaff s ORDER BY s.full_name`
    );
    const header = 'ID,Họ tên,Chức vụ,Phòng ban,Email,SĐT,Trạng thái,Start date,End date,Insurance,Tax ID,Bank account,Bank name';
    const esc = (v) => (v === null || v === undefined ? '' : `"${String(v).replace(/"/g, '""')}"`);
    const lines = rows.map((r) =>
      [r.id, r.full_name, r.role, r.dept, r.email, r.phone, r.status, r.start_date, r.end_date, r.insurance_no, r.tax_id, r.bank_account, r.bank_name].map(esc).join(',')
    );
    const csv = [header, ...lines].join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="staff_export.csv"');
    res.send('\uFEFF' + csv);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getStaffDetail,
  updateStaffDetails,
  listJobPositions,
  createJobPosition,
  deleteJobPosition,
  createContract,
  createAttendance,
  createLeaveRequest,
  createAsset,
  uploadStaffDocument,
  getStaffReport,
  exportStaff,
};
