import { ArgumentsHost, Catch, ConflictException, ExceptionFilter, HttpException, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

/** Business-rule violation: valid input that the current state does not allow. */
export class BusinessRuleException extends HttpException {
  constructor(code: string, message: string, details?: Record<string, unknown>) {
    super({ code, message, ...details }, 422);
  }
}

export class StaleVersionException extends ConflictException {
  constructor(entity: string, currentVersion: number) {
    super({ code: 'STALE_VERSION', message: `${entity} was changed by someone else. Reload and retry.`, currentVersion });
  }
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');
  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const req = host.switchToHttp().getRequest();
    let err: HttpException;
    if (exception instanceof HttpException) err = exception;
    else if (exception instanceof Prisma.PrismaClientKnownRequestError && exception.code === 'P2002') {
      err = new ConflictException({ code: 'DUPLICATE', message: `Already exists: ${(exception.meta?.target as string[] | undefined)?.join(', ') ?? 'record'}` });
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError && exception.code === 'P2025') {
      err = new NotFoundException('Record not found');
    } else {
      this.logger.error(exception instanceof Error ? exception.stack : String(exception));
      err = new HttpException({ code: 'INTERNAL', message: 'Unexpected error' }, 500);
    }
    const body = err.getResponse();
    res.status(err.getStatus()).json({
      statusCode: err.getStatus(),
      requestId: req.requestId,
      ...(typeof body === 'string' ? { message: body } : body),
    });
  }
}
