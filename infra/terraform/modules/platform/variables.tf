variable "env" {
  description = "Environment name: staging or production."
  type        = string
}

variable "region" {
  description = "AWS region (ADR-008: eu-west-1 or af-south-1)."
  type        = string
}

variable "vpc_cidr" {
  type    = string
  default = "10.20.0.0/16"
}

variable "single_nat_gateway" {
  description = "One NAT gateway (cheaper, staging) or one per AZ (production)."
  type        = bool
  default     = true
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.small"
}

variable "db_multi_az" {
  description = "TRD 14.2: Multi-AZ in production."
  type        = bool
  default     = false
}

variable "db_allocated_storage" {
  type    = number
  default = 20
}

variable "redis_node_type" {
  type    = string
  default = "cache.t4g.micro"
}

variable "api_image" {
  description = "Full image URI for api and worker (same image). Deploys replace the tag."
  type        = string
  default     = ""
}

variable "api_desired_count" {
  description = "TRD 14.2: api runs 2 tasks minimum."
  type        = number
  default     = 2
}

variable "api_max_count" {
  type    = number
  default = 6
}

variable "worker_desired_count" {
  type    = number
  default = 1
}

variable "certificate_arn" {
  description = "ACM certificate for api.<domain>. Empty serves HTTP only (bootstrap before DNS exists)."
  type        = string
  default     = ""
}

variable "web_origin" {
  description = "Web app origin for CORS, e.g. https://staging.hajjly.com"
  type        = string
}

variable "cookie_domain" {
  description = "Cookie scope shared by web and api, e.g. .staging.hajjly.com"
  type        = string
}

variable "deletion_protection" {
  type    = bool
  default = true
}

variable "tags" {
  type    = map(string)
  default = {}
}

variable "github_repository" {
  description = "owner/repo allowed to deploy via GitHub OIDC (no long-lived AWS keys). Empty disables."
  type        = string
  default     = ""
}

variable "github_deploy_ref" {
  description = "Git ref allowed to deploy, e.g. refs/heads/main for staging or refs/tags/v* for production."
  type        = string
  default     = "refs/heads/main"
}

variable "paystack_fee_bearer" {
  description = "ADR-009: who pays Paystack's processing fee. account = Hajjly, subaccount = operator."
  type        = string
  default     = "account"
  validation {
    condition     = contains(["account", "subaccount"], var.paystack_fee_bearer)
    error_message = "Must be account or subaccount."
  }
}

variable "clamav_image" {
  description = "ClamAV image for the worker sidecar. Mirror it into ECR (pull-through cache) before production."
  type        = string
  default     = "clamav/clamav-debian:1.4" # the Alpine image has no ARM64 build
}

variable "whatsapp_provider" {
  description = "TRD 11.2: off until Meta approves the templates, then cloud. Cloud needs WHATSAPP_* keys in the providers secret."
  type        = string
  default     = "off"
  validation {
    condition     = contains(["off", "cloud"], var.whatsapp_provider)
    error_message = "whatsapp_provider must be off or cloud."
  }
}

variable "termii_delivery_reports" {
  description = "Accept Termii delivery reports. Needs TERMII_WEBHOOK_SECRET in the providers secret."
  type        = bool
  default     = false
}

variable "refund_approval_threshold_minor" {
  description = "TRD 7.6 four-eyes rule, in kobo. Refunds above this need a second admin. 0 = every refund."
  type        = string
  default     = "0"
}

variable "paystack_webhook_cidrs" {
  description = "Official Paystack webhook IPv4 CIDRs allowed by WAF on /api/v1/webhooks/paystack."
  type        = list(string)
  default     = ["52.31.139.75/32", "52.49.173.169/32", "52.214.14.220/32"]
}

variable "enforce_paystack_webhook_ip_allowlist" {
  description = "Block non-Paystack IPs on /api/v1/webhooks/paystack in WAF (TRD 14.2: true in production)."
  type        = bool
  default     = true
}

variable "route53_zone_id" {
  description = "Optional Route 53 hosted zone ID for creating the api_domain alias record."
  type        = string
  default     = ""
}

variable "api_domain" {
  description = "Optional API domain name (e.g. api.hajjly.com) for the Route 53 alias record."
  type        = string
  default     = ""
}

variable "alert_email" {
  description = "Optional email address subscribed to the CloudWatch alerts SNS topic."
  type        = string
  default     = ""
}

variable "sentry_dsn" {
  description = "Optional Sentry DSN for API and worker error tracking (TRD 15)."
  type        = string
  default     = ""
  sensitive   = true
}
