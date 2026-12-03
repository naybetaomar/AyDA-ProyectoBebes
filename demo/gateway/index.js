import http from 'node:http';

const databaseUrl = 'http://database:3003';

function sendJson(response, status, body) {
  const payload = JSON.stringify(body);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload)
  });
  response.end(payload);
}

const server = http.createServer(async (request, response) => {
  if (request.url === '/health') {
    sendJson(response, 200, { service: 'turbine-billing-gateway', status: 'ok' });
    return;
  }

  if (!request.url?.startsWith('/api/')) {
    sendJson(response, 404, { error: 'Ruta no encontrada' });
    return;
  }

  let body = '';
  for await (const chunk of request) body += chunk;

  const headers = {};
  for (const name of ['x-user-role', 'x-user-id', 'idempotency-key']) {
    if (request.headers[name]) headers[name] = String(request.headers[name]);
  }
  if (body) headers['Content-Type'] = 'application/json';

  try {
    const upstream = await fetch(`${databaseUrl}${request.url}`, {
      method: request.method,
      headers,
      body: ['GET', 'HEAD'].includes(request.method) || !body ? undefined : body
    });
    const contentType = upstream.headers.get('content-type') || 'application/json';
    const forwardedHeaders = { 'Content-Type': contentType };
    const disposition=upstream.headers.get('content-disposition');
    const hash=upstream.headers.get('x-invoice-sha256');
    if(disposition) forwardedHeaders['Content-Disposition']=disposition;
    if(hash) forwardedHeaders['X-Invoice-SHA256']=hash;
    response.writeHead(upstream.status, forwardedHeaders);
    if (contentType.includes('application/pdf')) {
      response.end(Buffer.from(await upstream.arrayBuffer()));
    } else {
      response.end(await upstream.text());
    }
  } catch (error) {
    sendJson(response, 502, { error: 'El servicio de datos no está disponible' });
  }
});

server.listen(Number(process.env.PORT || 3000), '0.0.0.0');
