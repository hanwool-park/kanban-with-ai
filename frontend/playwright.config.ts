import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

export const API_URL = "http://127.0.0.1:8001";
const WEB_URL = "http://127.0.0.1:3100";

export default defineConfig({
  testDir: "./tests",
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: WEB_URL,
    trace: "retain-on-failure",
  },
  // Both servers are started fresh with a throwaway database, so E2E never touches real board data.
  webServer: [
    {
      command: "uv run uvicorn main:app --host 127.0.0.1 --port 8001",
      cwd: "../backend",
      url: `${API_URL}/health`,
      env: {
        DATABASE_PATH: path.join(os.tmpdir(), `kanvas-e2e-${Date.now()}.db`),
        // Saving AI settings in a test must never touch the real ~/.kanvas-studio folder.
        AI_SETTINGS_PATH: path.join(os.tmpdir(), `kanvas-e2e-ai-${Date.now()}`, "ai-settings.json"),
        // Empty values also stop the backend from loading the real keys from .env (dotenv never overrides).
        OPENROUTER_API_KEY: "",
        OLLAMA_BASE_URL: "",
      },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: "npm run dev -- --hostname 127.0.0.1 --port 3100",
      url: WEB_URL,
      env: { NEXT_PUBLIC_API_URL: API_URL },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: /mobile\.spec\.ts/,
    },
    // iPhone and iPad in Safari's engine; an Android phone in Chrome's, the one that lets a test send real touches.
    { name: "iphone", use: { ...devices["iPhone 15"] }, testMatch: /mobile\.spec\.ts/ },
    { name: "ipad", use: { ...devices["iPad Pro 11"] }, testMatch: /mobile\.spec\.ts/ },
    { name: "android", use: { ...devices["Pixel 7"] }, testMatch: /mobile\.spec\.ts/ },
  ],
});
