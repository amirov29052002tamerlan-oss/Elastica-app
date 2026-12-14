-- Runs once when the Postgres volume is created.
-- Prisma migrations also create btree_gist; having it here lets a non-superuser app role work later.
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
