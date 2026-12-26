export interface UpdateView {
  showLatestTag: boolean;
  showStateRow: boolean;
}

// 版本更新区显隐规则（7.9）：只有检查返回已是最新时才显示「最新」标签；
// 可更新/下载中/已下载/失败才显示状态区；其余（idle/checking/disabled）都不常驻。
export function deriveUpdateView(status: string): UpdateView {
  if (status === 'not-available') {
    return { showLatestTag: true, showStateRow: false };
  }
  if (
    status === 'available' ||
    status === 'downloading' ||
    status === 'downloaded' ||
    status === 'error'
  ) {
    return { showLatestTag: false, showStateRow: true };
  }
  return { showLatestTag: false, showStateRow: false };
}
