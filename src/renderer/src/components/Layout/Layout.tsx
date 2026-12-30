import React from 'react';
import { useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import Header from './Header';
import Footer from './Footer';
import HumanBackground from '../UI/HumanBackground';
import { useAppSelector } from '../../hooks/redux';

interface LayoutProps {
  children: React.ReactNode;
}

const Layout: React.FC<LayoutProps> = ({ children }) => {
  const { sidebarCollapsed } = useAppSelector(state => state.ui);
  const location = useLocation();
  
  // 檢測是否為編輯器頁面，允許外層滾動
  const isEditorPage = location.pathname.includes('/project/');
  const mainOverflowClass = isEditorPage ? 'overflow-auto' : 'overflow-hidden';

  return (
    <div className="flex h-screen bg-bg-dark relative">
      {/* 人文背景 - 確保不會阻擋點擊 */}
      <div style={{ position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none' }}>
        <HumanBackground intensity="low" />
      </div>
      
      {/* 側邊欄要低於視窗與閱讀、專注模式（z-50） */}
      <div className="relative z-40">
        <Sidebar />
      </div>
      
      {/* 主要內容區域 */}
      <div className={`flex-1 min-w-0 flex flex-col transition-all duration-300 ${
        sidebarCollapsed ? 'ml-16' : 'ml-64'
      }`}>
        {/* 頂部標題欄 */}
        <Header />
        
        {/* 主要內容 */}
        <main className={`flex-1 ${mainOverflowClass} relative`} style={{ overflowX: 'auto' }}>
          {children}
        </main>
        
        {/* 底部狀態欄 */}
        <Footer />
      </div>
      
    </div>
  );
};

export default Layout;