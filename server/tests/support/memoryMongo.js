// Isolated in-memory MongoDB bootstrap for authentication tests.
// NEVER connects to MongoDB Atlas: it spins up a throwaway local instance,
// points the shared connectDB() at it via MONGODB_TEST_URI, and tears it down.
import { MongoMemoryServer } from 'mongodb-memory-server';

// This project is validated on macOS 11 (x64); mongodb-memory-server's default
// MongoDB 8.x binary requires macOS 12+, so pin a compatible 6.x build.
// Override with MONGOMS_VERSION if you are on a newer OS.
const BINARY_VERSION = process.env.MONGOMS_VERSION || '6.0.27';

export async function startTestMongo() {
    const mongod = await MongoMemoryServer.create({
        binary: { version: BINARY_VERSION },
    });

    const uri = mongod.getUri();

    process.env.NODE_ENV = 'test';
    process.env.MONGODB_TEST_URI = uri;
    process.env.MONGODB_DB_NAME = 'greencart_test';

    return {
        uri,
        async stop() {
            await mongod.stop();
        },
    };
}
