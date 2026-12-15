#!/bin/sh
# Runs inside LocalStack when it is ready: local stand-ins for the S3 buckets Terraform creates.
for b in hajjly-local-receipts hajjly-local-documents; do
  awslocal s3 mb "s3://$b" 2>/dev/null || true
done
# Browsers upload documents straight to S3 (TRD 8.1), so the bucket needs CORS for the web app.
awslocal s3api put-bucket-cors --bucket hajjly-local-documents --cors-configuration '{
  "CORSRules": [{ "AllowedOrigins": ["http://localhost:3000"], "AllowedMethods": ["POST", "PUT"], "AllowedHeaders": ["*"], "MaxAgeSeconds": 3600 }]
}'
