const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const TARGET_DIR = path.resolve(__dirname, '..');

function collectJsFiles(dirPath) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectJsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      files.push(fullPath);
    }
  }

  return files.sort((a, b) => a.localeCompare(b));
}

function checkSyntax() {
  if (!fs.existsSync(TARGET_DIR)) {
    throw new Error(`Direktori sumber tidak ditemukan: ${TARGET_DIR}`);
  }

  const projectRoot = path.resolve(TARGET_DIR, '..');
  const files = collectJsFiles(TARGET_DIR);

  if (files.length === 0) {
    console.log('Tidak ada file JavaScript yang ditemukan di folder src/.');
    return;
  }

  const failedFiles = [];

  for (const filePath of files) {
    const relativePath = path.relative(projectRoot, filePath);
    const result = spawnSync(process.execPath, ['--check', filePath], {
      encoding: 'utf8'
    });

    if (result.error) {
      failedFiles.push({
        file: relativePath,
        message: result.error.message
      });
      console.error(`[FAIL] ${relativePath}`);
      continue;
    }

    if (result.status !== 0) {
      const errorOutput = (
        result.stderr ||
        result.stdout ||
        'Kesalahan sintaks tidak diketahui'
      ).trim();
      failedFiles.push({
        file: relativePath,
        message: errorOutput
      });
      console.error(`[FAIL] ${relativePath}`);
      console.error(errorOutput);
    }
  }

  if (failedFiles.length > 0) {
    console.error(
      `\nPemeriksaan sintaks gagal pada ${failedFiles.length} dari ${files.length} file JavaScript.`
    );
    process.exit(1);
  }

  console.log(`[OK] Seluruh ${files.length} file JavaScript di src/ lolos pemeriksaan sintaks.`);
}

try {
  checkSyntax();
} catch (err) {
  console.error('Gagal menjalankan pemeriksaan sintaks:', err.message);
  process.exit(1);
}