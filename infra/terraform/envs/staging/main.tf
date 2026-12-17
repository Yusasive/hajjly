# Staging environment. Separate AWS account from production.
#
#   terraform init -backend-config=backend.hcl
#   terraform plan -var-file=staging.tfvars

terraform {
  required_version = ">= 1.9"
  backend "s3" {
    key          = "hajjly/staging/terraform.tfstate"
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
      Environment = "staging"
      ManagedBy   = "terraform"
    }
  }
}

module "platform" {
  source = "../../modules/platform"

  env                 = "staging"
  region              = var.region
  vpc_cidr            = "10.20.0.0/16"
  single_nat_gateway  = true
  db_instance_class   = "db.t4g.small"
  db_multi_az         = false
  redis_node_type     = "cache.t4g.micro"
  api_desired_count   = 2
  api_image           = var.api_image
  certificate_arn     = var.certificate_arn
  web_origin          = "https://staging.hajjly.com"
  cookie_domain       = ".staging.hajjly.com"
  github_repository                     = var.github_repository
  github_deploy_ref                     = "refs/heads/main"
  deletion_protection                   = false
  enforce_paystack_webhook_ip_allowlist = false
  route53_zone_id                       = var.route53_zone_id
  api_domain                            = "api.staging.hajjly.com"
  alert_email                           = var.alert_email
  sentry_dsn                            = var.sentry_dsn
}

output "platform" {
  value = module.platform
}
