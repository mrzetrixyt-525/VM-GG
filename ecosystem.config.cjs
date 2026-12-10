const fs = require('node:fs');
const path = require('node:path');

const tsxBin = path.join(__dirname, 'node_modules', '.bin', 'tsx');
const hasTsx = fs.existsSync(tsxBin);

module.exports = {
  apps: [
    {
      name: 'rgnodes',
      script: 'server.ts',
      interpreter: hasTsx ? tsxBin : 'node',
      ...(hasTsx ? {} : { node_args: '--experimental-strip-types' }),
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      restart_delay: 2000,
      min_uptime: '5s',
      env: {
        NODE_ENV: 'production',
        PORT: process.env.PORT || 3000,
      },
    },
  ],
};
