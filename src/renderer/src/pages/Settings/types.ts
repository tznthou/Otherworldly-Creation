import type { IconName } from '../../components/UI/Icon';
import { AppSettings } from '../../store/slices/settingsSlice';
import { AppDispatch } from '../../store/store';

export type SettingsTab = 'general' | 'ui' | 'backup' | 'database' | 'update' | 'templates';

export interface SettingsTabConfig {
  id: string;
  name: string;
  iconName: IconName;
  iconVariant: 'outline' | 'solid';
}

export interface SettingsComponentProps {
  settings: AppSettings;
  dispatch: AppDispatch;
}

export const SETTINGS_TABS: SettingsTabConfig[] = [
  { id: 'general', name: '一般設定', iconName: 'Cog6Tooth', iconVariant: 'outline' },
  { id: 'ui', name: '介面', iconName: 'PaintBrush', iconVariant: 'solid' },
  { id: 'templates', name: '模板管理', iconName: 'DocumentText', iconVariant: 'outline' },
  { id: 'backup', name: '備份', iconName: 'CloudArrowUp', iconVariant: 'solid' },
  { id: 'database', name: '資料庫維護', iconName: 'CircleStack', iconVariant: 'solid' },
  { id: 'update', name: '更新', iconName: 'ArrowPath', iconVariant: 'outline' },
];

