import type { CineboxAppContext } from '../src/app.js';

export async function setupAdminSession(
  ctx: CineboxAppContext,
  opts: { username?: string; password?: string; displayName?: string } = {}
): Promise<{ cookie: string; userId: number }> {
  const res = await ctx.app.request('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: opts.username ?? 'admin',
      password: opts.password ?? 'CineboxAdmin#2027',
      displayName: opts.displayName ?? 'Admin',
    }),
  });
  if (res.status !== 201) {
    const txt = await res.text();
    throw new Error(`setupAdminSession failed (${res.status}): ${txt}`);
  }
  const setCookie = res.headers.get('set-cookie') || '';
  const cookie = setCookie.split(';')[0];
  const body = (await res.json()) as { user: { id: number } };
  return { cookie, userId: body.user.id };
}

export async function createInviteAndRegisterUser(
  ctx: CineboxAppContext,
  adminCookie: string,
  opts: { username: string; password?: string; displayName?: string }
): Promise<{ cookie: string; userId: number }> {
  const invRes = await ctx.app.request('/api/auth/admin/invites', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
    body: JSON.stringify({}),
  });
  const { invite } = (await invRes.json()) as { invite: { code: string } };
  const regRes = await ctx.app.request('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: opts.username,
      password: opts.password ?? 'CineboxUser#2027',
      displayName: opts.displayName ?? opts.username,
      inviteCode: invite.code,
    }),
  });
  if (regRes.status !== 201) {
    throw new Error(`register failed (${regRes.status}): ${await regRes.text()}`);
  }
  const cookie = (regRes.headers.get('set-cookie') || '').split(';')[0];
  const body = (await regRes.json()) as { user: { id: number } };
  return { cookie, userId: body.user.id };
}

export function authHeaders(cookie: string, extra?: Record<string, string>): Record<string, string> {
  return { Cookie: cookie, ...(extra ?? {}) };
}
