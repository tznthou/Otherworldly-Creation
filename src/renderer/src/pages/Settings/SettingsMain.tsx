import React, { useState, useEffect, useCallback } from 'react';
import { useAppDispatch, useAppSelector } from '../../hooks/redux';
import { SettingsTab } from './types';
import { useSettingsActions } from './hooks/useSettingsActions';
import SettingsSidebar from './components/SettingsSidebar';
import UpdateSettings from '../../components/Update/UpdateSettings';
import {
  GeneralSettings,
  UISettings,
  TemplateManagementSettings,
  BackupSettings,
  DatabaseMaintenanceSettings,
} from './tabs';

// 設定在啟動時已經載入。這裡不重讀，否則還沒儲存的修改會在切換頁面時消失
const SettingsMain: React.FC = () => {
  const dispatch = useAppDispatch();
  const { settings, hasUnsavedChanges } = useAppSelector(state => state.settings);
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [isSaving, setIsSaving] = useState(false);
  const { saveSettings, resetAllSettings } = useSettingsActions();

  const handleSaveSettings = useCallback(async () => {
    setIsSaving(true);
    await saveSettings(settings);
    setIsSaving(false);
  }, [saveSettings, settings]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        if (hasUnsavedChanges && !isSaving) {
          handleSaveSettings();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [hasUnsavedChanges, isSaving, handleSaveSettings]);

  const tabs: Record<SettingsTab, React.ReactNode> = {
    general: <GeneralSettings settings={settings} dispatch={dispatch} />,
    ui: <UISettings settings={settings} dispatch={dispatch} />,
    templates: <TemplateManagementSettings />,
    backup: <BackupSettings settings={settings} dispatch={dispatch} />,
    database: <DatabaseMaintenanceSettings />,
    update: <UpdateSettings />,
  };

  return (
    <div className="h-full flex bg-bg-dark">
      <SettingsSidebar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        hasUnsavedChanges={hasUnsavedChanges}
        isSaving={isSaving}
        onSave={handleSaveSettings}
        onReset={resetAllSettings}
      />

      <div className="flex-1 overflow-y-auto">
        <div className="p-8 max-w-6xl mx-auto">
          {tabs[activeTab]}
        </div>
      </div>
    </div>
  );
};

export default SettingsMain;
