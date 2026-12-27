import dns from 'node:dns';
import mongoose from 'mongoose';

let connected = false;

export async function connectDb(uri) {
  if (connected && mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  mongoose.set('strictQuery', true);
  try {
    await mongoose.connect(uri);
  } catch (err) {
    // On some Windows networks, Node's DNS resolver fails SRV lookups for mongodb+srv://
    const isSrvDnsError =
      err?.code === 'ECONNREFUSED' ||
      String(err?.message || '').includes('querySrv');
    if (!isSrvDnsError) throw err;

    console.warn('[db] SRV DNS lookup failed with system DNS, retrying with public DNS...');
    dns.setServers(['8.8.8.8', '1.1.1.1']);
    await mongoose.connect(uri);
  }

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

