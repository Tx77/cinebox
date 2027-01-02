import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { UserStatus } from '@cinebox/shared';
import { ApiError, api } from '../lib/api';
import { useApp } from '../context/AppContext';

export function useUpdateMediaState() {
  const qc = useQueryClient();
  const { toast, lang, openAuthModal } = useApp();

  return useMutation({
    mutationFn: (vars: {
      mediaId: number;
      status: UserStatus | null;
      personalRating?: number | null;
      note?: string | null;
      watchedAt?: string | null;
      silent?: boolean;
    }) =>
      api.updateMediaState(vars.mediaId, {
        status: vars.status,
        personalRating: vars.personalRating,
        note: vars.note,
        watchedAt: vars.watchedAt,
      }),
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ['home'] });
      void qc.invalidateQueries({ queryKey: ['catalog'] });
      void qc.invalidateQueries({ queryKey: ['media', vars.mediaId] });
      void qc.invalidateQueries({ queryKey: ['lists'] });
      void qc.invalidateQueries({ queryKey: ['collections'] });
      void qc.invalidateQueries({ queryKey: ['profile'] });
      void qc.invalidateQueries({ queryKey: ['discover'] });
      void qc.invalidateQueries({ queryKey: ['discover-collection'] });
      void qc.invalidateQueries({ queryKey: ['awards'] });
      void qc.invalidateQueries({ queryKey: ['people'] });
      void qc.invalidateQueries({ queryKey: ['person'] });

      if (!vars.silent) {
        const labels: Record<string, string> =
          lang === 'zh'
            ? { watching: '已标记为在追', watchlist: '已加入想看', watched: '已标记为已看', skipped: '已跳过' }
            : { watching: 'Marked as Watching', watchlist: 'Added to Watchlist', watched: 'Marked as Watched', skipped: 'Skipped' };
        toast(vars.status ? labels[vars.status] : lang === 'zh' ? '已移除状态' : 'Status cleared');
      }
    },
    onError: (err) => {
      if (err instanceof ApiError && err.authRequired) {
        openAuthModal('login');
        return;
      }
      toast(err instanceof Error ? err.message : '更新失败');
    },
  });
}
