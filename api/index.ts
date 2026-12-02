import type { ServerResponse } from 'http';
import { handleApiRequest, type ApiRequest } from '../server/router.js';

export default async function handler(req: ApiRequest, res: ServerResponse): Promise<void> {
  await handleApiRequest(req, res);
}
