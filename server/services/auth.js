import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { User } from '../models/index.js';

const BCRYPT_COST = 10;
const JWT_EXPIRES_IN = '7d';

export function serializeUser(userDoc) {
  return {
    id: String(userDoc._id),
    name: userDoc.name,
    email: userDoc.email,
    role: userDoc.role,
  };
}

export function signToken(userDoc, jwtSecret) {
  return jwt.sign(
    {
      sub: String(userDoc._id),
      email: userDoc.email,
      name: userDoc.name,
      role: userDoc.role,
    },
    jwtSecret,
    { expiresIn: JWT_EXPIRES_IN }
  );
}

export function verifyToken(token, jwtSecret) {
  return jwt.verify(token, jwtSecret);
}

export async function signupUser({ name, email, password }, jwtSecret) {
  const normalizedEmail = email.trim().toLowerCase();
  const existing = await User.findOne({ email: normalizedEmail }).lean();
  if (existing) {
    const err = new Error('An account with this email already exists');
    err.status = 409;
    throw err;
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  let userDoc;
  try {
    userDoc = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: 'fan', // Always fan on signup; never trust client role
    });
  } catch (err) {
    if (err?.code === 11000) {
      const conflict = new Error('An account with this email already exists');
      conflict.status = 409;
      throw conflict;
    }
    throw err;
  }

  const user = serializeUser(userDoc);
  const token = signToken(userDoc, jwtSecret);
  return { token, user };
}

export async function loginUser({ email, password }, jwtSecret) {
  const normalizedEmail = email.trim().toLowerCase();
  const userDoc = await User.findOne({ email: normalizedEmail });
  if (!userDoc) {
    const err = new Error('Invalid email or password');
    err.status = 401;
    throw err;
  }

  const valid = await bcrypt.compare(password, userDoc.passwordHash);
  if (!valid) {
    const err = new Error('Invalid email or password');
    err.status = 401;
    throw err;
  }

  const user = serializeUser(userDoc);
  const token = signToken(userDoc, jwtSecret);
  return { token, user };
}

export async function ensureAdminUser(config) {
  if (!config.adminEmail || !config.adminPassword) {
    return null;
  }
  const existing = await User.findOne({ email: config.adminEmail });
  if (existing) {
    if (existing.role !== 'admin') {
      existing.role = 'admin';
      await existing.save();
    }
    return serializeUser(existing);
  }

  const passwordHash = await bcrypt.hash(config.adminPassword, BCRYPT_COST);
  const admin = await User.create({
    name: 'Admin',
    email: config.adminEmail,
    passwordHash,
    role: 'admin',
  });
  console.log(`[auth] Seeded admin account (${admin.email})`);
  return serializeUser(admin);
}

