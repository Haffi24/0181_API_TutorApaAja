USE tutorapaaja_db;

INSERT INTO skill_categories (nama_kategori, deskripsi)
VALUES
  ('Matematika', 'Bimbingan belajar matematika tingkat SD, SMP, SMA, hingga kalkulus dan statistika dasar.'),
  ('Pemrograman', 'Pembelajaran algoritma, pengembangan web, aplikasi mobile, dan basis data.'),
  ('Bahasa Inggris', 'Latihan percakapan, tata bahasa, penulisan akademik, dan persiapan TOEFL/IELTS.'),
  ('Fisika & Kimia', 'Pemahaman konsep IPA, mekanika, kelistrikan, serta pembahasan soal ujian.'),
  ('Desain Grafis', 'Penguasaan dasar desain visual, ilustrasi digital, dan penggunaan perangkat desain.'),
  ('Musik & Vokal', 'Latihan instrumen gitar, piano, teori musik dasar, dan teknik olah vokal.'),
  ('Akuntansi & Ekonomi', 'Bimbingan pembukuan, laporan keuangan dasar, mikroekonomi, dan makroekonomi.'),
  ('Bahasa Jepang & Korea', 'Pembelajaran aksara dasar, kosakata harian, dan persiapan ujian bahasa.'),
  ('Public Speaking', 'Teknik presentasi, komunikasi persuasif, kepercayaan diri, dan wawancara kerja.'),
  ('Fotografi & Videografi', 'Dasar komposisi visual, pencahayaan, pengambilan gambar, dan penyuntingan video.')
ON DUPLICATE KEY UPDATE
  nama_kategori = skill_categories.nama_kategori;