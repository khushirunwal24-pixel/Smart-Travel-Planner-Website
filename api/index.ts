import type { IncomingMessage, ServerResponse } from 'http';
import { app } from '../server.js';
import { connectToMongoDB } from '../server/db/connection.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    // Normalize rewritten URL if Vercel strips/rewrites path to /api/index.ts
    const rawUrl = req.url || '/';
    const originalUrlHeader =
      (req.headers['x-vercel-original-url'] as string | undefined) ||
      (req.headers['x-matched-path'] as string | undefined);
    if (
      originalUrlHeader &&
      originalUrlHeader.startsWith('/api/') &&
      (rawUrl === '/api/index.ts' || rawUrl === '/' || !rawUrl.startsWith('/api/'))
    ) {
      req.url = originalUrlHeader;
    }

    await Promise.race([
      connectToMongoDB().catch(() => null),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);

    return await new Promise<void>((resolve) => {
      res.on('finish', resolve);
      res.on('close', resolve);
      (app as any)(req, res);
    });
  } catch (err: any) {
    console.error('[Vercel Serverless /api Handler Error]:', err?.message || err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: err?.message || 'Unexpected serverless API error.',
          code: 'INTERNAL_ERROR',
        })
      );
    }
  }
}
