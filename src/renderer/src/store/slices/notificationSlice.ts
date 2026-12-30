import { createSlice, nanoid, PayloadAction } from '@reduxjs/toolkit';
import { Notification } from '../../components/UI/NotificationSystem';

interface NotificationState {
  notifications: Notification[];
}

export type NewNotification = Omit<Notification, 'id' | 'timestamp'> & Partial<Pick<Notification, 'id' | 'timestamp'>>;

// 失敗訊息留久一點，讓人來得及讀完；要留到使用者自己關就傳 duration: 0
const DEFAULT_DURATION: Record<Notification['type'], number> = {
  success: 4000,
  info: 4000,
  warning: 6000,
  error: 8000,
};

const initialState: NotificationState = {
  notifications: []
};

const notificationSlice = createSlice({
  name: 'notification',
  initialState,
  reducers: {
    addNotification: {
      reducer: (state, action: PayloadAction<Notification>) => {
        state.notifications.push(action.payload);

        // 限制通知數量，避免記憶體洩漏
        if (state.notifications.length > 10) {
          state.notifications = state.notifications.slice(-10);
        }
      },
      prepare: (notification: NewNotification) => ({
        payload: {
          ...notification,
          id: notification.id ?? nanoid(),
          timestamp: notification.timestamp ?? Date.now(),
          duration: notification.duration ?? DEFAULT_DURATION[notification.type],
        },
      }),
    },

    removeNotification: (state, action: PayloadAction<string>) => {
      state.notifications = state.notifications.filter(
        notification => notification.id !== action.payload
      );
    },
    
    clearNotifications: (state) => {
      state.notifications = [];
    },
    
    updateNotification: (state, action: PayloadAction<{ id: string; updates: Partial<Notification> }>) => {
      const { id, updates } = action.payload;
      const index = state.notifications.findIndex(notification => notification.id === id);
      
      if (index !== -1) {
        state.notifications[index] = { ...state.notifications[index], ...updates };
      }
    }
  }
});

export const {
  addNotification,
  removeNotification,
  clearNotifications,
  updateNotification
} = notificationSlice.actions;

export default notificationSlice.reducer;