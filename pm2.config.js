module.exports = {
  apps: [
    {
      name: 'tsmooth-server',
      script: 'dist/index.js',
      cwd: '/opt/tsmooth/server',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      env_production: {
        NODE_ENV: 'production',
        PORT: 3001,
      },
      error_file: '/var/log/tsmooth/server-error.log',
      out_file:   '/var/log/tsmooth/server-out.log',
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
    },
    {
      name: 'restream-worker',
      script: 'npx',
      args: 'ts-node workers/restream.ts',
      cwd: '/opt/tsmooth/server',
      autorestart: true,
      watch: false,
      max_memory_restart: '256M',
      env_production: {
        NODE_ENV: 'production',
      },
      error_file: '/var/log/tsmooth/restream-error.log',
      out_file:   '/var/log/tsmooth/restream-out.log',
      merge_logs: true,
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
    },
  ],
};
