# Forge SQLite local prototype

Requires Node 22.13+ with node:sqlite (experimental on Node 22). Use npm ci --offline --ignore-scripts, npm run build, npm test, npm start. Loopback only. Foreign keys restrict deletion. Initial migration is recorded by digest; schema changes require explicit future migrations or a fresh data directory. No automatic upgrade or JSON import. Synthetic data only; no authentication or production deployment.
