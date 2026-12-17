output "ecr_repository_url" {
  value = aws_ecr_repository.api.repository_url
}

output "ecs_cluster" {
  value = aws_ecs_cluster.main.name
}

output "api_url" {
  value = "${var.certificate_arn == "" ? "http" : "https"}://${aws_lb.api.dns_name}"
}

output "private_subnets" {
  value = module.vpc.private_subnets
}

output "worker_security_group" {
  value = aws_security_group.worker.id
}

output "app_secret_arn" {
  value = aws_secretsmanager_secret.app.arn
}

output "providers_secret_arn" {
  value = aws_secretsmanager_secret.providers.arn
}

output "documents_bucket" {
  value = aws_s3_bucket.this["documents"].bucket
}

output "deploy_role_arn" {
  value = local.deploy_enabled ? aws_iam_role.deploy[0].arn : null
}

output "waf_web_acl_arn" {
  value = aws_wafv2_web_acl.api.arn
}

output "public_cdn_domain" {
  value = aws_cloudfront_distribution.public.domain_name
}

output "alerts_topic_arn" {
  value = aws_sns_topic.alerts.arn
}
