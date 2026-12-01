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
        chunkSizeWarningLimit: 2500, // antd is big; it all loads from 127.0.0.1
    },
});
