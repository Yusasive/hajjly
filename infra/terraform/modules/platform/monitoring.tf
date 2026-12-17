# TRD 15 / M7: Observability metrics and CloudWatch alarms.
# Every alert in TRD Section 15 routes to the environment SNS topic.

resource "aws_sns_topic" "alerts" {
  name              = "${local.name}-alerts"
  kms_master_key_id = aws_kms_key.data.id
}

resource "aws_sns_topic_subscription" "alerts_email" {
  count     = var.alert_email != "" ? 1 : 0
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

# 1. API 5xx rate above 2% for 5 minutes.
resource "aws_cloudwatch_metric_alarm" "api_5xx_rate" {
  alarm_name          = "${local.name}-api-5xx-rate"
  alarm_description   = "TRD 15: API 5xx rate above 2% for 5 minutes"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 5
  threshold           = 2
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]

  metric_query {
    id          = "error_rate"
    expression  = "100 * (m5xx / MAX([mreq, 1]))"
    label       = "API 5xx Rate (%)"
    return_data = true
  }

  metric_query {
    id = "m5xx"
    metric {
      metric_name = "HTTPCode_Target_5XX_Count"
      namespace   = "AWS/ApplicationELB"
      period      = 60
      stat        = "Sum"
      dimensions = {
        LoadBalancer = aws_lb.api.arn_suffix
        TargetGroup  = aws_lb_target_group.api.arn_suffix
      }
    }
  }

  metric_query {
    id = "mreq"
    metric {
      metric_name = "RequestCount"
      namespace   = "AWS/ApplicationELB"
      period      = 60
      stat        = "Sum"
      dimensions = {
        LoadBalancer = aws_lb.api.arn_suffix
        TargetGroup  = aws_lb_target_group.api.arn_suffix
      }
    }
  }
}

# 2. p95 latency above 1.5 seconds on API endpoints.
resource "aws_cloudwatch_metric_alarm" "api_p95_latency" {
  alarm_name          = "${local.name}-api-p95-latency"
  alarm_description   = "TRD 15: API p95 latency above 1.5s for 5 minutes"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "TargetResponseTime"
  extended_statistic  = "p95"
  period              = 60
  evaluation_periods  = 5
  threshold           = 1.5
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]

  dimensions = {
    LoadBalancer = aws_lb.api.arn_suffix
    TargetGroup  = aws_lb_target_group.api.arn_suffix
  }
}

# 3. Unhealthy API target (uptime /health check).
resource "aws_cloudwatch_metric_alarm" "api_unhealthy_hosts" {
  alarm_name          = "${local.name}-api-unhealthy-hosts"
  alarm_description   = "TRD 15: One or more API tasks failing /api/v1/health"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "UnHealthyHostCount"
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 2
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]

  dimensions = {
    LoadBalancer = aws_lb.api.arn_suffix
    TargetGroup  = aws_lb_target_group.api.arn_suffix
  }
}

# Structured log metric filters & alarms for all TRD 15 domain/worker alerts.
locals {
  log_alerts = {
    webhook_failure = {
      log_group   = "worker"
      alert_code  = "WEBHOOK_FAILURE"
      description = "TRD 15: Paystack webhook processing failure"
      period      = 300
      threshold   = 1
    }
    queue_backlog = {
      log_group   = "worker"
      alert_code  = "QUEUE_BACKLOG"
      description = "TRD 15: BullMQ queue backlog above 50 jobs"
      period      = 300
      threshold   = 1
    }
    outbox_lag = {
      log_group   = "worker"
      alert_code  = "OUTBOX_LAG"
      description = "TRD 15: Oldest unpublished OutboxEvent older than 2 minutes"
      period      = 60
      threshold   = 1
    }
    stale_payments_high = {
      log_group   = "worker"
      alert_code  = "WEBHOOK_MISSED"
      description = "TRD 15: More than 3 stale payments recovered without webhook in 24h"
      period      = 86400
      threshold   = 4
    }
    reconciliation_overdue = {
      log_group   = "worker"
      alert_code  = "RECONCILIATION_OVERDUE"
      description = "TRD 15: Open ReconciliationItem not MATCHED after 48 hours"
      period      = 300
      threshold   = 1
    }
    paid_after_expiry_no_seat = {
      log_group   = "worker"
      alert_code  = "PAID_AFTER_EXPIRY_NO_SEAT"
      description = "TRD 15: Payment succeeded after hold expiry with no seat left"
      period      = 60
      threshold   = 1
    }
    refund_failed = {
      log_group   = "worker"
      alert_code  = "REFUND_FAILED"
      description = "TRD 15: Refund transitioned to FAILED"
      period      = 60
      threshold   = 1
    }
    hold_sweeper_spike = {
      log_group   = "worker"
      alert_code  = "HOLD_SWEEPER_BACKLOG"
      description = "TRD 15: Hold sweeper found more than 10 overdue holds in one run"
      period      = 300
      threshold   = 1
    }
    notification_failure_rate = {
      log_group   = "worker"
      alert_code  = "NOTIFICATION_FAILURE_RATE"
      description = "TRD 15: Notification failure rate above 5% on a channel"
      period      = 300
      threshold   = 1
    }
  }
}

resource "aws_cloudwatch_log_metric_filter" "alerts" {
  for_each       = local.log_alerts
  name           = "${local.name}-${each.key}"
  log_group_name = aws_cloudwatch_log_group.app[each.value.log_group].name
  pattern        = "{ $.alert = \"${each.value.alert_code}\" }"

  metric_transformation {
    name          = each.value.alert_code
    namespace     = "Hajjly/${var.env}"
    value         = "1"
    default_value = "0"
  }
}

resource "aws_cloudwatch_metric_alarm" "log_alerts" {
  for_each            = local.log_alerts
  alarm_name          = "${local.name}-${each.key}"
  alarm_description   = each.value.description
  namespace           = "Hajjly/${var.env}"
  metric_name         = each.value.alert_code
  statistic           = "Sum"
  period              = each.value.period
  evaluation_periods  = 1
  threshold           = each.value.threshold
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]

  depends_on = [aws_cloudwatch_log_metric_filter.alerts]
}
