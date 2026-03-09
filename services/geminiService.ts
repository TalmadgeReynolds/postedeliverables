import { GoogleGenAI, Type } from "@google/genai";
import { AnalysisResult, AnalysisEvent } from "../types";
import { segmentTranscriptByTime } from "../utils/transcriptUtils";
import { fileToBase64, formatTime } from "../utils/helpers";

// Ensure API key is clean (remove potential quotes from env injection)
const API_KEY = (process.env.GEMINI_API_KEY || '').replace(/["']/g, '').trim();

// Threshold for switching from Inline Base64 to Files API
const MAX_INLINE_SIZE = 18 * 1024 * 1024; 
const SEGMENT_DURATION_SECONDS = 60; // Reduced to 60s to prevent output truncation

const getMimeType = (file: File): string => {
  if (file.type && file.type.startsWith('video/')) return file.type;
  
  const ext = file.name.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'mp4': return 'video/mp4';
    case 'mov': return 'video/quicktime';
    case 'avi': return 'video/x-msvideo';
    case 'wmv': return 'video/x-ms-wmv';
    case 'mpg':
    case 'mpeg': return 'video/mpeg';
    case 'webm': return 'video/webm';
    case 'flv': return 'video/x-flv';
    case '3gp': return 'video/3gpp';
    case 'mkv': return 'video/x-matroska';
    case 'ts': return 'video/mp2t';
    default: return 'video/mp4';
  }
};

function normalizeCategory(rawCategory: string): 'Visual' | 'Audio' | 'Technical' | 'Text' | 'Act Break' | 'Other' {
  const c = rawCategory.toLowerCase();
  if (c.includes('act') || c.includes('break') || c.includes('segment')) return 'Act Break';
  if (c.includes('lower third') || c.includes('title') || c.includes('text') || c.includes('credit')) return 'Text';
  if (c.includes('audio') || c.includes('sound') || c.includes('music') || c.includes('voice')) return 'Audio';
  if (c.includes('tech') || c.includes('glitch') || c.includes('artifact')) return 'Technical';
  if (c.includes('visual') || c.includes('gfx') || c.includes('graphic') || c.includes('footage') || c.includes('shot')) return 'Visual';
  return 'Other';
}

function cleanAndRepairJSON(text: string): any {
  // Locate the actual JSON object within potential markdown or conversational text
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  
  let cleaned = text;
  if (start !== -1 && end !== -1) {
    cleaned = text.substring(start, end + 1);
  } else {
    // Fallback cleanup if braces aren't clear
    cleaned = text.replace(/^```json\s*/, "").replace(/^```\s*/, "").replace(/```\s*$/, "").trim();
  }

  try {
    return JSON.parse(cleaned);
  } catch (e) {
    // Basic repair logic for truncated JSON
    const stack: string[] = [];
    let inString = false;
    let escape = false;
    
    // Simple state machine to track open braces
    for (const char of cleaned) {
      if (escape) { escape = false; continue; }
      if (char === '\\') { escape = true; continue; }
      if (char === '"') { inString = !inString; continue; }
      if (!inString) {
        if (char === '{') stack.push('}');
        else if (char === '[') stack.push(']');
        else if (char === '}' || char === ']') {
           if (stack.length > 0 && stack[stack.length - 1] === char) stack.pop();
        }
      }
    }
    
    let repaired = cleaned;
    // Close open string if truncated
    if (inString) repaired += '"';
    // Close open structures
    while (stack.length > 0) repaired += stack.pop();
    // Remove trailing commas before closing braces
    repaired = repaired.replace(/,\s*([\]\}])/g, '$1');

    try {
      console.warn("JSON was malformed. Attempting repair.");
      return JSON.parse(repaired);
    } catch (finalErr) {
       console.error("JSON Repair failed:", finalErr);
       console.debug("Failed text:", text);
       throw new Error("Failed to parse analysis results. The model response was malformed.");
    }
  }
}

async function uploadFileToGemini(file: File, mimeType: string): Promise<{ uri: string, name: string }> {
  const timestamp = Date.now();
  const baseName = file.name.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9.-]/g, '_');
  const safeName = `${baseName}_${timestamp}`;
  const metadata = { file: { display_name: safeName } };
  
  console.log(`Starting upload for ${safeName}`);

  if (file.size === 0) throw new Error("File is empty.");

  const startRes = await fetch(`https://generativelanguage.googleapis.com/upload/v1beta/files`, {
    method: 'POST',
    headers: {
      'x-goog-api-key': API_KEY,
      'X-Goog-Upload-Protocol': 'resumable',
      'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': file.size.toString(),
      'X-Goog-Upload-Header-Content-Type': mimeType,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(metadata)
  });
  
  if (!startRes.ok) {
      const errText = await startRes.text();
      throw new Error(`Failed to initiate upload: ${startRes.status} - ${errText}`);
  }
  
  let uploadUrl = (startRes.headers.get('x-goog-upload-url') || startRes.headers.get('location'))?.trim();
  if (!uploadUrl) throw new Error("No upload URL returned.");
  
  // Fix potential API bug returning v1main instead of v1beta
  if (uploadUrl.includes('/v1main/')) {
      console.warn("Replacing /v1main/ with /v1beta/ in upload URL");
      uploadUrl = uploadUrl.replace('/v1main/', '/v1beta/');
  }
  
  // Ensure the upload URL is absolute
  if (!uploadUrl.startsWith('http')) {
      uploadUrl = new URL(uploadUrl, 'https://generativelanguage.googleapis.com').toString();
  }



  console.log(`Upload URL: ${uploadUrl}`);

  const CHUNK_SIZE = 8 * 1024 * 1024;
  let offset = 0;

  while (offset < file.size) {
    const chunkEnd = Math.min(offset + CHUNK_SIZE, file.size);
    const chunkBlob = file.slice(offset, chunkEnd); 
    const isLastChunk = chunkEnd === file.size;
    const command = isLastChunk ? 'upload, finalize' : 'upload';
    
    let retries = 0;
    while (retries < 3) {
        try {
            const uploadRes = await fetch(uploadUrl, {
              method: 'PUT',
              headers: {
                'X-Goog-Upload-Offset': offset.toString(),
                'X-Goog-Upload-Command': command,
                'Content-Type': mimeType,
              },
              body: await chunkBlob.arrayBuffer()
            });

            if (!uploadRes.ok) {
                const errorText = await uploadRes.text();
                throw new Error(`Upload failed with status ${uploadRes.status}: ${errorText}`);
            }

            if (isLastChunk) {
              const fileData = await uploadRes.json();
              return { uri: fileData.file.uri, name: fileData.file.name };
            }
            
            break;
        } catch (err) {
            retries++;
            console.warn(`Chunk upload failed at offset ${offset}. Retrying (${retries}/3)...`, err);
            if (retries >= 3) throw err;
            await new Promise(r => setTimeout(r, 1000 * retries));
        }
    }
    
    offset = chunkEnd;
  }
  throw new Error("Upload incomplete.");
}

async function waitForFileActive(fileName: string): Promise<void> {
  console.log(`Waiting for ${fileName} to be active...`);
  for (let i = 0; i < 120; i++) { 
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/${fileName}`, {
      headers: { 'x-goog-api-key': API_KEY }
    });
    if (res.ok) {
       const data = await res.json();
       if (data.state === 'ACTIVE') return;
       if (data.state === 'FAILED') {
           const errorMessage = data.error?.message || "Video processing failed with an unspecified error.";
           throw new Error(`Video processing failed: ${errorMessage}`);
       }
    } else {
        const errorText = await res.text();
        console.error(`Error checking file status: ${res.status}`, errorText);
        // Stop polling on persistent client errors
        if (res.status >= 400 && res.status < 500) {
            throw new Error(`Failed to check video status: ${res.status} - ${errorText}`);
        }
    }
    await new Promise(r => setTimeout(r, 2000));
  }
  throw new Error("Video processing timed out.");
}

// Helper to handle video preparation (Inline vs Upload)
async function prepareVideoContent(videoFile: File, onStatus?: (msg: string) => void): Promise<any> {
    const mimeType = getMimeType(videoFile);
    
    if (videoFile.size < MAX_INLINE_SIZE) {
        const base64 = await fileToBase64(videoFile);
        return { inlineData: { mimeType: mimeType, data: base64 } };
    } else {
        if (onStatus) onStatus('Uploading video to Gemini...');
        const { uri, name } = await uploadFileToGemini(videoFile, mimeType);
        if (onStatus) onStatus('Processing video for analysis...');
        await waitForFileActive(name);
        return { fileData: { mimeType: mimeType, fileUri: uri } };
    }
}

export const analyzeVideoWithGemini = async (
  videoFile: File, 
  customInstructions: string,
  transcriptText: string | undefined,
  duration: number,
  onStatusUpdate?: (status: 'uploading' | 'processing' | 'analyzing', message?: string) => void
): Promise<AnalysisResult> => {
  if (!API_KEY) throw new Error("API Key is missing.");

  const ai = new GoogleGenAI({ apiKey: API_KEY });
  const modelId = 'gemini-3-flash-preview'; 

  try {
      const contentPart = await prepareVideoContent(videoFile, (msg) => {
          if (msg.includes('Uploading')) onStatusUpdate?.('uploading', msg);
          else onStatusUpdate?.('processing', msg);
      });

      // 2. Segmented Analysis Loop
      const safeDuration = duration > 0 ? duration : 3600; 
      const totalSegments = Math.ceil(safeDuration / SEGMENT_DURATION_SECONDS);
      const allEvents: AnalysisEvent[] = [];
      let combinedSummary = "";

      for (let i = 0; i < totalSegments; i++) {
        const startTime = i * SEGMENT_DURATION_SECONDS;
        const endTime = Math.min((i + 1) * SEGMENT_DURATION_SECONDS, safeDuration);
        const startStr = formatTime(startTime);
        const endStr = formatTime(endTime);

        if (onStatusUpdate) onStatusUpdate('analyzing', `Analyzing segment ${i + 1}/${totalSegments} (${startStr} - ${endStr})...`);

        // Strict prompt with VISUAL GROUNDING to prevent audio-based hallucinations
        const prompt = `
          Task: Create a frame-accurate log of VISUAL TEXT and TECHNICAL EVENTS between ${startStr} and ${endStr}.

          STRICT VISUAL GROUNDING RULES (READ CAREFULLY):
          1. **NO HALLUCINATIONS**: Do NOT assume a lower third exists just because a person is speaking or introducing themselves.
          2. **TEXT VALIDATION**: You MUST be able to read specific letters on screen to log a "Text" event.
          3. **REQUIRED FORMAT**: For any "Text" or "Lower Third" event, the description MUST start with "Text: " followed by the exact quoted text on screen. 
            - Example: 'Text: "Jane Doe, CEO"'
            - INCORRECT: 'Lower third for speaker' (REJECT THIS)
          4. **TIMESTAMPS**: Use absolute video time (00:00:00).
          
          Output JSON ONLY. No markdown.
          
          Categories:
          - Text: On-screen graphics, titles, lower thirds, credits. (MUST HAVE QUOTED CONTENT)
          - Visual: Significant visual changes, full screen graphics, distinct camera moves.
          - Technical: Glitches, color bars, black frames.
          - Audio: Only for significant non-speech events (silence, music start/stop).

          ${customInstructions ? `Custom Focus: ${customInstructions}` : ''}
        `;

        try {
          const response = await ai.models.generateContent({
            model: modelId,
            contents: {
              parts: [ contentPart, { text: prompt } ]
            },
            config: {
              responseMimeType: "application/json",
              maxOutputTokens: 8192,
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  summary: { type: Type.STRING },
                  events: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        timestamp: { type: Type.STRING, description: "HH:MM:SS format" },
                        description: { type: Type.STRING },
                        category: { type: Type.STRING },
                        tags: { type: Type.ARRAY, items: { type: Type.STRING } }
                      },
                      required: ["timestamp", "description", "category"]
                    }
                  }
                },
                required: ["events"]
              }
            }
          });

          const parsed = cleanAndRepairJSON(response.text || "{}");
          
          // Merge Summary (only keep the first one or short updates to avoid bloat)
          if (parsed.summary && i === 0) {
            combinedSummary = parsed.summary;
          }

          // Process Events
          if (parsed.events && Array.isArray(parsed.events)) {
            const segmentEvents = parsed.events.map((e: any) => {
              const parts = e.timestamp.split(':');
              let seconds = 0;
              if (parts.length === 2) seconds = parseInt(parts[0]) * 60 + parseInt(parts[1]);
              else if (parts.length === 3) seconds = parseInt(parts[0]) * 3600 + parseInt(parts[1]) * 60 + parseInt(parts[2]);
              
              return { 
                ...e, 
                id: Math.random().toString(36).substring(2, 11) + Date.now().toString(36), // Generate ID (ensure it overwrites any hallucinated ID) 
                seconds,
                category: normalizeCategory(e.category || 'Other'),
                tags: Array.isArray(e.tags) ? e.tags : []
              } as AnalysisEvent;
            });
            
            // Filter events strictly within this segment window (with small buffer)
            // AND post-process to remove hallucinated text events
            const validEvents = segmentEvents.filter(e => {
                // Time check
                if (e.seconds < startTime - 5 || e.seconds > endTime + 5) return false;

                // Anti-Hallucination check for Text
                if (e.category === 'Text') {
                    const desc = e.description.toLowerCase();
                    // If description is generic like "lower third for speaker" without quotes, drop it
                    const hasQuotes = e.description.includes('"') || e.description.includes("'");
                    const isGeneric = desc.includes('for speaker') || desc.includes('name key') || desc === 'lower third' || desc === 'title card';
                    
                    // If it's generic and lacks quotes, it's likely a hallucination
                    if (isGeneric && !hasQuotes) return false;
                }
                return true;
            });
            
            allEvents.push(...validEvents);
          }

        } catch (err) {
          console.error(`Error analyzing segment ${i}:`, err);
          // Continue to next segment even if one fails
        }
      }

      // 3. Final cleanup
      const uniqueEvents = allEvents.filter((event, index, self) =>
        index === self.findIndex((t) => (
          t.timestamp === event.timestamp && t.description === event.description
        ))
      ).sort((a, b) => a.seconds - b.seconds);

      const finalTranscript = transcriptText || "";

      return {
        summary: combinedSummary || "Analysis completed.",
        events: uniqueEvents,
        enhancedTranscript: finalTranscript
      };
  } catch (err) {
      throw new Error(`Analysis failed: ${(err as Error).message}`);
  }
};

export const identifySpeakers = async (
    videoFile: File,
    transcript: string,
    onStatusUpdate?: (msg: string, progress?: number) => void
): Promise<string> => {
    if (!API_KEY) throw new Error("API Key is missing.");
    if (!transcript) throw new Error("No transcript to process.");

    const ai = new GoogleGenAI({ apiKey: API_KEY });
    const modelId = 'gemini-3-flash-preview';

    try {
        const contentPart = await prepareVideoContent(videoFile, (msg) => {
             onStatusUpdate?.(msg, 0);
        });

        if (onStatusUpdate) onStatusUpdate('Preparing transcript chunks...', 5);

        // Chunking the transcript (30 seconds per chunk to prevent timeouts)
        const CHUNK_DURATION = 30; 
        const chunks = segmentTranscriptByTime(transcript, CHUNK_DURATION);
        
        let processedTranscript = "";

        for (let i = 0; i < chunks.length; i++) {
            const chunk = chunks[i];
            const startStr = formatTime(chunk.startTime);
            const endStr = formatTime(chunk.endTime);
            
            const progress = Math.round(((i) / chunks.length) * 100);
            if (onStatusUpdate) onStatusUpdate(`Identifying speakers: ${startStr} - ${endStr}`, progress);

            const prompt = `
            You are a video transcription expert.
            
            Task: Identify speakers for the following TRANSCRIPT SEGMENT (Time: ${startStr} to ${endStr}).
            
            Rules:
            1. **Label Speaker Changes**: Add the speaker's name in brackets preceded by a hyphen (e.g., - [Speaker Name]) at the beginning of the text ONLY when the speaker changes.
            2. **First Line Rule**: You MUST label the speaker for the very first line of this segment (using the - [Speaker Name] format), even if it continues from before.
            3. **Avoid Duplicates**: IF the line already has a speaker name, DO NOT add another one. 
            4. **Respect Timestamps**: IF the line starts with a timestamp (e.g., "[00:12]"), place the speaker label AFTER the timestamp (e.g. "[00:12] - [Speaker Name] Text").
            5. **Unknown Speakers**: Use descriptive IDs like [Man in Red Shirt] or generic [Speaker 1] consistently.
            6. **NO VISUAL/TECHNICAL DESCRIPTIONS**: Do NOT include text on screen, visual descriptions, scene descriptions, or technical events in the transcript. Output ONLY the spoken dialogue.
            7. **STRICTLY PRESERVE TIMESTAMPS**: Do NOT alter, zero-out, or modify the timestamps. If the input is [01:00:00], keep it [01:00:00].
            8. **Strict Output**: Return ONLY the processed transcript text for this segment. No markdown.
            
            TRANSCRIPT SEGMENT:
            ${chunk.text}
            `;

            try {
                const response = await ai.models.generateContent({
                    model: modelId,
                    contents: {
                        parts: [contentPart, { text: prompt }]
                    },
                    config: {
                        maxOutputTokens: 8192,
                    }
                });
                
                const chunkResult = response.text || chunk.text;
                processedTranscript += (processedTranscript ? "\n" : "") + chunkResult.trim();
                
            } catch (chunkError) {
                console.error(`Error identifying speakers for chunk ${i}:`, chunkError);
                // Fallback: append original text if analysis fails
                processedTranscript += (processedTranscript ? "\n" : "") + chunk.text;
            }
        }
        
        if (onStatusUpdate) onStatusUpdate('Finalizing...', 100);

        return processedTranscript;

    } catch (err) {
        throw new Error(`Speaker identification failed: ${(err as Error).message}`);
    }
};

export const findSimilarEvents = async (
  videoFile: File,
  referenceEvent: AnalysisEvent,
  onStatusUpdate?: (msg: string) => void
): Promise<AnalysisEvent[]> => {
  if (!API_KEY) throw new Error("API Key is missing.");

  const ai = new GoogleGenAI({ apiKey: API_KEY });
  const modelId = 'gemini-3-flash-preview';

  try {
    const contentPart = await prepareVideoContent(videoFile, (msg) => {
        onStatusUpdate?.(msg);
    });

    const prompt = `
      Task: Analyze the ENTIRE video and find all events that are visually or contextually similar to the following reference event.

      REFERENCE EVENT:
      Category: ${referenceEvent.category}
      Description: "${referenceEvent.description}"

      INSTRUCTIONS:
      1. Find other occurrences of this specific type of event.
      2. Return a JSON list of these new events.
      3. Use the same category as the reference event.
      4. Provide a timestamp and a brief description for each found event.
      5. Do NOT include the reference event itself in the output if possible.
      6. STRICTLY output JSON.

      Output Format:
      {
        "events": [
          { "timestamp": "MM:SS", "description": "Description of the similar event", "category": "${referenceEvent.category}" }
        ]
      }
    `;

    const response = await ai.models.generateContent({
      model: modelId,
      contents: {
        parts: [contentPart, { text: prompt }]
      },
      config: {
        responseMimeType: "application/json",
        maxOutputTokens: 8192,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            events: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  timestamp: { type: Type.STRING },
                  description: { type: Type.STRING },
                  category: { type: Type.STRING }
                },
                required: ["timestamp", "description", "category"]
              }
            }
          }
        }
      }
    });

    const parsed = cleanAndRepairJSON(response.text || "{}");
    
    if (parsed.events && Array.isArray(parsed.events)) {
      return parsed.events.map((e: any) => {
        const parts = e.timestamp.split(':');
        let seconds = 0;
        if (parts.length === 2) seconds = parseInt(parts[0]) * 60 + parseInt(parts[1]);
        else if (parts.length === 3) seconds = parseInt(parts[0]) * 3600 + parseInt(parts[1]) * 60 + parseInt(parts[2]);
        
        return {
          id: Math.random().toString(36).substring(2, 11) + Date.now().toString(36),
          timestamp: e.timestamp,
          seconds,
          description: e.description,
          category: normalizeCategory(e.category),
          tags: ['Similar Event'],
          isManual: false 
        } as AnalysisEvent;
      });
    }
    
    return [];

  } catch (err) {
    throw new Error(`Find similar events failed: ${(err as Error).message}`);
  }
};