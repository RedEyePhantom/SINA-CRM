import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiApp } from './src/server/app.ts';
import { createDevSpaFallbackHandler, mountProductionSpa } from './src/server/spaFallback.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function bootstrap(): Promise<void> {
  const app = createApiApp();

  if (isProduction) {
    mountProductionSpa(app, {
      distDir: path.resolve(__dirname, 'dist'),
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);

    app.use(
      createDevSpaFallbackHandler({
        indexHtmlPath: path.resolve(__dirname, 'index.html'),
        transformIndexHtml: (url, template) => vite.transformIndexHtml(url, template),
      }),
    );
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Sina Legal Automation server listening on http://0.0.0.0:${PORT} (${isProduction ? 'production' : 'development'})`,
    );
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}; shutting down Sina Legal Automation server gracefully...`);
    server.close((err) => {
      if (err) {
        console.error('Error during HTTP server shutdown:', err);
        process.exit(1);
      }
      process.exit(0);
    });
    setTimeout(() => {
      console.error('Forced shutdown after 10s grace period.');
      process.exit(1);
    }, 10_000).unref();
  };

  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
