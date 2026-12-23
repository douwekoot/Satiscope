import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
export default defineConfig({root: here, base: './', plugins: [react()], build: {outDir: '/tmp/mockout', emptyOutDir: true, rollupOptions: {input: path.join(here, 'mock.html')}}});
