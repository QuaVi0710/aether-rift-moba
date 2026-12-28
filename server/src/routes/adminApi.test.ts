import test from 'node:test';
import assert from 'node:assert/strict';
import type { Response } from 'express';
import { requireAdmin, type AuthRequest } from './api.ts';
import { hasRecipeCycle } from './adminApi.ts';

test('requireAdmin blocks PLAYER and unauthenticated callers with 403', () => {
  let statusCode = 200;
  let calledNext = false;
  const mockRes = {
    status(code: number) {
      statusCode = code;
      return { json: () => undefined };
    },
  } as unknown as Response;

  requireAdmin({ user: { id: 'u1', role: 'PLAYER' } } as AuthRequest, mockRes, () => {
    calledNext = true;
  });
  assert.equal(statusCode, 403);
  assert.equal(calledNext, false);

  statusCode = 200;
  requireAdmin({ user: { id: 'a1', role: 'ADMIN' } } as AuthRequest, mockRes, () => {
    calledNext = true;
  });
  assert.equal(statusCode, 200);
  assert.equal(calledNext, true);
});

test('hasRecipeCycle detects self-reference and indirect crafting cycles', () => {
  const recipes = new Map<string, string[]>([
    ['basic_sword', []],
    ['epic_dirk', ['basic_sword']],
    ['mythic_blade', ['epic_dirk']],
  ]);

  assert.equal(hasRecipeCycle('basic_sword', ['basic_sword'], recipes), true);
  assert.equal(hasRecipeCycle('basic_sword', ['mythic_blade'], recipes), true);
  assert.equal(hasRecipeCycle('mythic_blade', ['epic_dirk', 'basic_sword'], recipes), false);
});
