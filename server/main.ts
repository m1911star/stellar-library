import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createLibraryServer } from './http.ts';

function configuredPort(value: string | undefined): number {
  if (value === undefined || value === '') return 4_178;
  if (!/^\d+$/u.test(value)) throw new Error('PORT must be an integer from 1 to 65535');
  const port = Number(value);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    throw new Error('PORT must be an integer from 1 to 65535');
  }
  return port;
}

const development = process.argv.slice(2).includes('--dev');
const port = configuredPort(process.env.PORT);
const dataDirectory = process.env.STELLAR_DATA_DIR === undefined
  ? join(homedir(), '.stellar-library')
  : resolve(process.env.STELLAR_DATA_DIR);

let vite: Awaited<ReturnType<(typeof import('vite'))['createServer']>> | undefined;

let application: Awaited<ReturnType<typeof createLibraryServer>>;
try {
  application = await createLibraryServer({
    dataDirectory,
    ...(development ? {} : { staticDirectory: resolve('dist') }),
  });
} catch (error) {
  await vite?.close();
  throw error;
}

if (development) {
  // Attach HMR to the same loopback HTTP server; never open a second wildcard listener.
  const { createServer } = await import('vite');
  try {
    vite = await createServer({
      appType: 'mpa',
      server: { middlewareMode: true, host: '127.0.0.1', hmr: { server: application.server } },
    });
  } catch (error) {
    await application.close();
    throw error;
  }
  const middleware = vite.middlewares;
  application.server.on('request', (request: IncomingMessage, response: ServerResponse) => {
    const pathname = request.url?.split('?', 1)[0];
    if (response.writableEnded || pathname === '/api' || pathname?.startsWith('/api/')) return;
    middleware(request, response, () => {
      if (!response.headersSent) {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Not found');
      }
    });
  });
}

try {
  await new Promise<void>((resolveListen, rejectListen) => {
    const onError = (error: Error) => {
      application.server.off('listening', onListening);
      rejectListen(error);
    };
    const onListening = () => {
      application.server.off('error', onError);
      resolveListen();
    };
    application.server.once('error', onError);
    application.server.once('listening', onListening);
    application.server.listen(port, '127.0.0.1');
  });
} catch (error) {
  await application.close();
  await vite?.close();
  throw error;
}

console.log(`Stellar Library is available at http://127.0.0.1:${port}`);

let shuttingDown: Promise<void> | undefined;
function shutdown(): Promise<void> {
  shuttingDown ??= (async () => {
    await application.close();
    await vite?.close();
  })();
  return shuttingDown;
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void shutdown().then(
      () => { process.exitCode = 0; },
      error => {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
      },
    );
  });
}
