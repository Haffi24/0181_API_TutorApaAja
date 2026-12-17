const assert = require('assert');
const crypto = require('crypto');
const pool = require('../config/db');
const { removeFileSafe } = require('../middlewares/uploadMiddleware');

const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function formatLocalDate(offsetDays) {
  const target = new Date();
  target.setHours(12, 0, 0, 0);
  target.setDate(target.getDate() + offsetDays);
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, '0');
  const day = String(target.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function createPngBlob() {
  return new Blob([Buffer.from(PNG_1X1_BASE64, 'base64')], { type: 'image/png' });
}

function assertRuntimeSupport() {
  if (
    typeof fetch !== 'function' ||
    typeof FormData !== 'function' ||
    typeof Blob !== 'function'
  ) {
    throw new Error('Smoke test membutuhkan Node.js versi 18 ke atas (dukungan fetch, FormData, dan Blob bawaan).');
  }
}

async function runSmokeTest() {
  assertRuntimeSupport();

  const port = Number(process.env.PORT) || 3000;
  const baseUrl = (process.env.SMOKE_BASE_URL || `http://localhost:${port}`).replace(/\/+$/, '');
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || '';

  if (!adminEmail || !adminPassword) {
    throw new Error('ADMIN_EMAIL dan ADMIN_PASSWORD wajib diisi di file .env untuk menjalankan smoke test.');
  }

  const runId = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const testPassword = `Smk!${crypto.randomBytes(8).toString('hex')}`;
  const muridEmail = `smoke.murid.${runId}@tutorapaaja.test`;
  const tutorEmail = `smoke.tutor.${runId}@tutorapaaja.test`;
  const tutorName = `Tutor Smoke ${runId}`;
  const categoryName = `Kategori Smoke ${runId}`;
  const categoryUpdatedName = `Kategori Smoke Upd ${runId}`;

  const created = {
    muridUserId: null,
    tutorUserId: null,
    tutorId: null,
    categoryId: null,
    doc1Id: null,
    doc2Id: null,
    schedule1Id: null,
    schedule2Id: null,
    schedule3Id: null,
    booking1Id: null,
    booking2Id: null,
    booking3Id: null,
    paymentId: null,
    reviewId: null
  };

  const tokens = {
    adminAccess: '',
    adminUserId: null,
    muridAccess: '',
    muridRefresh: '',
    tutorAccess: '',
    tutorRefresh: ''
  };

  const uploadedFiles = new Set();
  let passedCount = 0;

  async function apiRequest(path, options = {}) {
    const { method = 'GET', token = '', body = null, formData = null } = options;
    const headers = {};
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let requestBody;
    if (formData) {
      requestBody = formData;
    } else if (body !== null) {
      headers['Content-Type'] = 'application/json';
      requestBody = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: requestBody
      });
    } catch (err) {
      throw new Error(`Tidak dapat terhubung ke server ${baseUrl} (${err.message}). Pastikan server sudah berjalan.`);
    }

    const rawText = await response.text();
    let json = null;
    try {
      json = rawText ? JSON.parse(rawText) : null;
    } catch (err) {
      json = null;
    }

    return { status: response.status, json, rawText };
  }

  async function step(label, fn) {
    await fn();
    passedCount += 1;
    console.log(`[OK] ${passedCount}. ${label}`);
  }

  async function cleanup() {
    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();

      const userIds = [created.muridUserId, created.tutorUserId].filter(Boolean);
      const bookingIdSet = new Set(
        [created.booking1Id, created.booking2Id, created.booking3Id].filter(Boolean)
      );

      if (created.muridUserId || created.tutorId) {
        const conds = [];
        const params = [];
        if (created.muridUserId) {
          conds.push('id_murid = ?');
          params.push(created.muridUserId);
        }
        if (created.tutorId) {
          conds.push('id_tutor = ?');
          params.push(created.tutorId);
        }
        const [bookingRows] = await connection.execute(
          `SELECT id_booking FROM bookings WHERE ${conds.join(' OR ')}`,
          params
        );
        for (const row of bookingRows) {
          bookingIdSet.add(row.id_booking);
        }
      }

      const bookingIds = Array.from(bookingIdSet);
      if (bookingIds.length > 0) {
        const placeholders = bookingIds.map(() => '?').join(', ');
        await connection.execute(`DELETE FROM reviews WHERE id_booking IN (${placeholders})`, bookingIds);
        await connection.execute(`DELETE FROM payments WHERE id_booking IN (${placeholders})`, bookingIds);
        await connection.execute(`DELETE FROM bookings WHERE id_booking IN (${placeholders})`, bookingIds);
      }

      if (created.tutorId) {
        await connection.execute('DELETE FROM availability_schedules WHERE id_tutor = ?', [created.tutorId]);
        await connection.execute('DELETE FROM tutor_documents WHERE id_tutor = ?', [created.tutorId]);
      }

      if (userIds.length > 0) {
        const placeholders = userIds.map(() => '?').join(', ');
        await connection.execute(`DELETE FROM refresh_tokens WHERE id_user IN (${placeholders})`, userIds);
      }

      if (created.tutorId) {
        await connection.execute('DELETE FROM tutor_profiles WHERE id_tutor = ?', [created.tutorId]);
      } else if (created.tutorUserId) {
        await connection.execute('DELETE FROM tutor_profiles WHERE id_user = ?', [created.tutorUserId]);
      }

      if (userIds.length > 0) {
        const placeholders = userIds.map(() => '?').join(', ');
        await connection.execute(`DELETE FROM users WHERE id_user IN (${placeholders})`, userIds);
      }

      if (created.categoryId) {
        await connection.execute('DELETE FROM skill_categories WHERE id_category = ?', [created.categoryId]);
      }

      await connection.commit();
      console.log('Pembersihan data sementara database selesai.');
    } catch (cleanupErr) {
      if (connection) {
        try {
          await connection.rollback();
        } catch (rollbackErr) {
          console.error('Gagal rollback pembersihan:', rollbackErr.message);
        }
      }
      console.error('Gagal membersihkan data sementara database:', cleanupErr.message);
    } finally {
      if (connection) {
        connection.release();
      }
    }

    for (const filePath of uploadedFiles) {
      try {
        removeFileSafe(filePath);
      } catch (fileErr) {
        console.error(`Gagal menghapus file sementara ${filePath}:`, fileErr.message);
      }
    }

    await pool.end();
  }

  console.log(`Menjalankan smoke test terhadap ${baseUrl} (runId: ${runId})`);

  try {
    await step('Health check root dan koneksi database', async () => {
      const rootRes = await apiRequest('/');
      assert.strictEqual(rootRes.status, 200);
      assert.strictEqual(rootRes.json.success, true);

      const healthRes = await apiRequest('/health');
      assert.strictEqual(healthRes.status, 200);
      assert.strictEqual(healthRes.json.data.database, 'connected');
    });

    await step('Login admin dan proteksi token hilang', async () => {
      const missingRes = await apiRequest('/users/me');
      assert.strictEqual(missingRes.status, 401);
      assert.strictEqual(missingRes.json.code, 'TOKEN_MISSING');

      const loginRes = await apiRequest('/auth/login', {
        method: 'POST',
        body: { email: adminEmail, password: adminPassword }
      });
      assert.strictEqual(loginRes.status, 200, `Login admin gagal: ${loginRes.rawText}`);
      assert.strictEqual(loginRes.json.success, true);
      tokens.adminAccess = loginRes.json.data.access_token;
      tokens.adminUserId = loginRes.json.data.user.id_user;
    });

    await step('Registrasi, login, dan refresh token murid serta tutor', async () => {
      const regMurid = await apiRequest('/auth/register', {
        method: 'POST',
        body: { nama: `Murid Smoke ${runId}`, email: muridEmail, password: testPassword, role: 'murid' }
      });
      assert.strictEqual(regMurid.status, 201);
      created.muridUserId = regMurid.json.data.id_user;

      const regTutor = await apiRequest('/auth/register', {
        method: 'POST',
        body: { nama: tutorName, email: tutorEmail, password: testPassword, role: 'tutor' }
      });
      assert.strictEqual(regTutor.status, 201);
      created.tutorUserId = regTutor.json.data.id_user;

      const loginMurid = await apiRequest('/auth/login', {
        method: 'POST',
        body: { email: muridEmail, password: testPassword }
      });
      assert.strictEqual(loginMurid.status, 200);
      tokens.muridAccess = loginMurid.json.data.access_token;
      tokens.muridRefresh = loginMurid.json.data.refresh_token;

      const refreshMurid = await apiRequest('/auth/refresh', {
        method: 'POST',
        body: { refresh_token: tokens.muridRefresh }
      });
      assert.strictEqual(refreshMurid.status, 200);
      tokens.muridAccess = refreshMurid.json.data.access_token;

      const loginTutor = await apiRequest('/auth/login', {
        method: 'POST',
        body: { email: tutorEmail, password: testPassword }
      });
      assert.strictEqual(loginTutor.status, 200);
      tokens.tutorAccess = loginTutor.json.data.access_token;
      tokens.tutorRefresh = loginTutor.json.data.refresh_token;
      created.tutorId = loginTutor.json.data.user.tutor_profile.id_tutor;
    });

    await step('Profil pengguna dan unggah foto profil', async () => {
      const meRes = await apiRequest('/users/me', { token: tokens.muridAccess });
      assert.strictEqual(meRes.status, 200);
      assert.strictEqual(meRes.json.data.id_user, created.muridUserId);

      const form = new FormData();
      form.append('nama', `Murid Smoke Edit ${runId}`);
      form.append('foto_profil', createPngBlob(), 'smoke-avatar.png');

      const updRes = await apiRequest('/users/me', {
        method: 'PUT',
        token: tokens.muridAccess,
        formData: form
      });
      assert.strictEqual(updRes.status, 200);
      assert.ok(updRes.json.data.foto_profil);
      uploadedFiles.add(updRes.json.data.foto_profil);
    });

    await step('CRUDS kategori keahlian dan proteksi peran', async () => {
      const forbidRes = await apiRequest('/categories', {
        method: 'POST',
        token: tokens.muridAccess,
        body: { nama_kategori: categoryName, deskripsi: 'Tidak boleh' }
      });
      assert.strictEqual(forbidRes.status, 403);

      const createRes = await apiRequest('/categories', {
        method: 'POST',
        token: tokens.adminAccess,
        body: { nama_kategori: categoryName, deskripsi: 'Kategori sementara smoke test' }
      });
      assert.strictEqual(createRes.status, 201);
      created.categoryId = createRes.json.data.id_category;

      const listRes = await apiRequest(`/categories?search=${encodeURIComponent(categoryName)}&page=1&limit=20`);
      assert.strictEqual(listRes.status, 200);
      assert.ok(listRes.json.data.some((c) => c.id_category === created.categoryId));

      const detailRes = await apiRequest(`/categories/${created.categoryId}`);
      assert.strictEqual(detailRes.status, 200);

      const updateRes = await apiRequest(`/categories/${created.categoryId}`, {
        method: 'PUT',
        token: tokens.adminAccess,
        body: { nama_kategori: categoryUpdatedName, deskripsi: 'Deskripsi diperbarui' }
      });
      assert.strictEqual(updateRes.status, 200);
      assert.strictEqual(updateRes.json.data.nama_kategori, categoryUpdatedName);
    });

    await step('Profil tutor, validasi tarif, unggah dan hapus sertifikat', async () => {
      const badTarifRes = await apiRequest('/tutors/me', {
        method: 'PUT',
        token: tokens.tutorAccess,
        body: {
          id_category: created.categoryId,
          latar_belakang: 'Latar belakang uji',
          deskripsi_keahlian: 'Deskripsi keahlian uji',
          tarif_per_sesi: 0
        }
      });
      assert.strictEqual(badTarifRes.status, 400);

      const updTutorRes = await apiRequest('/tutors/me', {
        method: 'PUT',
        token: tokens.tutorAccess,
        body: {
          id_category: created.categoryId,
          latar_belakang: 'Latar belakang pengujian otomatis API.',
          deskripsi_keahlian: 'Pengajaran Node.js dan MySQL.',
          tarif_per_sesi: 75000
        }
      });
      assert.strictEqual(updTutorRes.status, 200);
      assert.strictEqual(updTutorRes.json.data.status_verifikasi, 'menunggu');

      const docForm1 = new FormData();
      docForm1.append('nama_dokumen', 'Sertifikat Smoke 1');
      docForm1.append('sertifikat', createPngBlob(), 'sertifikat-1.png');
      const uploadDoc1 = await apiRequest('/tutors/me/documents', {
        method: 'POST',
        token: tokens.tutorAccess,
        formData: docForm1
      });
      assert.strictEqual(uploadDoc1.status, 201);
      created.doc1Id = uploadDoc1.json.data.id_document;
      uploadedFiles.add(uploadDoc1.json.data.file_path);

      const docForm2 = new FormData();
      docForm2.append('nama_dokumen', 'Sertifikat Smoke 2');
      docForm2.append('sertifikat', createPngBlob(), 'sertifikat-2.png');
      const uploadDoc2 = await apiRequest('/tutors/me/documents', {
        method: 'POST',
        token: tokens.tutorAccess,
        formData: docForm2
      });
      assert.strictEqual(uploadDoc2.status, 201);
      created.doc2Id = uploadDoc2.json.data.id_document;
      uploadedFiles.add(uploadDoc2.json.data.file_path);

      const docsList = await apiRequest('/tutors/me/documents', { token: tokens.tutorAccess });
      assert.strictEqual(docsList.status, 200);
      assert.ok(docsList.json.data.some((d) => d.id_document === created.doc1Id));

      const delDoc2 = await apiRequest(`/tutors/me/documents/${created.doc2Id}`, {
        method: 'DELETE',
        token: tokens.tutorAccess
      });
      assert.strictEqual(delDoc2.status, 200);
    });

    await step('Alur verifikasi tutor (tolak, ajukan ulang, setujui) dan proteksi kategori', async () => {
      const hiddenBefore = await apiRequest(`/tutors/${created.tutorId}`);
      assert.strictEqual(hiddenBefore.status, 404);

      const emptyReject = await apiRequest(`/admin/tutors/${created.tutorId}/reject`, {
        method: 'PATCH',
        token: tokens.adminAccess,
        body: { alasan_penolakan: '' }
      });
      assert.strictEqual(emptyReject.status, 400);

      const rejectRes = await apiRequest(`/admin/tutors/${created.tutorId}/reject`, {
        method: 'PATCH',
        token: tokens.adminAccess,
        body: { alasan_penolakan: 'Perlu kelengkapan bukti uji.' }
      });
      assert.strictEqual(rejectRes.status, 200);
      assert.strictEqual(rejectRes.json.data.status_verifikasi, 'ditolak');

      const resubmitRes = await apiRequest('/tutors/me/resubmit', {
        method: 'POST',
        token: tokens.tutorAccess
      });
      assert.strictEqual(resubmitRes.status, 200);
      assert.strictEqual(resubmitRes.json.data.status_verifikasi, 'menunggu');
      assert.strictEqual(resubmitRes.json.data.alasan_penolakan, null);

      const approveRes = await apiRequest(`/admin/tutors/${created.tutorId}/approve`, {
        method: 'PATCH',
        token: tokens.adminAccess
      });
      assert.strictEqual(approveRes.status, 200);
      assert.strictEqual(approveRes.json.data.status_verifikasi, 'terverifikasi');

      const publicList = await apiRequest(
        `/tutors?search=${encodeURIComponent(tutorName)}&id_category=${created.categoryId}`
      );
      assert.strictEqual(publicList.status, 200);
      assert.ok(publicList.json.data.some((t) => t.id_tutor === created.tutorId));

      const publicDetail = await apiRequest(`/tutors/${created.tutorId}`);
      assert.strictEqual(publicDetail.status, 200);
      assert.strictEqual(publicDetail.json.data.id_tutor, created.tutorId);

      const delCatUsed = await apiRequest(`/categories/${created.categoryId}`, {
        method: 'DELETE',
        token: tokens.adminAccess
      });
      assert.strictEqual(delCatUsed.status, 409);
    });

    await step('CRUD jadwal ketersediaan dan validasi bentrok slot', async () => {
      const date1 = formatLocalDate(10);
      const date2 = formatLocalDate(11);

      const invalidTime = await apiRequest('/schedules', {
        method: 'POST',
        token: tokens.tutorAccess,
        body: { tanggal: date1, jam_mulai: '11:00', jam_selesai: '10:00' }
      });
      assert.strictEqual(invalidTime.status, 400);

      const sch1 = await apiRequest('/schedules', {
        method: 'POST',
        token: tokens.tutorAccess,
        body: { tanggal: date1, jam_mulai: '09:00', jam_selesai: '10:30' }
      });
      assert.strictEqual(sch1.status, 201);
      created.schedule1Id = sch1.json.data.id_schedule;

      const overlap = await apiRequest('/schedules', {
        method: 'POST',
        token: tokens.tutorAccess,
        body: { tanggal: date1, jam_mulai: '10:00', jam_selesai: '11:00' }
      });
      assert.strictEqual(overlap.status, 409);

      const sch2 = await apiRequest('/schedules', {
        method: 'POST',
        token: tokens.tutorAccess,
        body: { tanggal: date1, jam_mulai: '13:00', jam_selesai: '14:30' }
      });
      assert.strictEqual(sch2.status, 201);
      created.schedule2Id = sch2.json.data.id_schedule;

      const sch3 = await apiRequest('/schedules', {
        method: 'POST',
        token: tokens.tutorAccess,
        body: { tanggal: date2, jam_mulai: '15:00', jam_selesai: '16:30' }
      });
      assert.strictEqual(sch3.status, 201);
      created.schedule3Id = sch3.json.data.id_schedule;

      const updSch1 = await apiRequest(`/schedules/${created.schedule1Id}`, {
        method: 'PUT',
        token: tokens.tutorAccess,
        body: { tanggal: date1, jam_mulai: '09:30', jam_selesai: '11:00' }
      });
      assert.strictEqual(updSch1.status, 200);

      const mySchedules = await apiRequest('/schedules/me', { token: tokens.tutorAccess });
      assert.strictEqual(mySchedules.status, 200);

      const pubSchedules = await apiRequest(`/schedules/tutor/${created.tutorId}`);
      assert.strictEqual(pubSchedules.status, 200);

      const delSch3 = await apiRequest(`/schedules/${created.schedule3Id}`, {
        method: 'DELETE',
        token: tokens.tutorAccess
      });
      assert.strictEqual(delSch3.status, 200);
    });

    await step('Transaksi booking, cegah double booking, dan pelepasan slot', async () => {
      const roleBlock = await apiRequest('/bookings', {
        method: 'POST',
        token: tokens.tutorAccess,
        body: { id_schedule: created.schedule1Id, id_tutor: created.tutorId }
      });
      assert.strictEqual(roleBlock.status, 403);

      const book1 = await apiRequest('/bookings', {
        method: 'POST',
        token: tokens.muridAccess,
        body: { id_schedule: created.schedule1Id, id_tutor: created.tutorId }
      });
      assert.strictEqual(book1.status, 201);
      assert.strictEqual(book1.json.data.biaya_sesi, 75000);
      assert.strictEqual(book1.json.data.status_booking, 'menunggu');
      created.booking1Id = book1.json.data.id_booking;

      const doubleBook = await apiRequest('/bookings', {
        method: 'POST',
        token: tokens.muridAccess,
        body: { id_schedule: created.schedule1Id, id_tutor: created.tutorId }
      });
      assert.strictEqual(doubleBook.status, 409);

      const lockDelSch = await apiRequest(`/schedules/${created.schedule1Id}`, {
        method: 'DELETE',
        token: tokens.tutorAccess
      });
      assert.strictEqual(lockDelSch.status, 409);

      const confirm1 = await apiRequest(`/bookings/${created.booking1Id}/confirm`, {
        method: 'PATCH',
        token: tokens.tutorAccess
      });
      assert.strictEqual(confirm1.status, 200);
      assert.strictEqual(confirm1.json.data.status_booking, 'dikonfirmasi');

      const cancelConfirmed = await apiRequest(`/bookings/${created.booking1Id}/cancel`, {
        method: 'PATCH',
        token: tokens.muridAccess
      });
      assert.strictEqual(cancelConfirmed.status, 409);

      const completeUnpaid = await apiRequest(`/bookings/${created.booking1Id}/complete`, {
        method: 'PATCH',
        token: tokens.tutorAccess
      });
      assert.strictEqual(completeUnpaid.status, 409);

      const book2 = await apiRequest('/bookings', {
        method: 'POST',
        token: tokens.muridAccess,
        body: { id_schedule: created.schedule2Id, id_tutor: created.tutorId }
      });
      assert.strictEqual(book2.status, 201);
      created.booking2Id = book2.json.data.id_booking;

      const cancel2 = await apiRequest(`/bookings/${created.booking2Id}/cancel`, {
        method: 'PATCH',
        token: tokens.muridAccess
      });
      assert.strictEqual(cancel2.status, 200);
      assert.strictEqual(cancel2.json.data.status_booking, 'dibatalkan');
      assert.strictEqual(cancel2.json.data.status_slot, 'tersedia');

      const book3 = await apiRequest('/bookings', {
        method: 'POST',
        token: tokens.muridAccess,
        body: { id_schedule: created.schedule2Id, id_tutor: created.tutorId }
      });
      assert.strictEqual(book3.status, 201);
      created.booking3Id = book3.json.data.id_booking;

      const reject3 = await apiRequest(`/bookings/${created.booking3Id}/reject`, {
        method: 'PATCH',
        token: tokens.tutorAccess
      });
      assert.strictEqual(reject3.status, 200);
      assert.strictEqual(reject3.json.data.status_booking, 'ditolak');
      assert.strictEqual(reject3.json.data.status_slot, 'tersedia');
    });

    await step('Pembayaran simulasi (kirim, tolak, kirim ulang, konfirmasi) dan selesai sesi', async () => {
      const payForm1 = new FormData();
      payForm1.append('id_booking', String(created.booking1Id));
      payForm1.append('metode_simulasi', 'Transfer Bank Simulasi');
      payForm1.append('bukti_gambar', createPngBlob(), 'bukti-1.png');

      const pay1 = await apiRequest('/payments', {
        method: 'POST',
        token: tokens.muridAccess,
        formData: payForm1
      });
      assert.strictEqual(pay1.status, 201);
      assert.strictEqual(pay1.json.data.nominal, 75000);
      assert.strictEqual(pay1.json.data.status_bayar, 'menunggu');
      created.paymentId = pay1.json.data.id_payment;
      uploadedFiles.add(pay1.json.data.bukti_gambar);

      const rejectPay = await apiRequest(`/payments/${created.paymentId}/reject`, {
        method: 'PATCH',
        token: tokens.adminAccess
      });
      assert.strictEqual(rejectPay.status, 200);
      assert.strictEqual(rejectPay.json.data.status_bayar, 'ditolak');

      const payForm2 = new FormData();
      payForm2.append('id_booking', String(created.booking1Id));
      payForm2.append('metode_simulasi', 'E-Wallet Simulasi');
      payForm2.append('bukti_gambar', createPngBlob(), 'bukti-2.png');

      const pay2 = await apiRequest('/payments', {
        method: 'POST',
        token: tokens.muridAccess,
        formData: payForm2
      });
      assert.strictEqual(pay2.status, 200);
      assert.strictEqual(pay2.json.data.status_bayar, 'menunggu');
      uploadedFiles.add(pay2.json.data.bukti_gambar);

      const confirmPay = await apiRequest(`/payments/${created.paymentId}/confirm`, {
        method: 'PATCH',
        token: tokens.adminAccess
      });
      assert.strictEqual(confirmPay.status, 200);
      assert.strictEqual(confirmPay.json.data.status_bayar, 'terkonfirmasi');

      const byBooking = await apiRequest(`/payments/booking/${created.booking1Id}`, {
        token: tokens.muridAccess
      });
      assert.strictEqual(byBooking.status, 200);

      const complete1 = await apiRequest(`/bookings/${created.booking1Id}/complete`, {
        method: 'PATCH',
        token: tokens.tutorAccess
      });
      assert.strictEqual(complete1.status, 200);
      assert.strictEqual(complete1.json.data.status_booking, 'selesai');
    });

    await step('Ulasan, validasi rating, duplikat, dan agregasi tutor', async () => {
      const reviewCancelled = await apiRequest('/reviews', {
        method: 'POST',
        token: tokens.muridAccess,
        body: { id_booking: created.booking2Id, rating: 4, komentar: 'Tidak valid' }
      });
      assert.strictEqual(reviewCancelled.status, 409);

      const badRating = await apiRequest('/reviews', {
        method: 'POST',
        token: tokens.muridAccess,
        body: { id_booking: created.booking1Id, rating: 6, komentar: 'Di luar rentang' }
      });
      assert.strictEqual(badRating.status, 400);

      const createRev = await apiRequest('/reviews', {
        method: 'POST',
        token: tokens.muridAccess,
        body: {
          id_booking: created.booking1Id,
          rating: 5,
          komentar: 'Penjelasan sangat jelas dan terstruktur.'
        }
      });
      assert.strictEqual(createRev.status, 201);
      created.reviewId = createRev.json.data.id_review;

      const dupRev = await apiRequest('/reviews', {
        method: 'POST',
        token: tokens.muridAccess,
        body: { id_booking: created.booking1Id, rating: 4, komentar: 'Duplikat' }
      });
      assert.strictEqual(dupRev.status, 409);

      const tutorReviews = await apiRequest(`/reviews/tutor/${created.tutorId}`);
      assert.strictEqual(tutorReviews.status, 200);
      assert.strictEqual(tutorReviews.json.summary.rata_rata_rating, 5);
      assert.strictEqual(tutorReviews.json.summary.jumlah_ulasan, 1);

      const myReviews = await apiRequest('/reviews/me', { token: tokens.muridAccess });
      assert.strictEqual(myReviews.status, 200);

      const revByBooking = await apiRequest(`/reviews/booking/${created.booking1Id}`, {
        token: tokens.muridAccess
      });
      assert.strictEqual(revByBooking.status, 200);
    });

    await step('Dashboard admin, manajemen status aktif, pencabutan token, dan logout', async () => {
      const forbidDash = await apiRequest('/admin/dashboard', { token: tokens.muridAccess });
      assert.strictEqual(forbidDash.status, 403);

      const dashRes = await apiRequest('/admin/dashboard', { token: tokens.adminAccess });
      assert.strictEqual(dashRes.status, 200);
      assert.ok(dashRes.json.data.users.total >= 2);

      const selfDeactivate = await apiRequest(`/admin/users/${tokens.adminUserId}/status`, {
        method: 'PATCH',
        token: tokens.adminAccess,
        body: { is_active: 0 }
      });
      assert.strictEqual(selfDeactivate.status, 400);

      const deactivateRes = await apiRequest(`/admin/users/${created.muridUserId}/status`, {
        method: 'PATCH',
        token: tokens.adminAccess,
        body: { is_active: 0 }
      });
      assert.strictEqual(deactivateRes.status, 200);
      assert.ok(deactivateRes.json.data.revoked_tokens >= 1);

      const blockedAccess = await apiRequest('/users/me', { token: tokens.muridAccess });
      assert.strictEqual(blockedAccess.status, 403);
      assert.strictEqual(blockedAccess.json.code, 'ACCOUNT_INACTIVE');

      const blockedLogin = await apiRequest('/auth/login', {
        method: 'POST',
        body: { email: muridEmail, password: testPassword }
      });
      assert.strictEqual(blockedLogin.status, 403);

      const blockedRefresh = await apiRequest('/auth/refresh', {
        method: 'POST',
        body: { refresh_token: tokens.muridRefresh }
      });
      assert.strictEqual(blockedRefresh.status, 401);

      const reactivateRes = await apiRequest(`/admin/users/${created.muridUserId}/status`, {
        method: 'PATCH',
        token: tokens.adminAccess,
        body: { is_active: 1 }
      });
      assert.strictEqual(reactivateRes.status, 200);
      assert.strictEqual(reactivateRes.json.data.is_active, 1);

      const reLogin = await apiRequest('/auth/login', {
        method: 'POST',
        body: { email: muridEmail, password: testPassword }
      });
      assert.strictEqual(reLogin.status, 200);
      const freshRefresh = reLogin.json.data.refresh_token;

      const logoutRes = await apiRequest('/auth/logout', {
        method: 'POST',
        body: { refresh_token: freshRefresh }
      });
      assert.strictEqual(logoutRes.status, 200);

      const afterLogoutRefresh = await apiRequest('/auth/refresh', {
        method: 'POST',
        body: { refresh_token: freshRefresh }
      });
      assert.strictEqual(afterLogoutRefresh.status, 401);
    });

    console.log(`Seluruh ${passedCount} skenario smoke test berhasil lulus.`);
  } finally {
    await cleanup();
  }
}

runSmokeTest().catch((err) => {
  console.error('Smoke test gagal:', err.message);
  process.exit(1);
});