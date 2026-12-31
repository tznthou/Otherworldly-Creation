import { addNotification } from '../store/slices/notificationSlice';

/** 把一項項設定接在描述後面。續寫時 AI 會讀描述，之後也改得到 */
export const describeBook = (description: string, details: [label: string, value: string | undefined][]): string =>
  [
    description.trim(),
    details.filter(([, value]) => value?.trim()).map(([label, value]) => `${label}：${value!.trim()}`).join('\n'),
  ].filter(Boolean).join('\n\n');

/** 專案已經在了，再按一次會多出一本。留到使用者自己關掉，才來得及記下要補什麼 */
export const partlyBuilt = (problems: string[]) => addNotification({
  type: 'warning',
  title: '專案建好了，有幾樣沒建成',
  message: `${problems.join('\n')}\n可以到專案裡自己補上。`,
  duration: 0,
});
