import { Global, Module } from '@nestjs/common';
import { PlatformRulesService } from './platform-rules.service';

@Global()
@Module({
  providers: [PlatformRulesService],
  exports: [PlatformRulesService],
})
export class PlatformRulesModule {}
