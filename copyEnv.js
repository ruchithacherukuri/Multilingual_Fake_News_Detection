const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const examplePath = path.join(repoRoot, '.env.example');
const destPath = path.join(repoRoot, '.env');

if (!fs.existsSync(examplePath)) {
  console.error('.env.example not found in backend folder.');
  process.exit(1);
}

if (fs.existsSync(destPath)) {
  console.log('.env already exists — leaving it unchanged.');
  process.exit(0);
}

try {
  fs.copyFileSync(examplePath, destPath);
  console.log('Created .env from .env.example');
} catch (err) {
  console.error('Failed to create .env:', err.message);
  process.exit(1);
}
