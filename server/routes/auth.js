import { Router } from 'express';
import { z } from 'zod';
import { signupUser, loginUser } from '../services/auth.js';

const signupSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80, 'Name is too long'),
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

export function createAuthRouter({ jwtSecret }) {
  const router = Router();

  router.post('/signup', async (req, res, next) => {
    try {
      const parsed = signupSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Invalid signup input',
        });
      }
      const result = await signupUser(parsed.data, jwtSecret);
      return res.status(201).json(result);
    } catch (err) {
      return next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Invalid login input',
        });
      }
      const result = await loginUser(parsed.data, jwtSecret);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}

