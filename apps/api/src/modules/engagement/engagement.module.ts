import { Module } from '@nestjs/common';
import { BookingModule } from '../booking';
import { IdentityModule } from '../identity';
import { DeliveryQueue } from './delivery-queue';
import { DeliveryWebhooksController, NotificationsController, StaffTemplatesController } from './engagement.controller';
import { NotificationRules } from './notification-rules';
import { NotificationStateMachine } from './notification.state-machine';
import { NotificationsService } from './notifications.service';
import { TemplatesService } from './templates.service';
import { StaffSupportController, TravellerSupportController } from './support.controller';
import { ActivityController, StaffFeedbackController, TripFeedbackController } from './traveller.controller';
import { ActivityService } from './activity.service';
import { FeedbackService } from './feedback.service';
import { SupportThreadStateMachine } from './support-thread.state-machine';
import { SupportService } from './support.service';

/** Engagement context: notifications and templates, and support threads (Architecture 6.1). */
@Module({
  imports: [BookingModule, IdentityModule],
  controllers: [NotificationsController, StaffTemplatesController, DeliveryWebhooksController, TravellerSupportController, StaffSupportController, ActivityController, TripFeedbackController, StaffFeedbackController],
  providers: [TemplatesService, NotificationRules, NotificationStateMachine, NotificationsService, DeliveryQueue, SupportThreadStateMachine, SupportService, ActivityService, FeedbackService],
  exports: [NotificationsService, TemplatesService, SupportService],
})
export class EngagementModule {}
