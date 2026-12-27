import { Module } from '@nestjs/common';
import { BookingModule } from '../booking';
import { IdentityModule } from '../identity';
import { DeliveryQueue } from './delivery-queue';
import { DeliveryWebhooksController, NotificationsController, StaffTemplatesController } from './engagement.controller';
import { NotificationRules } from './notification-rules';
import { NotificationStateMachine } from './notification.state-machine';
import { NotificationsService } from './notifications.service';
import { TemplatesService } from './templates.service';
import { OperatorSupportController, StaffSupportController, TravellerSupportController } from './support.controller';
import { ActivityController, OperatorActivityController, StaffFeedbackController, TripFeedbackController } from './traveller.controller';
import { AdminGovernanceStateMachine } from './admin-governance.state-machine';
import { AdminPortalController } from './admin-portal.controller';
import { AdminPortalService } from './admin-portal.service';
import { AgentEngagementController } from './agent-engagement.controller';
import { AgentEngagementService } from './agent-engagement.service';
import { AgreementsController, ComplaintsController, StaffComplaintsController } from './care.controller';
import { AgreementsService } from './agreements.service';
import { ComplaintsService } from './complaints.service';
import { ActivityService } from './activity.service';
import { FeedbackService } from './feedback.service';
import { SupportThreadStateMachine } from './support-thread.state-machine';
import { SupportService } from './support.service';

/** Engagement context: notifications and templates, and support threads (Architecture 6.1). */
@Module({
  imports: [BookingModule, IdentityModule],
  controllers: [NotificationsController, StaffTemplatesController, DeliveryWebhooksController, TravellerSupportController, StaffSupportController, OperatorSupportController, ActivityController, OperatorActivityController, TripFeedbackController, StaffFeedbackController, ComplaintsController, StaffComplaintsController, AgreementsController, AgentEngagementController, AdminPortalController],
  providers: [TemplatesService, NotificationRules, NotificationStateMachine, NotificationsService, DeliveryQueue, SupportThreadStateMachine, SupportService, ActivityService, FeedbackService, ComplaintsService, AgreementsService, AgentEngagementService, AdminGovernanceStateMachine, AdminPortalService],
  exports: [NotificationsService, TemplatesService, SupportService],
})
export class EngagementModule {}
