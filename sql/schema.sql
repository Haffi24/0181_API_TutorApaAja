CREATE DATABASE IF NOT EXISTS tutorapaaja_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE tutorapaaja_db;

CREATE TABLE IF NOT EXISTS users (
  id_user INT AUTO_INCREMENT PRIMARY KEY,
  nama VARCHAR(100) NOT NULL,
  email VARCHAR(120) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('murid', 'tutor', 'admin') NOT NULL,
  foto_profil VARCHAR(255) NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id_token INT AUTO_INCREMENT PRIMARY KEY,
  id_user INT NOT NULL,
  token_hash VARCHAR(255) NOT NULL,
  expires_at DATETIME NOT NULL,
  revoked TINYINT(1) NOT NULL DEFAULT 0,
  CONSTRAINT fk_refresh_tokens_user
    FOREIGN KEY (id_user) REFERENCES users(id_user)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS skill_categories (
  id_category INT AUTO_INCREMENT PRIMARY KEY,
  nama_kategori VARCHAR(80) NOT NULL UNIQUE,
  deskripsi TEXT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tutor_profiles (
  id_tutor INT AUTO_INCREMENT PRIMARY KEY,
  id_user INT NOT NULL UNIQUE,
  id_category INT NULL,
  latar_belakang TEXT NULL,
  deskripsi_keahlian TEXT NULL,
  tarif_per_sesi INT NULL,
  status_verifikasi ENUM('menunggu', 'terverifikasi', 'ditolak') NOT NULL DEFAULT 'menunggu',
  alasan_penolakan VARCHAR(255) NULL,
  CONSTRAINT chk_tutor_tarif CHECK (tarif_per_sesi IS NULL OR tarif_per_sesi > 0),
  CONSTRAINT fk_tutor_profiles_user
    FOREIGN KEY (id_user) REFERENCES users(id_user)
    ON DELETE CASCADE,
  CONSTRAINT fk_tutor_profiles_category
    FOREIGN KEY (id_category) REFERENCES skill_categories(id_category)
    ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tutor_documents (
  id_document INT AUTO_INCREMENT PRIMARY KEY,
  id_tutor INT NOT NULL,
  nama_dokumen VARCHAR(150) NOT NULL,
  file_path VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_tutor_documents_tutor
    FOREIGN KEY (id_tutor) REFERENCES tutor_profiles(id_tutor)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS availability_schedules (
  id_schedule INT AUTO_INCREMENT PRIMARY KEY,
  id_tutor INT NOT NULL,
  tanggal DATE NOT NULL,
  jam_mulai TIME NOT NULL,
  jam_selesai TIME NOT NULL,
  status_slot ENUM('tersedia', 'dipesan') NOT NULL DEFAULT 'tersedia',
  CONSTRAINT chk_schedule_jam CHECK (jam_selesai > jam_mulai),
  CONSTRAINT fk_schedules_tutor
    FOREIGN KEY (id_tutor) REFERENCES tutor_profiles(id_tutor)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bookings (
  id_booking INT AUTO_INCREMENT PRIMARY KEY,
  id_murid INT NOT NULL,
  id_tutor INT NOT NULL,
  id_schedule INT NOT NULL,
  biaya_sesi INT NOT NULL,
  status_booking ENUM('menunggu', 'dikonfirmasi', 'ditolak', 'dibatalkan', 'selesai') NOT NULL DEFAULT 'menunggu',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_bookings_murid
    FOREIGN KEY (id_murid) REFERENCES users(id_user)
    ON DELETE RESTRICT,
  CONSTRAINT fk_bookings_tutor
    FOREIGN KEY (id_tutor) REFERENCES tutor_profiles(id_tutor)
    ON DELETE RESTRICT,
  CONSTRAINT fk_bookings_schedule
    FOREIGN KEY (id_schedule) REFERENCES availability_schedules(id_schedule)
    ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payments (
  id_payment INT AUTO_INCREMENT PRIMARY KEY,
  id_booking INT NOT NULL UNIQUE,
  nominal INT NOT NULL,
  metode_simulasi VARCHAR(50) NOT NULL,
  bukti_gambar VARCHAR(255) NULL,
  status_bayar ENUM('belum_dibayar', 'menunggu', 'terkonfirmasi', 'ditolak') NOT NULL DEFAULT 'belum_dibayar',
  CONSTRAINT fk_payments_booking
    FOREIGN KEY (id_booking) REFERENCES bookings(id_booking)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS reviews (
  id_review INT AUTO_INCREMENT PRIMARY KEY,
  id_booking INT NOT NULL UNIQUE,
  id_murid INT NOT NULL,
  id_tutor INT NOT NULL,
  rating TINYINT NOT NULL,
  komentar VARCHAR(500) NULL,
  CONSTRAINT chk_reviews_rating CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT fk_reviews_booking
    FOREIGN KEY (id_booking) REFERENCES bookings(id_booking)
    ON DELETE CASCADE,
  CONSTRAINT fk_reviews_murid
    FOREIGN KEY (id_murid) REFERENCES users(id_user)
    ON DELETE RESTRICT,
  CONSTRAINT fk_reviews_tutor
    FOREIGN KEY (id_tutor) REFERENCES tutor_profiles(id_tutor)
    ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;