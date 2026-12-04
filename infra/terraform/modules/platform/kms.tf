data "aws_caller_identity" "current" {}

# Architecture 9.3. Separate keys so document decrypt can be limited to app roles.
resource "aws_kms_key" "documents" {
  description         = "${local.name}: S3 documents and receipts"
  enable_key_rotation = true
}

resource "aws_kms_alias" "documents" {
  name          = "alias/${local.name}-documents"
  target_key_id = aws_kms_key.documents.key_id
}

resource "aws_kms_key" "app_fields" {
  description         = "${local.name}: envelope encryption for MFA secrets, NIN and invite URLs"
  enable_key_rotation = true
}

resource "aws_kms_alias" "app_fields" {
  name          = "alias/${local.name}-app-fields"
  target_key_id = aws_kms_key.app_fields.key_id
}

resource "aws_kms_key" "data" {
  description         = "${local.name}: RDS, Redis, secrets and logs at rest"
  enable_key_rotation = true
}

resource "aws_kms_alias" "data" {
  name          = "alias/${local.name}-data"
  target_key_id = aws_kms_key.data.key_id
}
