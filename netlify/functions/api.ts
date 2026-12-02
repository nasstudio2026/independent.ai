import { handleApiRequest, type ApiRequest } from '../../server/router.js';
import type { ServerResponse } from 'http';

export default async function handler(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();

    const headers: Record<string, string> = {};
    request.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });

    let body: string | undefined;
    if (method !== 'GET' && method !== 'HEAD') {
      try {
        const text = await request.text();
        if (text) {
          body = text;
        }
      } catch {
        body = undefined;
      }
    }

    const responseHeaders = new Headers();
    let statusCode = 200;
    let writableEnded = false;
    const chunks: Buffer[] = [];

    const mockReq = {
      method,
      url: `${url.pathname}${url.search}`,
      originalUrl: `${url.pathname}${url.search}`,
      headers,
      body,
      readableEnded: true,
    } as unknown as ApiRequest;

    const mockRes = {
      get statusCode() {
        return statusCode;
      },
      set statusCode(code: number) {
        statusCode = code;
      },
      get writableEnded() {
        return writableEnded;
      },
      setHeader(name: string, value: number | string | readonly string[]) {
        const lower = name.toLowerCase();
        if (Array.isArray(value)) {
          if (lower === 'set-cookie') {
            responseHeaders.delete(lower);
            for (const item of value) {
              responseHeaders.append(lower, String(item));
            }
          } else {
            responseHeaders.set(lower, value.map(String).join(', '));
          }
          return mockRes;
        }
        if (lower === 'set-cookie') {
          responseHeaders.append(lower, String(value));
        } else {
          responseHeaders.set(lower, String(value));
        }
        return mockRes;
      },
      write(chunk: unknown) {
        if (chunk !== undefined && chunk !== null) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        return true;
      },
      end(chunk?: unknown) {
        if (chunk !== undefined && chunk !== null) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        writableEnded = true;
        return mockRes;
      },
    } as unknown as ServerResponse;

    await handleApiRequest(mockReq, mockRes);

    const hasNullBodyStatus = statusCode === 204 || statusCode === 304 || statusCode === 205;
    const bodyText =
      !hasNullBodyStatus && chunks.length > 0
        ? Buffer.concat(chunks).toString('utf-8')
        : null;

    return new Response(bodyText, {
      status: statusCode,
      headers: responseHeaders,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Serverless function error.';
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
}
