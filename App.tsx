import React, { useState, useRef, useCallback, useEffect } from 'react';
import { Upload, Play, Loader2, Video, Settings, AlertCircle, FileVideo, Cpu, FileText, LayoutList } from 'lucide-react';
import VideoPlayer, { VideoPlayerHandle } from './components/VideoPlayer';
import EventTimeline from './components/EventTimeline';
import TranscriptView from './components/TranscriptView';
import { AnalysisResult, AnalysisStatus, VideoData, AnalysisEvent } from './types';
import { readTextFile } from './utils/helpers';
import { analyzeVideoWithGemini, identifySpeakers, findSimilarEvents } from './services/geminiService';

const App: React.FC = () => {
  const [videoData, setVideoData] = useState<VideoData | null>(null);
  const [transcriptData, setTranscriptData] = useState<{name: string, content: string} | null>(null);
  const [status, setStatus] = useState<AnalysisStatus>(AnalysisStatus.IDLE);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [customPrompt, setCustomPrompt] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'timeline' | 'transcript'>('timeline');
  const [isIdentifyingSpeakers, setIsIdentifyingSpeakers] = useState(false);
  const [identificationProgress, setIdentificationProgress] = useState(0);
  const [isFindingSimilar, setIsFindingSimilar] = useState(false);
  const [timebase, setTimebase] = useState<number>(29.97);
  const [startTimecode, setStartTimecode] = useState<string>('01:00:00:00');

  const videoPlayerRef = useRef<VideoPlayerHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const transcriptInputRef = useRef<HTMLInputElement>(null);

  // Cleanup ObjectURLs to prevent memory leaks
  useEffect(() => {
    return () => {
      if (videoData?.url) {
        URL.revokeObjectURL(videoData.url);
      }
    };
  }, [videoData]);

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      if (videoData?.url) URL.revokeObjectURL(videoData.url);

      const url = URL.createObjectURL(file);
      setVideoData({ file, url });
      setAnalysisResult(null);
      setStatus(AnalysisStatus.IDLE);
      setErrorMsg(null);
      // Duration will be set by VideoPlayer onLoadedMetadata
    } catch (err) {
      setErrorMsg("Failed to load video file.");
    }
  };

  const handleTranscriptChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg("Transcript file is too large (>10MB). Please ensure you are uploading a text file.");
      return;
    }

    try {
      const content = await readTextFile(file);
      setTranscriptData({ name: file.name, content });
      setErrorMsg(null);
      setActiveTab('transcript'); // Automatically switch to view the transcript
    } catch (err) {
      setErrorMsg("Failed to read transcript file.");
    }
  };

  const handleAnalyze = async () => {
    if (!videoData?.file) return;

    setStatus(AnalysisStatus.UPLOADING);
    setStatusMessage("Preparing video...");
    setErrorMsg(null);

    try {
      const result = await analyzeVideoWithGemini(
        videoData.file, 
        customPrompt,
        transcriptData?.content,
        duration,
        (statusUpdate, message) => {
           if (statusUpdate === 'processing') setStatus(AnalysisStatus.ANALYZING);
           if (statusUpdate === 'analyzing') setStatus(AnalysisStatus.ANALYZING);
           setStatusMessage(message || "Processing...");
        }
      );
      
      setAnalysisResult(result);
      if (transcriptData && result.enhancedTranscript) {
        setActiveTab('transcript');
      }
      setStatus(AnalysisStatus.COMPLETED);
    } catch (err: any) {
      console.error(err);
      setStatus(AnalysisStatus.ERROR);
      setErrorMsg(err.message || "An unexpected error occurred during analysis.");
    }
  };

  const handleIdentifySpeakers = async () => {
      if (!videoData?.file || (!transcriptData?.content && !analysisResult?.enhancedTranscript)) {
          setErrorMsg("Both video and transcript are required to identify speakers.");
          return;
      }

      setIsIdentifyingSpeakers(true);
      setIdentificationProgress(0);
      setErrorMsg(null);

      // Use the current visible transcript (either enhanced or original)
      const currentTranscript = analysisResult?.enhancedTranscript || transcriptData?.content || '';

      try {
          const updatedTranscript = await identifySpeakers(
              videoData.file,
              currentTranscript,
              (msg, progress) => {
                  setStatusMessage(msg);
                  if (progress !== undefined) setIdentificationProgress(progress);
              }
          );

          // Update the result
          if (analysisResult) {
              setAnalysisResult({ ...analysisResult, enhancedTranscript: updatedTranscript });
          } else if (transcriptData) {
              // If we only have raw transcript data, update it or create a pseudo-result
              setAnalysisResult({
                  summary: "Speaker Identification Only",
                  events: [],
                  enhancedTranscript: updatedTranscript
              });
          }
      } catch (err: any) {
          setErrorMsg("Failed to identify speakers: " + err.message);
      } finally {
          setIsIdentifyingSpeakers(false);
          setIdentificationProgress(0);
          setStatusMessage("");
      }
  };

  const handleUpdateTranscript = (newContent: string) => {
     if (analysisResult) {
         setAnalysisResult({ ...analysisResult, enhancedTranscript: newContent });
     } else if (transcriptData) {
         setTranscriptData({ ...transcriptData, content: newContent });
     }
  };

  const handleAddManualEvent = (newEvent: AnalysisEvent) => {
    setAnalysisResult(prev => {
      const base = prev || { summary: "Manual Analysis Log", events: [], enhancedTranscript: "" };
      const updatedEvents = [...base.events, newEvent].sort((a, b) => a.seconds - b.seconds);
      return { ...base, events: updatedEvents };
    });
  };

  const handleDeleteEvent = useCallback((eventToDelete: AnalysisEvent) => {
    setAnalysisResult(prev => {
      if (!prev) return null;
      // Filter by ID for reliable deletion, with fallback to content matching
      return {
        ...prev,
        events: prev.events.filter(e => {
            if (e.id && eventToDelete.id) {
                return e.id !== eventToDelete.id;
            }
            // Fallback: match by content if ID is missing
            return !(e.timestamp === eventToDelete.timestamp && e.description === eventToDelete.description);
        })
      };
    });
  }, []);

  const handleFindSimilar = async (event: AnalysisEvent) => {
    if (!videoData?.file) return;

    setIsFindingSimilar(true);
    setStatusMessage("Searching for similar events...");
    
    try {
      const similarEvents = await findSimilarEvents(
        videoData.file,
        event,
        (msg) => setStatusMessage(msg)
      );

      setAnalysisResult(prev => {
        if (!prev) return null;
        const updatedEvents = [...prev.events, ...similarEvents].sort((a, b) => a.seconds - b.seconds);
        return { ...prev, events: updatedEvents };
      });
      
    } catch (err: any) {
      setErrorMsg("Failed to find similar events: " + err.message);
    } finally {
      setIsFindingSimilar(false);
      setStatusMessage("");
    }
  };

  const handleSeek = useCallback((seconds: number) => {
    if (videoPlayerRef.current) {
      videoPlayerRef.current.seekTo(seconds);
    }
  }, []);

  const handleCaptureFrame = useCallback(() => {
    if (videoPlayerRef.current) {
        return videoPlayerRef.current.captureFrame();
    }
    return null;
  }, []);

  const triggerFileUpload = () => fileInputRef.current?.click();
  const triggerTranscriptUpload = () => transcriptInputRef.current?.click();

  return (
    <div className="flex flex-col h-screen bg-black text-gray-100 font-sans">
      {/* Navbar */}
      <nav className="h-16 bg-gray-900 border-b border-gray-800 flex items-center px-6 justify-between flex-shrink-0">
        <div className="flex items-center gap-3">
          <div className="bg-indigo-600 p-2 rounded-lg">
            <Cpu className="text-white w-5 h-5" />
          </div>
          <h1 className="text-lg font-bold tracking-tight text-white">Gemini Video Analyst</h1>
        </div>
        <div className="flex items-center gap-4">
           <button 
             onClick={() => window.open('https://ai.google.dev/', '_blank')}
             className="text-xs text-gray-400 hover:text-white transition-colors"
           >
             Powered by Google Gemini
           </button>
        </div>
      </nav>

      {/* Main Content */}
      <div className="flex flex-1 overflow-hidden">
        
        {/* Left Column: Player & Configuration */}
        <div className="flex-1 flex flex-col min-w-0 bg-black relative">
          
          <div className="flex-1 p-6 flex flex-col min-h-0">
            <VideoPlayer
              ref={videoPlayerRef}
              src={videoData?.url || ''}
              onTimeUpdate={setCurrentTime}
              onLoadedMetadata={setDuration}
            />

            {/* Controls & Actions Bar */}
            <div className="mt-6 flex items-start gap-4 bg-gray-900/50 p-4 rounded-xl border border-gray-800">
               <div className="flex-1 space-y-4">
                 <div>
                   <h3 className="text-sm font-semibold text-gray-300 mb-2 flex items-center gap-2">
                     <Settings size={14} /> Analysis Configuration
                   </h3>
                   <textarea
                     className="w-full bg-gray-950 border border-gray-700 rounded-md p-3 text-sm text-gray-300 focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 outline-none resize-none h-20 placeholder-gray-600 mb-3"
                     placeholder="Instructions: E.g., 'Identify all lower thirds', 'Look for location cards'"
                     value={customPrompt}
                     onChange={(e) => setCustomPrompt(e.target.value)}
                   />
                   <div className="flex gap-4">
                     <div className="flex-1">
                       <label className="block text-xs text-gray-400 mb-1">Timebase (FPS)</label>
                       <select 
                         value={timebase}
                         onChange={(e) => setTimebase(Number(e.target.value))}
                         className="w-full bg-gray-950 border border-gray-700 rounded-md p-2 text-sm text-gray-300 focus:ring-1 focus:ring-indigo-500 outline-none"
                       >
                         <option value={23.976}>23.98</option>
                         <option value={24}>24</option>
                         <option value={25}>25</option>
                         <option value={29.97}>29.97</option>
                         <option value={30}>30</option>
                         <option value={50}>50</option>
                         <option value={59.94}>59.94</option>
                         <option value={60}>60</option>
                       </select>
                     </div>
                     <div className="flex-1">
                       <label className="block text-xs text-gray-400 mb-1">First Frame of Picture</label>
                       <input 
                         type="text"
                         value={startTimecode}
                         onChange={(e) => setStartTimecode(e.target.value)}
                         className="w-full bg-gray-950 border border-gray-700 rounded-md p-2 text-sm text-gray-300 focus:ring-1 focus:ring-indigo-500 outline-none font-mono"
                         placeholder="01:00:00:00"
                       />
                     </div>
                   </div>
                 </div>
               </div>
               
               <div className="flex flex-col gap-3 w-64">
                  <input type="file" accept="video/*" className="hidden" ref={fileInputRef} onChange={handleFileChange} />
                  
                  {!videoData ? (
                     <button onClick={triggerFileUpload} className="w-full py-3 px-4 bg-gray-800 hover:bg-gray-700 rounded-lg text-sm font-medium transition-all flex items-center justify-center gap-2 border border-gray-700 hover:border-gray-600">
                       <Upload size={16} /> Select Video
                     </button>
                  ) : (
                    <div className="flex gap-2">
                      <button onClick={triggerFileUpload} className="flex-1 py-2 px-3 bg-gray-800 hover:bg-gray-700 rounded-lg text-xs font-medium text-gray-400 transition-all flex items-center justify-center gap-2" title={videoData.file.name}>
                         <FileVideo size={14} /> Change Video
                      </button>
                    </div>
                  )}

                  <input type="file" accept=".txt" className="hidden" ref={transcriptInputRef} onChange={handleTranscriptChange} />
                   <button onClick={triggerTranscriptUpload} className={`w-full py-2 px-3 rounded-lg text-xs font-medium transition-all flex items-center justify-center gap-2 border ${transcriptData ? 'bg-indigo-900/20 border-indigo-500/50 text-indigo-300' : 'bg-gray-800 hover:bg-gray-700 border-gray-700 text-gray-400'}`}>
                     <FileText size={14} />
                     {transcriptData ? `Transcript: ${transcriptData.name.substring(0, 15)}...` : "Upload Transcript (.txt)"}
                   </button>


                  <button
                    onClick={handleAnalyze}
                    disabled={!videoData || status === AnalysisStatus.ANALYZING || status === AnalysisStatus.UPLOADING || isIdentifyingSpeakers}
                    className={`w-full py-3 px-4 rounded-lg text-sm font-bold shadow-lg flex items-center justify-center gap-2 transition-all ${
                      !videoData ? 'bg-gray-800 text-gray-500 cursor-not-allowed' : status === AnalysisStatus.ANALYZING || status === AnalysisStatus.UPLOADING || isIdentifyingSpeakers ? 'bg-indigo-900 text-indigo-200 cursor-wait' : 'bg-indigo-600 hover:bg-indigo-500 text-white hover:shadow-indigo-500/20'
                    }`}
                  >
                    {status === AnalysisStatus.ANALYZING || status === AnalysisStatus.UPLOADING ? (
                      <>
                        <Loader2 className="animate-spin" size={18} />
                        {statusMessage || 'Analyzing...'}
                      </>
                    ) : (
                      <>
                        <Cpu size={18} />
                        Analyze Video
                      </>
                    )}
                  </button>
               </div>
            </div>
            
            {errorMsg && (
              <div className="mt-4 p-3 bg-red-900/30 border border-red-800 rounded-lg flex items-center gap-3 text-red-200 text-sm">
                <AlertCircle size={18} />
                {errorMsg}
              </div>
            )}
            
          </div>
        </div>

        {/* Right Column */}
        <div className="w-96 flex-shrink-0 border-l border-gray-800 bg-gray-900 h-full overflow-hidden flex flex-col">
          <div className="flex border-b border-gray-800">
            <button onClick={() => setActiveTab('timeline')} className={`flex-1 py-3 text-sm font-medium flex items-center justify-center gap-2 transition-colors ${activeTab === 'timeline' ? 'bg-gray-800 text-white border-b-2 border-indigo-500' : 'text-gray-500 hover:text-gray-300'}`}>
              <LayoutList size={16} /> Timeline
            </button>
            <button onClick={() => setActiveTab('transcript')} className={`flex-1 py-3 text-sm font-medium flex items-center justify-center gap-2 transition-colors ${activeTab === 'transcript' ? 'bg-gray-800 text-white border-b-2 border-indigo-500' : 'text-gray-500 hover:text-gray-300'}`}>
              <FileText size={16} /> Transcript
            </button>
          </div>

          <div className="flex-1 overflow-hidden relative">
            {activeTab === 'timeline' ? (
              <EventTimeline 
                analysis={analysisResult} 
                duration={duration} 
                currentTime={currentTime}
                onEventClick={handleSeek}
                onAddEvent={handleAddManualEvent}
                onDeleteEvent={handleDeleteEvent}
                onFindSimilar={handleFindSimilar}
                isFindingSimilar={isFindingSimilar}
                timebase={timebase}
                startTimecode={startTimecode}
              />
            ) : (
              <TranscriptView 
                content={analysisResult?.enhancedTranscript || transcriptData?.content || ''} 
                currentTime={currentTime}
                onSeek={handleSeek}
                onIdentifySpeakers={handleIdentifySpeakers}
                onUpdateTranscript={handleUpdateTranscript}
                onCaptureFrame={handleCaptureFrame}
                isIdentifyingSpeakers={isIdentifyingSpeakers}
                identificationProgress={identificationProgress}
                hasVideo={!!videoData}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default App;