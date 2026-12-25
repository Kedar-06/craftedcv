import "dotenv/config";
import fs from "fs";
import path from "path";
import connectDB from "./configs/db.js";
import app from "./app.js";
import { validateEnv } from "./utils/env.js";

// Print a short, actionable message instead of a stack trace, then exit with an error code.
const fail = (lines) => {
  console.error(`\n${lines.join("\n")}\n`);
  process.exit(1);
};

const isUtf16 = (file) => {
  const b = fs.readFileSync(file).subarray(0, 2);
  return (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff);
};

try {
  validateEnv();
} catch (error) {
  const envFile = path.resolve(".env"); // dotenv reads .env from the folder the server is started in
  let hint;
  if (!fs.existsSync(envFile)) {
    hint = [
      `No .env file was found at ${envFile}`,
      "The server reads .env from the folder you start it in, so run it from the server folder.",
      "Create server/.env with MONGODB_URI and JWT_SECRET (see server/.env.sample).",
    ];
  } else if (isUtf16(envFile)) {
    hint = [
      `${envFile} is saved as UTF-16, which cannot be read.`,
      "Save it again as UTF-8 (PowerShell's > redirection and Notepad's Unicode option write UTF-16).",
    ];
  } else {
    hint = [
      `${envFile} exists, but the values listed above are missing or empty in it.`,
      "Each setting must be on its own line as NAME=value, spelled exactly as shown.",
    ];
  }
  fail([
    error.message,
    "",
    ...hint,
    "",
    "To make a JWT_SECRET:",
    `  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`,
  ]);
}

const PORT = process.env.PORT || 3000;

try {
  await connectDB();
} catch (error) {
  fail([
    `Could not connect to MongoDB: ${error.message}`,
    "",
    "Check MONGODB_URI in server/.env. With MongoDB Atlas, also allow your IP address under",
    "Network Access, and URL-encode special characters in the database password.",
  ]);
}

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
