import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4321/ai-model-chooser/';

export default defineConfig({
  testDir: './tests/e2e',
  use: { baseURL },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4321',
    url: baseURL,
  },
});
