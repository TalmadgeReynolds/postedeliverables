import { AnalysisEvent } from '../types';
import { parseTimestampToSeconds } from './helpers';

interface TranscriptBlock {
  seconds: number;
  lines: string[];
}

export interface SpeakerInfo {
  name: string;
  firstOccurrenceSeconds: number;
}

export const segmentTranscriptByTime = (transcript: string, chunkDurationSeconds: number = 300): { text: string, startTime: number, endTime: number }[] => {
  if (!transcript) return [];
  
  const lines = transcript.split('\n');
  const chunks: { text: string, startTime: number, endTime: number, lines: string[] }[] = [];
  
  let currentChunkIndex = 0;
  // UPDATED: Allow leading whitespace before timestamp, support ; or :
  const timecodeRegex = /^\s*\[?(\d{1,2}[:;]\d{2}(?:[:;]\d{2})?(?:[:;]\d{2})?)\]?/;
  
  // Initialize first chunk
  chunks.push({ text: '', startTime: 0, endTime: chunkDurationSeconds, lines: [] });

  lines.forEach((line) => {
    const match = line.match(timecodeRegex);
    if (match) {
        const seconds = parseTimestampToSeconds(match[1]);
        const targetChunkIndex = Math.floor(seconds / chunkDurationSeconds);
        
        if (targetChunkIndex >= 0 && targetChunkIndex > currentChunkIndex) {
            while (chunks.length <= targetChunkIndex) {
                const nextStart = chunks.length * chunkDurationSeconds;
                chunks.push({ 
                    text: '', 
                    startTime: nextStart, 
                    endTime: nextStart + chunkDurationSeconds, 
                    lines: [] 
                });
            }
            currentChunkIndex = targetChunkIndex;
        }
    }
    
    if (chunks[currentChunkIndex]) {
        chunks[currentChunkIndex].lines.push(line);
    }
  });

  return chunks
    .map(c => ({
      startTime: c.startTime,
      endTime: c.endTime,
      text: c.lines.join('\n')
    }))
    .filter(c => c.text.trim().length > 0);
};

export const mergeEventsIntoTranscript = (originalTranscript: string, events: AnalysisEvent[]): string => {
  if (!originalTranscript) return '';
  if (!events || events.length === 0) return originalTranscript;

  const lines = originalTranscript.split('\n');
  const blocks: TranscriptBlock[] = [];
  
  // UPDATED: Allow leading whitespace, support ; or :
  const timecodeRegex = /^\s*\[?(\d{1,2}[:;]\d{2}(?:[:;]\d{2})?(?:[:;]\d{2})?)\]?/;
  
  let currentBlock: TranscriptBlock | null = null;
  let firstTimestampSeconds: number | null = null;

  lines.forEach((line) => {
    const match = line.match(timecodeRegex);
    if (match) {
      const seconds = parseTimestampToSeconds(match[1]);
      
      if (firstTimestampSeconds === null) {
        firstTimestampSeconds = seconds;
      }

      if (currentBlock) {
        blocks.push(currentBlock);
      }

      currentBlock = {
        seconds: seconds,
        lines: [line]
      };
    } else {
      if (currentBlock) {
        currentBlock.lines.push(line);
      } else {
        if (!blocks.length && line.trim()) {
           blocks.push({ seconds: -1, lines: [line] });
        } else if (blocks.length) {
           blocks[blocks.length - 1].lines.push(line);
        }
      }
    }
  });

  if (currentBlock) {
    blocks.push(currentBlock);
  }

  const offset = firstTimestampSeconds || 0;
  const sortedEvents = [...events].sort((a, b) => a.seconds - b.seconds);

  sortedEvents.forEach(event => {
    if (event.category === 'Audio') return; 

    const targetSeconds = offset + event.seconds;
    let bestBlockIndex = -1;
    
    for (let i = 0; i < blocks.length; i++) {
      if (blocks[i].seconds <= targetSeconds) {
        bestBlockIndex = i;
      } else {
        break;
      }
    }

    if (bestBlockIndex !== -1) {
      const block = blocks[bestBlockIndex];
      const eventText = `**[${event.category.toUpperCase()}: ${event.description}]**`;
      
      if (!block.lines.some(l => l.includes(eventText))) {
        block.lines.splice(1, 0, eventText);
      }
    }
  });

  return blocks.map(b => b.lines.join('\n')).join('\n');
};

export const extractSpeakers = (transcript: string): SpeakerInfo[] => {
  const speakers = new Map<string, number>();
  const lines = transcript.split('\n');
  const timecodeRegex = /(\d{1,2}[:;]\d{2}(?:[:;]\d{2})?)/;
  // This regex finds content in brackets. 
  // We want to avoid matching things that are just timestamps [00:00]
  const speakerRegex = /\[(.*?)\]/g; 
  
  const technicalTerms = /^(GFX|TEXT|VISUAL|AUDIO|BEEP|MUSIC|SILENCE|LAUGHTER|APPLAUSE|CROSSTALK|UNKNOWN|.*?VIDEO.*?)$/i;
  const isTimestamp = (s: string) => /^[\d:.;]+$/.test(s);

  let currentSeconds = 0;

  lines.forEach(line => {
      // 1. Update current time if line starts with timestamp
      const timeMatch = line.match(timecodeRegex);
      if (timeMatch) {
          currentSeconds = parseTimestampToSeconds(timeMatch[1]);
      }

      // 2. Find speakers
      const matches = Array.from(line.matchAll(speakerRegex));
      
      for (const m of matches) {
          const tag = m[1].trim();
          
          if (isTimestamp(tag)) continue;
          if (technicalTerms.test(tag)) continue;
          if (tag.length > 30) continue;
          
          if (!speakers.has(tag)) {
              speakers.set(tag, currentSeconds);
          }
      }
  });

  return Array.from(speakers.entries())
      .map(([name, time]) => ({ name, firstOccurrenceSeconds: time }))
      .sort((a, b) => a.name.localeCompare(b.name));
};

export const replaceSpeakers = (transcript: string, replacements: Record<string, string>): string => {
  let newTranscript = transcript;
  Object.entries(replacements).forEach(([oldName, newName]) => {
      if (!oldName || !newName || oldName === newName) return;
      const escapedOld = oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      newTranscript = newTranscript.replace(new RegExp(`\\[${escapedOld}\\]`, 'g'), `[${newName}]`);
  });
  return newTranscript;
};