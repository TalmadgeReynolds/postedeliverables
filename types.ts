export interface AnalysisEvent {
  id: string; // Unique Identifier
  timestamp: string; // MM:SS format
  seconds: number;   // numeric seconds for seeking
  description: string;
  category: 'Visual' | 'Audio' | 'Technical' | 'Text' | 'Act Break' | 'Other';
  tags: string[];
  isManual?: boolean;
}

export interface AnalysisResult {
  summary: string;
  events: AnalysisEvent[];
  enhancedTranscript?: string;
}

export enum AnalysisStatus {
  IDLE = 'IDLE',
  UPLOADING = 'UPLOADING', // Processing base64
  ANALYZING = 'ANALYZING',
  COMPLETED = 'COMPLETED',
  ERROR = 'ERROR'
}

export interface VideoData {
  file: File;
  url: string;
  base64?: string;
}