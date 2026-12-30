import { HttpException, Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from '@nestjs/common';

/** Far more than anyone needs by hand. Bringing 1,000 records over from the demo takes 50. */
export const REQUESTS_PER_MINUTE = 300;
const MINUTE = 60_000;

/** How many requests each key has sent in the current minute. */
export class Count {
  private counts = new Map<string, number>();
  private endsAt = 0;

  /** Counts one more. Returns the seconds to wait if that is too many, and otherwise 0. */
  add(key: string): number {
    const now = Date.now();
    if (now >= this.endsAt) {
      // Everyone starts again together, so the list never grows for longer than a minute.
      this.counts = new Map();
      this.endsAt = now + MINUTE;
    }
    const count = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, count);
    return count > REQUESTS_PER_MINUTE ? Math.ceil((this.endsAt - now) / 1000) : 0;
  }
}

/**
 * Limits how much one person can ask of every page of ours, whatever address or device they use.
 * The login library limits its own pages. The count is kept in memory, so each server counts for itself.
 */
@Injectable()
export class RequestLimit implements NestInterceptor {
  private readonly count = new Count();

  intercept(context: ExecutionContext, next: CallHandler) {
    const http = context.switchToHttp();
    // The login check ran before this. Without a person, only the health check is left.
    const person: string | undefined = http.getRequest().user?.id;
    if (!person) return next.handle();
    const wait = this.count.add(person);
    if (wait) {
      http.getResponse().setHeader('retry-after', wait);
      throw new HttpException({ code: 'TOO_MANY', message: 'Too many requests. Wait a minute, then try again.' }, 429);
    }
    return next.handle();
  }
}
