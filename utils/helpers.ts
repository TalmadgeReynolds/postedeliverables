export const formatTime = (seconds: number): string => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  
  if (h > 0) {
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
};

export const parseTimestampToSeconds = (timestamp: string): number => {
  // Clean string: remove brackets, parens, and trim
  const clean = timestamp.replace(/[\[\]\(\)]/g, '').trim();
  // Replace ; with : for parsing (handle drop-frame timecodes like 01:00:00;00)
  const normalized = clean.replace(/;/g, ':');
  const parts = normalized.split(':').map(p => parseFloat(p));

  // Handle HH:MM:SS:FF (Frames)
  if (parts.length === 4) {
    // Assuming 30fps for frame calculation if strictly needed, 
    // or just treating it as a small fractional offset.
    return parts[0] * 3600 + parts[1] * 60 + parts[2] + (parts[3] / 30);
  }
  
  // Handle HH:MM:SS
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  
  // Handle MM:SS
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  
  return 0;
};

export const parseTimecodeToFrames = (tc: string, fps: number): number => {
  const clean = tc.replace(/[\[\]\(\)]/g, '').trim();
  const parts = clean.split(/[:;]/).map(Number);
  if (parts.length !== 4 || parts.some(isNaN)) return 0;
  const [hh, mm, ss, ff] = parts;
  const fpsInt = Math.round(fps);
  return (hh * 3600 + mm * 60 + ss) * fpsInt + ff;
};

export const framesToTimecode = (frames: number, fps: number): string => {
  const fpsInt = Math.round(fps);
  const ff = Math.floor(frames % fpsInt);
  const totalSeconds = Math.floor(frames / fpsInt);
  const ss = totalSeconds % 60;
  const mm = Math.floor(totalSeconds / 60) % 60;
  const hh = Math.floor(totalSeconds / 3600);
  
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
};

export const secondsToTimecode = (seconds: number, fps: number, startTc: string): string => {
  const startFrames = parseTimecodeToFrames(startTc, fps);
  const diffFrames = Math.round(seconds * fps);
  return framesToTimecode(startFrames + diffFrames, fps);
};

export const timecodeToSeconds = (tc: string, fps: number, startTc: string): number => {
  const targetFrames = parseTimecodeToFrames(tc, fps);
  const startFrames = parseTimecodeToFrames(startTc, fps);
  return Math.max(0, (targetFrames - startFrames) / fps);
};

export const fileToBase64 = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
      const result = reader.result as string;
      // Remove Data URI prefix (e.g. "data:video/mp4;base64,")
      const base64 = result.split(',')[1];
      resolve(base64);
    };
    reader.onerror = (error) => reject(error);
  });
};

export const readTextFile = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      if (event.target?.result) {
        resolve(event.target.result as string);
      } else {
        reject(new Error("Failed to read text file"));
      }
    };
    reader.onerror = (error) => reject(error);
    reader.readAsText(file);
  });
};