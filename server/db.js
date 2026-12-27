import mongoose from 'mongoose';

let connected = false;

export async function connectDb(uri) {
  if (connected && mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
  connected = true;
  console.log('[db] Connected to MongoDB');
  return mongoose.connection;
}

export async function disconnectDb() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    connected = false;
    console.log('[db] Disconnected from MongoDB');
  }
}

