const mysql = require('mysql2/promise');
require('dotenv').config();

const createPool = (database) => mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASS || '',
  database,
  waitForConnections: true,
  connectionLimit: 10,
  multipleStatements: false
});

module.exports = {
  pmsDb: createPool('pms_db'),
  posDb: createPool('pos_db'),
  mdmDb: createPool('mdm_db')
};
