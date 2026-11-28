const multer = require('multer');

function notFoundHandler(req, res) {
  return res.status(404).json({
    success: false,
    message: 'Endpoint tidak ditemukan'
  });
}

function errorHandler(err, req, res, next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        success: false,
        message: 'Ukuran file melebihi batas maksimal yang diizinkan'
      });
    }
    return res.status(400).json({
      success: false,
      message: 'Gagal memproses unggahan file'
    });
  }

  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      message: 'Format JSON pada permintaan tidak valid'
    });
  }

  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({
      success: false,
      message: 'Data sudah terdaftar'
    });
  }

  if (err.code === 'ER_ROW_IS_REFERENCED_2') {
    return res.status(409).json({
      success: false,
      message: 'Data masih digunakan dan tidak dapat dihapus'
    });
  }

  if (err.code === 'ER_NO_REFERENCED_ROW_2') {
    return res.status(400).json({
      success: false,
      message: 'Data referensi tidak ditemukan'
    });
  }

  const statusCode = err.statusCode || 500;
  if (statusCode >= 500) {
    console.error(err);
  }

  return res.status(statusCode).json({
    success: false,
    message: statusCode >= 500 ? 'Terjadi kesalahan pada server' : err.message
  });
}

module.exports = { notFoundHandler, errorHandler };