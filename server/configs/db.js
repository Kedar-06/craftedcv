import mongoose from "mongoose";

// Throws if the database is unreachable, so the process exits instead of serving requests that can only fail
// (and so a hosting platform's restart/health logic can see the problem).
const connectDB = async () => {
  let mongodbURI = process.env.MONGODB_URI;
  const projectName = "resume-builder";

  if (!mongodbURI) {
    throw new Error("MONGODB_URI environment variable not set");
  }
  if (mongodbURI.endsWith("/")) {
    mongodbURI = mongodbURI.slice(0, -1);
  }

  mongoose.connection.on("connected", () => console.log("Database connected successfully"));
  mongoose.connection.on("error", (err) => console.error("Database error:", err.message));
  await mongoose.connect(`${mongodbURI}/${projectName}`, { serverSelectionTimeoutMS: 10000 });
};

export default connectDB;
