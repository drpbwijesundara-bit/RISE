import type { Config, Context } from '@netlify/functions';
import { handleApiRequest } from '../../src/server/apiHandler';

export default async function handler(request: Request, _context: Context): Promise<Response> {
  return handleApiRequest(request);
}

export const config: Config = {
  path: '/api/*',
};
