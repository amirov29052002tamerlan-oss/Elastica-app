#!/bin/sh
# Creates the media bucket (trainer photos, banners) with anonymous read for the public/ prefix.
set -eu
mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD"
mc mb --ignore-existing "local/$S3_BUCKET"
mc anonymous set download "local/$S3_BUCKET/public"
echo "bucket $S3_BUCKET ready"
