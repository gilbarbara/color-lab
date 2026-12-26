import * as Sentry from '@sentry/nextjs';

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // Next's rewrite proxy plus Sentry attach 11 `close` listeners to each /ingest
    // response, so Node's default limit of 10 logs a false leak warning per request.
    const { EventEmitter } = await import('node:events');

    EventEmitter.defaultMaxListeners = 15;

    await import('./sentry.server.config');
  }

  if (process.env.NEXT_RUNTIME === 'edge') {
    await import('./sentry.edge.config');
  }
}

export const onRequestError = Sentry.captureRequestError;
