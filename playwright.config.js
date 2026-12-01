// Browser tests for the map (npm run test:e2e). They run against the companion in demo mode, so no game is needed.
// One-time setup on a new machine or CI runner: npx playwright install chromium
import {defineConfig, devices} from '@playwright/test';

const PORT = 8191; // not the default 8091, so a running companion doesn't get in the way

export default defineConfig({
    testDir: 'e2e',
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    reporter: process.env.CI ? [['list'], ['html', {open: 'never'}]] : 'list',
    use: {
        baseURL: `http://127.0.0.1:${PORT}`,
        trace: 'off',
        // PLAYWRIGHT_CHROMIUM: path to a Chromium binary, for machines with a browser installed outside Playwright.
        launchOptions: process.env.PLAYWRIGHT_CHROMIUM ? {executablePath: process.env.PLAYWRIGHT_CHROMIUM} : {},
    },
    projects: [{name: 'chromium', use: {...devices['Desktop Chrome']}}],
    webServer: {
        command: `node src/index.js --demo --port ${PORT} --interval 5`,
        url: `http://127.0.0.1:${PORT}/api/status`,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
    },
});
