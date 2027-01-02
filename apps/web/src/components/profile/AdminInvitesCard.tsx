import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LayoutGroup, motion } from 'motion/react';
import { Copy, KeyRound, Plus, ShieldCheck, Trash2, Users } from 'lucide-react';
import type { RegistrationMode } from '@cinebox/shared';
import { api } from '../../lib/api';
import { copyTextSafe } from '../../lib/clipboard';
import { TAB_SPRING } from '../../lib/motion';
import { CinemaSelect } from '../CinemaSelect';

interface AdminInvitesCardProps {
  lang: 'zh' | 'en';
  catalogReadOnly: boolean;
  toast: (msg: string) => void;
}

const REG_MODES: { key: RegistrationMode; zh: string; en: string }[] = [
  { key: 'invite_only', zh: '仅受邀', en: 'Invite Only' },
  { key: 'open', zh: '开放注册', en: 'Open' },
  { key: 'closed', zh: '关闭注册', en: 'Closed' },
];

export function AdminInvitesCard({ lang, catalogReadOnly, toast }: AdminInvitesCardProps) {
  const qc = useQueryClient();
  const [expiryDays, setExpiryDays] = useState('30');

  const invitesQuery = useQuery({
    queryKey: ['admin-invites'],
    queryFn: api.getAdminInvites,
  });

  const usersQuery = useQuery({
    queryKey: ['admin-users'],
    queryFn: api.getAdminUsers,
  });

  const createInviteMutation = useMutation({
    mutationFn: () => {
      const n = Number(expiryDays);
      return api.createAdminInvite(n > 0 ? n : undefined);
    },
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['admin-invites'] });
      void copyTextSafe(res.invite.code);
      toast(lang === 'zh' ? `已生成并复制：${res.invite.code}` : `Created & copied: ${res.invite.code}`);
    },
    onError: (err) => toast(err instanceof Error ? err.message : '生成失败'),
  });

  const deleteInviteMutation = useMutation({
    mutationFn: (code: string) => api.deleteAdminInvite(code),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-invites'] });
      toast(lang === 'zh' ? '邀请码已删除' : 'Invite deleted');
    },
    onError: (err) => toast(err instanceof Error ? err.message : '删除失败'),
  });

  const modeMutation = useMutation({
    mutationFn: (mode: RegistrationMode) => api.updateAuthSettings(mode),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['admin-invites'] });
      void qc.invalidateQueries({ queryKey: ['auth-me'] });
      const labels: Record<RegistrationMode, string> = {
        invite_only: lang === 'zh' ? '已切换为仅受邀注册' : 'Switched to Invite Only',
        open: lang === 'zh' ? '已切换为开放注册' : 'Switched to Open Registration',
        closed: lang === 'zh' ? '已关闭新用户注册' : 'Registration closed',
      };
      toast(labels[res.registrationMode]);
    },
    onError: (err) => toast(err instanceof Error ? err.message : '更新失败'),
  });

  const mode = invitesQuery.data?.registrationMode ?? 'invite_only';
  const invites = invitesQuery.data?.items ?? [];
  const users = usersQuery.data?.items ?? [];

  return (
    <section className="space-y-6 rounded-3xl bg-[#13151B]/72 p-6 shadow-[0_14px_40px_rgba(0,0,0,0.42)]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="inline-flex items-center gap-2 text-[18px] font-semibold text-white">
            <ShieldCheck className="h-5 w-5 text-[#E8CF9C]" />
            {lang === 'zh' ? '邀请码与注册策略' : 'Invites & Registration'}
          </h2>
          <p className="mt-1 text-[13px] text-zinc-400">
            {catalogReadOnly
              ? lang === 'zh'
                ? '公网只读模式下仍可管理账号与邀请码（仅写入独立用户库）'
                : 'Manage accounts & invites safely in public read-only mode'
              : lang === 'zh'
                ? '控制新账号准入方式，生成一次性邀请码并查看账号统计'
                : 'Control signup policy and generate one-time invite codes'}
          </p>
        </div>

        <LayoutGroup id="admin-reg-mode-group">
          <div className="inline-flex self-start rounded-full bg-white/[0.06] p-1">
            {REG_MODES.map((m) => {
              const active = mode === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  disabled={modeMutation.isPending}
                  onClick={() => modeMutation.mutate(m.key)}
                  className={`relative rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
                    active ? 'text-[#0B0C10]' : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="admin-reg-mode-pill"
                      transition={TAB_SPRING}
                      className="absolute inset-0 rounded-full bg-white"
                    />
                  )}
                  <span className="relative z-10">{lang === 'zh' ? m.zh : m.en}</span>
                </button>
              );
            })}
          </div>
        </LayoutGroup>
      </div>

      {/* Generate Invite */}
      <div className="flex flex-wrap items-center gap-2.5 border-t border-white/[0.06] pt-5">
        <CinemaSelect
          value={expiryDays}
          onValueChange={setExpiryDays}
          ariaLabel="Invite expiry"
          className="border-0 ring-0"
          options={[
            { value: '7', label: lang === 'zh' ? '7 天有效' : 'Expires 7d' },
            { value: '30', label: lang === 'zh' ? '30 天有效' : 'Expires 30d' },
            { value: '0', label: lang === 'zh' ? '永久有效' : 'Never expires' },
          ]}
        />
        <button
          type="button"
          disabled={createInviteMutation.isPending}
          onClick={() => createInviteMutation.mutate()}
          className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-[13px] font-semibold text-[#0B0C10] transition hover:bg-zinc-200 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          {lang === 'zh' ? '生成邀请码' : 'Generate Code'}
        </button>
      </div>

      {/* Invite Codes List */}
      <div className="space-y-1">
        <div className="mb-2 flex items-center gap-1.5 text-[12px] text-zinc-500">
          <KeyRound className="h-3.5 w-3.5" />
          {lang === 'zh' ? `邀请码记录（${invites.length}）` : `Invite Codes (${invites.length})`}
        </div>
        {invites.length === 0 ? (
          <p className="py-3 text-[13px] text-zinc-500">
            {lang === 'zh' ? '暂无邀请码' : 'No invite codes yet'}
          </p>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {invites.map((inv) => {
              const used = inv.usedBy != null;
              return (
                <div key={inv.code} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <div className="flex items-center gap-3">
                    <code className="font-['Outfit',sans-serif] text-[14px] font-medium tracking-wider text-white tabular-nums">
                      {inv.code}
                    </code>
                    {used ? (
                      <span className="text-[12px] text-zinc-500">
                        {lang === 'zh'
                          ? `已被 @${inv.usedByUsername || inv.usedBy} 使用`
                          : `Used by @${inv.usedByUsername || inv.usedBy}`}
                      </span>
                    ) : (
                      <span className="text-[12px] text-[#E8CF9C]">
                        {lang === 'zh' ? '可使用' : 'Available'}
                        {inv.expiresAt ? ` · ${inv.expiresAt.slice(0, 10)}` : ''}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {!used && (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyTextSafe(inv.code);
                          toast(ok ? `已复制：${inv.code}` : '复制失败');
                        }}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/[0.08] hover:text-white"
                        aria-label="Copy invite code"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => deleteInviteMutation.mutate(inv.code)}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 transition hover:bg-red-500/15 hover:text-red-300"
                      aria-label="Delete invite code"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Users summary */}
      {users.length > 0 && (
        <div className="border-t border-white/[0.06] pt-5">
          <div className="mb-2 flex items-center gap-1.5 text-[12px] text-zinc-500">
            <Users className="h-3.5 w-3.5" />
            {lang === 'zh' ? `已注册账号（${users.length}）` : `Users (${users.length})`}
          </div>
          <div className="divide-y divide-white/[0.06]">
            {users.map((u) => (
              <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[13px]">
                <div className="flex items-center gap-2.5">
                  <span className="font-medium text-white">{u.displayName}</span>
                  <span className="font-['Outfit',sans-serif] text-zinc-500">@{u.username}</span>
                  {u.role === 'admin' && (
                    <span className="rounded-full bg-[#E8CF9C]/15 px-2 py-0.5 text-[12px] font-medium text-[#E8CF9C]">
                      {lang === 'zh' ? '站长' : 'Admin'}
                    </span>
                  )}
                </div>
                <div className="font-['Outfit',sans-serif] text-[13px] text-zinc-400 tabular-nums">
                  {lang === 'zh'
                    ? `已看 ${u.watchedCount} · 想看 ${u.watchlistCount} · 合集 ${u.collectionsCount}`
                    : `${u.watchedCount} watched · ${u.watchlistCount} saved · ${u.collectionsCount} lists`}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
