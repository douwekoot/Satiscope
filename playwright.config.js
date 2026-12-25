// Browser tests for the map (npm run test:e2e). They run against the companion in demo mode, so no game is needed.
// One-time setup on a new machine or CI runner: npx playwright install chromium
import {defineConfig, devices} from '@playwright/test';

const PORT = 8191; // not the default 8091, so a running companion doesn't get in the way
const WORLDS_PORT = 8192; // which world is shown is companion state: the world tests get their own
const SHARE_PORT = 8193; // sharing: the host app here, the share listener on 8194 (e2e/share-config.json)
const PLUGINS_PORT = 8195; // plugins from e2e/plugins, which the other tests should not see
const server = (port, env, flags = '') => ({
    command: `node src/index.js --demo${flags} --port ${port} --interval 5`,
    url: `http://127.0.0.1:${port}/api/status`,
    reuseExistingServer: !process.env.CI,
    ...(env ? {env} : {}),
    timeout: 30_000,
});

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
    projects: [
        {name: 'chromium', testIgnore: /(worlds|share|plugins)\.spec/, use: {...devices['Desktop Chrome']}},
        {name: 'worlds', testMatch: /worlds\.spec/, use: {...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${WORLDS_PORT}`}},
        {name: 'share', testMatch: /share\.spec/, use: {...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${SHARE_PORT}`}},
        {name: 'plugins', testMatch: /plugins\.spec/, use: {...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${PLUGINS_PORT}`}},
    ],
    webServer: [server(PORT), server(WORLDS_PORT), server(SHARE_PORT, {SATISCOPE_CONFIG: 'e2e/share-config.json'}, ' --demo-board'),
        server(PLUGINS_PORT, {SATISCOPE_PLUGINS_DIR: 'e2e/plugins'})],
});
