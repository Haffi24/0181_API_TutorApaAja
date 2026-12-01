const pool = require('../config/db');

function parsePositiveInt(value) {
  if (!/^\d+$/.test(String(value))) {
    return null;
  }
  const num = Number(value);
  return num > 0 ? num : null;
}

async function getCategories(req, res, next) {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const parsedPage = parsePositiveInt(req.query.page);
  const parsedLimit = parsePositiveInt(req.query.limit);

  const page = parsedPage || 1;
  const limit = Math.min(parsedLimit || 20, 20);
  const offset = (page - 1) * limit;

  try {
    const whereClause = search ? 'WHERE nama_kategori LIKE ?' : '';
    const filterParams = search ? [`%${search}%`] : [];

    const [countRows] = await pool.execute(
      `SELECT COUNT(*) AS total FROM skill_categories ${whereClause}`,
      filterParams
    );

    const totalData = Number(countRows[0].total);
    const totalPages = Math.ceil(totalData / limit) || 1;

    const [rows] = await pool.query(
      `SELECT id_category, nama_kategori, deskripsi
       FROM skill_categories
       ${whereClause}
       ORDER BY nama_kategori ASC
       LIMIT ? OFFSET ?`,
      [...filterParams, limit, offset]
    );

    return res.status(200).json({
      success: true,
      message: 'Daftar kategori berhasil diambil',
      data: rows,
      pagination: {
        page,
        limit,
        total_data: totalData,
        total_pages: totalPages
      }
    });
  } catch (err) {
    return next(err);
  }
}

async function getCategoryById(req, res, next) {
  const idCategory = parsePositiveInt(req.params.id);
  if (!idCategory) {
    return res.status(400).json({
      success: false,
      message: 'ID kategori tidak valid'
    });
  }

  try {
    const [rows] = await pool.execute(
      `SELECT id_category, nama_kategori, deskripsi
       FROM skill_categories
       WHERE id_category = ?
       LIMIT 1`,
      [idCategory]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Kategori tidak ditemukan'
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Detail kategori berhasil diambil',
      data: rows[0]
    });
  } catch (err) {
    return next(err);
  }
}

async function createCategory(req, res, next) {
  const body = req.body || {};
  const namaKategori = typeof body.nama_kategori === 'string' ? body.nama_kategori.trim() : '';

  if (body.deskripsi !== undefined && body.deskripsi !== null && typeof body.deskripsi !== 'string') {
    return res.status(400).json({
      success: false,
      message: 'Deskripsi kategori harus berupa teks'
    });
  }

  const deskripsi =
    typeof body.deskripsi === 'string' && body.deskripsi.trim()
      ? body.deskripsi.trim()
      : null;

  if (!namaKategori) {
    return res.status(400).json({
      success: false,
      message: 'Nama kategori wajib diisi'
    });
  }

  if (namaKategori.length > 80) {
    return res.status(400).json({
      success: false,
      message: 'Nama kategori maksimal 80 karakter'
    });
  }

  try {
    const [existing] = await pool.execute(
      'SELECT id_category FROM skill_categories WHERE nama_kategori = ? LIMIT 1',
      [namaKategori]
    );

    if (existing.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'Nama kategori sudah digunakan'
      });
    }

    const [result] = await pool.execute(
      `INSERT INTO skill_categories (nama_kategori, deskripsi)
       VALUES (?, ?)`,
      [namaKategori, deskripsi]
    );

    return res.status(201).json({
      success: true,
      message: 'Kategori berhasil ditambahkan',
      data: {
        id_category: result.insertId,
        nama_kategori: namaKategori,
        deskripsi
      }
    });
  } catch (err) {
    return next(err);
  }
}

async function updateCategory(req, res, next) {
  const idCategory = parsePositiveInt(req.params.id);
  if (!idCategory) {
    return res.status(400).json({
      success: false,
      message: 'ID kategori tidak valid'
    });
  }

  const body = req.body || {};
  const hasNama = body.nama_kategori !== undefined;
  const hasDeskripsi = body.deskripsi !== undefined;

  if (!hasNama && !hasDeskripsi) {
    return res.status(400).json({
      success: false,
      message: 'Nama kategori atau deskripsi wajib disertakan untuk diperbarui'
    });
  }

  const namaKategori = hasNama && typeof body.nama_kategori === 'string'
    ? body.nama_kategori.trim()
    : '';

  if (hasNama && (!namaKategori || namaKategori.length > 80)) {
    return res.status(400).json({
      success: false,
      message: 'Nama kategori wajib diisi dan maksimal 80 karakter'
    });
  }

  if (hasDeskripsi && body.deskripsi !== null && typeof body.deskripsi !== 'string') {
    return res.status(400).json({
      success: false,
      message: 'Deskripsi kategori harus berupa teks'
    });
  }

  try {
    const [existingRows] = await pool.execute(
      `SELECT id_category, nama_kategori, deskripsi
       FROM skill_categories
       WHERE id_category = ?
       LIMIT 1`,
      [idCategory]
    );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Kategori tidak ditemukan'
      });
    }

    const current = existingRows[0];
    const updatedNama = hasNama ? namaKategori : current.nama_kategori;
    const updatedDeskripsi = hasDeskripsi
      ? (typeof body.deskripsi === 'string' && body.deskripsi.trim() ? body.deskripsi.trim() : null)
      : current.deskripsi;

    if (hasNama) {
      const [duplicateRows] = await pool.execute(
        `SELECT id_category
         FROM skill_categories
         WHERE nama_kategori = ? AND id_category <> ?
         LIMIT 1`,
        [updatedNama, idCategory]
      );

      if (duplicateRows.length > 0) {
        return res.status(409).json({
          success: false,
          message: 'Nama kategori sudah digunakan'
        });
      }
    }

    await pool.execute(
      `UPDATE skill_categories
       SET nama_kategori = ?, deskripsi = ?
       WHERE id_category = ?`,
      [updatedNama, updatedDeskripsi, idCategory]
    );

    return res.status(200).json({
      success: true,
      message: 'Kategori berhasil diperbarui',
      data: {
        id_category: idCategory,
        nama_kategori: updatedNama,
        deskripsi: updatedDeskripsi
      }
    });
  } catch (err) {
    return next(err);
  }
}

async function deleteCategory(req, res, next) {
  const idCategory = parsePositiveInt(req.params.id);
  if (!idCategory) {
    return res.status(400).json({
      success: false,
      message: 'ID kategori tidak valid'
    });
  }

  try {
    const [existingRows] = await pool.execute(
      'SELECT id_category FROM skill_categories WHERE id_category = ? LIMIT 1',
      [idCategory]
    );

    if (existingRows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Kategori tidak ditemukan'
      });
    }

    const [usedRows] = await pool.execute(
      'SELECT COUNT(*) AS total FROM tutor_profiles WHERE id_category = ?',
      [idCategory]
    );

    if (Number(usedRows[0].total) > 0) {
      return res.status(409).json({
        success: false,
        message: 'Kategori masih digunakan oleh tutor dan tidak dapat dihapus'
      });
    }

    await pool.execute(
      'DELETE FROM skill_categories WHERE id_category = ?',
      [idCategory]
    );

    return res.status(200).json({
      success: true,
      message: 'Kategori berhasil dihapus'
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getCategories,
  getCategoryById,
  createCategory,
  updateCategory,
  deleteCategory
};