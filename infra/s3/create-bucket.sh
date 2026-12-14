#!/bin/sh
# Creates the media bucket once the local S3 server is up. Safe to re-run.
set -eu
for i in $(seq 1 30); do
  if echo "s3.bucket.list" | weed shell -master=s3:9333 >/dev/null 2>&1; then break; fi
  sleep 2
done
if echo "s3.bucket.list" | weed shell -master=s3:9333 2>/dev/null | grep -qw "$S3_BUCKET"; then
  echo "bucket $S3_BUCKET exists"
else
  echo "s3.bucket.create -name $S3_BUCKET" | weed shell -master=s3:9333
  echo "bucket $S3_BUCKET created"
fi
