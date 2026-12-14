export default async function handler(_req: Request): Promise<Response> {
  return new Response(
    JSON.stringify({
      ok: true,
      app: 'RISE',
      runtime: 'netlify-functions',
      timestamp: new Date().toISOString(),
    }),
    {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      },
    }
  );
}
