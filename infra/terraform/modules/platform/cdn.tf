# TRD 14.2 / M7: CloudFront CDN for public cohort images, and optional Route 53 alias for api.<domain>.

resource "aws_cloudfront_origin_access_control" "public" {
  name                              = "${local.name}-public-oac"
  description                       = "OAC for ${local.name} public cohort images bucket"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_distribution" "public" {
  enabled             = true
  is_ipv6_enabled     = true
  comment             = "${local.name} public cohort images"
  price_class         = "PriceClass_200" # covers Europe, Middle East, and Africa
  http_version        = "http2and3"
  wait_for_deployment = false

  origin {
    domain_name              = aws_s3_bucket.this["public"].bucket_regional_domain_name
    origin_id                = "s3-public"
    origin_access_control_id = aws_cloudfront_origin_access_control.public.id
  }

  default_cache_behavior {
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    target_origin_id       = "s3-public"
    viewer_protocol_policy = "redirect-to-https"
    compress               = true

    # AWS Managed-CachingOptimized policy
    cache_policy_id = "658327ea-f89d-4fab-a63d-7e88639e58f6"
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
  }
}

resource "aws_route53_record" "api" {
  count   = var.route53_zone_id != "" && var.api_domain != "" ? 1 : 0
  zone_id = var.route53_zone_id
  name    = var.api_domain
  type    = "A"

  alias {
    name                   = aws_lb.api.dns_name
    zone_id                = aws_lb.api.zone_id
    evaluate_target_health = true
  }
}
