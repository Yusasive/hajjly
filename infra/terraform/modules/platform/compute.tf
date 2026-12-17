resource "aws_ecs_cluster" "main" {
  name = local.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_cloudwatch_log_group" "app" {
  for_each          = toset(["api", "worker", "migrate"])
  name              = "/hajjly/${var.env}/${each.key}"
  retention_in_days = 90
  kms_key_id        = aws_kms_key.data.arn
}

# KMS key policy must allow CloudWatch Logs to use the data key.
resource "aws_kms_key_policy" "data" {
  key_id = aws_kms_key.data.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AccountAdmin"
        Effect    = "Allow"
        Principal = { AWS = "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root" }
        Action    = "kms:*"
        Resource  = "*"
      },
      {
        Sid       = "CloudWatchLogs"
        Effect    = "Allow"
        Principal = { Service = "logs.${var.region}.amazonaws.com" }
        Action    = ["kms:Encrypt*", "kms:Decrypt*", "kms:ReEncrypt*", "kms:GenerateDataKey*", "kms:Describe*"]
        Resource  = "*"
        Condition = { ArnLike = { "kms:EncryptionContext:aws:logs:arn" = "arn:aws:logs:${var.region}:${data.aws_caller_identity.current.account_id}:log-group:/hajjly/${var.env}/*" } }
      },
      {
        Sid       = "CloudWatchAlarmsSNS"
        Effect    = "Allow"
        Principal = { Service = "cloudwatch.amazonaws.com" }
        Action    = ["kms:Decrypt", "kms:GenerateDataKey*"]
        Resource  = "*"
      },
    ]
  })
}

# ---------------------------------------------------------------- IAM

data "aws_iam_policy_document" "ecs_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

# Pulls the image, writes logs and injects secrets at task start.
resource "aws_iam_role" "execution" {
  name               = "${local.name}-ecs-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "execution_secrets" {
  role = aws_iam_role.execution.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = [aws_secretsmanager_secret.app.arn, aws_secretsmanager_secret.providers.arn] },
      { Effect = "Allow", Action = ["kms:Decrypt"], Resource = [aws_kms_key.data.arn] },
    ]
  })
}

# Runtime permissions. Architecture 9.1: only the api and worker roles can use documents and the KMS keys.
data "aws_iam_policy_document" "app" {
  statement {
    sid       = "Documents"
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:AbortMultipartUpload", "s3:ListMultipartUploadParts"]
    resources = ["${aws_s3_bucket.this["documents"].arn}/*", "${aws_s3_bucket.this["receipts"].arn}/*"]
  }
  statement {
    sid       = "ListBuckets"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.this["documents"].arn, aws_s3_bucket.this["receipts"].arn]
  }
  statement {
    sid       = "Keys"
    actions   = ["kms:Decrypt", "kms:Encrypt", "kms:GenerateDataKey"]
    resources = [aws_kms_key.documents.arn, aws_kms_key.app_fields.arn]
  }
  statement {
    sid       = "ExecInto" # SSM Session Manager break-glass access (Architecture 9.1)
    actions   = ["ssmmessages:CreateControlChannel", "ssmmessages:CreateDataChannel", "ssmmessages:OpenControlChannel", "ssmmessages:OpenDataChannel"]
    resources = ["*"]
  }
}

resource "aws_iam_role" "app" {
  for_each           = toset(["api", "worker"])
  name               = "${local.name}-${each.key}"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

resource "aws_iam_role_policy" "app" {
  for_each = aws_iam_role.app
  role     = each.value.id
  policy   = data.aws_iam_policy_document.app.json
}

# ---------------------------------------------------------------- Task definitions

locals {
  image = var.api_image != "" ? var.api_image : "${aws_ecr_repository.api.repository_url}:bootstrap"

  environment = [
    { name = "NODE_ENV", value = var.env },
    { name = "HOME", value = "/tmp" }, # root filesystem is read-only
    { name = "CHECKPOINT_DISABLE", value = "1" },
    { name = "PORT", value = "4000" },
    { name = "LOG_LEVEL", value = "info" },
    { name = "WEB_ORIGIN", value = var.web_origin },
    { name = "COOKIE_DOMAIN", value = var.cookie_domain },
    { name = "SMS_PROVIDER", value = "termii" },
    { name = "DOCUMENTS_BUCKET", value = aws_s3_bucket.this["documents"].bucket },
    { name = "AWS_REGION", value = var.region },
    { name = "PAYSTACK_FEE_BEARER", value = var.paystack_fee_bearer },
    { name = "RECEIPTS_BUCKET", value = aws_s3_bucket.this["receipts"].bucket },
    { name = "APP_FIELDS_KMS_KEY_ID", value = aws_kms_key.app_fields.arn },
    # TRD 8.1 step 6: the worker scans uploads with the ClamAV sidecar on localhost.
    { name = "WHATSAPP_PROVIDER", value = var.whatsapp_provider },
    { name = "REFUND_APPROVAL_THRESHOLD_MINOR", value = var.refund_approval_threshold_minor },
    { name = "MALWARE_SCANNER", value = "clamav" },
    { name = "CLAMAV_HOST", value = "127.0.0.1" },
    { name = "CLAMAV_PORT", value = "3310" },
    { name = "SENTRY_DSN", value = var.sentry_dsn },
  ]

  # ClamAV sidecar for the worker (Architecture 4). Needs about 1.5 GB for its signature database.
  clamav = {
    name              = "clamav"
    image             = var.clamav_image
    essential         = true
    memoryReservation = 2048
    portMappings      = []
    healthCheck       = { command = ["CMD-SHELL", "clamdcheck.sh || exit 1"], interval = 30, timeout = 10, retries = 3, startPeriod = 300 }
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.app["worker"].name
        awslogs-region        = var.region
        awslogs-stream-prefix = "clamav"
      }
    }
  }

  app_secret_keys = ["DATABASE_URL", "REDIS_URL", "JWT_ACCESS_SECRET", "OTP_PEPPER", "FIELD_ENCRYPTION_KEYS"]
  # ECS refuses to start a task that references a missing JSON key, so optional
  # provider keys are only referenced once the feature is switched on.
  provider_secret_keys = concat(
    ["SMTP_URL", "EMAIL_FROM", "TERMII_API_KEY", "TERMII_BASE_URL", "TERMII_SENDER_ID", "PAYSTACK_SECRET_KEY"],
    var.whatsapp_provider == "cloud" ? ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN"] : [],
    var.termii_delivery_reports ? ["TERMII_WEBHOOK_SECRET"] : [],
  )

  secrets = concat(
    [for k in local.app_secret_keys : { name = k, valueFrom = "${aws_secretsmanager_secret.app.arn}:${k}::" }],
    [for k in local.provider_secret_keys : { name = k, valueFrom = "${aws_secretsmanager_secret.providers.arn}:${k}::" }],
  )

  containers = {
    api = {
      command = ["node", "dist/main.js"]
      ports   = [{ containerPort = 4000, protocol = "tcp" }]
      secrets = local.secrets
      health  = { command = ["CMD-SHELL", "wget -qO- http://127.0.0.1:4000/api/v1/health || exit 1"], interval = 15, timeout = 5, retries = 3, startPeriod = 20 }
      cpu     = 512
      memory  = 1024
    }
    worker = {
      command = ["node", "dist/worker.js"]
      ports   = []
      secrets = local.secrets
      health  = null
      cpu     = 1024
      memory  = 4096 # worker plus the ClamAV sidecar
    }
    # One-off task run by the deploy workflow before services update. Uses the owner role.
    migrate = {
      command = ["./node_modules/.bin/prisma", "migrate", "deploy"]
      ports   = []
      secrets = [{ name = "DATABASE_URL", valueFrom = "${aws_secretsmanager_secret.app.arn}:MIGRATION_DATABASE_URL::" }]
      health  = null
      cpu     = 256
      memory  = 512
    }
  }
}

resource "aws_ecs_task_definition" "this" {
  for_each                 = local.containers
  family                   = "${local.name}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = each.value.cpu
  memory                   = each.value.memory
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.app[each.key == "api" ? "api" : "worker"].arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }

  container_definitions = jsonencode(concat([merge(
    {
      name                   = each.key
      image                  = local.image
      essential              = true
      command                = each.value.command
      portMappings           = each.value.ports
      environment            = each.key == "migrate" ? [{ name = "HOME", value = "/tmp" }, { name = "CHECKPOINT_DISABLE", value = "1" }] : local.environment
      secrets                = each.value.secrets
      readonlyRootFilesystem = true
      stopTimeout            = 60 # let workers drain BullMQ jobs on deploy (Architecture 10)
      linuxParameters        = { initProcessEnabled = true }
      mountPoints            = [{ sourceVolume = "tmp", containerPath = "/tmp" }]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.app[each.key].name
          awslogs-region        = var.region
          awslogs-stream-prefix = each.key
        }
      }
    },
    each.value.health == null ? {} : { healthCheck = each.value.health },
    # Scan jobs wait for clamd so its slow first start does not use up their retries.
    each.key == "worker" ? { dependsOn = [{ containerName = "clamav", condition = "HEALTHY" }] } : {},
  )], each.key == "worker" ? [local.clamav] : []))

  volume {
    name = "tmp"
  }

  lifecycle {
    # Deploys register new revisions with a new image; Terraform owns everything else.
    ignore_changes = [container_definitions]
  }
}

# ---------------------------------------------------------------- Load balancer

resource "aws_lb" "api" {
  name                       = "${local.name}-api"
  load_balancer_type         = "application"
  security_groups            = [aws_security_group.alb.id]
  subnets                    = module.vpc.public_subnets
  drop_invalid_header_fields = true
  enable_deletion_protection = var.deletion_protection
}

resource "aws_lb_target_group" "api" {
  name                 = "${local.name}-api"
  port                 = 4000
  protocol             = "HTTP"
  target_type          = "ip"
  vpc_id               = module.vpc.vpc_id
  deregistration_delay = 30

  health_check {
    path                = "/api/v1/health"
    matcher             = "200"
    interval            = 15
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}

resource "aws_lb_listener" "https" {
  count             = var.certificate_arn == "" ? 0 : 1
  load_balancer_arn = aws_lb.api.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = var.certificate_arn

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.api.arn
  port              = 80
  protocol          = "HTTP"

  dynamic "default_action" {
    for_each = var.certificate_arn == "" ? [] : [1]
    content {
      type = "redirect"
      redirect {
        port        = "443"
        protocol    = "HTTPS"
        status_code = "HTTP_301"
      }
    }
  }

  # Until DNS and a certificate exist, serve HTTP so the stack can be smoke-tested.
  dynamic "default_action" {
    for_each = var.certificate_arn == "" ? [1] : []
    content {
      type             = "forward"
      target_group_arn = aws_lb_target_group.api.arn
    }
  }
}

# ---------------------------------------------------------------- Services

resource "aws_ecs_service" "api" {
  name                   = "api"
  cluster                = aws_ecs_cluster.main.id
  task_definition        = aws_ecs_task_definition.this["api"].arn
  desired_count          = var.api_desired_count
  launch_type            = "FARGATE"
  enable_execute_command = true

  network_configuration {
    subnets         = module.vpc.private_subnets
    security_groups = [aws_security_group.api.id]
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 4000
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  lifecycle {
    ignore_changes = [task_definition, desired_count]
  }

  depends_on = [aws_lb_listener.http]
}

resource "aws_ecs_service" "worker" {
  name                   = "worker"
  cluster                = aws_ecs_cluster.main.id
  task_definition        = aws_ecs_task_definition.this["worker"].arn
  desired_count          = var.worker_desired_count
  launch_type            = "FARGATE"
  enable_execute_command = true

  network_configuration {
    subnets         = module.vpc.private_subnets
    security_groups = [aws_security_group.worker.id]
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  lifecycle {
    ignore_changes = [task_definition, desired_count]
  }
}

# TRD 14.2: api autoscales on CPU.
resource "aws_appautoscaling_target" "api" {
  service_namespace  = "ecs"
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.api.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = var.api_desired_count
  max_capacity       = var.api_max_count
}

resource "aws_appautoscaling_policy" "api_cpu" {
  name               = "${local.name}-api-cpu"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.api.service_namespace
  resource_id        = aws_appautoscaling_target.api.resource_id
  scalable_dimension = aws_appautoscaling_target.api.scalable_dimension

  target_tracking_scaling_policy_configuration {
    target_value = 60
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}
