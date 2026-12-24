import "dotenv/config";
import connectDB from "./configs/db.js";
import app from "./app.js";
import { validateEnv } from "./utils/env.js";

validateEnv();

const PORT = process.env.PORT || 3000;

await connectDB();

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});
