// Safe online backup of slots.db. Run from the project folder.
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const root = path.join(__dirname, '..');
const source = path.join(root, 'slots.db');
const dir = path.join(root, 'backups');

if (!fs.existsSync(source)) {
  console.error('slots.db not found. Nothing to back up.');
  process.exit(1);
}

fs.mkdirSync(dir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const dest = path.join(dir, `slots-${stamp}.db`);

const db = new Database(source);
db.backup(dest)
  .then(() => {
    db.close();
    console.log('Backup saved:', dest);
  })
  .catch((err) => {
    db.close();
    console.error('Backup failed:', err.message);
    process.exit(1);
  });
