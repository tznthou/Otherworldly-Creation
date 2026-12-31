import React from 'react';
import { TemplateManager } from '../../../components/Templates/TemplateManager';

const TemplateManagementSettings: React.FC = () => {
  return (
    <div className="space-y-6">
      <div className="mb-6">
        <h2 className="text-2xl font-serif-tc text-warm-gold mb-2">📋 模板管理</h2>
        <p className="text-gray-300">
          從小說匯入自己的模板，或複製、停用、刪除。停用的模板不會出現在挑選畫面，建立新書時也不會用到。
        </p>
      </div>
      
      {/* 嵌入完整的 TemplateManager 組件 */}
      <div className="bg-bg-dark rounded-lg border border-warm-gold/10">
        <TemplateManager />
      </div>
    </div>
  );
};

export default TemplateManagementSettings;