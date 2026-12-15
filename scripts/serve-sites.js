const http = require('http');
const fs = require('fs');
const path = require('path');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const API_ORIGINS = 'http://127.0.0.1:4000 http://localhost:4000';
const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  `img-src 'self' ${API_ORIGINS} data:`,
  `connect-src 'self' ${API_ORIGINS}`,
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ');

function createStaticServer(rootDir, label, port) {
  const resolvedRoot = path.resolve(rootDir);

  const server = http.createServer((req, res) => {
    res.setHeader('Content-Security-Policy', CSP_HEADER);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

    const rawUrl = (req.url || '/').split('?')[0];
    let decodedPath;
    try {
      decodedPath = decodeURIComponent(rawUrl);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Pedido inválido');
    }

    if (decodedPath.includes('..') || /(^|\/)\./.test(decodedPath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Não encontrado');
    }

    const relPath = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
    const targetPath = path.resolve(resolvedRoot, relPath);

    if (!targetPath.startsWith(resolvedRoot + path.sep) && targetPath !== path.join(resolvedRoot, 'index.html')) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Acesso negado');
    }

    fs.stat(targetPath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Não encontrado');
      }

      const ext = path.extname(targetPath).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': mime });
      fs.createReadStream(targetPath).pipe(res);
    });
  });

  server.listen(port, '127.0.0.1', () => {
    console.log(`[CEPIM WEB] ${label} disponível em http://127.0.0.1:${port}`);
  });

  return server;
}

const root = path.resolve(__dirname, '..');
createStaticServer(path.join(root, 'sistema-gestao'), 'Sistema de Gestão', 3001);
createStaticServer(path.join(root, 'portal-leitores'), 'Portal dos Leitores', 3002);
