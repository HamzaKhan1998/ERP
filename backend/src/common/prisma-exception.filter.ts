import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { Prisma } from '../../generated/prisma/client.js';

type PrismaError = Prisma.PrismaClientKnownRequestError | Prisma.PrismaClientValidationError;

/**
 * Turns database errors that reach the HTTP layer into client errors instead of
 * a generic 500. Anything not recognised here is still reported as a 500.
 */
@Catch(Prisma.PrismaClientKnownRequestError, Prisma.PrismaClientValidationError)
export class PrismaExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  catch(exception: PrismaError, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const { status, message } = this.describe(exception);

    if (status === HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(exception.message, exception.stack);
    } else if (exception instanceof Prisma.PrismaClientValidationError) {
      // Request bodies are validated before reaching the database, so this usually
      // points at a server-side bug rather than bad input; keep it visible.
      this.logger.warn(exception.message);
    }

    response.status(status).json({
      statusCode: status,
      message,
      error: HttpStatus[status]
        .split('_')
        .map((word) => word.charAt(0) + word.slice(1).toLowerCase())
        .join(' '),
    });
  }

  private describe(exception: PrismaError): { status: HttpStatus; message: string } {
    if (exception instanceof Prisma.PrismaClientValidationError) {
      // The query was built from invalid input (wrong type or a missing value).
      return { status: HttpStatus.BAD_REQUEST, message: 'The request contains invalid or missing values' };
    }

    switch (exception.code) {
      case 'P2002': {
        const fields = this.uniqueFields(exception);
        return {
          status: HttpStatus.CONFLICT,
          message: fields.length
            ? `A record with the same ${fields.join(', ')} already exists`
            : 'A record with the same unique value already exists',
        };
      }
      case 'P2003':
        return { status: HttpStatus.CONFLICT, message: 'This change conflicts with related records' };
      case 'P2025':
        return { status: HttpStatus.NOT_FOUND, message: 'Record not found' };
      default:
        return { status: HttpStatus.INTERNAL_SERVER_ERROR, message: 'Internal server error' };
    }
  }

  /** Field names of a violated unique constraint; the location differs with driver adapters. */
  private uniqueFields(exception: Prisma.PrismaClientKnownRequestError): string[] {
    const meta = (exception.meta ?? {}) as {
      target?: unknown;
      driverAdapterError?: { cause?: { constraint?: { fields?: unknown } } };
    };
    const candidates = [meta.target, meta.driverAdapterError?.cause?.constraint?.fields];
    for (const value of candidates) {
      if (Array.isArray(value)) {
        return value.map(String).filter((field) => field !== 'tenantId');
      }
    }
    return [];
  }
}
