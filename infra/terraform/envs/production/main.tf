# Production environment. Runs in its own AWS account (Architecture 10, TRD 14.2).
# Apply only with that account's SSO profile.
#
#   terraform init -backend-config=backend.hcl
#   terraform plan -var-file=production.tfvars

terraform {
  required_version = ">= 1.9"
  backend "s3" {
    key          = "hajjly/production/terraform.tfstate"
    encrypt      = true
    use_lockfile = true
  }
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

variable "region" {
  type = string
}

variable "aws_account_id" {
  description = "Guard: refuse to apply into the wrong account."
  type        = string
}

variable "api_image" {
  type    = string
  default = ""
}

variable "certificate_arn" {
  type    = string
  default = ""
}

variable "github_repository" {
  description = "owner/repo for GitHub OIDC deploys"
  type        = string
  default     = ""
}

variable "route53_zone_id" {
  type    = string
  default = ""
}

variable "alert_email" {
  type    = string
  default = ""
}

variable "sentry_dsn" {
  type      = string
  default   = ""
  sensitive = true
}

provider "aws" {
  region              = var.region
  allowed_account_ids = [var.aws_account_id]
  default_tags {
    tags = {
      Project     = "hajjly"
      Environment = "production"
      ManagedBy   = "terraform"
    }
  }
}

module "platform" {
  source = "../../modules/platform"

  env                 = "production"
  region              = var.region
  vpc_cidr            = "10.30.0.0/16"
  single_nat_gateway  = false
  db_instance_class   = "db.t4g.medium"
  db_multi_az         = true
  redis_node_type     = "cache.t4g.small"
  api_desired_count   = 2
  api_image           = var.api_image
  certificate_arn     = var.certificate_arn
  web_origin          = "https://hajjly.com"
  cookie_domain       = ".hajjly.com"
  github_repository                     = var.github_repository
  github_deploy_ref                     = "refs/tags/v*"
  deletion_protection                   = true
  enforce_paystack_webhook_ip_allowlist = true
  route53_zone_id                       = var.route53_zone_id
  api_domain                            = "api.hajjly.com"
  alert_email                           = var.alert_email
  sentry_dsn                            = var.sentry_dsn
}

output "platform" {
  value = module.platform
}
