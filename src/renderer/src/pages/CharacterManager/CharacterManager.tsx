import React, { useState, useEffect, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { Character, CharacterFormData } from '../../types/character';
import { 
  CharacterList, 
  CharacterModal, 
  CharacterDetailModal,
  RelationshipVisualization
} from '../../components/Characters';
import { api } from '../../api';
import { createLogger } from '../../utils/logger';

// 創建模組專用 logger
const log = createLogger('CharacterManager');

const CharacterManager: React.FC = () => {
  const { projectId } = useParams<{ projectId: string }>();
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [selectedCharacter, setSelectedCharacter] = useState<Character | null>(null);
  const [projectType, setProjectType] = useState<string>('');
  const [allCharacters, setAllCharacters] = useState<Character[]>([]);
  const [showRelationshipView, setShowRelationshipView] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  // 載入角色列表
  const loadCharacters = useCallback(async () => {
    if (!projectId) return;
    
    try {
      setLoading(true);
      setError(null);
      const characters = await api.characters.getByProjectId(projectId);
      setAllCharacters(characters);
    } catch (error) {
      log.error('載入角色列表失敗:', error);
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  // 載入專案資訊和角色列表
  useEffect(() => {
    const loadProjectData = async () => {
      if (projectId) {
        try {
          // 載入專案資訊
          const project = await api.projects.getById(projectId);
          if (project) {
            setProjectType(project.type);
          }
          
          // 載入角色列表
          await loadCharacters();
        } catch (error) {
          log.error('載入專案資料失敗:', error);
          setError(error instanceof Error ? error.message : String(error));
        }
      }
    };
    
    loadProjectData();
  }, [projectId, loadCharacters]);

  if (!projectId) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="text-center">
          <div className="text-6xl mb-6">❌</div>
          <h2 className="text-2xl font-bold text-red-600 mb-4">錯誤</h2>
          <p className="text-gray-600">無效的專案 ID</p>
        </div>
      </div>
    );
  }

  const handleCreateCharacter = () => {
    setSelectedCharacter(null);
    setIsCreateModalOpen(true);
  };

  const handleEditCharacter = (character: Character) => {
    setSelectedCharacter(character);
    // 如果是從詳情模態框打開編輯，先關閉詳情模態框
    if (isDetailModalOpen) {
      setIsDetailModalOpen(false);
    }
    setIsEditModalOpen(true);
  };

  const handleViewCharacter = (character: Character) => {
    setSelectedCharacter(character);
    setIsDetailModalOpen(true);
  };

  const handleSaveCharacter = async (formData: CharacterFormData) => {
    if (selectedCharacter) {
      await api.characters.update({ id: selectedCharacter.id, ...formData });
    } else {
      await api.characters.create({ projectId, ...formData });
    }
    await loadCharacters();
  };

  const handleCloseModals = () => {
    setIsCreateModalOpen(false);
    setIsEditModalOpen(false);
    setIsDetailModalOpen(false);
    setSelectedCharacter(null);
  };

  const handleCharacterClickInVisualization = (character: Character) => {
    setSelectedCharacter(character);
    setIsDetailModalOpen(true);
  };

  return (
    <div className="h-full bg-bg-dark text-white flex flex-col">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex-1 flex flex-col min-h-0">
        {/* 視圖切換按鈕 */}
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center space-x-4">
            <button
              onClick={() => setShowRelationshipView(false)}
              className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                !showRelationshipView
                  ? 'bg-warm-gold/50 text-text-primary'
                  : 'bg-bg-light/50 backdrop-blur-sm text-gray-300 border border-warm-gold/10 hover:bg-bg-dark/80'
              }`}
            >
              角色列表
            </button>
            <button
              onClick={() => setShowRelationshipView(true)}
              className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                showRelationshipView
                  ? 'bg-warm-gold/50 text-text-primary'
                  : 'bg-bg-light/50 backdrop-blur-sm text-gray-300 border border-warm-gold/10 hover:bg-bg-dark/80'
              }`}
            >
              關係圖
            </button>
          </div>
        </div>

        {/* 內容區域 */}
        {showRelationshipView ? (
          <div className="space-y-6">
            <RelationshipVisualization
              characters={allCharacters}
              onCharacterClick={handleCharacterClickInVisualization}
              selectedCharacterId={selectedCharacter?.id}
            />
          </div>
        ) : (
          <div className="flex-1 min-h-0">
            <CharacterList
              characters={allCharacters}
              loading={loading}
              error={error}
              onCreateCharacter={handleCreateCharacter}
              onEditCharacter={handleEditCharacter}
              onViewCharacter={handleViewCharacter}
              onReload={loadCharacters}
            />
          </div>
        )}
      </div>

      {/* 創建角色模態框 */}
      <div>
        <CharacterModal
          isOpen={isCreateModalOpen}
          onClose={handleCloseModals}
          onSave={handleSaveCharacter}
          projectId={projectId}
          projectType={projectType}
          allCharacters={allCharacters}
        />
      </div>

      {/* 編輯角色模態框 */}
      <CharacterModal
        isOpen={isEditModalOpen}
        onClose={handleCloseModals}
        onSave={handleSaveCharacter}
        character={selectedCharacter}
        projectId={projectId}
        projectType={projectType}
        allCharacters={allCharacters}
      />

      {/* 角色詳情模態框 */}
      <CharacterDetailModal
        isOpen={isDetailModalOpen}
        onClose={handleCloseModals}
        character={selectedCharacter}
        onEdit={handleEditCharacter}
        onDeleted={loadCharacters}
        allCharacters={allCharacters}
      />
    </div>
  );
};

export default CharacterManager;