resource "random_password" "jwt" {
  length  = 64
  special = false
}

# AES-256 key for field encryption (MFA secrets, NIN, invite URLs). Rotate by
# prepending a new id:key to FIELD_ENCRYPTION_KEYS; old keys keep decrypting.
resource "random_id" "field_key" {
  byte_length = 32
}

resource "random_password" "otp_pepper" {
  length  = 64
  special = false
}

locals {
  db_host  = aws_db_instance.main.address
  redis_ep = aws_elasticache_replication_group.main.primary_endpoint_address
}

# Architecture 9.3: secrets live in Secrets Manager and reach tasks as env vars at start.
resource "aws_secretsmanager_secret" "app" {
  name       = "${local.name}/app"
  kms_key_id = aws_kms_key.data.arn
}

resource "aws_secretsmanager_secret_version" "app" {
  secret_id = aws_secretsmanager_secret.app.id
  secret_string = jsonencode({
    DATABASE_URL           = "postgresql://hajjly_app:${random_password.db_app.result}@${local.db_host}:5432/hajjly?schema=public&sslmode=require"
    MIGRATION_DATABASE_URL = "postgresql://hajjly_owner:${random_password.db_owner.result}@${local.db_host}:5432/hajjly?schema=public&sslmode=require"
    DB_APP_PASSWORD        = random_password.db_app.result
    REDIS_URL              = "rediss://:${random_password.redis_auth.result}@${local.redis_ep}:6379"
    JWT_ACCESS_SECRET      = random_password.jwt.result
    OTP_PEPPER             = random_password.otp_pepper.result
    FIELD_ENCRYPTION_KEYS  = "k1:${random_id.field_key.b64_std}"
  })
}

# Provider credentials (SES SMTP, Termii, Paystack) are added by hand, never in Terraform state.
resource "aws_secretsmanager_secret" "providers" {
  name       = "${local.name}/providers"
  kms_key_id = aws_kms_key.data.arn
}
