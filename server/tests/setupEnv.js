// Runs before every test file. Safe defaults: nothing here is a real credential.
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "t".repeat(40);
process.env.AI_API_KEY = "test-key";
process.env.AI_MODEL = "test-model";
process.env.IMAGEKIT_PRIVATE_KEY = "test-key";
process.env.CORS_ORIGINS = "https://good.example";
process.env.RATE_LIMIT_ENABLED = "false"; // rate-limit tests re-enable it
for (const k of ["ANALYZER_URL", "ANALYZER_API_KEY", "ANALYZER_ENABLED", "AI_ENABLED", "MAX_UPLOAD_MB"]) delete process.env[k];
