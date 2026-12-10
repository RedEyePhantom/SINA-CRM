import express from 'express';
import type { Express, RequestHandler } from 'express';
import fs from 'node:fs';
import path from 'node:path';

const STATIC_ASSET_EXTENSION_RE =
  /\.(?:js|mjs|cjs|css|map|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|eot|json|txt|xml|wasm)$/i;

export interface ProductionSpaOptions {
  distDir: string;
}

export interface DevSpaOptions {
  indexHtmlPath: string;
  transformIndexHtml: (url: string, html: string) => Promise<string>;
}

export function isStaticAssetRequestPath(reqPath: string): boolean {
  if (reqPath.startsWith('/assets/')) {
    return true;
  }
  return STATIC_ASSET_EXTENSION_RE.test(reqPath);
}

export function createProductionSpaFallbackHandler(distIndexPath: string): RequestHandler {
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    if (req.path.startsWith('/api')) {
      next();
      return;
    }
    if (isStaticAssetRequestPath(req.path)) {
      res.status(404).end();
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(distIndexPath);
  };
}

export function mountProductionSpa(app: Express, options: ProductionSpaOptions): void {
  const distDir = path.resolve(options.distDir);
  const distIndexPath = path.join(distDir, 'index.html');
  if (!fs.existsSync(distIndexPath)) {
    throw new Error('Production build missing (dist/index.html not found). Run "npm run build" first.');
  }

  app.use(
    '/assets',
    express.static(path.join(distDir, 'assets'), {
      maxAge: '1y',
      immutable: true,
      fallthrough: true,
    }),
  );
  app.use(
    express.static(distDir, {
      index: false,
      maxAge: '1h',
    }),
  );
  app.use(createProductionSpaFallbackHandler(distIndexPath));
}

export function createDevSpaFallbackHandler(options: DevSpaOptions): RequestHandler {
  return async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    if (req.path.startsWith('/api')) {
      next();
      return;
    }
    if (isStaticAssetRequestPath(req.path)) {
      res.status(404).end();
      return;
    }
    try {
      const template = fs.readFileSync(options.indexHtmlPath, 'utf-8');
      const html = await options.transformIndexHtml(req.originalUrl, template);
      res.status(200).set({ 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }).end(html);
    } catch (err) {
      next(err);
    }
  };
}
