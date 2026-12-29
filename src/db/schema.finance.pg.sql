-- ==================== TÀI CHÍNH (VKent) ====================
-- Schema tách riêng cho phân hệ Tài chính, đặt riêng để tránh nhầm lẫn với schema cốt lõi.
-- Tất cả bảng có tiền tố VKent.

-- Kỳ kế toán (Tháng / Quý / Năm), trạng thái open/closed
CREATE TABLE IF NOT EXISTS VKentFinancePeriods (
  id SERIAL PRIMARY KEY,
  branch_id INTEGER REFERENCES branches(id) ON DELETE SET NULL,
  period_type TEXT NOT NULL DEFAULT 'month', -- month | quarter | year
  period_label TEXT NOT NULL, -- ví dụ 'Tháng 1 - 2027', 'Quý 1 - 2026'
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', -- open | closed
  closed_at TIMESTAMPTZ,
  closed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentFinancePeriods_branch ON VKentFinancePeriods(branch_id);
CREATE INDEX IF NOT EXISTS idx_VKentFinancePeriods_status ON VKentFinancePeriods(status);

-- Danh mục chủ dữ liệu dùng chung (8 nhóm)
CREATE TABLE IF NOT EXISTS VKentMasterCategories (
  id SERIAL PRIMARY KEY,
  group_code TEXT NOT NULL, -- khach_hang | khoan_thu | khoan_chi | duan_hopdong | phong_ban | tai_khoan_tien | loai_chung_tu | trang_thai
  object_type TEXT, -- đối tượng: khách hàng / đối tác / nhà cung cấp (dùng cho nhóm khach_hang)
  code TEXT,
  name TEXT NOT NULL,
  description TEXT,
  parent_id INTEGER REFERENCES VKentMasterCategories(id) ON DELETE SET NULL,
  sort_order INTEGER DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  file_name TEXT,
  file_path TEXT,
  file_size BIGINT,
  mime_type TEXT,
  file_type TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_VKentMasterCategories_group ON VKentMasterCategories(group_code);
CREATE UNIQUE INDEX IF NOT EXISTS idx_VKentMasterCategories_code ON VKentMasterCategories(code) WHERE code IS NOT NULL;

-- Seed: Loai chung tu / Ho so (CT-01..CT-12, CT-98, CT-99)
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('loai_chung_tu','CT-01','Hop dong',1),
  ('loai_chung_tu','CT-02','Hoa don',2),
  ('loai_chung_tu','CT-03','Bao gia',3),
  ('loai_chung_tu','CT-04','Bien ban nghiem thu',4),
  ('loai_chung_tu','CT-05','De nghi thanh toan',5),
  ('loai_chung_tu','CT-06','Giay bao Co',6),
  ('loai_chung_tu','CT-07','Giay bao No',7),
  ('loai_chung_tu','CT-08','Uy nhiem chi',8),
  ('loai_chung_tu','CT-09','Bien nhan',9),
  ('loai_chung_tu','CT-10','Giay chung nhan',10),
  ('loai_chung_tu','CT-11','Hop dong mua ban',11),
  ('loai_chung_tu','CT-12','Hop dong chuyen nhuong',12),
  ('loai_chung_tu','CT-98','Chung tu khac',98),
  ('loai_chung_tu','CT-99','Khong co chung tu/hoa don',99)
ON CONFLICT DO NOTHING;

-- Seed: Trang thai tai san (TS-OWN, TS-MTG)
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('trang_thai','TS-OWN','Dang so huu',1),
  ('trang_thai','TS-MTG','The chap',2)
ON CONFLICT DO NOTHING;

-- Seed: Trang thai du toan (CFG-EST-*)
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('trang_thai','CFG-EST-DRF','Nhap',1),
  ('trang_thai','CFG-EST-PND','Cho duyet',2),
  ('trang_thai','CFG-EST-APR','Da duyet',3),
  ('trang_thai','CFG-EST-REJ','Khong duyet',4),
  ('trang_thai','CFG-EST-CNL','Da huy',5)
ON CONFLICT DO NOTHING;

-- Seed: Loai giao dich (CFG-TX-*)
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('trang_thai','CFG-TX-IN','Thu',6),
  ('trang_thai','CFG-TX-OUT','Chi',7)
ON CONFLICT DO NOTHING;

-- Seed: Don vi tien te (CFG-CUR-*)
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('trang_thai','CFG-CUR-VND','VND',8)
ON CONFLICT DO NOTHING;

-- Seed: Khoan thu (nhom chinh)
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('khoan_thu','THU-KD','Thu tu hoat dong kinh doanh',1),
  ('khoan_thu','THU-DA','Thu tu hoat dong du an',2),
  ('khoan_thu','THU-TC','Thu tu hoat dong tai chinh',3),
  ('khoan_thu','THU-TL','Thu tu thanh ly, nhuong ban',4),
  ('khoan_thu','THU-HT','Thu hoan nhap / Hoan tra',5),
  ('khoan_thu','THU-KH','Thu khac',6)
ON CONFLICT DO NOTHING;

-- Seed: Khoan chi (nhom chinh)
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('khoan_chi','CHI-NS','Chi phi nhan su',1),
  ('khoan_chi','CHI-VP','Chi phi van phong',2),
  ('khoan_chi','CHI-QL','Chi phi quan ly doanh nghiep',3),
  ('khoan_chi','CHI-MKT','Chi phi ban hang va marketing',4),
  ('khoan_chi','CHI-DA','Chi phi du an',5),
  ('khoan_chi','CHI-TN','Chi phi thue ngoai',6),
  ('khoan_chi','CHI-CN','Chi phi cong nghe',7),
  ('khoan_chi','CHI-TS','Chi phi tai san va thiet bi',8),
  ('khoan_chi','CHI-TC','Chi phi tai chinh',9),
  ('khoan_chi','CHI-TP','Thue, phi va le phi',10),
  ('khoan_chi','CHI-KH','Chi phi khau hao va phan bo',11),
  ('khoan_chi','CHI-K','Chi phi khac',12)
ON CONFLICT DO NOTHING;

-- Seed: Phong ban (vi du)
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('phong_ban','PB-KH','Phong ke hoach',1),
  ('phong_ban','PB-HC','Phong hanh chinh',2),
  ('phong_ban','PB-KT','Phong ke toan',3)
ON CONFLICT DO NOTHING;

-- Seed: Tai khoan tien (vi du)
INSERT INTO VKentMasterCategories (group_code, code, name, object_type, sort_order) VALUES
  ('tai_khoan_tien','TK-TM-01','Quy tien mat','Tien mat',1),
  ('tai_khoan_tien','TK-CK-MB01','MB Bank - Tai khoan cong ty','Chuyen khoan',2),
  ('tai_khoan_tien','TK-CK-VCB01','Vietcombank - Tai khoan cong ty','Chuyen khoan',3)
ON CONFLICT DO NOTHING;

-- Seed: Khach hang / Doi tac / NCC (vi du)
INSERT INTO VKentMasterCategories (group_code, object_type, code, name, sort_order) VALUES
  ('khach_hang','Khach hang','DT-KH-0001','Nguyen Van B',1),
  ('khach_hang','Nha cung cap','DT-NCC-0002','Cong ty A',2)
ON CONFLICT DO NOTHING;

-- Seed: Du an / Hop dong (vi du)
INSERT INTO VKentMasterCategories (group_code, code, name, sort_order) VALUES
  ('duan_hopdong','DA-26-001','Du an so 1',1),
  ('duan_hopdong','HD-26-014','Hop dong so 14',2)
ON CONFLICT DO NOTHING;

-- Chứng từ đính kèm của phiếu thu/chi (loại chứng từ + link/drive)
CREATE TABLE IF NOT EXISTS VKentFinanceTransactionAttachments (
  id SERIAL PRIMARY KEY,
  transaction_id INTEGER NOT NULL REFERENCES VKentFinanceTransactions(id) ON DELETE CASCADE,
  doc_type TEXT,
  drive_url TEXT,
  file_name TEXT,
  file_size BIGINT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vkent_tx_attachments ON VKentFinanceTransactionAttachments(transaction_id);

-- Quyen theo chuc nang tai chinh
CREATE TABLE IF NOT EXISTS user_finance_module_permissions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module_key TEXT NOT NULL,
  permission_level TEXT NOT NULL DEFAULT 'none',
  granted_at TIMESTAMPTZ DEFAULT NOW(),
  granted_by INTEGER REFERENCES users(id),
  UNIQUE (user_id, module_key)
);
CREATE INDEX IF NOT EXISTS idx_ufmp_user ON user_finance_module_permissions(user_id);
