import mongoose from "mongoose";

let cachedPromise = null;

const connectDB = async () => {
    if (mongoose.connection.readyState === 1) {
        return;
    }

    const isTest = process.env.NODE_ENV === "test";

    let uri;
    if (isTest) {
        // Test mode must NEVER touch the production/Atlas database.
        uri = process.env.MONGODB_TEST_URI;
        if (!uri) {
            const error = new Error(
                "MONGODB_TEST_URI is required when NODE_ENV=test; refusing to fall back to MONGODB_URI"
            );
            console.error(error.message);
            throw error;
        }
    } else {
        uri = process.env.MONGODB_URI;
        if (!uri) {
            console.warn("MONGODB_URI environment variable is not defined");
            return;
        }

        if (!uri.includes("greencart")) {
            if (uri.includes("?")) {
                uri = uri.replace("?", "/greencart?");
            } else {
                uri = uri.endsWith("/") ? `${uri}greencart` : `${uri}/greencart`;
            }
        }
    }

    const dbName = process.env.MONGODB_DB_NAME || "greencart";

    if (!cachedPromise) {
        const opts = {
            dbName,
            serverSelectionTimeoutMS: 5000,
        };

        cachedPromise = mongoose.connect(uri, opts)
            .then(() => {
                console.log("Database connected successfully");
            })
            .catch((error) => {
                cachedPromise = null;
                console.error("Database connection error:", error.message);
            });
    }

    return cachedPromise;
};

export default connectDB;
