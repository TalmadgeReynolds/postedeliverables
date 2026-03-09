import React, { useMemo, useState, memo, useEffect, useRef } from 'react';
import { Search, Hash, Clock, Eye, Type, Activity, Music, Tag, Plus, X, Save, Download, FileJson, FileSpreadsheet, FileText, ChevronDown, Trash2, Clapperboard } from 'lucide-react';
import { AnalysisEvent, AnalysisResult } from '../types';
import { formatTime, parseTimestampToSeconds, secondsToTimecode, timecodeToSeconds } from '../utils/helpers';

interface EventTimelineProps {
  analysis: AnalysisResult | null;
  duration: number;
  currentTime: number;
  onEventClick: (seconds: number) => void;
  onAddEvent: (event: AnalysisEvent) => void;
  onDeleteEvent: (event: AnalysisEvent) => void;
  onFindSimilar: (event: AnalysisEvent) => void;
  isFindingSimilar: boolean;
  timebase: number;
  startTimecode: string;
}

const CATEGORY_COLORS: Record<string, string> = {
  Visual: 'bg-blue-500',
  Audio: 'bg-green-500',
  Technical: 'bg-purple-500',
  Text: 'bg-yellow-500',
  'Act Break': 'bg-pink-500',
  Other: 'bg-gray-500'
};

const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  Visual: <Eye size={14} />,
  Audio: <Music size={14} />,
  Technical: <Activity size={14} />,
  Text: <Type size={14} />,
  'Act Break': <Clapperboard size={14} />,
  Other: <Tag size={14} />
};

// Memoized List Component to prevent re-renders on every frame
const EventList = memo(({ events, onEventClick, onDeleteEvent, onFindSimilar, isFindingSimilar, timebase, startTimecode }: { events: AnalysisEvent[], onEventClick: (s: number) => void, onDeleteEvent: (e: AnalysisEvent) => void, onFindSimilar: (e: AnalysisEvent) => void, isFindingSimilar: boolean, timebase: number, startTimecode: string }) => {
  if (events.length === 0) {
    return <div className="text-center text-gray-500 text-sm py-8">No matching events found.</div>;
  }

  return (
    <>
    {events.map((event, index) => (
      <div 
        key={event.id || index}
        onClick={() => onEventClick(event.seconds)}
        className={`group p-3 rounded-lg border cursor-pointer transition-all mb-2 relative ${
          event.isManual 
            ? 'bg-indigo-900/20 border-indigo-500/30 hover:bg-indigo-900/40 hover:border-indigo-500/50' 
            : 'bg-gray-800/50 border-transparent hover:bg-gray-800 hover:border-gray-700'
        }`}
      >
        {event.isManual && (
            <div className="absolute top-2 right-16 w-2 h-2 rounded-full bg-indigo-500 shadow-lg shadow-indigo-500/50" title="Manually Added"></div>
        )}
        
        <div className="absolute top-2 right-2 flex gap-1 opacity-50 group-hover:opacity-100 transition-opacity z-20">
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    onFindSimilar(event);
                }}
                disabled={isFindingSimilar}
                className="p-1.5 text-gray-400 hover:text-indigo-400 hover:bg-indigo-900/30 rounded-md transition-all disabled:opacity-30"
                title="Find Similar Events"
            >
                <Search size={14} />
            </button>
            <button
                onClick={(e) => {
                    e.stopPropagation();
                    onDeleteEvent(event);
                }}
                className="p-1.5 text-gray-400 hover:text-red-400 hover:bg-red-900/30 rounded-md transition-all"
                title="Delete Event"
            >
                <Trash2 size={14} />
            </button>
        </div>

        <div className="flex items-start gap-3">
          <div className={`mt-1 w-2 h-2 rounded-full flex-shrink-0 ${CATEGORY_COLORS[event.category] || 'bg-gray-500'}`} />
          <div className="flex-1 min-w-0 pr-8"> {/* Added padding-right to prevent text overlap with buttons */}
            <div className="flex items-center justify-between mb-1">
              <span className="inline-flex items-center gap-1 text-xs font-mono text-indigo-400 bg-indigo-400/10 px-1.5 py-0.5 rounded">
                <Clock size={10} />
                {secondsToTimecode(event.seconds, timebase, startTimecode)}
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-gray-500 uppercase font-semibold">
                {CATEGORY_ICONS[event.category] || <Tag size={10} />}
                {event.category}
              </span>
            </div>
            <p className="text-sm text-gray-200 leading-snug mb-2">{event.description}</p>
            {event.tags && event.tags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {event.tags.map((tag, tIdx) => (
                  <span key={tIdx} className="inline-flex items-center text-[10px] text-gray-400 bg-gray-900/50 px-1.5 py-0.5 rounded-md border border-gray-700">
                    <Hash size={8} className="mr-0.5" />
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    ))}
    </>
  );
});

EventList.displayName = 'EventList';

const AddEventModal = ({ 
    isOpen, 
    onClose, 
    onSave, 
    initialTimecode 
}: { 
    isOpen: boolean; 
    onClose: () => void; 
    onSave: (e: Partial<AnalysisEvent>) => void;
    initialTimecode: string;
}) => {
    const [timestamp, setTimestamp] = useState(initialTimecode);
    const [description, setDescription] = useState('');
    const [category, setCategory] = useState<string>('Visual');

    // Update timestamp when modal opens or initialTimecode changes
    useEffect(() => {
        if (isOpen) {
            setTimestamp(initialTimecode);
            setDescription(''); // Reset description on new open
        }
    }, [isOpen, initialTimecode]);

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
            <div className="bg-gray-900 border border-gray-700 rounded-xl shadow-2xl w-full max-w-md overflow-hidden">
                <div className="p-4 border-b border-gray-800 flex justify-between items-center bg-gray-800/50">
                    <h3 className="text-white font-semibold flex items-center gap-2">
                        <Plus size={18} className="text-indigo-500" />
                        Add New Event
                    </h3>
                    <button onClick={onClose} className="text-gray-400 hover:text-white transition-colors">
                        <X size={20} />
                    </button>
                </div>
                
                <div className="p-6 space-y-4">
                    <div>
                        <label className="block text-xs font-medium text-gray-400 mb-1">Timecode (HH:MM:SS:FF)</label>
                        <input 
                            type="text" 
                            value={timestamp}
                            onChange={(e) => setTimestamp(e.target.value)}
                            className="w-full bg-gray-950 border border-gray-700 rounded p-2 text-white text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none font-mono"
                        />
                    </div>
                    
                    <div>
                        <label className="block text-xs font-medium text-gray-400 mb-1">Category</label>
                        <select 
                            value={category}
                            onChange={(e) => setCategory(e.target.value)}
                            className="w-full bg-gray-950 border border-gray-700 rounded p-2 text-white text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none"
                        >
                            <option value="Visual">Visual</option>
                            <option value="Text">Text</option>
                            <option value="Audio">Audio</option>
                            <option value="Technical">Technical</option>
                            <option value="Act Break">Act Break</option>
                            <option value="Other">Other</option>
                        </select>
                    </div>
                    
                    <div>
                        <label className="block text-xs font-medium text-gray-400 mb-1">Description</label>
                        <textarea 
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            placeholder="Describe the graphic or event..."
                            className="w-full bg-gray-950 border border-gray-700 rounded p-2 text-white text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none h-24 resize-none"
                            autoFocus
                        />
                    </div>
                </div>

                <div className="p-4 border-t border-gray-800 bg-gray-800/30 flex justify-end gap-2">
                    <button 
                        onClick={onClose}
                        className="px-4 py-2 rounded text-sm font-medium text-gray-300 hover:text-white hover:bg-gray-800 transition-colors"
                    >
                        Cancel
                    </button>
                    <button 
                        onClick={() => {
                            if (!description.trim()) return;
                            onSave({ timestamp, category: category as any, description });
                        }}
                        disabled={!description.trim()}
                        className="px-4 py-2 rounded text-sm font-medium bg-indigo-600 text-white hover:bg-indigo-500 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        <Save size={16} />
                        Save Event
                    </button>
                </div>
            </div>
        </div>
    );
};

const DeleteConfirmModal = ({
    isOpen,
    onClose,
    onConfirm
}: {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: () => void;
}) => {
    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
            <div className="bg-gray-900 border border-gray-700 rounded-xl shadow-2xl w-full max-w-sm overflow-hidden">
                <div className="p-4 border-b border-gray-800 flex justify-between items-center bg-gray-800/50">
                    <h3 className="text-white font-semibold flex items-center gap-2">
                        <Trash2 size={18} className="text-red-500" />
                        Delete Event
                    </h3>
                    <button onClick={onClose} className="text-gray-400 hover:text-white transition-colors">
                        <X size={20} />
                    </button>
                </div>
                <div className="p-6">
                    <p className="text-gray-300 text-sm">Are you sure you want to delete this event? This action cannot be undone.</p>
                </div>
                <div className="p-4 border-t border-gray-800 bg-gray-800/30 flex justify-end gap-2">
                    <button 
                        onClick={onClose}
                        className="px-4 py-2 rounded text-sm font-medium text-gray-300 hover:text-white hover:bg-gray-800 transition-colors"
                    >
                        Cancel
                    </button>
                    <button 
                        onClick={() => {
                            onConfirm();
                            onClose();
                        }}
                        className="px-4 py-2 rounded text-sm font-medium bg-red-600 text-white hover:bg-red-500 transition-colors"
                    >
                        Delete
                    </button>
                </div>
            </div>
        </div>
    );
};

const EventTimeline: React.FC<EventTimelineProps> = ({ analysis, duration, currentTime, onEventClick, onAddEvent, onDeleteEvent, onFindSimilar, isFindingSimilar, timebase, startTimecode }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [eventToDelete, setEventToDelete] = useState<AnalysisEvent | null>(null);
  const [isDownloadMenuOpen, setIsDownloadMenuOpen] = useState(false);
  const downloadMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (downloadMenuRef.current && !downloadMenuRef.current.contains(event.target as Node)) {
        setIsDownloadMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredEvents = useMemo(() => {
    if (!analysis) return [];
    return analysis.events.filter(event => {
      const matchesSearch = event.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
                            (event.tags || []).some(t => t.toLowerCase().includes(searchQuery.toLowerCase()));
      const matchesCategory = selectedCategory === 'All' || event.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });
  }, [analysis, searchQuery, selectedCategory]);

  const handleSaveEvent = (data: Partial<AnalysisEvent>) => {
      const seconds = timecodeToSeconds(data.timestamp || "00:00:00:00", timebase, startTimecode);
      const newEvent: AnalysisEvent = {
          id: Math.random().toString(36).substring(2, 11) + Date.now().toString(36),
          timestamp: data.timestamp || "00:00:00:00",
          seconds: seconds,
          description: data.description || "",
          category: data.category as any,
          tags: ['Manual'],
          isManual: true
      };
      onAddEvent(newEvent);
      setIsModalOpen(false);
  };

  const handleDownload = (format: 'json' | 'csv' | 'md') => {
    if (!analysis) return;
    
    let content = '';
    let mimeType = '';
    let extension = '';
  
    switch (format) {
      case 'json':
        content = JSON.stringify(analysis, null, 2);
        mimeType = 'application/json';
        extension = 'json';
        break;
      case 'csv':
        const headers = ['Timecode', 'Seconds', 'Category', 'Description', 'Tags', 'Manual'];
        const rows = analysis.events.map(e => [
          secondsToTimecode(e.seconds, timebase, startTimecode),
          e.seconds,
          e.category,
          `"${e.description.replace(/"/g, '""')}"`, 
          `"${(e.tags || []).join(', ')}"`,
          e.isManual ? 'Yes' : 'No'
        ]);
        content = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
        mimeType = 'text/csv';
        extension = 'csv';
        break;
      case 'md':
         content = `# Video Analysis Report\n\n## Summary\n${analysis.summary}\n\n## Events\n| Timecode | Category | Description | Tags | Manual |\n|---|---|---|---|---|\n${analysis.events.map(e => `| ${secondsToTimecode(e.seconds, timebase, startTimecode)} | ${e.category} | ${e.description} | ${(e.tags || []).join(', ')} | ${e.isManual ? 'Yes' : 'No'} |`).join('\n')}`;
         mimeType = 'text/markdown';
         extension = 'md';
         break;
    }
  
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `video_analysis_${new Date().toISOString().slice(0,10)}.${extension}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setIsDownloadMenuOpen(false);
  };

  if (!analysis) {
    return (
      <div className="flex flex-col h-full bg-gray-900 border-l border-gray-800 relative">
        <div className="absolute top-4 right-4">
             <button
               onClick={() => setIsModalOpen(true)}
               className="p-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-full shadow-lg transition-transform hover:scale-105"
               title="Add Manual Event"
             >
               <Plus size={20} />
             </button>
        </div>
        <div className="flex flex-col items-center justify-center h-full text-gray-500 p-8 text-center mt-12">
          <Activity className="w-12 h-12 mb-4 opacity-30" />
          <h3 className="text-lg font-medium mb-2">No Analysis Data</h3>
          <p className="text-sm max-w-xs mb-6">Upload a video and start the analysis, or manually add events to start tracking.</p>
        </div>
        
        <AddEventModal 
            isOpen={isModalOpen}
            onClose={() => setIsModalOpen(false)}
            onSave={handleSaveEvent}
            initialTimecode={secondsToTimecode(currentTime, timebase, startTimecode)}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-gray-900 border-l border-gray-800 relative">
      {/* Header & Stats */}
      <div className="p-4 border-b border-gray-800 bg-gray-900 sticky top-0 z-10">
        <div className="flex justify-between items-start mb-2">
            <h2 className="text-xl font-bold text-white">Analysis Results</h2>
            <div className="flex gap-2">
                 {/* Download Dropdown */}
                 <div className="relative" ref={downloadMenuRef}>
                    <button
                        onClick={() => setIsDownloadMenuOpen(!isDownloadMenuOpen)}
                        className="p-1.5 bg-gray-800 hover:bg-gray-700 text-gray-300 rounded-md shadow transition-colors flex items-center gap-1 text-xs font-medium px-2 border border-gray-700"
                        title="Download Analysis"
                    >
                        <Download size={14} /> Export <ChevronDown size={12} />
                    </button>
                    {isDownloadMenuOpen && (
                        <div className="absolute right-0 mt-2 w-48 bg-gray-800 border border-gray-700 rounded-lg shadow-xl z-50 overflow-hidden">
                            <button onClick={() => handleDownload('json')} className="w-full text-left px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-white flex items-center gap-2">
                                <FileJson size={14} className="text-yellow-500" /> JSON
                            </button>
                            <button onClick={() => handleDownload('csv')} className="w-full text-left px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-white flex items-center gap-2">
                                <FileSpreadsheet size={14} className="text-green-500" /> CSV
                            </button>
                            <button onClick={() => handleDownload('md')} className="w-full text-left px-4 py-2 text-sm text-gray-300 hover:bg-gray-700 hover:text-white flex items-center gap-2">
                                <FileText size={14} className="text-blue-500" /> Markdown
                            </button>
                        </div>
                    )}
                 </div>

                <button
                onClick={() => setIsModalOpen(true)}
                className="p-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-md shadow-lg transition-colors flex items-center gap-1 text-xs font-bold px-2"
                title="Add Event"
                >
                <Plus size={14} /> Add Event
                </button>
            </div>
        </div>
        <div className="text-sm text-gray-400 mb-4 line-clamp-2 italic">
          "{analysis.summary}"
        </div>
        
        {/* Filters */}
        <div className="flex gap-2 mb-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-500 w-4 h-4" />
            <input
              type="text"
              placeholder="Search events..."
              className="w-full bg-gray-800 border border-gray-700 rounded-md py-2 pl-9 pr-4 text-sm text-gray-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
            {['All', 'Visual', 'Audio', 'Technical', 'Text', 'Act Break'].map(cat => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
                  selectedCategory === cat 
                    ? 'bg-indigo-600 text-white' 
                    : 'bg-gray-800 text-gray-400 hover:bg-gray-700'
                }`}
              >
                {cat}
              </button>
            ))}
        </div>
      </div>

      {/* Visual Timeline Bar - This DOES need to update frequently with currentTime */}
      <div className="px-4 py-2 bg-gray-900 border-b border-gray-800 relative group">
        <div className="h-8 bg-gray-800 rounded relative w-full overflow-hidden cursor-crosshair">
          {/* Progress Indicator */}
          <div 
            className="absolute top-0 bottom-0 left-0 bg-indigo-900 opacity-30 pointer-events-none transition-all duration-200"
            style={{ width: `${(currentTime / (duration || 1)) * 100}%` }}
          />
          {/* Current Time Marker */}
          <div 
            className="absolute top-0 bottom-0 w-0.5 bg-red-500 z-10 pointer-events-none transition-all duration-200"
            style={{ left: `${(currentTime / (duration || 1)) * 100}%` }}
          />
          
          {/* Events Markers */}
          {filteredEvents.map((event, idx) => (
             <div
               key={event.id}
               className={`absolute top-1 bottom-1 w-1 rounded-sm cursor-pointer hover:scale-y-125 transition-transform ${CATEGORY_COLORS[event.category] || 'bg-gray-500'} ${event.isManual ? 'ring-1 ring-white z-10' : ''}`}
               style={{ left: `${(event.seconds / (duration || 1)) * 100}%` }}
               title={`${secondsToTimecode(event.seconds, timebase, startTimecode)}: ${event.description}${event.isManual ? ' (Manual)' : ''}`}
               onClick={() => onEventClick(event.seconds)}
             />
          ))}
        </div>
        <div className="text-xs text-gray-500 flex justify-between mt-1">
          <span>{startTimecode}</span>
          <span>{duration ? secondsToTimecode(duration, timebase, startTimecode) : '--:--:--:--'}</span>
        </div>
      </div>

      {/* Events List - Separated to avoid re-renders */}
      <div className="flex-1 overflow-y-auto p-2 space-y-2">
         <EventList 
            events={filteredEvents} 
            onEventClick={onEventClick} 
            onDeleteEvent={(event) => setEventToDelete(event)} 
            onFindSimilar={onFindSimilar}
            isFindingSimilar={isFindingSimilar}
            timebase={timebase}
            startTimecode={startTimecode}
         />
      </div>

      <AddEventModal 
            isOpen={isModalOpen}
            onClose={() => setIsModalOpen(false)}
            onSave={handleSaveEvent}
            initialTimecode={secondsToTimecode(currentTime, timebase, startTimecode)}
        />

      <DeleteConfirmModal
          isOpen={!!eventToDelete}
          onClose={() => setEventToDelete(null)}
          onConfirm={() => {
              if (eventToDelete) {
                  onDeleteEvent(eventToDelete);
              }
          }}
      />
    </div>
  );
};

export default EventTimeline;