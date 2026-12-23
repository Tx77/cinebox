import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { api } from '../lib/api';

export function AuthGate({ children }: { children: React.ReactNode }) {
  const qc = useQueryClient();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const authQuery = useQuery({
    queryKey: ['auth-me'],
    queryFn: api.authMe,
    retry: false,
  });

  const loginMutation = useMutation({
    mutationFn: () => api.login(password),
    onSuccess: () => {
      setError('');
      void qc.invalidateQueries({ queryKey: ['auth-me'] });
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : '口令错误');
    },
  });

  if (authQuery.isLoading) {
    return <div className="min-h-screen bg-[#0B0C10]" />;
  }

  if (authQuery.data && authQuery.data.authEnabled && !authQuery.data.authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B0C10] p-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loginMutation.mutate();
          }}
          className="glass-panel w-full max-w-sm rounded-3xl border border-white/15 p-7 text-center shadow-2xl"
        >
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-white">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="text-lg font-semibold tracking-wide text-white">CINEBOX</h1>
          <p className="mt-1 text-xs text-zinc-400">请输入访问口令以进入私人片库</p>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="访问口令"
            autoFocus
            className="mt-5 w-full rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white outline-none focus:border-white/40"
          />
          {error && <p className="mt-2 text-xs text-amber-300">{error}</p>}
          <button
            type="submit"
            disabled={loginMutation.isPending}
            className="mt-4 w-full rounded-full bg-white py-2.5 text-sm font-semibold text-black transition hover:bg-zinc-200 disabled:opacity-50"
          >
            解锁进入
          </button>
        </form>
      </div>
    );
  }

  return <>{children}</>;
}
