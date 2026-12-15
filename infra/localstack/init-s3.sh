#!/bin/sh
# Runs inside LocalStack when it is ready: local stand-ins for the S3 buckets Terraform creates.
for b in hajjly-local-receipts hajjly-local-documents; do
  awslocal s3 mb "s3://$b" 2>/dev/null || true
done
