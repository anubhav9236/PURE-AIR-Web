/**
 * Vercel Serverless Function for PureAir Life Winter Hacks 2026 routes (`/api/winter*`).
 *
 * Delegates to the shared handler (`server/winterApi.js`) so local Node,
 * Vite dev/preview, and Vercel behave identically.
 */

import { handleWinterApi } from '../server/winterApi.js';

function clientIp(req) {
  const forwarded = req.headers?.['x-forwarded-for'];
  const first = Array.isArray(forwarded) ? forwarded[0] : String(forwarded || '').split(',')[0];
  return (first || '').trim() || req.socket?.remoteAddress || 'unknown';
}

export default async function handler(req, res) {
  try {
    const handled = await handleWinterApi(req, res, { ip: clientIp(req) });
    if (!handled) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: 'Not Found' }));
    }
  } catch {
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'Internal server error.' }));
  }
}
