import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { requestContext } from './request-context';

@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    requestContext.run(
      {
        requestId: (req as Request & { id?: string }).id,
        ip: req.ip,
        userAgent: req.get('user-agent')?.slice(0, 512),
      },
      next,
    );
  }
}
