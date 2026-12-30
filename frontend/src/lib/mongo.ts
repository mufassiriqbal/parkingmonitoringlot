import { MongoClient, type Collection, type Db } from "mongodb";

export type UserRole = "admin" | "viewer";
export type UserStatus = "active" | "disabled";

export interface UserDocument {
  email: string;
  name: string | null;
  image?: string | null;
  phone?: string | null;
  passwordHash?: string | null;
  provider?: "google" | "password";
  role: UserRole;
  status: UserStatus;
  createdAt: Date;
  lastLoginAt: Date | null;
  consentAt?: Date | null;
}

interface MongoCache {
  clientPromise: Promise<MongoClient>;
  indexPromise?: Promise<void>;
}

const globalForMongo = globalThis as typeof globalThis & {
  __parkingMongoCache?: MongoCache;
};

function dbName(): string {
  return process.env.MONGO_DB || "parking";
}

function createCache(): MongoCache {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    throw new Error("MONGO_URI is not configured.");
  }
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 3000 });
  return { clientPromise: client.connect() };
}

function getCache(): MongoCache {
  if (!globalForMongo.__parkingMongoCache) {
    globalForMongo.__parkingMongoCache = createCache();
  }
  return globalForMongo.__parkingMongoCache;
}

function resetCache(): void {
  globalForMongo.__parkingMongoCache = undefined;
}

async function getDb(): Promise<Db> {
  const cache = getCache();
  try {
    const client = await cache.clientPromise;
    if (!cache.indexPromise) {
      cache.indexPromise = (async () => {
        await client
          .db(dbName())
          .collection<UserDocument>("users")
          .createIndex({ email: 1 }, { unique: true });
      })();
    }
    await cache.indexPromise;
    return client.db(dbName());
  } catch (error) {
    resetCache();
    throw error;
  }
}

export async function getUsersCollection(): Promise<Collection<UserDocument>> {
  const db = await getDb();
  return db.collection<UserDocument>("users");
}
