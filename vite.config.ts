import { defineConfig, type Plugin } from 'vite';
import rssHandler from './api/rss';

function localRssProxyPlugin(): Plugin {
  return {
    name: 'mini-bb-local-rss-proxy',
    configureServer(server) {
      server.middlewares.use('/api/rss', (req, res, next) => {
        if (req.method !== 'GET') {
          next();
          return;
        }
        void rssHandler(req, res).catch((err) => {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Internal server error',
            }),
          );
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [localRssProxyPlugin()],
  server: {
    port: 5173,
  },
});
