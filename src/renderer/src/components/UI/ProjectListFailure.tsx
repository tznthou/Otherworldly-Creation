import React from 'react';
import { useAppDispatch, useAppSelector } from '../../hooks/redux';
import { fetchProjects } from '../../store/slices/projectsSlice';
import ReadFailure from './ReadFailure';

/** 要使用者選書的地方都要放。清單讀不到時是空的，只看數量會說成「還沒有書」 */
const ProjectListFailure: React.FC = () => {
  const dispatch = useAppDispatch();
  const reason = useAppSelector(state => state.projects.error);
  if (reason === null) return null;
  return <ReadFailure title="讀不到作品清單" reason={reason} onRetry={() => { void dispatch(fetchProjects()); }} />;
};

export default ProjectListFailure;
