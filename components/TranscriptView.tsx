import React, { useState, useEffect, useRef, useMemo, memo, forwardRef } from 'react';
import { Copy, Check, FileText, Download, ArrowDownCircle, Users, Loader2, Key, X, Save, Camera, PlayCircle } from 'lucide-react';
import { parseTimestampToSeconds, formatTime } from '../utils/helpers';
import { extractSpeakers, replaceSpeakers, SpeakerInfo } from '../utils/transcriptUtils';

interface TranscriptViewProps {
  content: string;
  currentTime: number;
  onSeek: (seconds: number) => void;
  onIdentifySpeakers?: () => void;
  onUpdateTranscript?: (newContent: string) => void;
  onCaptureFrame?: () => string | null;
  isIdentifyingSpeakers?: boolean;
  identificationProgress?: number;
  hasVideo?: boolean;
}

interface TranscriptSegment {
  id: number;
  originalTimestamp: string;
  seconds: number;
  text: string;
}

interface TranscriptItemProps {
  segment: TranscriptSegment;
  isActive: boolean;
  onSeek: (seconds: number) => void;
}

// Memoized item component with content-visibility optimization
const TranscriptItem = memo(forwardRef<HTMLDivElement, TranscriptItemProps>(({ segment, isActive, onSeek }, ref) => {
  const renderText = (text: string) => {
     const parts = text.split(/(\[.*?\]|\*\*.*?\*\*)/g);
     return parts.map((part, i) => {
        // Highlight OCR/GFX content
        if (part.match(/\[(GFX|TEXT|VISUAL).*?\]/i) || part.includes('[GFX') || part.includes('[TEXT')) {
            return <span key={i} className="text-yellow-400 font-bold bg-yellow-400/10 px-1 rounded">{part}</span>;
        }
        // Highlight Speaker tags [Name] but exclude timestamps [00:00]
        if (part.match(/^\[[^0-9].*?\]$/)) {
             return <span key={i} className="text-indigo-400 font-semibold">{part}</span>;
        }
        return part;
     });
  };

  return (
    <div 
      ref={ref}
      onClick={() => onSeek(segment.seconds)}
      // content-visibility: auto is a huge performance boost for long lists. 
      // It prevents the browser from rendering the content if it's off-screen.
      // contain-intrinsic-size provides a placeholder height estimate.
      style={{ contentVisibility: 'auto', containIntrinsicSize: '60px' }}
      className={`group flex gap-4 p-3 rounded-lg transition-all cursor-pointer border border-transparent ${
        isActive 
          ? 'bg-gray-800/80 border-indigo-500/30 shadow-lg ring-1 ring-indigo-500/20' 
          : 'hover:bg-gray-800/40 hover:border-gray-800'
      }`}
    >
      <div className="flex-shrink-0 w-16 pt-0.5">
        <span className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
            isActive ? 'bg-indigo-500 text-white' : 'bg-gray-800 text-gray-500 group-hover:text-gray-400'
        }`}>
          {segment.originalTimestamp}
        </span>
      </div>
      <div className="flex-1 text-sm leading-relaxed text-gray-300 font-mono whitespace-pre-wrap">
        {renderText(segment.text)}
      </div>
    </div>
  );
}));

TranscriptItem.displayName = 'TranscriptItem';

const SpeakerKeyModal = ({ 
    isOpen, 
    onClose, 
    content, 
    onSave,
    onSeek,
    onCaptureFrame
}: { 
    isOpen: boolean; 
    onClose: () => void; 
    content: string; 
    onSave: (replacements: Record<string, string>) => void;
    onSeek: (seconds: number) => void;
    onCaptureFrame?: () => string | null;
}) => {
    const [speakers, setSpeakers] = useState<SpeakerInfo[]>([]);
    const [replacements, setReplacements] = useState<Record<string, string>>({});
    const [thumbnails, setThumbnails] = useState<Record<string, string>>({});

    useEffect(() => {
        if (isOpen) {
            const found = extractSpeakers(content);
            setSpeakers(found);
            const initialMap: Record<string, string> = {};
            found.forEach(s => initialMap[s.name] = s.name);
            setReplacements(initialMap);
        }
    }, [isOpen, content]);

    const handleChange = (original: string, current: string) => {
        setReplacements(prev => ({ ...prev, [original]: current }));
    };

    const handleCapture = (speakerName: string) => {
        if (onCaptureFrame) {
            const imgData = onCaptureFrame();
            if (imgData) {
                setThumbnails(prev => ({ ...prev, [speakerName]: imgData }));
            }
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
            <div className="bg-gray-900 border border-gray-700 rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[85vh]">
                <div className="p-4 border-b border-gray-800 flex justify-between items-center bg-gray-800/50">
                    <h3 className="text-white font-semibold flex items-center gap-2">
                        <Key size={18} className="text-indigo-500" />
                        Speaker Key
                    </h3>
                    <button onClick={onClose} className="text-gray-400 hover:text-white transition-colors">
                        <X size={20} />
                    </button>
                </div>
                
                <div className="p-6 overflow-y-auto flex-1">
                    <p className="text-xs text-gray-400 mb-6">
                        Identify and rename speakers. Use the tools to jump to their first appearance and capture a reference photo.
                    </p>
                    {speakers.length === 0 ? (
                        <div className="text-center text-gray-500 py-8">No speaker tags found (e.g., [Name]).</div>
                    ) : (
                        <div className="space-y-4">
                            {speakers.map(speaker => (
                                <div key={speaker.name} className="flex items-center gap-4 bg-gray-950/50 p-3 rounded-lg border border-gray-800">
                                    {/* Thumbnail Area */}
                                    <div className="w-16 h-16 bg-gray-900 rounded-md border border-gray-700 flex flex-col items-center justify-center relative overflow-hidden group">
                                        {thumbnails[speaker.name] ? (
                                            <img src={thumbnails[speaker.name]} alt="Speaker" className="w-full h-full object-cover" />
                                        ) : (
                                            <Users size={20} className="text-gray-600" />
                                        )}
                                        
                                        {onCaptureFrame && (
                                            <button 
                                                onClick={() => handleCapture(speaker.name)}
                                                className="absolute inset-0 bg-black/60 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                                                title="Capture Current Frame"
                                            >
                                                <Camera size={16} className="text-white" />
                                            </button>
                                        )}
                                    </div>

                                    {/* Timestamp & Jump */}
                                    <div className="flex flex-col items-center justify-center gap-1 min-w-[60px]">
                                        <div className="text-xs font-mono text-gray-500">
                                            {formatTime(speaker.firstOccurrenceSeconds)}
                                        </div>
                                        <button 
                                            onClick={() => onSeek(speaker.firstOccurrenceSeconds)}
                                            className="p-1 hover:text-indigo-400 text-gray-500 transition-colors"
                                            title="Jump to first appearance"
                                        >
                                            <PlayCircle size={16} />
                                        </button>
                                    </div>

                                    {/* Name Mapping */}
                                    <div className="flex-1 grid grid-cols-[auto,auto,1fr] gap-3 items-center">
                                        <div className="text-sm font-mono text-gray-300 bg-gray-900 px-2 py-1 rounded max-w-[120px] truncate text-right" title={speaker.name}>
                                            [{speaker.name}]
                                        </div>
                                        <div className="text-gray-600">→</div>
                                        <input 
                                            type="text" 
                                            value={replacements[speaker.name] || speaker.name}
                                            onChange={(e) => handleChange(speaker.name, e.target.value)}
                                            className="bg-gray-800 border border-gray-700 rounded px-3 py-1.5 text-sm text-white focus:border-indigo-500 outline-none w-full"
                                            placeholder="New Name"
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                <div className="p-4 border-t border-gray-800 bg-gray-800/30 flex justify-end gap-2">
                    <button 
                        onClick={onClose}
                        className="px-4 py-2 rounded text-sm font-medium text-gray-300 hover:text-white hover:bg-gray-800 transition-colors"
                    >
                        Cancel
                    </button>
                    <button 
                        onClick={() => onSave(replacements)}
                        className="px-4 py-2 rounded text-sm font-medium bg-indigo-600 text-white hover:bg-indigo-500 transition-colors flex items-center gap-2"
                    >
                        <Save size={16} />
                        Update Transcript
                    </button>
                </div>
            </div>
        </div>
    );
};

const TranscriptView: React.FC<TranscriptViewProps> = ({ 
    content, 
    currentTime, 
    onSeek,
    onIdentifySpeakers,
    onUpdateTranscript,
    onCaptureFrame,
    isIdentifyingSpeakers = false,
    identificationProgress = 0,
    hasVideo = false
}) => {
  const [copied, setCopied] = useState(false);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const activeSegmentRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const [userHasScrolled, setUserHasScrolled] = useState(false);
  const [isKeyModalOpen, setIsKeyModalOpen] = useState(false);

  // Parse transcript content into time-stamped segments
  useEffect(() => {
    if (!content) return;

    const lines = content.split('\n');
    const parsedSegments: TranscriptSegment[] = [];
    let currentSegment: TranscriptSegment | null = null;
    let baseTimeOffset = -1;

    // Regex to identify timestamps: HH:MM:SS:FF or HH:MM:SS or MM:SS
    // Matches start of line, optional brackets: [00:00:15] or 00:00:15
    // Support colons and semicolons (drop frame)
    // Allow leading whitespace
    const timecodeRegex = /^\s*\[?(\d{1,2}[:;]\d{2}(?:[:;]\d{2})?(?:[:;]\d{2})?)\]?/;

    lines.forEach((line, index) => {
      const match = line.match(timecodeRegex);
      
      if (match) {
        const timestampStr = match[1];
        const seconds = parseTimestampToSeconds(timestampStr);

        if (baseTimeOffset === -1) {
          // Heuristic: if first timestamp > 10 mins, assume it's offset-based (e.g. 01:00:00:00)
          baseTimeOffset = seconds > 600 ? seconds : 0;
        }

        const normalizedSeconds = Math.max(0, seconds - baseTimeOffset);

        if (currentSegment) {
          parsedSegments.push(currentSegment);
        }

        // CRITICAL FIX: Extract text following the timestamp on the same line
        const textContent = line.substring(match[0].length).trim();

        currentSegment = {
          id: index,
          originalTimestamp: timestampStr,
          seconds: normalizedSeconds,
          text: textContent
        };
      } else {
        if (currentSegment) {
          currentSegment.text += (currentSegment.text ? '\n' : '') + line;
        } else if (line.trim().length > 0) {
           currentSegment = {
             id: index,
             originalTimestamp: "00:00",
             seconds: 0,
             text: line
           };
        }
      }
    });

    if (currentSegment) {
      parsedSegments.push(currentSegment);
    }

    setSegments(parsedSegments);
  }, [content]);

  // Find active segment
  const activeIndex = useMemo(() => {
    let active = -1;
    for (let i = 0; i < segments.length; i++) {
      if (segments[i].seconds <= currentTime) {
        active = i;
      } else {
        break;
      }
    }
    return active;
  }, [segments, currentTime]);

  // Auto-scroll logic
  useEffect(() => {
    if (autoScroll && activeSegmentRef.current && containerRef.current) {
      const container = containerRef.current;
      const element = activeSegmentRef.current;
      
      requestAnimationFrame(() => {
         if (!element || !container) return;
         
         const containerRect = container.getBoundingClientRect();
         const elementRect = element.getBoundingClientRect();
         
         const relativeTop = elementRect.top - containerRect.top;
         
         if (relativeTop < 20 || relativeTop > containerRect.height - 100) {
           container.scrollTo({
             top: container.scrollTop + relativeTop - 80, 
             behavior: 'smooth'
           });
         }
      });
    }
  }, [activeIndex, autoScroll]);

  const reEnableAutoScroll = () => {
    setAutoScroll(true);
    setUserHasScrolled(false);
    if (activeSegmentRef.current) {
       activeSegmentRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    a.download = `transcript_${timestamp}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSpeakerUpdates = (replacements: Record<string, string>) => {
      if (onUpdateTranscript) {
          const newContent = replaceSpeakers(content, replacements);
          onUpdateTranscript(newContent);
      }
      setIsKeyModalOpen(false);
  };

  if (!content) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-gray-500 p-8 text-center">
        <FileText className="w-12 h-12 mb-4 opacity-30" />
        <h3 className="text-lg font-medium mb-2">No Transcript Available</h3>
        <p className="text-sm max-w-xs">Upload a transcript file (.txt) to view it here, or run video analysis to generate one.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-gray-900 border-l border-gray-800 relative">
      <div className="p-4 border-b border-gray-800 bg-gray-900 flex items-center justify-between sticky top-0 z-10 shadow-md">
        <h2 className="text-sm font-bold text-white uppercase tracking-wider">Enhanced Transcript</h2>
        <div className="flex gap-2">
           {onIdentifySpeakers && hasVideo && (
               <button
                onClick={onIdentifySpeakers}
                disabled={isIdentifyingSpeakers}
                className="p-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white transition-colors flex items-center gap-1.5 text-xs font-bold px-2 disabled:opacity-50 disabled:cursor-wait"
                title="Identify Speakers with AI"
               >
                 {isIdentifyingSpeakers ? <Loader2 size={14} className="animate-spin" /> : <Users size={14} />}
                 {isIdentifyingSpeakers ? 'Stop' : 'Speakers'}
               </button>
           )}
           <button
            onClick={() => setIsKeyModalOpen(true)}
            className="p-1.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white transition-colors"
            title="Speaker Key"
           >
             <Key size={14} />
           </button>
           <button
            onClick={handleDownload}
            className="p-1.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white transition-colors flex items-center gap-1.5 text-xs font-medium"
            title="Download .txt"
          >
            <Download size={14} />
            Download
          </button>
          <button
            onClick={handleCopy}
            className="p-1.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white transition-colors flex items-center gap-1.5 text-xs font-medium"
          >
            {copied ? <Check size={14} className="text-green-500" /> : <Copy size={14} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>
      
      {/* Progress Bar for Identification */}
      {isIdentifyingSpeakers && (
          <div className="h-1 w-full bg-gray-800 relative overflow-hidden">
              <div 
                  className="absolute top-0 left-0 h-full bg-indigo-500 transition-all duration-500 ease-out"
                  style={{ width: `${identificationProgress}%` }}
              ></div>
          </div>
      )}
      
      {/* Resume Auto-scroll Button */}
      {!autoScroll && userHasScrolled && (
        <div className="absolute bottom-6 left-1/2 transform -translate-x-1/2 z-20">
          <button 
            onClick={reEnableAutoScroll}
            className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold py-2 px-4 rounded-full shadow-lg flex items-center gap-2 transition-all animate-bounce"
          >
            <ArrowDownCircle size={14} />
            Resume Sync
          </button>
        </div>
      )}
      
      <div 
        ref={containerRef}
        className="flex-1 overflow-y-auto p-4 bg-gray-950/50 scroll-smooth relative"
        onMouseDown={() => { setAutoScroll(false); setUserHasScrolled(true); }}
        onTouchStart={() => { setAutoScroll(false); setUserHasScrolled(true); }}
        onWheel={() => { setAutoScroll(false); setUserHasScrolled(true); }}
      >
        {segments.length === 0 ? (
          <pre className="whitespace-pre-wrap font-mono text-sm text-gray-300 leading-relaxed">
            {content}
          </pre>
        ) : (
          <div className="space-y-4 pb-20">
            {segments.map((segment, idx) => (
              <TranscriptItem
                key={idx}
                segment={segment}
                isActive={idx === activeIndex}
                onSeek={() => {
                   onSeek(segment.seconds);
                   reEnableAutoScroll();
                }}
                ref={idx === activeIndex ? activeSegmentRef : null}
              />
            ))}
          </div>
        )}
      </div>

      <SpeakerKeyModal 
        isOpen={isKeyModalOpen}
        onClose={() => setIsKeyModalOpen(false)}
        content={content}
        onSave={handleSpeakerUpdates}
        onSeek={onSeek}
        onCaptureFrame={onCaptureFrame}
      />
    </div>
  );
};

export default TranscriptView;