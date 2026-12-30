import { confirm } from '@tauri-apps/plugin-dialog';

/**
 * 做不可復原的事之前問一次。
 *
 * 不用 window.confirm：Tauri 把它換成非同步版本，`if (confirm(...))` 拿到的是
 * Promise，永遠成立，等於先做了才問。
 */
export const confirmAction = (message: string, okLabel = '確定'): Promise<boolean> =>
  confirm(message, { kind: 'warning', okLabel, cancelLabel: '取消' });
