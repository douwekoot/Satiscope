// Builds the new app (React + Ant Design) into public/app/, which the companion serves at /app.
// `npm run web:build` once, or `npm run web:watch` while working on it.
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
    root: here,
    base: '/app/',
    plugins: [react()],
    build: {
        outDir: path.join(here, '..', 'public', 'app'),
        emptyOutDir: true,
        chunkSizeWarningLimit: 1200, // antd is big, so it sits in its own chunk; everything loads from 127.0.0.1
        rollupOptions: {
            output: {
                // antd and react change rarely: separate chunks keep the app code chunk small.
                manualChunks(id) {
                    if (!id.includes('node_modules')) return undefined;
                    if (/node_modules[\\/](antd|@ant-design|rc-|@rc-component)/.test(id)) return 'antd';
                    if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react';
                    return undefined;
                },
            },
        },
    },
});
