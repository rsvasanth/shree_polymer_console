import type { ProxyOptions } from "vite";

const webserver_port = 8010;
const socketio_port = 9000;
const site_name = "sppconsole-dev.local";

/**
 * Robust proxy configuration for Frappe dev environments.
 * - Targets 127.0.0.1 to avoid .local resolution slowness.
 * - Explicitly injects Host header for site resolution.
 * - Uses regex keys to ensure all paths are caught.
 */
export const proxyOptions: Record<string, string | ProxyOptions> = {
    "^/(api|app|assets|files)": {
        target: `http://127.0.0.1:${webserver_port}`,
        changeOrigin: true,
        secure: false,
        xfwd: true,
        headers: {
            Host: site_name,
        },
        cookieDomainRewrite: "localhost",
        configure: (proxy, _options) => {
            proxy.on('error', (err, req, _res) => {
                console.log('[Vite Proxy Error]', req.method, req.url, '->', err.message);
            });
            proxy.on('proxyRes', (proxyRes, req, _res) => {
                const cookies = proxyRes.headers['set-cookie'];
                if (cookies) {
                    proxyRes.headers['set-cookie'] = cookies.map(cookie =>
                        cookie.replace(/Domain=[^;]+/g, 'Domain=localhost')
                    );
                }
            });
        }
    },
    "^/socket.io": {
        target: `http://127.0.0.1:${socketio_port}`,
        changeOrigin: true,
        ws: true,
        secure: false,
        xfwd: true,
        headers: {
            Host: site_name,
        },
        cookieDomainRewrite: "localhost",
    },
};
