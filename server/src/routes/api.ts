import { Router, type NextFunction, type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { gameConfigService, prisma } from '../config/gameConfig.ts';
import { adminRouter } from './adminApi.ts';

export const apiRouter = Router();

const JWT_SECRET = process.env.JWT_SECRET ?? 'dev-secret-change-in-production-min-32-chars';

export interface AuthRequest extends Request {
  user?: { id: string; role: string };
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Bearer token' });
    return;
  }
  try {
    const payload = jwt.verify(header.slice(7), JWT_SECRET) as { sub: string; role: string };
    req.user = { id: payload.sub, role: payload.role };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.user?.role !== 'ADMIN') {
    res.status(403).json({ error: 'Admin role required' });
    return;
  }
  next();
}

const registerSchema = z.object({
  username: z.string().min(3).max(24).regex(/^[a-zA-Z0-9_]+$/),
  email: z.string().email(),
  password: z.string().min(6).max(72),
  displayName: z.string().min(2).max(24).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

apiRouter.get('/config', (_req, res) => {
  res.json(gameConfigService.getSnapshot());
});

apiRouter.post('/auth/register', async (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
    return;
  }
  const { username, email, password, displayName } = parsed.data;
  const existing = await prisma.user.findFirst({ where: { OR: [{ email }, { username }] } });
  if (existing) {
    res.status(409).json({ error: 'Username or email already exists' });
    return;
  }
  const passwordHash = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: {
      username,
      email,
      passwordHash,
      displayName: displayName ?? username,
      role: 'PLAYER',
      status: 'ONLINE',
    },
    select: { id: true, username: true, email: true, displayName: true, role: true, status: true },
  });
  const token = jwt.sign({ sub: user.id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
  res.status(201).json({ user, token });
});

apiRouter.post('/auth/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid credentials format' });
    return;
  }
  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }
  await prisma.user.update({ where: { id: user.id }, data: { status: 'ONLINE' } });
  const token = jwt.sign({ sub: user.id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
  res.json({
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      status: 'ONLINE',
    },
    token,
  });
});

apiRouter.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.id },
    select: { id: true, username: true, email: true, displayName: true, role: true, status: true },
  });
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json({ user });
});

// ---- Friends System ----

apiRouter.get('/friends', requireAuth, async (req: AuthRequest, res) => {
  const uid = req.user!.id;
  const rows = await prisma.friend.findMany({
    where: { OR: [{ requesterId: uid }, { addresseeId: uid }], NOT: { status: 'BLOCKED' } },
    include: {
      requester: { select: { id: true, username: true, displayName: true, status: true } },
      addressee: { select: { id: true, username: true, displayName: true, status: true } },
    },
    orderBy: { updatedAt: 'desc' },
  });

  const friends = rows.map((r) => {
    const other = r.requesterId === uid ? r.addressee : r.requester;
    return {
      relationId: r.id,
      status: r.status,
      incoming: r.addresseeId === uid && r.status === 'PENDING',
      user: other,
    };
  });
  res.json({ friends });
});

apiRouter.post('/friends/request', requireAuth, async (req: AuthRequest, res) => {
  const username = String(req.body?.username ?? '').trim();
  if (!username) {
    res.status(400).json({ error: 'Username is required' });
    return;
  }
  const target = await prisma.user.findUnique({ where: { username } });
  if (!target || target.id === req.user!.id) {
    res.status(404).json({ error: 'Player not found' });
    return;
  }
  const existing = await prisma.friend.findFirst({
    where: {
      OR: [
        { requesterId: req.user!.id, addresseeId: target.id },
        { requesterId: target.id, addresseeId: req.user!.id },
      ],
    },
  });
  if (existing) {
    res.status(409).json({ error: 'Friend request already exists or already friends' });
    return;
  }
  const created = await prisma.friend.create({
    data: { requesterId: req.user!.id, addresseeId: target.id, status: 'PENDING' },
  });
  res.status(201).json({ friend: created });
});

apiRouter.post('/friends/:relationId/respond', requireAuth, async (req: AuthRequest, res) => {
  const action = req.body?.action as 'ACCEPT' | 'DECLINE';
  const relationId = String(req.params.relationId);
  const rel = await prisma.friend.findUnique({ where: { id: relationId } });
  if (!rel || (rel.addresseeId !== req.user!.id && rel.requesterId !== req.user!.id)) {
    res.status(404).json({ error: 'Request not found' });
    return;
  }
  if (action === 'ACCEPT' && rel.addresseeId === req.user!.id) {
    const updated = await prisma.friend.update({ where: { id: rel.id }, data: { status: 'ACCEPTED' } });
    res.json({ friend: updated });
    return;
  }
  await prisma.friend.delete({ where: { id: rel.id } });
  res.json({ removed: true });
});

// ---- Recent Match History ----

apiRouter.get('/matches/recent', requireAuth, async (req: AuthRequest, res) => {
  const matches = await prisma.match.findMany({
    where: { participants: { some: { userId: req.user!.id } } },
    include: {
      participants: {
        include: { champion: { select: { name: true, slug: true } } },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 10,
  });
  res.json({ matches });
});

// ---- Admin CMS CRUD & Hot-Reload ----
apiRouter.use('/admin', requireAuth, requireAdmin, adminRouter);
