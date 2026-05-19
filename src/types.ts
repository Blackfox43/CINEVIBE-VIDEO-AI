export type ProjectStatus = 'pending' | 'generating' | 'completed' | 'failed';
export type AppMode = 'studio' | 'fasttrack';
export type UserTier = 'Free' | 'Pro';

export interface UserProfile {
  uid: string;
  email?: string;
  tier: UserTier;
  credits: number;
  lifetimeGenerations: number;
  createdAt?: number;
  updatedAt?: number;
}

export interface Project {
  id?: string;
  uid: string;
  title: string;
  prompt: string;
  expandedPrompt?: string;
  mode: AppMode;
  aspectRatio: string;
  motionStrength?: number;
  stylePreset?: string;
  videoUrl?: string; // Proxy URL
  sourceUrl?: string; // Real Firebase Storage or Veo URL
  thumbnailUrl?: string;
  sourceImage?: string; // Base64 or URL
  status: ProjectStatus;
  createdAt: number;
}

declare global {
  interface Window {
    aistudio: {
      hasSelectedApiKey: () => Promise<boolean>;
      openSelectKey: () => Promise<void>;
    };
  }
}
