export interface VideoEdit {
  id: string;
  type: 'text' | 'image';
  startTime: number;
  endTime: number;
  x: number;
  y: number;
  width?: number;
  height?: number;
  content?: string; // For text
  description?: string; // For image placeholder
  imageUrl?: string; // For uploaded image
  imageFileName?: string; // Original filename hint for Colab upload matching
  style?: {
    fontSize?: number;
    color?: string;
    fontFamily?: string;
    borderColor?: string;
    borderWidth?: number;
  };
}

export interface VideoAdjustments {
  brightness: number; // 0-200, default 100
  contrast: number;   // 0-200, default 100
  saturation: number; // 0-200, default 100
  sharpness: number;  // 0-200, default 100 (>100 nítido, <100 suave)
}

export type ColabSpeedPreset = 'medium' | 'fast' | 'ultrafast';

export interface ProjectState {
  videoFile: File | null;
  videoUrl: string | null;
  edits: VideoEdit[];
  adjustments: VideoAdjustments;
  duration: number;
}
