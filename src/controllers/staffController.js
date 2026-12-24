const { supabase } = require('../db/db');

async function listStaff(req, res, next) {
  try {
    const { search, dept, status } = req.query;
    let query = supabase.from('VkStaff').select('*, users(username)').order('created_at', { ascending: false });
    if (search) {
      query = query.or(`full_name.ilike.%${search}%,role.ilike.%${search}%,dept.ilike.%${search}%`);
    }
    if (dept) query = query.eq('dept', dept);
    if (status) query = query.eq('status', status);
    const { data } = await query;
    const mapped = (data || []).map((s) => ({ ...s, linked_username: s.users?.username }));
    res.json({ success: true, data: mapped });
  } catch (err) {
    next(err);
  }
}

async function getStaff(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { data: staff } = await supabase.from('VkStaff').select('*').eq('id', id).limit(1);
    const s = staff?.[0];
    if (!s) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy nhân sự' });
    }
    res.json({ success: true, data: s });
  } catch (err) {
    next(err);
  }
}

async function createStaff(req, res, next) {
  try {
    const { full_name, role, dept, email, phone, status } = req.body;
    if (!full_name) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập họ tên' });
    }
    const now = new Date().toISOString();
    const { data: newStaff } = await supabase.from('VkStaff').insert({
      full_name,
      role: role || null,
      dept: dept || null,
      email: email || null,
      phone: phone || null,
      status: status || 'Thử việc',
      created_at: now,
      updated_at: now,
    }).select('id').limit(1);
    res.status(201).json({ success: true, message: 'Thêm nhân sự thành công', data: { id: newStaff?.[0]?.id } });
  } catch (err) {
    next(err);
  }
}

async function updateStaff(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { full_name, role, dept, email, phone, status, user_id } = req.body;
    const updateData = { updated_at: new Date().toISOString() };
    if (full_name !== undefined) updateData.full_name = full_name;
    if (role !== undefined) updateData.role = role;
    if (dept !== undefined) updateData.dept = dept;
    if (email !== undefined) updateData.email = email;
    if (phone !== undefined) updateData.phone = phone;
    if (status !== undefined) updateData.status = status;
    if (user_id !== undefined) updateData.user_id = user_id;
    await supabase.from('VkStaff').update(updateData).eq('id', id);
    res.json({ success: true, message: 'Cập nhật nhân sự thành công' });
  } catch (err) {
    next(err);
  }
}

async function deleteStaff(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    await supabase.from('VkStaff').delete().eq('id', id);
    res.json({ success: true, message: 'Xóa nhân sự thành công' });
  } catch (err) {
    next(err);
  }
}

async function linkUser(req, res, next) {
  try {
    const staffId = parseInt(req.params.id, 10);
    const { user_id } = req.body;
    await supabase.from('VkStaff').update({ user_id: user_id || null, updated_at: new Date().toISOString() }).eq('id', staffId);
    res.json({ success: true, message: 'Liên kết tài khoản thành công' });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listStaff,
  getStaff,
  createStaff,
  updateStaff,
  deleteStaff,
  linkUser,
};
